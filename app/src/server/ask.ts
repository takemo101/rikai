// ask（AI から人への質問）の検証：AI が出す質問の形（normAsk）と、人の回答の形（normAnswer）。
import type { Ask, AskAnswer, AskOption, AskType } from '../shared/types';
import { HttpError } from './util';

const ASK_TYPES: readonly AskType[] = ['single_choice', 'multi_choice', 'yes_no', 'scale', 'free_text'];

// 任意項目の上限（文字数は、コードポイントで数える）。長いと、選択肢の近くの小さな説明に収まらない
const WHY_MAX = 200;
const PC_MAX_ITEMS = 5;
const PC_MAX_LEN = 80;

type Loose = Record<string, unknown>;

// 任意の文の項目：なければ undefined。型が違う・空・長すぎるときは、errs に積む（握り潰さない）
function optText(v: unknown, max: number, name: string, errs: string[]): string | undefined {
  if (v == null) return undefined;
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) errs.push(`${name} は、空でない文字列`);
  else if (Array.from(s).length > max) errs.push(`${name} は${max}字まで`);
  else return s;
  return undefined;
}

// 任意の短い文の配列（pros・cons）：なければ undefined。空の配列は、なしと同じ
function optList(v: unknown, name: string, errs: string[]): string[] | undefined {
  if (v == null) return undefined;
  if (!Array.isArray(v)) {
    errs.push(`${name} は、文字列の配列`);
    return undefined;
  }
  if (v.length > PC_MAX_ITEMS) errs.push(`${name} は${PC_MAX_ITEMS}個まで`);
  const out: string[] = [];
  for (const x of v) {
    const s = optText(x, PC_MAX_LEN, `${name} の各項目`, errs);
    if (s) out.push(s);
  }
  return out.length ? out : undefined;
}

// 検査に失敗したときも、できる範囲の形を返す（errs に積む。呼ぶ側が、まとめて 400 にする）。
// 内部は、組み立て中の形を緩く持ち、最後に Ask として返す
export function normAsk(ask: unknown, where: string, errs: string[]): Ask | null {
  if (ask == null) return null;
  const a = ask as Loose;
  if (typeof ask !== 'object' || !ASK_TYPES.includes(a.type as AskType)) {
    errs.push(`${where}.ask.type は ${ASK_TYPES.join(' / ')} のどれか`);
    return null;
  }
  const type = a.type as AskType;
  const out: Loose = { type, question: String(a.question || '').trim() };
  if (!out.question) errs.push(`${where}.ask.question が空です`);
  // 推奨・理由・取り消せるかは、選択肢の型だけ。ほかの型に付けたら断る（黙って捨てると、AI は、効いたと思い込む）
  if (type !== 'single_choice' && type !== 'multi_choice')
    for (const k of ['recommended', 'why', 'reversible'])
      if (a[k] != null) errs.push(`${where}.ask.${k} は single_choice / multi_choice だけ`);
  if (type === 'single_choice' || type === 'multi_choice') {
    const opts: unknown[] = Array.isArray(a.options) ? a.options : [];
    if (opts.length < 2 || opts.length > 8) errs.push(`${where}.ask.options は2〜8個`);
    const ids = new Set<string>();
    const options: AskOption[] = [];
    for (const raw of opts) {
      const o = raw as Loose | null | undefined;
      const id = String(o?.id || '').trim();
      const label = String(o?.label || '').trim();
      if (!id || !label) {
        errs.push(`${where}.ask.options の id と label は必須`);
        continue;
      }
      if (ids.has(id)) errs.push(`${where}.ask.options の id が重複: ${id}`);
      ids.add(id);
      const pros = optList(o?.pros, `${where}.ask.options の pros`, errs);
      const cons = optList(o?.cons, `${where}.ask.options の cons`, errs);
      options.push({
        id,
        label,
        ...(o?.detail ? { detail: String(o.detail) } : {}),
        ...(pros ? { pros } : {}),
        ...(cons ? { cons } : {}),
      });
    }
    out.options = options;
    out.allowOther = !!a.allowOther;
    // 推奨・理由・取り消せるか（任意）。recommended は、options の id のどれか。why は、recommended があるときだけ
    if (a.recommended != null) {
      if (typeof a.recommended !== 'string' || !ids.has(a.recommended.trim()))
        errs.push(`${where}.ask.recommended は、options の id のどれか`);
      else out.recommended = a.recommended.trim();
    }
    const why = optText(a.why, WHY_MAX, `${where}.ask.why`, errs);
    if (why && a.recommended == null) errs.push(`${where}.ask.why は、recommended と一緒に指定する`);
    else if (why) out.why = why;
    if (a.reversible != null) {
      if (typeof a.reversible !== 'boolean') errs.push(`${where}.ask.reversible は true か false`);
      else out.reversible = a.reversible;
    }
  } else if (type === 'scale') {
    const min = a.min == null ? 1 : a.min;
    const max = a.max == null ? 5 : a.max;
    if (
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      (max as number) <= (min as number) ||
      (max as number) - (min as number) > 9
    )
      errs.push(`${where}.ask の min/max は整数で、幅は1〜9`);
    out.min = min;
    out.max = max;
    if (a.minLabel) out.minLabel = String(a.minLabel);
    if (a.maxLabel) out.maxLabel = String(a.maxLabel);
  } else if (type === 'free_text') {
    if (a.placeholder) out.placeholder = String(a.placeholder);
  }
  return out as unknown as Ask;
}

export function normAnswer(ask: Ask, a: unknown): AskAnswer {
  const bad = (m: string): never => {
    throw new HttpError(400, m);
  };
  if (!a || typeof a !== 'object') bad('回答が不正です');
  const o = a as Loose;
  switch (ask.type) {
    case 'single_choice': {
      const other = String(o.other || '').trim();
      if (o.choice != null && ask.options.some((x) => x.id === o.choice)) return { choice: o.choice as string };
      if (ask.allowOther && other) return { other };
      return bad('選択肢を選んでください');
    }
    case 'multi_choice': {
      const choices = (Array.isArray(o.choices) ? (o.choices as string[]) : []).filter((c) =>
        ask.options.some((x) => x.id === c),
      );
      const other = ask.allowOther ? String(o.other || '').trim() : '';
      if (!choices.length && !other) bad('1つ以上選んでください');
      return { choices, ...(other ? { other } : {}) };
    }
    case 'yes_no':
      if (typeof o.value !== 'boolean') bad('はい／いいえを選んでください');
      return { value: o.value as boolean };
    case 'scale':
      if (!Number.isInteger(o.value) || (o.value as number) < ask.min || (o.value as number) > ask.max)
        bad('範囲内の数値を選んでください');
      return { value: o.value as number };
    default: {
      const text = String(o.text || '').trim();
      if (!text) bad('回答を入力してください');
      return { text };
    }
  }
}

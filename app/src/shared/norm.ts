// AI が書く入力（`flow.ts`・`board.ts`・`boardMarks.ts`）の検査の部品：自分のキーだけを読む・文字数の数え方・未知のキーの文言・文字の項目・列挙の項目。
// 誤りの文言は、利用者（AI）が読む：変えると、同じ入力への返事が変わる。純粋（DOM・Node に触れない）。`Obj`・`isObj` は `frame-check.ts`。
import { similarity } from './anchor';
import { flat, type Obj } from './frame-check';
import { reveal, SHOWN_ESCAPE } from './reveal';

/** 自分の持つキーだけを読む（継承したキー・`__proto__` を、値として拾わない） */
export const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);

/** 文字数（コードポイント）。見える化した `\uXXXX`・`\u{XXXXX}` は 1 字 */
export const cpLength = (s: string): number => Array.from(s.replace(SHOWN_ESCAPE, '.')).length;

/** 検査の前の、長さの下限の見積もり：見える化は、1 字を最大 10 字にする。これを超えるものは、見える化の前に断る（巨大な文字列を処理しない） */
export const RAW_FACTOR = 12;

/** エラーの文言に入れる、キー・文字の見える形（40 字まで） */
export const shownKey = (s: string): string =>
  Array.from(flat(reveal(s)))
    .slice(0, 40)
    .join('');

/**
 * 未知のキーの文言：キーの名前だけ（見える形・40 字まで）。近い名前があれば、それを案内する。
 * `geometry`：書けないキー（座標・大きさなど）と、そのときの文（`hint`。`（…）` の中身）
 */
export function unknownKey(
  w: string,
  key: string,
  allowed: readonly string[],
  geometry: { keys: readonly string[]; hint: string },
): string {
  const shown = shownKey(key);
  const lower = key.toLowerCase();
  if (geometry.keys.includes(lower)) return `${w}.${shown} は使えません（${geometry.hint}）`;
  let best: string | null = null;
  let score = 0.5;
  for (const k of allowed) {
    const s = similarity(lower, k);
    if (s >= score) {
      best = k;
      score = s;
    }
  }
  return `${w}.${shown} は使えません${best ? `。\`${best}\` では？` : `（使えるキー：${allowed.join('・')}）`}`;
}

/** 文字の項目（`flat(reveal())`・コードポイントで数える）。なければ（null・空）undefined。必須で、なければ・型が違えば、`errs` に積む */
export function textOf(
  o: Obj,
  key: string,
  max: number,
  w: string,
  errs: string[],
  required = false,
): string | undefined {
  const v = own(o, key);
  if (v == null) {
    if (required) errs.push(`${w}.${key} が必要です`);
    return undefined;
  }
  if (typeof v !== 'string') {
    errs.push(`${w}.${key} は文字列で指定してください`);
    return undefined;
  }
  if (v.length > max * RAW_FACTOR) {
    errs.push(`${w}.${key} は ${max} 字まで`);
    return undefined;
  }
  const s = flat(reveal(v));
  if (!s) {
    if (required) errs.push(`${w}.${key} が空`);
    return undefined;
  }
  if (cpLength(s) > max) {
    errs.push(`${w}.${key} は ${max} 字まで`);
    return undefined;
  }
  return s;
}

/** 列挙の項目。なければ（null）既定。列挙にない値は、断る（見える形にした値だけ、文言に入れない） */
export function enumOf<T extends string>(
  o: Obj,
  key: string,
  values: readonly T[],
  fallback: T,
  w: string,
  errs: string[],
): T {
  const v = own(o, key);
  if (v == null) return fallback;
  if (typeof v === 'string' && (values as readonly string[]).includes(v)) return v as T;
  errs.push(`${w}.${key} は ${values.join(' / ')} のどれか`);
  return fallback;
}

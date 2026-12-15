// フローモード（F77）の契約：型・上限・検査（`normFlow`）・線の ID（`edgeIdOf`）・版をまたぐ位置の探し直し（`locateFlow`）・版の突き合わせ（`diffFlows`）・理解の状態（`flowStatus`）。
// **純粋・依存なし**（DOM・ストア・Node の API に触れない。サーバー・画面・試験が共有する）。
//
// **フロー**＝種別 `flow` のページの 1 つの版（`pages/<page>/vN.flow.json`。書いたあと変えない）。カード（`cards[]`）と線（`edges[]`）でできた 1 つの図で、**座標は持たない**（rikai が自動で配置する）。
// AI が書く入力と、保存する原本は、同じ形（`Flow`）：**境界（`apply`・`new`）で、`normFlow` が一度だけ検査し、新しいオブジェクトを作る**（内側・画面は、再検証しない）。
// **書くとき（`apply`・`new`）は、厳しく**：未知のキーは断る（黙って捨てると、AI は効いたと思う）。**読むとき**（保存したファイル：`readFlow`）は、寛容に：未知のキーは捨てる。
// **保存の形**：`serializeFlow`（キーの順・整形・末尾の改行が決まっている）。`where`（`where-flow.ts`）が、保存した文字から行を求められ、「フロー（JSON）を保存」が、原本と同じ文字になる。
// **ID**：カードの `id` と、線の `id`（省略時は、端点から導く：`edgeIdOf`）が、コメントの付け先。AI が、版をまたいで保つ（変えない・使い回さない）。
// **用語**：ここの「カード」は、フローのカード（`FlowCard`）。右のパネルのスレッドのカードではない（docs は、必ず、書き分ける）。

import { similarity } from './anchor';
import { flat } from './frame-check';
import { reveal } from './reveal';
import type { FlowRef } from './types';

// ---- 上限・定数 ----

/** カードの数の上限・線の数の上限 */
export const FLOW_CARDS_MAX = 200;
export const FLOW_EDGES_MAX = 400;
/** 文字の上限（コードポイント。`\uXXXX` に見える化した字は 1 字と数える） */
export const FLOW_TITLE_MAX = 80;
export const FLOW_SUMMARY_MAX = 200;
export const FLOW_TAG_MAX = 20;
export const FLOW_LABEL_MAX = 60;
export const FLOW_CONDITION_MAX = 120;
/** `Anchor.flow.title`（手がかり）の上限（`Anchor.label` と同じ） */
export const FLOW_REF_TITLE_MAX = 120;
/** 保存する 1 つの版（`serializeFlow` の文字）の大きさの上限（UTF-8 のバイト数） */
export const FLOW_JSON_MAX = 512 * 1024;
/** カード・線の ID の形（スライドの `SLIDE_ID` と同じ）。`>`・`#` を含まない：導いた線の ID（`a>b`・`a>b#2`）と、曖昧にならない */
export const FLOW_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
/** 導いた線の ID（`from>to`・同じ組の 2 本目以降は `from>to#2`…） */
const FLOW_DERIVED_ID =
  /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}>[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}(?:#(?:[2-9]|[1-9][0-9]{1,2}))?$/;
/** ページの ID の形（`server/store.ts` の `SLUG_RE` と同じ：試験で、食い違いを見張る） */
export const FLOW_PAGE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
/** `review` にする、題・`label` の近さ（0〜1）の下限（`SLIDE_NEAR` と同じ） */
export const FLOW_NEAR = 0.6;
const CANDIDATES_MAX = 3;

export const FLOW_KINDS = ['start', 'step', 'decision', 'end'] as const;
export const FLOW_TONES = ['neutral', 'info', 'good', 'warn', 'bad'] as const;
export const FLOW_DIRECTIONS = ['LR', 'TB'] as const;

// ---- 型 ----

export type FlowKind = (typeof FLOW_KINDS)[number];
export type FlowTone = (typeof FLOW_TONES)[number];
export type FlowDirection = (typeof FLOW_DIRECTIONS)[number];

/**
 * フローのカード。`kind`：`start`（開始）・`step`（手順。省略時）・`decision`（判断）・`end`（終了）。`tag`：短い札（担当・場面など）。
 * `tone`：色調（**`neutral` は書かない**：省略が `neutral`）。`page`：子ページ（トピックの中のページの ID）
 */
export interface FlowCard {
  id: string;
  kind: FlowKind;
  title: string;
  summary?: string;
  tag?: string;
  tone?: FlowTone;
  page?: string;
}

/** 線（向きのある矢印）。`id` は、AI が書いたときだけ（省略時は `edgeIdOf` が導く）。`condition`：条件の式・注（rikai は評価しない） */
export interface FlowEdge {
  id?: string;
  from: string;
  to: string;
  label?: string;
  condition?: string;
}

/** フロー：検査済みの形（`normFlow`・`readFlow` が作る）。座標・大きさは持たない */
export interface Flow {
  direction: FlowDirection;
  cards: FlowCard[];
  edges: FlowEdge[];
}

// ---- 検査（境界で一度だけ） ----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 自分の持つキーだけを読む（継承したキー・`__proto__` を、値として拾わない） */
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);

const SHOWN = /\\u(?:\{[0-9A-F]{5,6}\}|[0-9A-F]{4})/g;
/** 文字数（コードポイント）。見える化した `\uXXXX`・`\u{XXXXX}` は 1 字 */
const cpLength = (s: string): number => Array.from(s.replace(SHOWN, '.')).length;
/** 検査の前の、長さの下限の見積もり：見える化は、1 字を最大 10 字にする。これを超えるものは、見える化の前に断る（巨大な文字列を処理しない） */
const RAW_FACTOR = 12;

const CARD_KEYS = ['id', 'kind', 'title', 'summary', 'tag', 'tone', 'page'] as const;
const EDGE_KEYS = ['id', 'from', 'to', 'label', 'condition'] as const;
const FLOW_KEYS = ['direction', 'cards', 'edges'] as const;
const GEOMETRY_KEYS = new Set(['x', 'y', 'w', 'h', 'pos', 'position', 'width', 'height', 'left', 'top', 'size']);

/** 未知のキーの文言：キーの名前だけ（見える形・40 字まで）。近い名前があれば、それを案内する。座標・大きさは、書けない */
function unknownKey(w: string, key: string, allowed: readonly string[]): string {
  const shown = Array.from(flat(reveal(key)))
    .slice(0, 40)
    .join('');
  const lower = key.toLowerCase();
  if (GEOMETRY_KEYS.has(lower))
    return `${w}.${shown} は使えません（座標・大きさは書けません。rikai が自動で配置します）`;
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

/** 余分なキー（書くときは断る）。`lenient`（読むとき）は、捨てる */
function checkKeys(o: Obj, allowed: readonly string[], w: string, errs: string[], lenient: boolean): void {
  if (lenient) return;
  for (const k of Object.keys(o)) if (!allowed.includes(k)) errs.push(unknownKey(w, k, allowed));
}

/** 文字の項目（`flat(reveal())`・コードポイントで数える）。なければ（null・空）undefined。必須で、なければ・型が違えば、`errs` に積む */
function textOf(o: Obj, key: string, max: number, w: string, errs: string[], required = false): string | undefined {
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
function enumOf<T extends string>(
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

/** ID の項目（`FLOW_ID`）。必須で、なければ・形が違えば、`errs` に積む */
function idOf(o: Obj, key: string, w: string, errs: string[], required: boolean): string | undefined {
  const v = own(o, key);
  if (v == null) {
    if (required) errs.push(`${w}.${key} が必要です`);
    return undefined;
  }
  if (typeof v !== 'string' || !FLOW_ID.test(v)) {
    errs.push(`${w}.${key} は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）`);
    return undefined;
  }
  return v;
}

/** 配列の項目。なければ（null）空。配列でない・上限を超えるものは、断る（巨大な配列を、回さない） */
function listOf(o: Obj, key: string, max: number, w: string, errs: string[]): unknown[] | null {
  const v = own(o, key);
  if (v == null) return [];
  if (!Array.isArray(v)) {
    errs.push(`${w}.${key} は配列で指定してください`);
    return null;
  }
  if (v.length > max) {
    errs.push(`${w}.${key} は ${max} 個まで`);
    return null;
  }
  return v;
}

/** `normFlow` の設定。`lenient`：読むとき（未知のキーを捨てる。保存したファイルを、寛容に読む） */
export interface NormFlowOptions {
  lenient?: boolean;
}

/**
 * フロー（AI が書く入力・保存する原本）の検査と整形。`w`：誤りの文言の頭（`revisions[0].flow`）。**すべての誤りを `errs` に集める**（呼ぶ側が、まとめて 400 にする）。
 * 誤りがあれば null（新しいオブジェクトを返す：入力を、そのまま保たない）。誤りの文言は、位置と規則だけ（題・文などの値を入れない。未知のキーの名前は、見える形で）。
 * 検査：`flow` はオブジェクト（JSON を文字にしたものは不可）・未知のキー（書くときは断る）・カード 1〜200・線 0〜400・`id` の形と一意・線の端点が、既存のカード・自己ループなし・
 * 文字は `flat(reveal())`（見えない・紛らわしい文字を見える形に。空白を 1 つに）・長さの上限（コードポイント）・列挙・保存する形の大きさ（`FLOW_JSON_MAX`）。
 * **`page`（子ページ）の存在は、ここでは見ない**（同じ `apply` で作るページがあり、呼ぶ側が、全部そろってから見る：`flowPageErrors`）
 */
export function normFlow(raw: unknown, w: string, errs: string[], opts: NormFlowOptions = {}): Flow | null {
  const lenient = opts.lenient === true;
  const before = errs.length;
  if (!isObj(raw)) {
    errs.push(
      typeof raw === 'string'
        ? `${w} は JSON のオブジェクトで指定してください（JSON を文字にしたものは不可）`
        : `${w} は JSON のオブジェクトで指定してください`,
    );
    return null;
  }
  checkKeys(raw, FLOW_KEYS, w, errs, lenient);
  const direction = enumOf(raw, 'direction', FLOW_DIRECTIONS, 'LR', w, errs);

  const rawCards = listOf(raw, 'cards', FLOW_CARDS_MAX, w, errs);
  if (rawCards && rawCards.length === 0 && own(raw, 'cards') != null) errs.push(`${w}.cards は 1 個以上`);
  else if (own(raw, 'cards') == null) errs.push(`${w}.cards が必要です`);
  const cards: FlowCard[] = [];
  const cardIds = new Set<string>();
  (rawCards ?? []).forEach((c, i) => {
    const cw = `${w}.cards[${i}]`;
    if (!isObj(c)) {
      errs.push(`${cw} はオブジェクトで指定してください`);
      return;
    }
    checkKeys(c, CARD_KEYS, cw, errs, lenient);
    const id = idOf(c, 'id', cw, errs, true);
    if (id !== undefined) {
      if (cardIds.has(id)) errs.push(`${cw}.id が重複しています`);
      cardIds.add(id);
    }
    const kind = enumOf(c, 'kind', FLOW_KINDS, 'step', cw, errs);
    const title = textOf(c, 'title', FLOW_TITLE_MAX, cw, errs, true);
    const summary = textOf(c, 'summary', FLOW_SUMMARY_MAX, cw, errs);
    const tag = textOf(c, 'tag', FLOW_TAG_MAX, cw, errs);
    const tone = enumOf(c, 'tone', FLOW_TONES, 'neutral', cw, errs);
    const rawPage = own(c, 'page');
    let page: string | undefined;
    if (rawPage != null) {
      if (typeof rawPage === 'string' && FLOW_PAGE_ID.test(rawPage)) page = rawPage;
      else errs.push(`${cw}.page は、ページの ID（英小文字・数字・ハイフンで 48 字まで）`);
    }
    cards.push({
      id: id ?? '',
      kind,
      title: title ?? '',
      ...(summary ? { summary } : {}),
      ...(tag ? { tag } : {}),
      ...(tone !== 'neutral' ? { tone } : {}),
      ...(page ? { page } : {}),
    });
  });

  const rawEdges = listOf(raw, 'edges', FLOW_EDGES_MAX, w, errs);
  const edges: FlowEdge[] = [];
  (rawEdges ?? []).forEach((e, i) => {
    const ew = `${w}.edges[${i}]`;
    if (!isObj(e)) {
      errs.push(`${ew} はオブジェクトで指定してください`);
      return;
    }
    checkKeys(e, EDGE_KEYS, ew, errs, lenient);
    const id = idOf(e, 'id', ew, errs, false);
    const from = idOf(e, 'from', ew, errs, true);
    const to = idOf(e, 'to', ew, errs, true);
    if (from !== undefined && !cardIds.has(from)) errs.push(`${ew}.from が、存在しないカードを指しています`);
    if (to !== undefined && !cardIds.has(to)) errs.push(`${ew}.to が、存在しないカードを指しています`);
    if (from !== undefined && from === to) errs.push(`${ew} は自己ループ（from と to が同じ）にできません`);
    const label = textOf(e, 'label', FLOW_LABEL_MAX, ew, errs);
    const condition = textOf(e, 'condition', FLOW_CONDITION_MAX, ew, errs);
    edges.push({
      ...(id ? { id } : {}),
      from: from ?? '',
      to: to ?? '',
      ...(label ? { label } : {}),
      ...(condition ? { condition } : {}),
    });
  });
  // 線の `id`（書いたもの）の重複。導いた ID は、同じ組の順で振るので、重ならない
  const edgeIds = new Set<string>();
  edges.forEach((e, i) => {
    if (e.id === undefined) return;
    if (edgeIds.has(e.id)) errs.push(`${w}.edges[${i}].id が重複しています`);
    edgeIds.add(e.id);
  });

  if (errs.length > before) return null;
  const flow: Flow = { direction, cards, edges };
  if (byteLength(serializeFlow(flow)) > FLOW_JSON_MAX) {
    errs.push(`${w} が大きすぎます（保存する形で ${FLOW_JSON_MAX / 1024}KB まで）`);
    return null;
  }
  return flow;
}

/** UTF-8 のバイト数（`TextEncoder` は、ブラウザ・Node のどちらにもある） */
const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/**
 * 子ページ（`cards[].page`）の検査：`hasPage` は、**そのあとに存在するページ**（既存・同じ `apply` で作るもの）。`self`：このフロー自身のページ（自分を指せない）。
 * `new` は、ページが `root` だけ：`hasPage` がすべて偽で、`page` を持つカードは、すべて誤りになる
 */
export function flowPageErrors(flow: Flow, w: string, hasPage: (id: string) => boolean, self: string): string[] {
  const errs: string[] = [];
  flow.cards.forEach((c, i) => {
    if (c.page === undefined) return;
    if (c.page === self) errs.push(`${w}.cards[${i}].page は、このフローのページ自身を指せません`);
    else if (!hasPage(c.page)) errs.push(`${w}.cards[${i}].page が存在しない: ${c.page}`);
  });
  return errs;
}

// ---- 保存の形 ----

/** 保存する文字：キーの順は、検査が作った順（cards：`id,kind,title,summary,tag,tone,page`・edges：`id,from,to,label,condition`）・2 字下げ・末尾の改行 */
export const serializeFlow = (flow: Flow): string => `${JSON.stringify(flow, null, 2)}\n`;

/** 保存したファイルを読む（寛容に：未知のキーは捨てる。壊れていれば null）。画面・サーバーが、保存した版から、検査済みの形を作る */
export function readFlow(text: string): Flow | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  return normFlow(raw, 'flow', [], { lenient: true });
}

// ---- 線の ID ----

/** 線の ID：`id` を書いていればそれ。なければ、端点から導く（`from>to`・同じ組の 2 本目以降は `from>to#2`…。`nth`＝同じ組の何本目か：1 始まり）。`>` は、カードの `id` に使えない文字なので、曖昧にならない */
export const edgeIdOf = (e: Pick<FlowEdge, 'id' | 'from' | 'to'>, nth: number): string =>
  e.id ?? (nth <= 1 ? `${e.from}>${e.to}` : `${e.from}>${e.to}#${nth}`);

/** 線ごとの ID（配列の順）。同じ組（`from`・`to`）の何本目かは、書いた `id` の線も数える（`id` を足しても、ほかの線の導いた ID は変わらない） */
export function edgeIdsOf(edges: ReadonlyArray<Pick<FlowEdge, 'id' | 'from' | 'to'>>): string[] {
  const seen = new Map<string, number>();
  return edges.map((e) => {
    const key = `${e.from}>${e.to}`;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    return edgeIdOf(e, nth);
  });
}

/** 線を指す `id` の形：書いた `id`（`FLOW_ID`）か、導いた ID */
export const isEdgeRefId = (id: string): boolean => FLOW_ID.test(id) || FLOW_DERIVED_ID.test(id);

/** その印（`FlowRef`）の `id` が、このフローにあるか（カード・線） */
export function flowHas(flow: Flow, ref: Pick<FlowRef, 'kind' | 'id'>): boolean {
  return ref.kind === 'card' ? flow.cards.some((c) => c.id === ref.id) : edgeIdsOf(flow.edges).includes(ref.id);
}

/**
 * その印の、手がかり（カードの題・線の端点と `label`）を、いまのフローから付け直した印。`id` が、このフローになければ、そのまま返す
 * （`apply` が、AI の `threads[].anchor.flow`〔`{ kind, id }` だけ〕に、手がかりを付ける：版が進んで `id` が変わっても、`locateFlow` が探し直せる）
 */
export function flowRefOf(flow: Flow, ref: FlowRef): FlowRef {
  if (ref.kind === 'card') {
    const c = flow.cards.find((x) => x.id === ref.id);
    return c ? { kind: 'card', id: ref.id, title: Array.from(c.title).slice(0, FLOW_REF_TITLE_MAX).join('') } : ref;
  }
  const at = edgeIdsOf(flow.edges).indexOf(ref.id);
  const e = flow.edges[at];
  return e ? { kind: 'edge', id: ref.id, from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}) } : ref;
}

// ---- 位置の探し直し（版をまたぐ） ----

/** `locateFlow` の結果：`found`（`id` が一致）・`moved`（`id` はないが、題・端点が、ちょうど 1 つ一致：自動で付け替えて見せてよい）・`review`（近いものはあるが、確かめる）・`orphan`（見つからない）。`index`：`cards`／`edges` の添字（`orphan` は −1）・`candidates`：近いものの添字（3 つまで。`review` のとき） */
export interface FlowLoc {
  state: 'found' | 'moved' | 'review' | 'orphan';
  index: number;
  candidates: number[];
}

const norm = (s: string): string => flat(s).toLowerCase();
const near = (a: string, b: string): number => similarity(a.toLowerCase(), b.toLowerCase());
const orphan: FlowLoc = { state: 'orphan', index: -1, candidates: [] };

/** 近い順（同じ近さは、添字の小さい順）に、3 つまで */
function nearest(scored: Array<{ i: number; score: number }>): number[] {
  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, CANDIDATES_MAX)
    .map((x) => x.i);
}

/** 導いた線の ID（`a>b`・`a>b#2`）の端点 */
function endsOfDerived(id: string): { from: string; to: string } | null {
  if (!FLOW_DERIVED_ID.test(id)) return null;
  const [from, rest] = id.split('>') as [string, string];
  return { from, to: (rest.split('#')[0] as string) ?? '' };
}

/**
 * コメントの付け先（カード・線）の位置を、いまの版の `flow` から探す（保存しない。表示のたびに計算：F70・`locateSlide` と同じ）。
 * **カード**：①`id` が一致 → `found` ②なければ、題が一致（1 つだけ）→ `moved` ③なければ、題の近さが `FLOW_NEAR` 以上のものがあれば `review`（候補は、近い順に 3 つまで）④なければ `orphan`。
 * **線**：①`id`（導いた ID を含む）が一致 → `found` ②なければ、端点（`from`・`to`）が一致する線が 1 本だけ → `moved`（同じ組が複数なら、`label` が一致する 1 本）
 * ③なければ、同じ組の線（複数）・端点を共有する線のうち `label` の近さが `FLOW_NEAR` 以上のものがあれば `review` ④なければ `orphan`
 */
export function locateFlow(ref: FlowRef, flow: Flow): FlowLoc {
  return ref.kind === 'card' ? locateCard(ref, flow.cards) : locateEdge(ref, flow.edges);
}

function locateCard(ref: FlowRef, cards: readonly FlowCard[]): FlowLoc {
  const at = cards.findIndex((c) => c.id === ref.id);
  if (at >= 0) return { state: 'found', index: at, candidates: [] };
  const title = typeof ref.title === 'string' ? norm(ref.title) : '';
  if (!title) return orphan;
  const same: number[] = [];
  const scored: Array<{ i: number; score: number }> = [];
  cards.forEach((c, i) => {
    if (norm(c.title) === title) same.push(i);
    const score = near(title, c.title);
    if (score >= FLOW_NEAR) scored.push({ i, score });
  });
  if (same.length === 1) return { state: 'moved', index: same[0] as number, candidates: [] };
  const candidates = nearest(scored);
  return candidates.length ? { state: 'review', index: candidates[0] as number, candidates } : orphan;
}

function locateEdge(ref: FlowRef, edges: readonly FlowEdge[]): FlowLoc {
  const ids = edgeIdsOf(edges);
  const at = ids.indexOf(ref.id);
  if (at >= 0) return { state: 'found', index: at, candidates: [] };
  const derived = endsOfDerived(ref.id);
  const from = ref.from ?? derived?.from;
  const to = ref.to ?? derived?.to;
  if (from === undefined || to === undefined) return orphan;
  const label = typeof ref.label === 'string' ? norm(ref.label) : '';
  const pair: number[] = [];
  edges.forEach((e, i) => {
    if (e.from === from && e.to === to) pair.push(i);
  });
  if (pair.length === 1) return { state: 'moved', index: pair[0] as number, candidates: [] };
  if (pair.length > 1) {
    const sameLabel = label ? pair.filter((i) => norm((edges[i] as FlowEdge).label ?? '') === label) : [];
    if (sameLabel.length === 1) return { state: 'moved', index: sameLabel[0] as number, candidates: [] };
    const candidates = pair.slice(0, CANDIDATES_MAX);
    return { state: 'review', index: candidates[0] as number, candidates };
  }
  if (!label) return orphan;
  const scored: Array<{ i: number; score: number }> = [];
  edges.forEach((e, i) => {
    if (e.from !== from && e.to !== to) return;
    const score = e.label ? near(label, e.label) : 0;
    if (score >= FLOW_NEAR) scored.push({ i, score });
  });
  const candidates = nearest(scored);
  return candidates.length ? { state: 'review', index: candidates[0] as number, candidates } : orphan;
}

// ---- 版の突き合わせ ----

export const FLOW_CARD_FIELDS = ['kind', 'title', 'summary', 'tag', 'tone', 'page'] as const;
export const FLOW_EDGE_FIELDS = ['from', 'to', 'label', 'condition'] as const;
export type FlowCardField = (typeof FLOW_CARD_FIELDS)[number];
export type FlowEdgeField = (typeof FLOW_EDGE_FIELDS)[number];

/** 1 行：`id`・`kind`（`same`＝変わらない・`changed`＝対応するが、変わった項目がある・`added`＝次にだけ・`removed`＝前にだけ）・`fields`＝変わった項目（`changed` のとき）。`prev`・`next`：それぞれの版での添字（なければ null） */
export interface FlowDiffRow<F extends string> {
  id: string;
  kind: 'same' | 'changed' | 'added' | 'removed';
  fields: F[];
  prev: number | null;
  next: number | null;
}

export interface FlowDiffCounts {
  same: number;
  changed: number;
  added: number;
  removed: number;
}

/**
 * `cards`・`edges`：次の版の順の行（`added`・`changed`・`same`）に、前の版にだけあるもの（`removed`）を、前の版で直前にあった行のあとに入れたもの（先頭にあったものは、先頭）。
 * `directionChanged`：向き（`direction`）が変わった
 */
export interface FlowDiff {
  cards: FlowDiffRow<FlowCardField>[];
  edges: FlowDiffRow<FlowEdgeField>[];
  counts: { cards: FlowDiffCounts; edges: FlowDiffCounts };
  directionChanged: boolean;
}

/** 前の版・次の版の、同じ `id` の項目を比べて、変わった項目を返す（`tone` は、省略が `neutral`） */
function changedFields<T extends object, F extends keyof T & string>(a: T, b: T, fields: readonly F[]): F[] {
  const out: F[] = [];
  for (const f of fields) {
    const x = a[f] ?? (f === ('tone' as string) ? 'neutral' : undefined);
    const y = b[f] ?? (f === ('tone' as string) ? 'neutral' : undefined);
    if (x !== y) out.push(f);
  }
  return out;
}

function diffRows<T extends object, F extends keyof T & string>(
  prev: readonly T[],
  prevIds: readonly string[],
  next: readonly T[],
  nextIds: readonly string[],
  fields: readonly F[],
): { rows: FlowDiffRow<F>[]; counts: FlowDiffCounts } {
  const prevAt = new Map<string, number>();
  prevIds.forEach((id, i) => {
    if (!prevAt.has(id)) prevAt.set(id, i);
  });
  const nextAt = new Map<string, number>();
  nextIds.forEach((id, i) => {
    if (!nextAt.has(id)) nextAt.set(id, i);
  });
  const counts: FlowDiffCounts = { same: 0, changed: 0, added: 0, removed: 0 };
  // 前にだけある項目を、前の版で直前にあった「共通」の行のあとへ
  const removedAfter = new Map<string, number[]>();
  const lead: number[] = [];
  let last: string | null = null;
  prevIds.forEach((id, i) => {
    if (prevAt.get(id) !== i) return;
    if (nextAt.has(id)) {
      last = id;
      return;
    }
    if (last === null) lead.push(i);
    else removedAfter.set(last, [...(removedAfter.get(last) ?? []), i]);
  });
  const rows: FlowDiffRow<F>[] = [];
  const pushRemoved = (i: number): void => {
    rows.push({ id: prevIds[i] as string, kind: 'removed', fields: [], prev: i, next: null });
    counts.removed++;
  };
  for (const i of lead) pushRemoved(i);
  nextIds.forEach((id, ni) => {
    if (nextAt.get(id) !== ni) return;
    const pi = prevAt.get(id);
    if (pi === undefined) {
      rows.push({ id, kind: 'added', fields: [], prev: null, next: ni });
      counts.added++;
    } else {
      const changed = changedFields(prev[pi] as T, next[ni] as T, fields);
      const kind = changed.length ? 'changed' : 'same';
      rows.push({ id, kind, fields: changed, prev: pi, next: ni });
      counts[kind]++;
    }
    for (const r of removedAfter.get(id) ?? []) pushRemoved(r);
  });
  return { rows, counts };
}

/**
 * 前の版と次の版を、`id` で突き合わせる（純粋）：カードは `id`・線は（導いた）`id`。**線の `id` を導いている場合、端点を変えると、「削除」＋「追加」に見える**
 * （同じ線として扱うには、`id` を書く）。「変更を重ねる」（FL3）と、`apply` の出力の要約が使う
 */
export function diffFlows(prev: Flow, next: Flow): FlowDiff {
  const c = diffRows(
    prev.cards,
    prev.cards.map((x) => x.id),
    next.cards,
    next.cards.map((x) => x.id),
    FLOW_CARD_FIELDS,
  );
  const e = diffRows(prev.edges, edgeIdsOf(prev.edges), next.edges, edgeIdsOf(next.edges), FLOW_EDGE_FIELDS);
  return {
    cards: c.rows,
    edges: e.rows,
    counts: { cards: c.counts, edges: e.counts },
    directionChanged: prev.direction !== next.direction,
  };
}

// ---- 理解の状態 ----

/** スレッドの、`flowStatus` が読む部分（`Thread` が、そのまま渡せる） */
export interface FlowThreadLike {
  resolved: boolean;
}

/** 理解の状態：`open`（未解決のコメントがある）＞ `done`（コメントがあり、すべて解決）＞ `none`（コメントなし）。スライドの「わからない」に当たるラベルは、フローにはない（`SlideStatus` の `confused` は、ない） */
export type FlowStatus = 'open' | 'done' | 'none';

/** そのカード・線のスレッド（呼ぶ側が、同じものだけを渡す）から、理解の状態を求める。**あなたの番**は、別の印で、ここでは扱わない */
export function flowStatus(threads: readonly FlowThreadLike[]): FlowStatus {
  if (threads.length === 0) return 'none';
  return threads.some((t) => !t.resolved) ? 'open' : 'done';
}

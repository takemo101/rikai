// 完全な HTML のページ（`PageKind` が `html`）の「橋」の契約：枠 → 画面のメッセージの検査と、見えない文字の対応表。DOM に触れない純粋な関数だけ
// （画面・サーバー・橋のスクリプトの試験が共有する）。`htmlapp-bridge.ts`（html-app の枠。F42・F45）と同じ流儀：
//   枠の中のコード（AI が書いた HTML・JS）は**非信頼**：枠から来た値は、形・長さ・数の範囲・整合を、ここで確かめてから使う。検査は手で書く（画面は、Zod をバンドルに入れない）。
//   返す値は**新しく作ったオブジェクト**（枠が渡した object を、そのまま使わない：`__proto__`・`constructor` で壊れない。キーは自分の持つものだけを読む）。
//   余分なキーがあるメッセージ・型違い・長すぎる・NaN・小数・範囲外・整合しないものは、**全体を捨てる**（null）。
//   枠から来た文字列（本文・見出し・ラベル・selector・引用）には `reveal` をかける（見えない文字で、利用者に見えない指示を、AI に渡させない。取り除かず `\uXXXX` にする）。
//
// 枠が送るのは `{ __rikai: 1, type, … }`：
//   枠 → 画面：`page-doc`（文字の索引）・`selection`（選択）・`hit`（強調・範囲・要素の外枠を押した）・`located`（`locate` への応答）・`probed`（`probe` への応答）・`moved`（内容なしの知らせ：`parseBare`）・
//             `over`（ポインターが枠の中の要素に入った・強調・範囲・要素の外枠に触れた/離れた：`parseOver`。`tid` は、省略できる）
//             ＋ スライドのあるページ（F73。`?deck=1` で作った枠）：`slides`（一覧）・`slide-state`（現在の位置）・`slide-thumb`（縮小図。`full-text` への応答には文字の実行 `runs`：`parseSlideRuns`）・`nav`（スワイプ：`parseNav`）・`key`（← →：`parseKey`）。この 5 つの検査は `deck-bridge.ts`
//             ＋ 既存の `resize`（上限だけ違う：`parseResize(data, PAGE_MAX_HEIGHT)`）・`pin`（`frame-size.ts`）・`pick`・`state`・`esc`・`snapshot`（`htmlapp-bridge.ts`）・`pick-cancel`
//   画面 → 枠：`hl`・`locate`・`zones`・`probe`・`snapshot-req`・`scroll`・`theme`・`pick-start`・`pick-cancel`・`goto`・`thumb-req`（`size`：`thumb`｜`full-text`）（下の `PageToFrame`。**画面 → 枠の和は、そこが正本**）
//
// **文字の座標（オフセット）は、2 種類**：
//   ・生（raw）：枠が送った `text` の UTF-16 の位置。枠とやり取りする位置（`selection` の `s`・`e`、`hl`・`locate` の `s`・`e`）は、すべて生。
//   ・見える形（shown）：`reveal` をかけたあとの文字（`PageDoc.text`）の位置。**親の計算（`findQuote`・`locateQuote`・`locateBlock`・引用・前後の文脈）は、すべて見える形**で行い、
//     `PageDoc.blocks`・`PageDoc.headings` の `s`・`e` も見える形。枠とやり取りするときだけ、`PageDoc.map`（`toShown`・`toRaw`）で変換する。
//   ふつうの文書（見えない文字がない）では、2 つは同じ（恒等）。
//
// 頻度の上限（受ける側が数える。1 秒あたり）は、ここの定数（`PAGE_DOC_RATE`・`PAGE_SELECTION_RATE`・`PAGE_HIT_RATE`）。`located`・`probed` は、**親が出した id の、その枠からの、1 回だけ**（受ける側が管理）。
// `rev`（文字の索引の版）が前より新しいかは、検査しない（呼ぶ側が見る）：`selection`・`located` は、親が持つ `PageDoc.rev` と違えば、捨てる。
import { ANCHOR_CONTEXT_MAX, ANCHOR_LABEL_MAX, ANCHOR_QUOTE_MAX, lastAtOrBefore } from './anchor';
import { exactKeys, flat, has, int, isObj, rectOf } from './frame-check';
import { COORD_MAX, isTagName, type PickInfo, parsePick, shownTag, TEXT_MAX } from './htmlapp-bridge';
import { type RevealEdit, reveal, revealEdits, SELECTOR_MAX } from './reveal';
import { SLIDE_OF_BLOCK_MAX, SLIDE_OF_BLOCK_MIN, type SlideThumbSize } from './slides';
import type { Rect } from './types';

/** 文字の索引（`text`）の長さの上限（文字数）。超えるものは、枠が切って `truncated: true` にする */
export const PAGE_TEXT_MAX = 512 * 1024;
/** ブロック・見出しの個数の上限 */
export const PAGE_BLOCKS_MAX = 4000;
export const PAGE_HEADINGS_MAX = 300;
/** 1 版の HTML の大きさの上限（UTF-8 のバイト数。`new`・`apply` の入口と、`/appframe` の配信が、同じ値を使う） */
export const PAGE_HTML_MAX = 2 * 1024 * 1024;
/** 自動の高さの上限（px。`parseResize` の第 2 引数。html-app の枠は、既定の 2400 のまま） */
export const PAGE_MAX_HEIGHT = 30000;

/** 引用の長さの上限・前後の文脈の上限（正本は `anchor.ts` の `ANCHOR_*_MAX`：`server/anchor.ts` の `normAnchor` と同じ値。橋は 32 を送る） */
export const PAGE_QUOTE_MAX = ANCHOR_QUOTE_MAX;
export const PAGE_CONTEXT_MAX = ANCHOR_CONTEXT_MAX;
/** ブロックのラベル（`Anchor.label` と同じ上限）・見出しの文字の上限 */
export const PAGE_LABEL_MAX = ANCHOR_LABEL_MAX;
export const PAGE_HEADING_TEXT_MAX = 200;
/** 1 つの位置につき、返す矩形の個数の上限・1 回の `locate` の目標の個数の上限 */
export const PAGE_RECTS_MAX = 8;
export const PAGE_LOCATE_MAX = 2000;
/** 受ける頻度の上限（1 秒あたり。橋は、それより少なく送る） */
export const PAGE_DOC_RATE = 4;
export const PAGE_SELECTION_RATE = 8;
export const PAGE_HIT_RATE = 8;
/** `over`（ポインターの知らせ）：橋は 130ms に 1 回まで（1 秒に 8 回弱）送り、窓の外へ出たときの知らせが、それに加わる。落とした知らせは、再送されない（止まったポインターの光りが、古いまま残る）ので、余裕を持たせる */
export const PAGE_OVER_RATE = 16;

/** `rev` の上限（橋は、1 ずつ増やす） */
export const REV_MAX = 2_147_483_647;
const BLOCK_ID = /^f[0-9]{1,6}$/;
/** 橋が計算する、ブロックの目印（`web/lib/dom.ts` の `hash` と同じ、小文字の 36 進数など） */
export const HASH = /^[0-9a-z]{1,16}$/;
const TID_MAX = 64;

/** `locate`・`probe` の要求の印（`snapshotId` と同じ流儀：応答を、要求に結びつける） */
export const locateId = (n: number): string => `l${n}`;
export const probeId = (n: number): string => `p${n}`;

// ---- 型 ----

/** 枠の中の文字の塊（見出し・段落・メディア・直接の文字を持つ箱など）。`s`・`e`：`PageDoc.text`（見える形）の [s, e)。メディア（`svg`・`img`）は、文字がなく `s === e`。`BlockInfo`（`shared/anchor.ts`）に、そのまま渡せる */
export interface PageBlock {
  /** `f<n>`（文書の順の通し番号。画面の `b<n>` と見分ける） */
  id: string;
  /** 橋が計算した目印。親は、再計算せず、比べるだけ */
  hash: string;
  /** 標準の要素名か `custom`（`shownTag`：枠が決めた長い名前は、出さない） */
  tag: string;
  /** 範囲の名前（画像の `alt`・`svg` の `<title>`・文字の先頭）。見える形・空白は 1 つに整える */
  label: string;
  s: number;
  e: number;
  /** `text.slice(s, e)`（見える形。枠は送らない：親が作る） */
  text: string;
  /** スライド表示（`?deck=1`）の枠のときだけ：このブロックのスライド（0 始まり。いちばん内側。スライドの外は −1）。`parsePageDoc(…, { deck: true })` が、すべてのブロックに求める。ハッシュ・`id` には入れない */
  slide?: number;
}

export interface PageHeading {
  level: 1 | 2 | 3;
  /** 見える形・空白は 1 つに整える */
  text: string;
  /** 見出しの始まり（`PageDoc.text` のオフセット） */
  s: number;
}

/** 生のオフセット ⇄ 見える形のオフセット（`revealWithMap`） */
export interface RevealMap {
  /** 生 → 見える形。置き換えた文字の途中（UTF-16 で割れた位置）は、その置き換えの始まりに丸める。範囲外は端に丸め、整数でない値は切り捨てる */
  toShown(i: number): number;
  /** 見える形 → 生。置き換えた文字の途中は、その置き換えの始まりに丸める。範囲外は端に丸め、整数でない値は切り捨てる */
  toRaw(i: number): number;
}

/** `parsePageDoc` の出力：枠の文字の索引（検査済み・見える形）。親が持つ「いまの文書」 */
export interface PageDoc {
  /** 文字の索引の版（橋が 1 ずつ増やす）。`selection`・`located` は、これと同じものだけを受ける */
  rev: number;
  /** 見える形にした文字（`reveal` 済み）。ブロック・見出しの位置は、これのオフセット */
  text: string;
  /** 枠が上限（`PAGE_TEXT_MAX`）で切ったか */
  truncated: boolean;
  blocks: PageBlock[];
  headings: PageHeading[];
  caps: { highlight: boolean };
  /** 枠が送った、そのままの文字（`selection` の引用の照合に使う）と、そのオフセットの対応 */
  raw: string;
  map: RevealMap;
}

/** `selection`（検査済み）：`rev`・`s`・`e` は、**生のオフセット**（`PageDoc.map` で見える形にする）。文字列は `reveal` 済み */
export interface PageSelection {
  rev: number;
  s: number;
  e: number;
  quote: string;
  prefix: string;
  suffix: string;
  /** 始まりのブロック（`PageDoc.blocks` にあり、`blockHash` が合うもの）。なければ空の文字列 2 つ */
  blockId: string;
  blockHash: string;
  /** 選択の矩形（枠の座標・整数） */
  rect: Rect;
}

export type HlState = 'live' | 'resolved' | 'active' | 'pending' | 'cand';
/** 画面 → 枠：強調する範囲（`s`・`e` は生のオフセット） */
export interface HlMark {
  tid: string;
  s: number;
  e: number;
  st: HlState;
}

/** 画面 → 枠：矩形を求めたい位置。`text`：文字の範囲（生のオフセット）／`blk`：ブロック（要素・範囲のコメント。`sel`：要素の selector） */
export type LocateTarget =
  | { tid: string; k: 'text'; s: number; e: number }
  | { tid: string; k: 'blk'; id: string; sel?: string; tag?: string };

/** 画面 → 枠：押せる矩形（枠の座標・整数）。`tid`：要素のコメント（外枠）・範囲のコメント（範囲の枠）のスレッド */
export interface PageZone {
  tid: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `located` の 1 件（検査済み）。`rects`：枠の座標・整数（8 個まで）。隠れている・見つからないときは、空 */
export interface Located {
  tid: string;
  rects: Rect[];
  ok: boolean;
}

/** 範囲の基準（`probed`・検査済み）：矩形の左上を含むブロック（画像・`svg`・`canvas` があれば、その最初のもの） */
export interface ProbeBase {
  id: string;
  hash: string;
  tag: string;
  label: string;
  /** 要素の selector（`Anchor.sel` になる。空もありうる） */
  sel: string;
  /** そのブロックの矩形（枠の座標・整数） */
  rect: Rect;
}

/** 画面 → 枠（画面が作る：信頼できる。枠の橋は、`e.source === parent` と、`id`・`rev` の形を確かめる） */
export type PageToFrame =
  | { __rikai: 1; type: 'hl'; rev: number; marks: HlMark[] }
  /** 押せる範囲（要素の外枠・範囲の枠）の矩形。枠は、ポインターの位置を、この矩形と照らし、`over`・`hit` に `tid` を載せる（親は、枠の中のマウスを見られない） */
  | { __rikai: 1; type: 'zones'; rev: number; items: PageZone[] }
  | { __rikai: 1; type: 'locate'; id: string; rev: number; targets: LocateTarget[] }
  | { __rikai: 1; type: 'probe'; id: string; x: number; y: number; w: number; h: number }
  | { __rikai: 1; type: 'snapshot-req'; id: string; rect?: Rect }
  /** 固定した枠（`pin`）の中の文書を、`dy`（枠の座標の px。正：下へ）スクロールする */
  | { __rikai: 1; type: 'scroll'; dy: number; smooth: boolean }
  | { __rikai: 1; type: 'theme'; mode: 'light' | 'dark'; by: 'auto' | 'user' }
  | { __rikai: 1; type: 'pick-start' }
  | { __rikai: 1; type: 'pick-cancel' }
  /** スライド表示の枠だけ：スライドの番号へ移る（`next`／`prev` の計算は親：`shared/slides.ts`）。`rev` が違う・範囲外は、枠が無視する */
  | { __rikai: 1; type: 'goto'; rev: number; slide: number }
  /** スライド表示の枠だけ：`slide` 番のスライドを、`size`（`thumb`＝480×270・`full-text`＝1920×1080＋文字の実行 `runs`）の PNG に撮らせる（`id`：`snapshotId` と同じ形。応答は `slide-thumb`） */
  | { __rikai: 1; type: 'thumb-req'; id: string; slide: number; size: SlideThumbSize };

// ---- 検査の道具 ----

/** 枠の文字列（長さは、見える形にする前の長さで測る）。上限を超える・文字列でないものは null */
export const strMax = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);

/** 長さ（配列の `length`）が上限の内側の配列か（要素を読む前に確かめる：巨大な疎の配列で、回らない） */
export const arrayOf = (v: unknown, max: number): unknown[] | null => (Array.isArray(v) && v.length <= max ? v : null);

// ---- 見えない文字の対応表 ----

const clampOffset = (v: number, max: number): number => (v > 0 ? (v > max ? max : Math.trunc(v)) : 0);

/**
 * `reveal`（`reveal.ts`。見えない・紛らわしい文字を `\uXXXX` にする）をかけた文字と、**元のオフセット ⇄ 置き換え後のオフセット**の対応表。
 * 規則は `reveal` と同じ（`revealEdits` が、置き換える所の一覧を作る：`shown === reveal(raw)`）。ふつうの文書（置き換えがない）では、`shown === raw`・恒等。
 * 対応は、単調（位置が増えれば、対応する位置は減らない）。**置き換えの境目**（置き換えの前・後ろ）では、往復する：`toRaw(toShown(i)) === i`・`toShown(toRaw(j)) === j`。
 * 置き換えた文字の**途中**（サロゲートペアの間・見える形の `\u200B` の途中）は、その置き換えの始まりに丸める（往復しない）。
 */
export function revealWithMap(raw: string): { shown: string } & RevealMap {
  const edits: RevealEdit[] = revealEdits(raw);
  if (!edits.length) {
    const rawLength = raw.length;
    const same = (i: number): number => clampOffset(i, rawLength);
    return { shown: raw, toShown: same, toRaw: same };
  }
  const rawStart: number[] = [];
  const rawEnd: number[] = [];
  const shownStart: number[] = [];
  const shownEnd: number[] = [];
  const rawStartAt = (i: number): number => rawStart[i] as number;
  const shownStartAt = (i: number): number => shownStart[i] as number;
  let shown = '';
  let from = 0;
  let delta = 0;
  for (const e of edits) {
    shown += raw.slice(from, e.start) + e.shown;
    rawStart.push(e.start);
    rawEnd.push(e.end);
    shownStart.push(e.start + delta);
    shownEnd.push(e.start + delta + e.shown.length);
    delta += e.shown.length - (e.end - e.start);
    from = e.end;
  }
  shown += raw.slice(from);
  const rawLength = raw.length;
  const shownLength = shown.length;
  return {
    shown,
    toShown(i) {
      const x = clampOffset(i, rawLength);
      const k = lastAtOrBefore(rawStart.length, rawStartAt, x);
      if (k < 0) return x;
      return x >= (rawEnd[k] as number)
        ? (shownEnd[k] as number) + (x - (rawEnd[k] as number))
        : (shownStart[k] as number);
    },
    toRaw(j) {
      const x = clampOffset(j, shownLength);
      const k = lastAtOrBefore(shownStart.length, shownStartAt, x);
      if (k < 0) return x;
      return x >= (shownEnd[k] as number)
        ? (rawEnd[k] as number) + (x - (shownEnd[k] as number))
        : (rawStart[k] as number);
    },
  };
}

// ---- page-doc ----

const DOC_KEYS = ['__rikai', 'type', 'rev', 'text', 'truncated', 'blocks', 'headings', 'caps'] as const;
const BLOCK_KEYS = ['id', 'hash', 'tag', 'label', 's', 'e'] as const;
const DECK_BLOCK_KEYS = [...BLOCK_KEYS, 'slide'] as const;
const HEADING_KEYS = ['level', 'text', 's'] as const;

/**
 * `{ __rikai: 1, type: 'page-doc', rev, text, truncated, blocks, headings, caps }` の検査（枠の文字の索引）。
 * `rev`：整数・0 以上。`text`：`PAGE_TEXT_MAX` 文字まで。`blocks`（`PAGE_BLOCKS_MAX` まで）：`{ id, hash, tag, label, s, e }`・`id` は `f<n>` で重ならない・`0 ≤ s ≤ e ≤ text.length`・`s` は小さい順。
 * `headings`（`PAGE_HEADINGS_MAX` まで）：`{ level (1〜3), text, s }`・`0 ≤ s ≤ text.length`・`s` は小さい順。`caps`：`{ highlight: 真偽 }`。
 * 余分なキー・型違い・上限超え・整合しないものは、全体を捨てる（null）。出力は、見える形（`reveal` 済み）の文字と、そのオフセット（`PageDoc` を見る）。
 * `opts.deck`（親が `?deck=1` で枠を作った）：**すべてのブロックが `slide`**（整数 −1〜199）を持つ・出力のブロックも `slide` を持つ。偽（既定）：**`slide` キーのあるブロックは、全体を捨てる**
 * （非 deck の枠が、deck の形を送れない。いままでの厳しさ）。出力に、`slide` のキーは現れない
 */
export function parsePageDoc(data: unknown, opts?: { deck?: boolean }): PageDoc | null {
  const deck = opts?.deck === true;
  const blockKeys = deck ? DECK_BLOCK_KEYS : BLOCK_KEYS;
  if (!isObj(data) || !exactKeys(data, DOC_KEYS) || data.__rikai !== 1 || data.type !== 'page-doc') return null;
  const rev = int(data.rev, 0, REV_MAX);
  const raw = strMax(data.text, PAGE_TEXT_MAX);
  if (rev === null || raw === null || typeof data.truncated !== 'boolean') return null;
  const caps = data.caps;
  if (!isObj(caps) || !exactKeys(caps, ['highlight']) || typeof caps.highlight !== 'boolean') return null;
  const blockList = arrayOf(data.blocks, PAGE_BLOCKS_MAX);
  const headingList = arrayOf(data.headings, PAGE_HEADINGS_MAX);
  if (!blockList || !headingList) return null;

  const { shown, toShown, toRaw } = revealWithMap(raw);
  const blocks: PageBlock[] = [];
  const ids = new Set<string>();
  let last = 0;
  for (let i = 0; i < blockList.length; i++) {
    const b = blockList[i];
    if (!isObj(b) || !exactKeys(b, blockKeys)) return null;
    const { id, hash, tag } = b;
    const slide = deck ? int(b.slide, SLIDE_OF_BLOCK_MIN, SLIDE_OF_BLOCK_MAX) : null;
    if (deck && slide === null) return null;
    const label = strMax(b.label, PAGE_LABEL_MAX);
    const s = int(b.s, 0, raw.length);
    const e = int(b.e, 0, raw.length);
    if (typeof id !== 'string' || !BLOCK_ID.test(id) || ids.has(id)) return null;
    if (typeof hash !== 'string' || !HASH.test(hash)) return null;
    if (typeof tag !== 'string' || !isTagName(tag)) return null;
    if (label === null || s === null || e === null || s > e || s < last) return null;
    ids.add(id);
    last = s;
    const ss = toShown(s);
    const se = toShown(e);
    const block: PageBlock = {
      id,
      hash,
      tag: shownTag(tag),
      label: flat(reveal(label)),
      s: ss,
      e: se,
      text: shown.slice(ss, se),
    };
    if (slide !== null) block.slide = slide;
    blocks.push(block);
  }
  const headings: PageHeading[] = [];
  last = 0;
  for (let i = 0; i < headingList.length; i++) {
    const h = headingList[i];
    if (!isObj(h) || !exactKeys(h, HEADING_KEYS)) return null;
    const level = int(h.level, 1, 3) as 1 | 2 | 3 | null;
    const label = strMax(h.text, PAGE_HEADING_TEXT_MAX);
    const s = int(h.s, 0, raw.length);
    if (level === null || label === null || s === null || s < last) return null;
    last = s;
    headings.push({ level, text: flat(reveal(label)), s: toShown(s) });
  }
  return {
    rev,
    text: shown,
    truncated: data.truncated,
    blocks,
    headings,
    caps: { highlight: caps.highlight },
    raw,
    map: { toShown, toRaw },
  };
}

// ---- selection ----

const SEL_KEYS = [
  '__rikai',
  'type',
  'rev',
  's',
  'e',
  'quote',
  'prefix',
  'suffix',
  'blockId',
  'blockHash',
  'rect',
] as const;

/**
 * `{ __rikai: 1, type: 'selection', … }` の検査（枠の中の、文の選択）。`{ none: true }`（選択がなくなった）は、他のキーなし。
 * 選択は、`model`（親が持つ、いまの文字の索引）に対して確かめる：`rev` が同じ・`0 ≤ s < e ≤ raw.length`・`quote` は 1〜`PAGE_QUOTE_MAX` 文字で、前後に空白がなく、**生の文字の [s, e) と一致する**
 * ・`prefix`・`suffix`（`PAGE_CONTEXT_MAX` まで）は、生の文字の、`s` の直前・`e` の直後と一致する・`blockId` は、`model.blocks` にあり、`blockHash` が合う（なければ、2 つとも空）・`rect` は整数。
 * 出力の `quote`・`prefix`・`suffix` は、`reveal` 済み（`prefix`・`suffix` は、見える形が `PAGE_CONTEXT_MAX` を超えたら、`quote` から遠い側を切る。`quote` が超えるものは、捨てる：`normAnchor` が、途中で切らないように）。
 */
export function parsePageSel(data: unknown, model: PageDoc): PageSelection | { none: true } | null {
  if (!isObj(data) || data.__rikai !== 1 || data.type !== 'selection') return null;
  if (exactKeys(data, ['__rikai', 'type', 'none'])) return data.none === true ? { none: true } : null;
  if (!exactKeys(data, SEL_KEYS)) return null;
  const { raw } = model;
  const rev = int(data.rev, 0, REV_MAX);
  const s = int(data.s, 0, raw.length);
  const e = int(data.e, 0, raw.length);
  if (rev === null || rev !== model.rev || s === null || e === null || s >= e) return null;
  const quote = strMax(data.quote, PAGE_QUOTE_MAX);
  const prefix = strMax(data.prefix, PAGE_CONTEXT_MAX);
  const suffix = strMax(data.suffix, PAGE_CONTEXT_MAX);
  if (quote === null || prefix === null || suffix === null) return null;
  if (!quote || /^\s|\s$/.test(quote) || quote !== raw.slice(s, e)) return null;
  if (s - prefix.length < 0 || raw.slice(s - prefix.length, s) !== prefix) return null;
  if (e + suffix.length > raw.length || raw.slice(e, e + suffix.length) !== suffix) return null;
  const { blockId, blockHash } = data;
  if (typeof blockId !== 'string' || typeof blockHash !== 'string') return null;
  if (blockId || blockHash) {
    const block = model.blocks.find((b) => b.id === blockId);
    if (!block || block.hash !== blockHash) return null;
  }
  const rect = rectOf(data.rect, COORD_MAX);
  if (!rect) return null;
  const shownQuote = reveal(quote);
  if (shownQuote.length > PAGE_QUOTE_MAX) return null;
  return {
    rev,
    s,
    e,
    quote: shownQuote,
    prefix: reveal(prefix).slice(-PAGE_CONTEXT_MAX),
    suffix: reveal(suffix).slice(0, PAGE_CONTEXT_MAX),
    blockId,
    blockHash,
    rect,
  };
}

// ---- hit ----

/**
 * `{ __rikai: 1, type: 'hit', tid }` の検査（枠の中で、強調を押した）。`tid` は、親が `hl` で教えたもの（`known`）に限る。それ以外・余分なキー・型違いは、null。返すのは `tid`
 */
export function parseHit(data: unknown, known: ReadonlySet<string>): string | null {
  if (!isObj(data) || !exactKeys(data, ['__rikai', 'type', 'tid']) || data.__rikai !== 1 || data.type !== 'hit')
    return null;
  const tid = strMax(data.tid, TID_MAX);
  return tid !== null && known.has(tid) ? tid : null;
}

// ---- over ----

/**
 * `{ __rikai: 1, type: 'over' }`（ポインターが、強調・範囲・要素の外枠の外にいる：親は、光らせていたカードを戻す）か、`{ __rikai: 1, type: 'over', tid }`（`tid` のものの上にいる：カードを光らせる）の検査。
 * `tid` は、親が教えたもの（`known`：`hl` の `tid` と `zones` の `tid`）に限る。余分なキー・型違い・知らない `tid` は、null。返すのは `{ tid }`（`tid` なしは null）
 */
export function parseOver(data: unknown, known: ReadonlySet<string>): { tid: string | null } | null {
  if (!isObj(data) || data.__rikai !== 1 || data.type !== 'over') return null;
  if (exactKeys(data, ['__rikai', 'type'])) return { tid: null };
  if (!exactKeys(data, ['__rikai', 'type', 'tid'])) return null;
  const tid = strMax(data.tid, TID_MAX);
  return tid !== null && known.has(tid) ? { tid } : null;
}

// ---- located ----

/**
 * `{ __rikai: 1, type: 'located', id, rev, items }` の検査（`locate` への応答）。`id` は、親が出した要求の印（`expectId`）と同じ・`items`（`PAGE_LOCATE_MAX` 個まで）の `tid` は、
 * 要求した `known` のうちのもので、重ならない・`rects` は `PAGE_RECTS_MAX` 個まで（枠の座標・整数）・`ok` は真偽。`rev`：その応答が、どの文字の索引に対するものか（親が、いまの `PageDoc.rev` と比べる）。
 * 「1 回だけ」（応答を受けたら、`expectId` を外す）は、呼ぶ側が管理する。
 */
export function parseLocated(
  data: unknown,
  expectId: string,
  known: ReadonlySet<string>,
): { id: string; rev: number; items: Located[] } | null {
  if (!isObj(data) || !exactKeys(data, ['__rikai', 'type', 'id', 'rev', 'items'])) return null;
  if (data.__rikai !== 1 || data.type !== 'located' || data.id !== expectId) return null;
  const rev = int(data.rev, 0, REV_MAX);
  const list = arrayOf(data.items, Math.min(PAGE_LOCATE_MAX, known.size));
  if (rev === null || !list) return null;
  const seen = new Set<string>();
  const items: Located[] = [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!isObj(it) || !exactKeys(it, ['tid', 'rects', 'ok'])) return null;
    const tid = strMax(it.tid, TID_MAX);
    const rectList = arrayOf(it.rects, PAGE_RECTS_MAX);
    if (tid === null || !known.has(tid) || seen.has(tid) || !rectList || typeof it.ok !== 'boolean') return null;
    seen.add(tid);
    const rects: Rect[] = [];
    for (let j = 0; j < rectList.length; j++) {
      const r = rectOf(rectList[j], COORD_MAX);
      if (!r) return null;
      rects.push(r);
    }
    items.push({ tid, rects, ok: it.ok });
  }
  return { id: expectId, rev, items };
}

// ---- probed ----

const BASE_KEYS = ['id', 'hash', 'tag', 'label', 'sel', 'rect'] as const;

/**
 * `{ __rikai: 1, type: 'probed', id, base }` の検査（`probe` への応答）。`id` は、親が出した要求の印（`expectId`）と同じ。`base` は、基準がないとき null。
 * あるとき：`id` は `model.blocks` にあり、`hash` が合う・`tag` は標準の要素名か `custom`・`label`（`PAGE_LABEL_MAX`）・`sel`（`SELECTOR_MAX`。空も可）は、`reveal` 済み・`rect` は整数。
 */
export function parseProbed(
  data: unknown,
  expectId: string,
  model: PageDoc,
): { id: string; base: ProbeBase | null } | null {
  if (!isObj(data) || !exactKeys(data, ['__rikai', 'type', 'id', 'base'])) return null;
  if (data.__rikai !== 1 || data.type !== 'probed' || data.id !== expectId) return null;
  const b = data.base;
  if (b === null) return { id: expectId, base: null };
  if (!isObj(b) || !exactKeys(b, BASE_KEYS)) return null;
  const { id, hash, tag } = b;
  const label = strMax(b.label, PAGE_LABEL_MAX);
  const sel = strMax(b.sel, SELECTOR_MAX);
  const rect = rectOf(b.rect, COORD_MAX);
  if (typeof id !== 'string' || typeof hash !== 'string' || typeof tag !== 'string' || !isTagName(tag)) return null;
  if (label === null || sel === null || !rect) return null;
  const block = model.blocks.find((x) => x.id === id);
  if (!block || block.hash !== hash) return null;
  return {
    id: expectId,
    base: { id, hash, tag: shownTag(tag), label: flat(reveal(label)), sel: flat(reveal(sel)), rect },
  };
}

// ---- pick（要素選択）に足す block ----

/** 選んだ要素に最も近いブロック（`pick` の `block`・検査済み）。`PageDoc.blocks` にあるもの */
export interface PickBlock {
  id: string;
  hash: string;
  tag: string;
  /** ブロックの文字の先頭（`TEXT_MAX` まで）。見える形・空白は 1 つに整える */
  text: string;
}

const PICK_BLOCK_KEYS = ['id', 'hash', 'tag', 'text'] as const;

/**
 * 完全な HTML のページの `pick`：`htmlapp-bridge.ts` の `pick`（`{ selector, tag, text, rect, styles, frame }`）に、橋が**省略できる `block`**（`{ id, hash, tag, text }`）を足した形。
 * `block` 以外は `parsePick` と同じ検査（厳密さは、そのまま：余分なキー・型違いは全体を捨てる）。`block` があるときは、`PageDoc.blocks` に `id` があり `hash` が合うものだけ
 * （ないものを黙って捨てない：形が違うものは、全体を捨てる）。`block` が付かない `pick` は `block: null`。html-app の枠の `pick`（`parsePick`）は `block` を受けない（変えない）。
 */
export function parsePagePick(data: unknown, model: PageDoc): { pick: PickInfo; block: PickBlock | null } | null {
  if (!isObj(data) || data.__rikai !== 1 || data.type !== 'pick') return null;
  if (!has.call(data, 'block')) {
    const pick = parsePick(data);
    return pick ? { pick, block: null } : null;
  }
  const { block: raw, ...rest } = data;
  if (!isObj(raw) || !exactKeys(raw, PICK_BLOCK_KEYS)) return null;
  const { id, hash, tag } = raw;
  const text = strMax(raw.text, TEXT_MAX);
  if (typeof id !== 'string' || typeof hash !== 'string' || typeof tag !== 'string' || !isTagName(tag) || text === null)
    return null;
  const known = model.blocks.find((x) => x.id === id);
  if (!known || known.hash !== hash) return null;
  const pick = parsePick(rest);
  return pick ? { pick, block: { id, hash, tag: shownTag(tag), text: flat(reveal(text)) } } : null;
}

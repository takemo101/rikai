// コメントの位置を、版が変わった本文から探し直す。DOM に触れない純粋な関数だけ（サーバー・画面・テストが共有する）。
// 選んだ文は、W3C の TextQuoteSelector と同じ考え方（human-review の anchor-text）：quote を探し、前後の文脈で同じ文を区別する。
// 位置の計算の小さな道具（`lineStartsOf`・`lineAt`・`lastAtOrBefore`）と、版をまたぐ題の近さ（`titleNear`）も、ここに 1 つだけ持つ（`where*.ts`・`html-index.ts`・`flow.ts`・`slides.ts`・`htmlpage-bridge.ts` が使う）。
import { flat } from './frame-check';
import type { Anchor } from './types';

/** アンカーの `quote`・`prefix`/`suffix`・`label` の文字数の上限。サーバーの整形（`server/anchor.ts`）・橋の検査（`htmlpage-bridge.ts` の `PAGE_*_MAX`）・画面の選択（`quoteAnchorOf`）が、この値を読む */
export const ANCHOR_QUOTE_MAX = 2000;
export const ANCHOR_CONTEXT_MAX = 64;
export const ANCHOR_LABEL_MAX = 120;
/** 画面が作る引用の前後の文脈の長さ（`ANCHOR_CONTEXT_MAX` の半分。橋のスクリプトの `CONTEXT` も同じ 32 だが、橋の文字列は凍結：別に持つ） */
export const CONTEXT = 32;

/** 選んだ文のアンカー（前後の文脈つき） */
export interface QuoteAnchor {
  quote?: string | null;
  prefix?: string | null;
  suffix?: string | null;
}

/** ブロックへのアンカー */
export interface BlockAnchor {
  blockId?: string | null;
  blockHash?: string | null;
  blockTag?: string | null;
  blockText?: string | null;
}

/** 本文のブロック（本文の順に渡す） */
export interface BlockInfo {
  id: string;
  hash: string;
  tag: string;
  text: string;
}

export interface QuoteHit {
  start: number;
  end: number;
}

/** 'similar'：同じ種類で内容が近い／'position'：同じ種類の、同じ位置。どちらも推定 */
export type Approx = 'similar' | 'position';

export interface BlockHit {
  index: number;
  approx: Approx | null;
}

/** 昇順の列（`len` 個。`keyAt(i)`）のうち、`keyAt(k) <= x` を満たす最後の `k`（なければ −1）。二分探索 */
export function lastAtOrBefore(len: number, keyAt: (i: number) => number, x: number): number {
  let lo = 0;
  let hi = len - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keyAt(mid) <= x) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** 行の始まりの位置の一覧（`\n` の次）。先頭の `0` を含む */
export function lineStartsOf(text: string): number[] {
  const out = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) out.push(i + 1);
  return out;
}

/** `offset` を含む行の番号（1 始まり）。`lineStarts` は `lineStartsOf` の結果 */
export const lineAt = (lineStarts: readonly number[], offset: number): number =>
  Math.max(
    0,
    lastAtOrBefore(lineStarts.length, (i) => lineStarts[i] as number, offset),
  ) + 1;

export function occurrences(text: string, quote: string): number[] {
  const found: number[] = [];
  let at = text.indexOf(quote);
  while (at !== -1) {
    found.push(at);
    at = text.indexOf(quote, at + 1);
  }
  return found;
}

export const commonSuffix = (a: string, b: string): number => {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
};
export const commonPrefix = (a: string, b: string): number => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

/** 前後の文脈が、これ未満しか合わない（前後の文脈の長さの合計に対する、合った文字数の割合）と、短い引用は、「同じ所」と見なさない */
export const CTX_MIN = 0.3;
/** 引用がこの長さ（空白を除く）以上なら、同じ文が別の所に、偶然あることは、まずない：文脈が合わなくても、1 か所に決まるなら、そこ */
export const SPECIFIC_QUOTE = 24;

/**
 * （`where.ts` の `candidates`・`bestByContext` は、別の規則：空白を無視せず、同点は、文脈がなくても拒む。ここは、空白を無視し、文脈がまったくなければ先頭の出現を許す。統合しない）
 * 同じ引用が複数ある（または、1 つだけ見つかった）とき、付けた箇所を決める。決められなければ null（**別の箇所を、付けた箇所として返さない**：誤った付け替えより、孤児のほうがまし）。
 *  - 前後の文脈の合う文字数が、いちばん多いもの。**同点が複数あるときは、（文脈がまったくなければ、最初の出現）`prefer`（描いたブロックの番号・内容のハッシュが、付けたときと同じ）を満たすものが 1 つだけなら、それ。なければ null**（先頭を選ばない）
 *  - いちばん合うものでも、文脈が合わない（`CTX_MIN` 未満）とき、短い引用（`SPECIFIC_QUOTE` 未満）は、null：同じ語句が別の所に残っているだけかもしれない
 */
function bestHit(
  text: string,
  hits: number[],
  quote: string,
  prefix: string,
  suffix: string,
  prefer?: (start: number) => boolean,
): number | null {
  // 文脈は、空白（改行・インデント）を無視して比べる（整形し直されても、同じ文脈）
  const bare = (v: string): string => v.replace(/\s+/g, '');
  const p = bare(prefix);
  const sf = bare(suffix);
  let best = -1;
  let top: number[] = [];
  for (const at of hits) {
    const sc =
      commonSuffix(p, bare(text.slice(Math.max(0, at - prefix.length * 4 - 8), at))) +
      commonPrefix(sf, bare(text.slice(at + quote.length, at + quote.length + suffix.length * 4 + 8)));
    if (sc > best) {
      best = sc;
      top = [at];
    } else if (sc === best) top.push(at);
  }
  let pick: number | undefined = top.length === 1 ? top[0] : undefined;
  if (top.length > 1 && prefer) {
    const preferred = top.filter(prefer);
    if (preferred.length === 1) pick = preferred[0];
  }
  const total = p.length + sf.length;
  // 前後の文脈が、まったくない（AI が起こしたスレッドの `anchor: {quote}` など）：区別する手がかりが、そもそもない。昔どおり、最初の出現（文脈のある、利用者のコメントでは、先頭を選ばない）
  if (pick === undefined && total === 0) pick = top[0];
  if (pick === undefined) return null;
  if (total > 0 && best / total < CTX_MIN && quote.replace(/\s+/g, '').length < SPECIFIC_QUOTE) return null;
  return pick;
}

// 空白の連続を 1 つにまとめ、まとめたあとの各文字が、元の何文字目かを覚える
export function collapseWithMap(text: string): { text: string; map: number[] } {
  let out = '';
  let pending = -1;
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i] as string)) {
      if (pending === -1) pending = i;
      continue;
    }
    if (pending !== -1 && out) {
      out += ' ';
      map.push(pending);
    }
    pending = -1;
    out += text[i];
    map.push(i);
  }
  return { text: out, map };
}

/**
 * text の中で a.quote の位置 { start, end } を返す。なければ null。整形し直しで空白だけが変わった場合は、空白をまとめて探す。
 * 同じ引用が複数ある・文脈が合わないときに、付けた箇所を決められなければ、null（`bestHit`）。`prefer`：同点のとき、本文の位置（始まり）が、付けたときと同じブロックか（呼ぶ側が、`blockId`・`blockHash` で決める）
 */
export function findQuote(
  text: string,
  a: QuoteAnchor | null | undefined,
  prefer?: (start: number) => boolean,
): QuoteHit | null {
  const quote = a?.quote;
  if (!a || !quote) return null;
  const hits = occurrences(text, quote);
  if (hits.length) {
    const at = bestHit(text, hits, quote, a.prefix || '', a.suffix || '', prefer);
    return at === null ? null : { start: at, end: at + quote.length };
  }
  const { text: collapsed, map } = collapseWithMap(text);
  const fq = flat(quote);
  if (!fq || !map.length) return null;
  const fh = occurrences(collapsed, fq);
  if (!fh.length) return null;
  const at = bestHit(
    collapsed,
    fh,
    fq,
    (a.prefix || '').replace(/\s+/g, ' '),
    (a.suffix || '').replace(/\s+/g, ' '),
    prefer && ((start) => prefer(map[start] as number)),
  );
  return at === null ? null : { start: map[at] as number, end: (map[at + fq.length - 1] as number) + 1 };
}

const norm = (s: unknown): string =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();

/** 文字の 2 つ組の重なり（Dice 係数）。0〜1。直された表・段落が、元と近いかを見る */
export function similarity(a: unknown, b: unknown): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) {
    const g = x.slice(i, i + 2);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const g = y.slice(i, i + 2);
    const n = grams.get(g);
    if (n) {
      hit++;
      grams.set(g, n - 1);
    }
  }
  return (2 * hit) / (x.length - 1 + y.length - 1);
}

/** 題の比べ方（`locateFlow`・`locateSlide`）：空白を整え、大文字・小文字を区別しない */
export const normTitle = (s: string): string => flat(s).toLowerCase();

/** 題の近さ：2 文字の連なりの Dice 係数（0〜1）。`similarity` に「大文字・小文字を区別しない」を足しただけ：どちらかが空なら 0・同じなら 1・1 文字だけのものは、同じときだけ 1 */
export const titleNear = (a: string, b: string): number => similarity(a.toLowerCase(), b.toLowerCase());

/** `locateFlow`・`locateSlide` が `review`（確かめる）にする、題・`label` の近さ（0〜1）の下限 */
export const LOCATE_NEAR = 0.6;
/** `review`・`orphan` のときの候補の数の上限 */
export const CANDIDATES_MAX = 3;

/** 近い順（同じ近さは、添字の小さい順）に、`CANDIDATES_MAX` 個まで */
export function nearest(scored: Array<{ i: number; score: number }>): number[] {
  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, CANDIDATES_MAX)
    .map((x) => x.i);
}

/**
 * 版をまたぐ「題で探し直す」手順（`locateFlow` のカード・`locateBoard`・`locateSlide`）：`refTitle`（付けたときの題。文字列でなければ・空なら、両方空）と、いまの版の題の並びから、
 * `same`（題が一致する添字。ちょうど 1 つなら、自動で付け替えてよい）・`near`（題の近さが `LOCATE_NEAR` 以上の添字。近い順・同点は添字順・`CANDIDATES_MAX` まで）を返す
 */
export function titleMatches(refTitle: unknown, titles: readonly string[]): { same: number[]; near: number[] } {
  const title = typeof refTitle === 'string' ? normTitle(refTitle) : '';
  const same: number[] = [];
  const scored: Array<{ i: number; score: number }> = [];
  if (!title) return { same, near: [] };
  titles.forEach((t, i) => {
    if (normTitle(t) === title) same.push(i);
    const score = titleNear(title, t);
    if (score >= LOCATE_NEAR) scored.push({ i, score });
  });
  return { same, near: nearest(scored) };
}

/** 「同じブロック・同じ要素」と見なす、文字の近さ（`similarity`）の下限。ブロックの探し直し（`locateBlock`）・ブロックの対応づけ（`diff.ts`）・位置の計算（`where.ts`・`where-html.ts`）が、同じ値を使う */
export const SIMILAR = 0.5;
/** 見出しの題の長さの上限（文字数。`where.ts`・`html-index.ts` が、同じ値で切る。`marked` を引かない場所に置くため、ここ） */
export const HEADING_MAX = 100;
export const EXCERPT = 200;

/**
 * ブロックへのコメントの探し直し。blocks は本文の順。
 * 1) 同じ内容のブロック（確実）→ 2) 同じ種類で、内容が近いブロック（推定）→ 3) 同じ種類の、同じ位置のブロック（推定）。なければ null
 */
export function locateBlock(blocks: BlockInfo[], a: BlockAnchor | null | undefined): BlockHit | null {
  if (!a || !blocks.length) return null;
  const indexed = blocks.map((b, index) => ({ b, index }));
  const same = indexed.filter((x) => a.blockHash && x.b.hash === a.blockHash);
  if (same.length)
    return {
      index: (same.find((x) => x.b.id === a.blockId) || (same[0] as (typeof same)[number])).index,
      approx: null,
    };
  const kind = indexed.filter((x) => !a.blockTag || x.b.tag === a.blockTag);
  const want = norm(a.blockText).slice(0, EXCERPT);
  if (want) {
    let best: (typeof kind)[number] | null = null;
    let bs = 0;
    for (const x of kind) {
      const s = similarity(want, norm(x.b.text).slice(0, EXCERPT));
      if (s > bs) {
        bs = s;
        best = x;
      }
    }
    if (best && bs >= SIMILAR) return { index: best.index, approx: 'similar' };
  }
  const here = kind.find((x) => x.b.id === a.blockId);
  if (here) return { index: here.index, approx: 'position' };
  return null;
}

/**
 * 文字の位置（見える形）を含むブロックの番号（`doc.blocks` の添字：`htmlpage-bridge.ts` の `PageDoc`・`slides.ts` の `slideOfOffset` の `SlideBlocks` が読む）。入れ子のブロックは、いちばん内側（橋の `blockIdxAt` と同じ規則：始まりが `c` 以下で最後のもののうち、`c` を含むもの）。なければ -1
 */
export function blockIndexAt(doc: { blocks: ReadonlyArray<{ s: number; e: number }> }, c: number): number {
  const bs = doc.blocks;
  let k = lastAtOrBefore(bs.length, (i) => bs[i]?.s ?? 0, c);
  for (; k >= 0; k--) if ((bs[k]?.e ?? 0) > c) return k;
  return -1;
}

/**
 * 本文の文字 `text` の [s, e) から、文のアンカーを作る：前後の空白は除く・引用は `ANCHOR_QUOTE_MAX` まで・前後の文脈は `CONTEXT` 字。空なら null。
 * `blockAt(start)`：整えたあとの始まりを含むブロック（`id`・`hash`。なければ空の文字列）。`blockTag`・`blockText`・`label` は、文の選択では持たない（探し直しは、引用と前後の文脈）
 */
export function quoteAnchorOf(
  text: string,
  start: number,
  end: number,
  blockAt: (start: number) => { id: string; hash: string } | null | undefined,
): Anchor | null {
  let s = Math.max(0, start);
  let e = Math.min(text.length, end);
  while (s < e && /\s/.test(text.charAt(s))) s++;
  while (e > s && /\s/.test(text.charAt(e - 1))) e--;
  if (e - s > ANCHOR_QUOTE_MAX) e = s + ANCHOR_QUOTE_MAX;
  if (e <= s) return null;
  const b = blockAt(s);
  return {
    blockId: b?.id ?? '',
    blockHash: b?.hash ?? '',
    blockTag: '',
    blockText: '',
    quote: text.slice(s, e),
    prefix: text.slice(Math.max(0, s - CONTEXT), s),
    suffix: text.slice(e, e + CONTEXT),
    label: '',
  };
}

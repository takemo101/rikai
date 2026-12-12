// 完全な HTML のページ（`kind: 'html'`）のコメントの位置の手がかり（`where`）：poll・pull の出力にだけ付ける。保存するデータは、変えない。
// コメントを付けた版の `vN.html`（HTML のソース）の中で、コメントの引用（`anchor.quote`）か要素（`anchor.sel`）に当たる**行**を求める（AI が `vN.html` を直すときの手がかり）。
// DOM に触れない純粋な関数だけ（サーバー・テストが使う）。依存なし（N5）：HTML の字句解析は、ここで書く。
//
// **嘘の位置は出さない**：決められなければ null（where を出さない）。次のどれかなら、出さない：引用がソースの文字で見つからない（JS が足した文字・`::before`・未知の実体参照）・
// 同じ引用が複数あって前後の文脈で決められない・`sel` が 1 つの要素に決まらない（または、要素の文字が、枠が申告した文字と合わない）。
//
// 読み取り器（HTML のソース → `HtmlIndex`）は `html-index.ts`。ここは、索引への問い合わせ（引用・要素 → 行）。
// 要素（`sel`）：橋の `selectorOf`（`tag#id`・`tag.class.class2:nth-of-type(n)` を、` > ` でつないだもの）を、ソースから作った木で探す。木は、省略できる終了タグ・`tbody` などの
// 暗黙の要素・`html`/`head`/`body` を、簡易に補う（ブラウザの木と、細部は違いうる）。だから、**1 つに決まり、かつ、要素の文字が、枠が申告した文字と合うときだけ**使う。

import { commonPrefix, commonSuffix, EXCERPT, SIMILAR, similarity } from './anchor';
import { type HHeading, type HNode, type HtmlIndex, isAlpha, isHex } from './html-index';
import type { Where } from './types';

/** 引用の出現が、これを超えたら、決められないものとして断る（最悪の入力で、遅くならない） */
const HITS_MAX = 200;
/** 前後の文脈が、この文字数（空白を除く）以上合わないと、同じ引用の中から選ばない */
const CONTEXT_MIN = 2;

/** コメントの位置（保存されたアンカーの一部） */
export interface HtmlWhereAnchor {
  quote?: string | null;
  prefix?: string | null;
  suffix?: string | null;
  /** 枠の中の要素の selector（要素・範囲のコメント） */
  sel?: string | null;
  /** 描いたときのブロックの文字（要素の照合の手がかり） */
  blockText?: string | null;
  /** スライド全体を指す印（F73。ラベル・確認問題）：`id` に当たる `section.slide` の行 */
  slide?: { id: string } | null;
}

// ---- 要素（selector） ----

interface Part {
  tag: string;
  id: string;
  cls: string[];
  nth: number;
}

/** CSS の識別子（`CSS.escape` が作ったもの）を戻す。`stop`：識別子の終わり。読んだ文字列と、次の位置を返す */
function readIdent(sel: string, from: number): { value: string; next: number } {
  let out = '';
  let i = from;
  while (i < sel.length) {
    const ch = sel[i] as string;
    if (ch === '\\') {
      const nx = sel[i + 1];
      if (nx === undefined) break;
      if (isHex(nx.charCodeAt(0))) {
        let j = i + 1;
        while (j < sel.length && j - i - 1 < 6 && isHex(sel.charCodeAt(j))) j++;
        const cp = Number.parseInt(sel.slice(i + 1, j), 16);
        out += String.fromCodePoint(cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? 0xfffd : cp);
        i = j;
        if (sel[i] === ' ') i++; // 16 進の終わりの空白 1 つは、エスケープの一部
      } else {
        out += nx;
        i += 2;
      }
      continue;
    }
    if (ch === '.' || ch === '#' || ch === ':' || ch === ' ' || ch === '>') break;
    out += ch;
    i++;
  }
  return { value: out, next: i };
}

/** 橋の `selectorOf` が作る形（`tag#id`・`tag.class:nth-of-type(n)` を ` > ` でつないだもの）だけ読む。読めなければ null */
function parseSelector(sel: string): Part[] | null {
  const parts: Part[] = [];
  let i = 0;
  for (;;) {
    let j = i;
    while (j < sel.length) {
      const c = sel.charCodeAt(j);
      if (isAlpha(c) || (c >= 48 && c <= 57) || c === 45 || c === 95) j++;
      else break;
    }
    if (j === i) return null;
    const part: Part = { tag: sel.slice(i, j).toLowerCase(), id: '', cls: [], nth: 0 };
    i = j;
    while (i < sel.length) {
      const c = sel[i];
      if (c === '#' || c === '.') {
        const r = readIdent(sel, i + 1);
        if (!r.value) return null;
        if (c === '#') part.id = r.value;
        else part.cls.push(r.value);
        i = r.next;
      } else if (sel.startsWith(':nth-of-type(', i)) {
        const close = sel.indexOf(')', i);
        const v = close < 0 ? Number.NaN : Number(sel.slice(i + 13, close));
        if (!Number.isInteger(v) || v < 1) return null;
        part.nth = v;
        i = close + 1;
      } else break;
    }
    parts.push(part);
    if (i >= sel.length) return parts;
    if (!sel.startsWith(' > ', i)) return null;
    i += 3;
  }
}

function matches(node: HNode, p: Part): boolean {
  if (node.tag !== p.tag) return false;
  if (p.id && node.id !== p.id) return false;
  if (p.nth && node.idx !== p.nth) return false;
  for (const c of p.cls) if (!node.cls.includes(c)) return false;
  return true;
}

/** selector に合う要素（すべて） */
function select(idx: HtmlIndex, sel: string): HNode[] {
  const parts = parseSelector(sel);
  if (!parts) return [];
  const last = parts[parts.length - 1] as Part;
  const out: HNode[] = [];
  for (const cand of idx.byTag.get(last.tag) ?? []) {
    let node: HNode | null = cand;
    let ok = true;
    for (let k = parts.length - 1; k >= 0; k--) {
      if (!node || !matches(node, parts[k] as Part)) {
        ok = false;
        break;
      }
      node = node.parent;
    }
    if (ok) out.push(cand);
  }
  return out;
}

const compact = (s: string): string => s.replace(/\s+/g, '');

/**
 * 要素の文字（見える文字・空白なし）が、手がかりの文字（枠が申告した文字・描いたときのブロックの文字）と、関係するか：一方がもう一方を含む。`strict` でなければ、先頭が近いのも許す
 * （直された文字・申告が切られた文字・`svg` の `title` のように、橋とソースで数える文字が少し違う）。照合できるもの（要素の文字・手がかり）がなければ、true
 */
function related(idx: HtmlIndex, node: HNode, hints: readonly string[], strict: boolean): boolean {
  const own = idx.cs.slice(node.cFrom, node.cTo);
  const hs = hints.map(compact).filter(Boolean);
  if (!own || !hs.length) return true;
  const head = own.slice(0, EXCERPT);
  return hs.some(
    (h) => own.includes(h) || h.includes(own) || (!strict && similarity(head, h.slice(0, EXCERPT)) >= SIMILAR),
  );
}

/**
 * `sel` が決める要素。1 つに決まり、文字が合う（または、照合できない）ときだけ。複数あれば、文字を照合できて、**含む**関係のものが 1 つだけのときだけ
 * （照合できない：手がかりがない・要素に文字がない。1 つに決まっていることだけを頼る）
 */
function elementOf(idx: HtmlIndex, sel: string | null | undefined, hints: readonly string[]): HNode | null {
  if (!sel) return null;
  const found = select(idx, sel);
  if (found.length === 1 && related(idx, found[0] as HNode, hints, false)) return found[0] as HNode;
  if (found.length < 2 || !hints.some((h) => compact(h))) return null;
  const ok = found.filter((nd) => nd.cTo > nd.cFrom && related(idx, nd, hints, true));
  return ok.length === 1 ? (ok[0] as HNode) : null;
}

/** `id` の `section.slide`（`data-slide-id`、なければ `id`）。ちょうど 1 つのときだけ（なければ・複数なら null） */
function slideSectionOf(idx: HtmlIndex, id: string): HNode | null {
  const found = (idx.byTag.get('section') ?? []).filter((nd) => nd.slideId === id);
  return found.length === 1 ? (found[0] as HNode) : null;
}

/** このソースに、`id` のスライド（`section.slide`）があるか（AI が `threads[].anchor.slide` に書いた `id` の確かめ） */
export const hasSlideSection = (idx: HtmlIndex, id: string): boolean =>
  (idx.byTag.get('section') ?? []).some((nd) => nd.slideId === id);

// ---- 位置 ----

function lineAt(idx: HtmlIndex, offset: number): number {
  let lo = 0;
  let hi = idx.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((idx.lineStarts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** ソースの位置 `at` より前にある、いちばん近い見出しと、その上位の見出し（h1〜h3 の階層） */
function headingsAt(idx: HtmlIndex, at: number): string[] {
  let lo = 0;
  let hi = idx.headings.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((idx.headings[mid] as HHeading).at <= at) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return [];
  const chain: string[] = [];
  let level = Number.POSITIVE_INFINITY;
  for (let k = found; k >= 0 && level > 1; k--) {
    const h = idx.headings[k] as HHeading;
    if (h.level < level) {
      chain.unshift(h.text);
      level = h.level;
    }
  }
  return chain;
}

function whereAt(idx: HtmlIndex, version: number, start: number, end: number, approx: boolean): Where {
  return {
    headings: headingsAt(idx, start),
    lines: [lineAt(idx, start), lineAt(idx, Math.max(start, end - 1))],
    version,
    ...(approx ? { approx: true as const } : {}),
  };
}

/** 空白を除いた引用の、出現（`cs` の位置）。`HITS_MAX` を超えたら null（決められない） */
function occurrencesOf(cs: string, q: string): number[] | null {
  const out: number[] = [];
  for (let at = cs.indexOf(q); at !== -1; at = cs.indexOf(q, at + 1)) {
    if (out.length >= HITS_MAX) return null;
    out.push(at);
  }
  return out;
}

/** 前後の文脈（空白を除く）が、いちばん合う位置。同点・弱い一致（`CONTEXT_MIN` 未満）は null（先頭を選ばない） */
function bestByContext(cs: string, hits: number[], qlen: number, a: HtmlWhereAnchor): number | null {
  const prefix = compact(a.prefix || '');
  const suffix = compact(a.suffix || '');
  let best = -1;
  let bs = -1;
  let tie = false;
  for (const h of hits) {
    const sc =
      commonSuffix(prefix, cs.slice(Math.max(0, h - prefix.length), h)) +
      commonPrefix(suffix, cs.slice(h + qlen, h + qlen + suffix.length));
    if (sc > bs) {
      bs = sc;
      best = h;
      tie = false;
    } else if (sc === bs) tie = true;
  }
  return tie || bs < CONTEXT_MIN ? null : best;
}

/**
 * コメントの位置を求める。`version`：コメントを付けた版（`lines` は、その版の `vN.html` の行。1 始まり。`\n` で数える）。
 * `hints`：要素の照合の手がかり（枠が申告した、選んだ要素の文字など。自己申告：位置を決めるのではなく、決めた要素を確かめるだけに使う）。
 *  - 引用がある：空白を除いて探し、1 つに決まる（または、前後の文脈で決まる）なら、**引用の最初の文字から最後の文字までの行**。`sel` が決める要素があれば、その中に絞る。
 *    要素の中で決められない（同じ引用が複数）なら、要素全体の行（`approx: true`）。それ以外は null
 *  - 引用がない（要素・範囲）：`sel` が決める要素の、開始タグから終了タグまでの行
 * **`block`（見出しの下の何番目のブロックか）は、出さない**：HTML のブロックは CSS で決まり、サーバーには分からない
 */
export function whereOfHtml(
  idx: HtmlIndex,
  a: HtmlWhereAnchor | null | undefined,
  version: number,
  hints: readonly string[] = [],
): Where | null {
  if (!a) return null;
  const all = [...hints, a.blockText ?? ''];
  const quote = compact(a.quote || '');
  const el = elementOf(idx, a.sel, all);
  if (!quote) {
    if (el) return whereAt(idx, version, el.start, el.end, false);
    // スライド全体（ラベル・確認問題）：`id` の `section.slide` が、ちょうど 1 つあるときだけ。自動の ID（`a-…`）・なくなったスライドは、ソースにない：出さない
    const sec = a.sel || !a.slide ? null : slideSectionOf(idx, a.slide.id);
    return sec ? whereAt(idx, version, sec.start, sec.end, false) : null;
  }

  let hits = occurrencesOf(idx.cs, quote);
  if (!hits) return null;
  let scoped = false;
  if (el) {
    const inside = hits.filter((h) => h >= el.cFrom && h + quote.length <= el.cTo);
    if (inside.length) {
      hits = inside;
      scoped = true;
    }
  }
  const hit =
    hits.length === 1 ? (hits[0] as number) : hits.length > 1 ? bestByContext(idx.cs, hits, quote.length, a) : null;
  if (hit !== null) {
    const last = hit + quote.length - 1;
    return whereAt(
      idx,
      version,
      idx.starts[hit] as number,
      idx.ents.get(last) ?? (idx.starts[last] as number) + 1,
      false,
    );
  }
  // 同じ引用が複数あり、決められない：要素の中に絞れていれば、その要素全体（おおよそ）
  return el && scoped ? whereAt(idx, version, el.start, el.end, true) : null;
}

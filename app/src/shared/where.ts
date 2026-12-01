// コメントの位置の手がかり（`where`）：poll・pull の出力にだけ付ける。保存するデータ・blockId・blockHash は、変えない。
// 資料（コメントを付けた版の `vN.md`）を、marked の字句解析（画面と同じ設定）で、最上位のブロックに分け、
// 見出しの階層・見出しの下の何番目のブロックか・元の文書の行（1 始まり）を求める。DOM に触れない純粋な関数だけ（サーバー・テストが使う）。
//
// 画面のブロックの番号（`blockId`：`b0`・`b1`…）は、描いた DOM の最上位の要素の順（リストは項目ごと）。ここでは、字句解析のトークンから同じ順を作る。
// 作れる範囲だけ使う：最上位に HTML のブロックがあると、描いた要素の数が、トークンの数と合わない（1 つの HTML が複数の要素になる・無害化で消える）ので、
// 最初の HTML のブロックより後の blockId は、使わない。使うときも、ブロックの種類（`blockTag`）が合うことを確かめる（合わなければ、使わない）。
// **嘘の位置は出さない**：決められなければ null（where を出さない）。引用が元の文字では見つからない（`**強調**` など、描画後の文字と違う）ときは、ブロック全体の行にして `approx` を付ける。
import { Lexer, Marked, type Token, type Tokens } from 'marked';
import {
  type BlockAnchor,
  collapseWithMap,
  commonPrefix,
  commonSuffix,
  EXCERPT,
  occurrences,
  type QuoteAnchor,
  similarity,
} from './anchor';
import { createMathLexer } from './mathLex'; // 画面と同じ記法（`$$` の中の `#` を見出しにしない）。トークンの切り方を、画面とずらさないため
import type { Where } from './types';

/** 求める対象のコメントの位置（保存されたアンカーの一部） */
export type WhereAnchor = QuoteAnchor & BlockAnchor;

/** これより大きい資料は、解析しない（最悪の入力で、poll が固まらないように。ふつうの資料は、数十 KB） */
export const WHERE_MAX_CHARS = 1024 * 1024;

const HEADING_MAX = 100;
/** `blockText` と元の文字が、同じブロックと見なす近さ（`shared/anchor.ts` の `similarity`） */
const SAME_BLOCK = 0.5;

interface Section {
  headings: string[];
  /** 見出しの下の、何番目の最上位ブロックか（1 始まり）。見出しそのものは 0 */
  block: number;
}

interface Top {
  section: Section;
}

/** 描いた DOM の、ブロック 1 つ（`blockId` の 1 つ）に当たるもの */
interface DomBlock {
  /** 描いたときの、タグの候補（大文字。`BlockAnchor.blockTag` と比べる） */
  tags: readonly string[];
  start: number;
  /** 終わり（含まない）。末尾の空白・改行は含めない */
  end: number;
  /** 前付け（フロントマター）の中なら null */
  top: Top | null;
  /** 描いたあとの文字に近い、元の文字（記法を外したもの。空白は 1 つにまとめる）。使うときだけ作る */
  plain: () => string;
}

/** 解析した資料（`parseDoc` が作る。1 つの版の資料を、複数のコメントで使い回す） */
export interface DocIndex {
  text: string;
  lineStarts: number[];
  /** 前付け（先頭の `---` … `---`）の終わり（含まない）。なければ 0 */
  frontEnd: number;
  /** 最上位のトークン（見出しを含む）の、始まりの位置（昇順。前付け・空行・リンクの定義は除く）と、それぞれの見出しの階層・ブロックの番号 */
  starts: number[];
  tops: Top[];
  dom: DomBlock[];
  /** この番号より前の DOM ブロックだけ、`blockId` の番号を信じてよい */
  reliableUntil: number;
}

const TAGS: Record<string, readonly string[]> = {
  paragraph: ['P'],
  code: ['PRE', 'DIV'],
  table: ['TABLE'],
  blockquote: ['BLOCKQUOTE'],
  hr: ['HR'],
  mathBlock: ['DIV'],
};

const math = createMathLexer(); // この解析器（`marked`）の、数式の拡張と状態
const marked = new Marked({ gfm: true, extensions: [math.block, math.inline] });

/** 先頭の前付け（`---` の行から、`---`・`...` の行まで）の終わり。閉じる行がなければ 0 */
function frontMatterEnd(text: string): number {
  if (!/^---[ \t]*(?:\n|$)/.test(text)) return 0;
  let pos = text.indexOf('\n') + 1;
  while (pos > 0 && pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const lineEnd = nl < 0 ? text.length : nl;
    const line = text.slice(pos, lineEnd).trimEnd();
    if (line === '---' || line === '...') return nl < 0 ? text.length : nl + 1;
    pos = nl < 0 ? text.length : nl + 1;
  }
  return 0;
}

/** 行内の記法を外した文字（見出しの題。`**認証**` → `認証`）。タグ（html）は、含めない */
function plainInline(tokens: Token[] | undefined): string {
  let out = '';
  for (const t of tokens ?? []) {
    if (t.type === 'mathInline' || t.type === 'escape') out += t.raw;
    else if (t.type === 'br') out += ' ';
    else if ('tokens' in t && Array.isArray(t.tokens)) out += plainInline(t.tokens as Token[]);
    else if (t.type === 'text' || t.type === 'codespan') out += (t as Tokens.Text).text;
    else if (t.type === 'image') out += (t as Tokens.Image).text;
  }
  return out;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

function headingText(lexer: Lexer, t: Tokens.Heading): string {
  const text = plainInline(lexer.inlineTokens(t.text))
    .replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...text];
  return chars.length > HEADING_MAX ? `${chars.slice(0, HEADING_MAX - 1).join('')}…` : text;
}

const ALERT_MARKER = /^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+|$)/i;

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** ブロックの文字（記法を外す）。描いた DOM の `textContent` に近いもの：引用がそのままでは見つからないとき・`blockText` との照合に使う */
function plainOf(lexer: Lexer, tokens: Token[]): string {
  const parts: string[] = [];
  const inline = (text: string): string => plainInline(lexer.inlineTokens(text));
  for (const t of tokens) {
    if (t.type === 'heading' || t.type === 'paragraph' || t.type === 'text')
      parts.push(inline((t as Tokens.Text).text));
    else if (t.type === 'code') parts.push((t as Tokens.Code).text);
    else if (t.type === 'blockquote') {
      // アラート（`> [!NOTE]`）の印の行は、描いた文字に入らない（callouts.ts）
      parts.push(plainOf(lexer, (t as Tokens.Blockquote).tokens).replace(ALERT_MARKER, ''));
    } else if (t.type === 'list') for (const item of (t as Tokens.List).items) parts.push(plainOf(lexer, item.tokens));
    else if (t.type === 'table') {
      const table = t as Tokens.Table;
      for (const cell of [...table.header, ...table.rows.flat()]) parts.push(inline(cell.text));
    }
  }
  return squash(parts.join(' ').replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m));
}

function memo(fn: () => string): () => string {
  let v: string | undefined;
  return () => {
    v ??= fn();
    return v;
  };
}

/** 行の始まりの位置の一覧 */
function lineStartsOf(text: string): number[] {
  const out = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) out.push(i + 1);
  return out;
}

/**
 * 資料（Markdown）を解析する。大きすぎる・解析できない（深すぎる入れ子など）・トークンが元の文字と合わないときは null
 * （where は、読みやすくするための手がかり。出せないときは、出さない）。改行は、`\r\n`・`\r` を `\n` にそろえる（marked と同じ。行番号は、この文書の行）
 */
export function parseDoc(markdown: string): DocIndex | null {
  if (markdown.length > WHERE_MAX_CHARS) return null;
  const text = markdown.replace(/\r\n|\r/g, '\n');
  try {
    math.noteSource(text);
    const lexer = new Lexer(marked.defaults);
    const tokens = lexer.blockTokens(text, []);
    if (tokens.reduce((n, t) => n + t.raw.length, 0) !== text.length) return null;
    return index(text, lexer, tokens);
  } catch {
    return null;
  }
}

function index(text: string, lexer: Lexer, tokens: Token[]): DocIndex {
  const frontEnd = frontMatterEnd(text);
  const doc: DocIndex = {
    text,
    lineStarts: lineStartsOf(text),
    frontEnd,
    starts: [],
    tops: [],
    dom: [],
    reliableUntil: Number.POSITIVE_INFINITY,
  };
  const stack: { depth: number; text: string }[] = [];
  let headings: string[] = [];
  let block = 0;
  let pos = 0;
  for (const t of tokens) {
    const at = pos;
    pos += t.raw.length;
    if (t.type === 'space' || t.type === 'def') continue;
    // 先頭の改行は、トークンの内側に入れない
    let start = at;
    while (start < pos && text[start] === '\n') start++;
    const end = start + text.slice(start, pos).trimEnd().length;
    const inFront = at < frontEnd;
    let top: Top | null = null;
    if (!inFront) {
      if (t.type === 'heading') {
        const h = t as Tokens.Heading;
        while ((stack[stack.length - 1]?.depth ?? 0) >= h.depth) stack.pop();
        stack.push({ depth: h.depth, text: headingText(lexer, h) });
        headings = stack.map((s) => s.text);
        block = 0;
      } else block++;
      top = { section: { headings, block } };
      doc.starts.push(start);
      doc.tops.push(top);
    }
    if (t.type === 'html' && doc.reliableUntil === Number.POSITIVE_INFINITY) doc.reliableUntil = doc.dom.length;
    if (t.type === 'list') {
      const items = (t as Tokens.List).items;
      const joined = items.map((i) => i.raw).join('');
      const exact = t.raw.startsWith(joined) && t.raw.slice(joined.length).trim() === ''; // 最後の項目の後ろの改行は、項目に入らない
      let ip = at;
      for (const item of items) {
        // 項目ごとの行。項目の文字が、リストと合わないときは、リスト全体の行にする（数だけは、合わせる）
        const ie = ip + text.slice(ip, ip + item.raw.length).trimEnd().length;
        doc.dom.push({
          tags: ['LI'],
          start: exact ? ip : start,
          end: exact ? ie : end,
          top,
          plain: memo(() => plainOf(lexer, item.tokens)),
        });
        ip += item.raw.length;
      }
    } else {
      const tags = t.type === 'heading' ? [`H${(t as Tokens.Heading).depth}`] : TAGS[t.type];
      doc.dom.push({ tags: tags ?? [], start, end, top, plain: memo(() => plainOf(lexer, [t])) });
    }
  }
  return doc;
}

/**
 * 本文の文字（コメントの引用を探し直す対象。F70）：ブロックごとの文字（記法を外したもの）を、改行でつなぐ。前付けは除く。
 * 画面の `textIndex` の文字に近い、サーバー側の近似（図・コード・表の区切りは、完全には同じにならない：出力にだけ使う）
 */
export function plainTextOf(doc: DocIndex): string {
  return doc.dom
    .filter((b) => b.top)
    .map((b) => b.plain())
    .join('\n');
}

function lineAt(doc: DocIndex, offset: number): number {
  let lo = 0;
  let hi = doc.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((doc.lineStarts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** offset を含む（なければ、直前の）最上位ブロック。前付け・先頭より前は null */
function topAt(doc: DocIndex, offset: number): Top | null {
  let lo = 0;
  let hi = doc.starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((doc.starts[mid] as number) <= offset) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found < 0 ? null : (doc.tops[found] as Top);
}

interface Hit {
  start: number;
  end: number;
}

/**
 * 引用の、元の文字での位置（すべて）。そのまま見つからなければ、空白の連続を 1 つにして探す（折り返し・インデントの違い）。前付けの中は、除く。
 * **`shared/anchor.ts` の `findQuote`（付け替えの探索）と、別物**：候補の列挙は同じ形だが、決め方が逆向き。
 * `findQuote` は、文脈（前後）の採点が**空白を無視**し・**文脈がまったくなければ先頭の出現を許す**（昔どおり。AI が起こしたスレッド）・同点は `prefer`（ブロック）で決める。
 * `where` は、**空白を無視せず**（`bestByContext`：元の文字のまま比べる）・**同点は、決めない**（先頭を選ばない：`whereOf` が、ブロック全体の行〔`approx`〕か、where なしにする。F70。違う場所を、嘘の位置として出さないため）。統合しない（読む側の要件が、違う）
 */
function candidates(doc: DocIndex, quote: string): Hit[] {
  const exact = occurrences(doc.text, quote).map((at) => ({ start: at, end: at + quote.length }));
  let hits = exact;
  if (!hits.length) {
    const fq = quote.replace(/\s+/g, ' ').trim();
    if (fq) {
      const { flat, map } = collapseWithMap(doc.text);
      hits = occurrences(flat, fq).map((at) => ({
        start: map[at] as number,
        end: (map[at + fq.length - 1] as number) + 1,
      }));
    }
  }
  return hits.filter((h) => h.start >= doc.frontEnd);
}

/** 前後の文脈が、元の文字と、いちばん合う位置。**同点があるときは null**（先頭を選ばない：`anchor.ts` の `bestHit` は、文脈なしなら先頭を許す。`candidates` の注を見る）。空白は、無視しない */
function bestByContext(doc: DocIndex, hits: Hit[], a: WhereAnchor): Hit | null {
  const prefix = a.prefix || '';
  const suffix = a.suffix || '';
  let best: Hit | null = null;
  let bs = -1;
  let tie = false;
  for (const h of hits) {
    const sc =
      commonSuffix(prefix, doc.text.slice(Math.max(0, h.start - prefix.length), h.start)) +
      commonPrefix(suffix, doc.text.slice(h.end, h.end + suffix.length));
    if (sc > bs) {
      bs = sc;
      best = h;
      tie = false;
    } else if (sc === bs) tie = true;
  }
  return tie ? null : best;
}

/** `blockId` の DOM ブロック。番号が信じられる・種類が合う・前付けでないときだけ */
function domBlockOf(doc: DocIndex, a: WhereAnchor): DomBlock | null {
  const m = /^b(\d+)$/.exec(a.blockId ?? '');
  if (!m) return null;
  const i = Number(m[1]);
  if (i >= doc.reliableUntil) return null;
  const b = doc.dom[i];
  if (!b?.top) return null;
  if (a.blockTag && !b.tags.includes(a.blockTag.toUpperCase())) return null;
  // 文字のブロックは、描いたときの文字（blockText）と、元の文字が近いことも確かめる（番号が、ずれていないこと）。図・コードは、blockText がソース（符号化）なので、見ない
  if (a.blockText && !b.tags.some((t) => t === 'PRE' || t === 'DIV')) {
    const plain = b.plain();
    if (plain && similarity(plain.slice(0, EXCERPT), squash(a.blockText).slice(0, EXCERPT)) < SAME_BLOCK) return null;
  }
  return b;
}

/**
 * コメントの位置を求める。`version` は、資料の版（コメントを付けた版）。
 *  - 引用がある：元の文字で見つかれば、その行。同じ引用が複数あるときは、描いたときのブロック（`blockId`）の中に絞り、前後の文脈（prefix・suffix）で決める。
 *    決められない・見つからないときは、ブロック全体の行（`approx: true`）。ブロックが分からなければ null
 *  - 引用がない（画像・図・範囲）：ブロックの行。ブロックが分からなければ null
 */
export function whereOf(doc: DocIndex, a: WhereAnchor | null | undefined, version: number): Where | null {
  if (!a) return null;
  const dom = domBlockOf(doc, a);
  const make = (top: Top, start: number, end: number, approx: boolean): Where => ({
    headings: [...top.section.headings],
    block: top.section.block,
    lines: [lineAt(doc, start), lineAt(doc, Math.max(start, end - 1))],
    version,
    ...(approx ? { approx: true as const } : {}),
  });
  if (!a.quote) return dom?.top ? make(dom.top, dom.start, dom.end, false) : null;

  let hits = candidates(doc, a.quote);
  if (dom) hits = hits.filter((h) => h.start >= dom.start && h.end <= dom.end);
  const hit = hits.length === 1 ? (hits[0] as Hit) : hits.length > 1 ? bestByContext(doc, hits, a) : null;
  const top = hit ? topAt(doc, hit.start) : null;
  if (hit && top) return make(top, hit.start, hit.end, false);
  // 元の文字では見つからない・決められない：ブロック全体。ただし、そのブロックの文字に、引用が含まれるときだけ（含まなければ、番号がずれている）
  if (dom?.top && squash(dom.plain()).includes(squash(a.quote))) return make(dom.top, dom.start, dom.end, true);
  return null;
}

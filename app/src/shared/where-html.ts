// 完全な HTML のページ（`kind: 'html'`）のコメントの位置の手がかり（`where`）：poll・pull の出力にだけ付ける。保存するデータは、変えない。
// コメントを付けた版の `vN.html`（HTML のソース）の中で、コメントの引用（`anchor.quote`）か要素（`anchor.sel`）に当たる**行**を求める（AI が `vN.html` を直すときの手がかり）。
// DOM に触れない純粋な関数だけ（サーバー・テストが使う）。依存なし（N5）：HTML の字句解析は、ここで書く。
//
// **嘘の位置は出さない**：決められなければ null（where を出さない）。次のどれかなら、出さない：引用がソースの文字で見つからない（JS が足した文字・`::before`・未知の実体参照）・
// 同じ引用が複数あって前後の文脈で決められない・`sel` が 1 つの要素に決まらない（または、要素の文字が、枠が申告した文字と合わない）。
//
// ソースの文字 ⇔ 見える文字：枠の橋（`server/appframe-page-bridge.ts`）が作る text model と、同じ対象を数える。
//   ・数える：`body` の中のテキストノード（実体参照〔`&amp;`・`&nbsp;`・`&#x…;`・主な名前つき〕は戻す）。数えない：タグ・属性・コメント・`<script>`・`<style>`・`<noscript>`・`<template>`・`<head>`・
//     `<textarea>`・`<select>`・`<iframe>`・`<object>`・`<embed>`・`canvas`/`video`/`audio` の中身・`svg` の `title`・`desc`・`metadata`。隠れた文字（`display: none`・`hidden`）は、数える（橋と同じ）。
//   ・空白は、**すべて無視して比べる**（`\s` と同じ）：橋は、空白を畳み・ブロックの境に仮想の `\n` を入れる。ブロックかどうかは CSS（`display`）で決まり、サーバーには分からない。
//     空白を全部落とせば、境のあり・なしに左右されない（代わりに、空白だけが違う文を区別しない）。
//   ・どの文字がソースのどこから来たかを、文字ごとに覚える（`starts`）：タグ・実体参照をまたぐ引用も、最初の文字と最後の文字のソースの位置から、行が決まる。
// 要素（`sel`）：橋の `selectorOf`（`tag#id`・`tag.class.class2:nth-of-type(n)` を、` > ` でつないだもの）を、ソースから作った木で探す。木は、省略できる終了タグ・`tbody` などの
// 暗黙の要素・`html`/`head`/`body` を、簡易に補う（ブラウザの木と、細部は違いうる）。だから、**1 つに決まり、かつ、要素の文字が、枠が申告した文字と合うときだけ**使う。
import { commonPrefix, commonSuffix, EXCERPT, similarity } from './anchor';
import { PAGE_HTML_MAX } from './htmlpage-bridge';
import { SLIDE_ID } from './slides';
import type { Where } from './types';

/** これより大きい HTML は、解析しない（1 版の上限 `PAGE_HTML_MAX`。UTF-8 のバイト数なので、文字数はこれ以下） */
export const WHERE_HTML_MAX_CHARS = PAGE_HTML_MAX;

/** 見出しの題の長さ（`shared/where.ts` と同じ） */
const HEADING_MAX = 100;
/** 同じ要素と見なす、文字の近さ（`shared/where.ts` の `SAME_BLOCK` と同じ） */
const SAME_BLOCK = 0.5;
/** 引用の出現が、これを超えたら、決められないものとして断る（最悪の入力で、遅くならない） */
const HITS_MAX = 200;
/** 省略できる終了タグ・閉じタグが、開いている要素を探す深さの上限（ふつうの文書は、数段。深い入れ子の入力でも、線形の時間で終わる） */
const SCAN = 128;
/** 前後の文脈が、この文字数（空白を除く）以上合わないと、同じ引用の中から選ばない */
const CONTEXT_MIN = 2;

/** 要素（木の節）。`cFrom`〜`cTo` は、`cs`（見える文字）の範囲 */
interface HNode {
  tag: string;
  id: string;
  cls: readonly string[];
  /** 同じ親の中の、同じ名前の何番目か（1 始まり）：`:nth-of-type` */
  idx: number;
  parent: HNode | null;
  /** スライド（`section.slide`）の安定した ID：`data-slide-id`、なければ `id`（枠の橋と同じ規則）。スライドでなければ空 */
  slideId: string;
  /** 開始タグの始まり（`<` の位置） */
  start: number;
  /** 終わり（含まない）。閉じタグ・暗黙の終わりの位置（末尾の空白は含めない） */
  end: number;
  cFrom: number;
  cTo: number;
  counts: Map<string, number> | null;
}

interface HHeading {
  level: number;
  /** 開始タグの位置 */
  at: number;
  text: string;
}

/** 解析した HTML（`indexHtml` が作る。1 つの版のソースを、複数のコメントで使い回す） */
export interface HtmlIndex {
  html: string;
  lineStarts: number[];
  /** 見える文字から、空白をすべて除いたもの */
  cs: string;
  /** `cs` の i 番目の文字が、ソースのどの位置から来たか */
  starts: Int32Array;
  /** 実体参照から来た文字の、ソースでの終わり（含まない）。ない文字は、`starts[i] + 1` */
  ents: Map<number, number>;
  headings: HHeading[];
  byTag: Map<string, HNode[]>;
}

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

// ---- 字句 ----

/** `\s`（正規表現）と同じ集合：空白 */
function isSpace(c: number): boolean {
  return (
    c === 32 ||
    (c >= 9 && c <= 13) ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
}

const isAlpha = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isHex = (c: number): boolean => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const isNameEnd = (c: number): boolean => c === 62 || c === 47 || c === 32 || (c >= 9 && c <= 13);

/** 名前つきの実体参照（`&name;`）：よく使うものだけ（`名前=コードポイントの 16 進`）。ここにないものは、見つけられない文字（`UNKNOWN`）にする */
const NAMED: Record<string, number> = Object.fromEntries(
  [
    'amp=26 lt=3c gt=3e quot=22 apos=27 nbsp=a0 copy=a9 reg=ae trade=2122 hellip=2026 mdash=2014 ndash=2013',
    'lsquo=2018 rsquo=2019 ldquo=201c rdquo=201d sbquo=201a bdquo=201e laquo=ab raquo=bb lsaquo=2039 rsaquo=203a',
    'bull=2022 middot=b7 deg=b0 plusmn=b1 times=d7 divide=f7 frac12=bd frac14=bc frac34=be sup1=b9 sup2=b2 sup3=b3',
    'micro=b5 para=b6 sect=a7 dagger=2020 Dagger=2021 permil=2030 prime=2032 Prime=2033 larr=2190 uarr=2191 rarr=2192',
    'darr=2193 harr=2194 lArr=21d0 uArr=21d1 rArr=21d2 dArr=21d3 hArr=21d4 euro=20ac pound=a3 yen=a5 cent=a2',
    'curren=a4 iexcl=a1 iquest=bf not=ac shy=ad ensp=2002 emsp=2003 thinsp=2009 zwnj=200c zwj=200d lrm=200e rlm=200f',
    'infin=221e ne=2260 le=2264 ge=2265 asymp=2248 equiv=2261 sum=2211 prod=220f minus=2212 radic=221a part=2202',
    'nabla=2207 isin=2208 notin=2209 cap=2229 cup=222a sub=2282 sup=2283 forall=2200 exist=2203 empty=2205 and=2227',
    'or=2228 lowast=2217 there4=2234 hearts=2665 spades=2660 clubs=2663 diams=2666 check=2713 alpha=3b1 beta=3b2',
    'gamma=3b3 delta=3b4 epsilon=3b5 zeta=3b6 eta=3b7 theta=3b8 iota=3b9 kappa=3ba lambda=3bb mu=3bc nu=3bd xi=3be',
    'omicron=3bf pi=3c0 rho=3c1 sigma=3c3 tau=3c4 upsilon=3c5 phi=3c6 chi=3c7 psi=3c8 omega=3c9 Delta=394 Sigma=3a3',
    'Omega=3a9 Pi=3a0 Theta=398 Lambda=39b Phi=3a6 Psi=3a8 Gamma=393 auml=e4 ouml=f6 uuml=fc Auml=c4 Ouml=d6 Uuml=dc',
    'szlig=df eacute=e9 egrave=e8 agrave=e0 aacute=e1 ccedil=e7 ntilde=f1 oacute=f3 uacute=fa iacute=ed ecirc=ea',
    'acirc=e2 ocirc=f4 ucirc=fb',
  ]
    .join(' ')
    .split(' ')
    .map((e) => [e.slice(0, e.indexOf('=')), Number.parseInt(e.slice(e.indexOf('=') + 1), 16)]),
);

/** 知らない実体参照の代わりの文字（どの引用にも現れない：その文字を含む引用は、見つからない） */
const UNKNOWN = 0xffff;

const words = (s: string): Set<string> => new Set(s.split(' '));
const VOID = words('area base br col embed hr img input keygen link meta param source track wbr');
/** 中身が、タグを含まない文字（終了タグまで、そのまま）。文字は数えない（`title`・`xmp` だけ、条件つきで数える） */
const RAW = words('script style noscript iframe noembed noframes textarea title xmp');
/** 中身の文字を数えない要素（入れ子は、同じ名前の数で追う）。`svg` の中では `NO_TEXT_SVG` */
const NO_TEXT = words('select object audio canvas video');
const NO_TEXT_SVG = words('title desc metadata');
/** `<body>` の前にあってよい（暗黙の `<head>` に入る）要素 */
const HEAD_TAGS = words('base link meta noscript script style template title');
/** 開始すると、開いている `<p>` を閉じる要素 */
const CLOSES_P = words(
  'address article aside blockquote center details dialog dir div dl dd dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p pre search section summary table ul xmp',
);
const P_SCOPE_STOP = words('applet button caption html marquee object table td template th');
/** `li`・`dd`・`dt` を閉じるとき、これより外は見ない（ブラウザの「特別な要素」。`address`・`div`・`p` は、越える） */
const SPECIAL = words(
  'address applet article aside blockquote body button caption center dd details dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup html li listing main marquee menu nav object ol p pre section summary table tbody td template tfoot th thead tr ul',
);
const TABLE_PARTS = words('tbody thead tfoot');
/** 閉じタグが、これより外の要素を閉じない境 */
const END_STOP = words('html table td th caption');

// ---- 解析 ----

function lineStartsOf(text: string): number[] {
  const out = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) out.push(at + 1);
  return out;
}

/**
 * HTML のソースを解析する。大きすぎるときは null（`where` は手がかり。出せないときは、出さない）。
 * 1 回の走査で、見える文字（空白を除く）・文字ごとのソースの位置・見出し・要素の木を作る。線形の時間（1MB で数十 ms）
 */
export function indexHtml(html: string): HtmlIndex | null {
  const n = html.length;
  if (n > WHERE_HTML_MAX_CHARS) return null;
  const codes = new Uint16Array(n + 2);
  const starts = new Int32Array(n + 2);
  const ents = new Map<number, number>();
  const headings: HHeading[] = [];
  const byTag = new Map<string, HNode[]>();
  let len = 0;

  const makeNode = (tag: string, parent: HNode | null, start: number, id: string, cls: readonly string[]): HNode => {
    let idx = 1;
    if (parent) {
      parent.counts ??= new Map();
      idx = (parent.counts.get(tag) ?? 0) + 1;
      parent.counts.set(tag, idx);
    }
    const node: HNode = { tag, id, cls, idx, parent, slideId: '', start, end: n, cFrom: len, cTo: len, counts: null };
    const list = byTag.get(tag);
    if (list) list.push(node);
    else byTag.set(tag, [node]);
    return node;
  };
  const root = makeNode('html', null, 0, '', []);
  const stack: HNode[] = [root];
  let head: HNode | null = null;
  let bodyStarted = false;
  /** 開いている `svg`・`math` の数（中は、外来の要素：省略できる終了タグ・`/>` の扱いが違う） */
  let foreign = 0;
  /** 中身の文字を数えない要素の中：その名前と、入れ子の深さ */
  let skipName = '';
  let skipDepth = 0;
  /** `<template>` の中の深さ（中は、木にも入れない） */
  let tmpl = 0;
  /** いま集めている見出し */
  let hd: { name: string; depth: number; level: number; at: number; buf: string } | null = null;

  const push = (node: HNode): void => {
    stack.push(node);
    if (node.tag === 'svg' || node.tag === 'math') foreign++;
  };
  const trimEnd = (pos: number, floor: number): number => {
    let p = pos;
    while (p > floor && isSpace(html.charCodeAt(p - 1))) p--;
    return p;
  };
  /** stack[k] 以降を閉じる。`explicitEnd`：stack[k] を閉じる終了タグの終わり（暗黙なら -1）。ほかは、`at`（引き金のタグの始まり）で閉じる */
  const popTo = (k: number, at: number, explicitEnd: number): void => {
    for (let j = stack.length - 1; j >= k; j--) {
      const nd = stack[j] as HNode;
      nd.cTo = len;
      nd.end = j === k && explicitEnd >= 0 ? explicitEnd : trimEnd(at, nd.start + 1);
      if (nd.tag === 'svg' || nd.tag === 'math') foreign--;
    }
    stack.length = k;
  };
  const closeHead = (at: number): void => {
    if (head && stack.includes(head)) popTo(stack.indexOf(head), at, -1);
  };
  const startBody = (at: number, id = '', cls: readonly string[] = []): void => {
    if (bodyStarted) return;
    closeHead(at);
    bodyStarted = true;
    push(makeNode('body', root, at, id, cls));
  };
  const finishHeading = (): void => {
    if (!hd) return;
    const chars = [...hd.buf.trim()];
    headings.push({
      level: hd.level,
      at: hd.at,
      text: chars.length > HEADING_MAX ? `${chars.slice(0, HEADING_MAX - 1).join('')}…` : chars.join(''),
    });
    hd = null;
  };

  /** 1 文字（コードポイント）を、見える文字に足す（`s`〜`e`：ソースの位置） */
  const emit = (cp: number, s: number, e: number): void => {
    if (isSpace(cp)) {
      if (hd?.buf && !hd.buf.endsWith(' ')) hd.buf += ' ';
      return;
    }
    if (!bodyStarted) startBody(s);
    if (hd && hd.buf.length < 400) hd.buf += String.fromCodePoint(cp);
    if (cp > 0xffff) {
      const c = cp - 0x10000;
      codes[len] = 0xd800 + (c >> 10);
      starts[len] = s;
      ents.set(len, e);
      len++;
      codes[len] = 0xdc00 + (c & 0x3ff);
      starts[len] = s;
      ents.set(len, e);
      len++;
      return;
    }
    codes[len] = cp;
    starts[len] = s;
    if (e !== s + 1) ents.set(len, e);
    len++;
  };

  /** `&` から始まる実体参照を読む。読めたら、その長さと文字を `entN`・`entCp` に入れて true */
  let entN = 0;
  let entCp = 0;
  const entity = (i: number, to: number): boolean => {
    const c1 = html.charCodeAt(i + 1);
    if (c1 === 35 /* # */) {
      const hex = html.charCodeAt(i + 2) === 120 || html.charCodeAt(i + 2) === 88;
      let j = i + (hex ? 3 : 2);
      const from = j;
      let v = 0;
      while (j < to && j - from < 8) {
        const c = html.charCodeAt(j);
        if (hex ? isHex(c) : c >= 48 && c <= 57) {
          v = v * (hex ? 16 : 10) + (c <= 57 ? c - 48 : (c | 32) - 87);
          j++;
        } else break;
      }
      if (j === from) return false;
      if (j < to && html.charCodeAt(j) === 59) j++;
      entN = j - i;
      entCp = v === 0 || v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff) ? 0xfffd : v;
      return true;
    }
    if (!isAlpha(c1)) return false;
    let j = i + 2;
    while (j < to && j - i < 12) {
      const c = html.charCodeAt(j);
      if (isAlpha(c) || (c >= 48 && c <= 57)) j++;
      else break;
    }
    if (j >= to || html.charCodeAt(j) !== 59) return false; // `;` のない名前つきは、実体参照として読まない（見つからないだけで、嘘にはならない）
    const name = html.slice(i + 1, j);
    entN = j + 1 - i;
    entCp = NAMED[name] ?? UNKNOWN;
    return true;
  };

  /** 文字の並び（ソースの `from`〜`to`）を、見える文字に足す */
  const text = (from: number, to: number): void => {
    if (skipDepth > 0 || tmpl > 0) return;
    let i = from;
    while (i < to) {
      const c = html.charCodeAt(i);
      if (c === 38 && entity(i, to)) {
        emit(entCp, i, i + entN);
        i += entN;
        continue;
      }
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < to) {
        const d = html.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) {
          emit(((c - 0xd800) << 10) + (d - 0xdc00) + 0x10000, i, i + 2);
          i += 2;
          continue;
        }
      }
      emit(c, i, i + 1);
      i++;
    }
  };

  const closeP = (at: number): void => {
    for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
      const t = (stack[j] as HNode).tag;
      if (t === 'p') {
        popTo(j, at, -1);
        return;
      }
      if (P_SCOPE_STOP.has(t)) return;
    }
  };
  /** `names` のどれかの、いちばん内側（`stop` の要素より内側）を閉じる */
  const closeNearest = (names: ReadonlySet<string>, stop: ReadonlySet<string>, at: number): void => {
    for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
      const t = (stack[j] as HNode).tag;
      if (names.has(t)) {
        popTo(j, at, -1);
        return;
      }
      if (stop.has(t)) return;
    }
  };
  const TR = new Set(['tr']);
  const CELL = new Set(['td', 'th']);
  const ROW_STOP = new Set(['table', 'template']);
  const CELL_STOP = new Set(['tr', 'table', 'template']);
  const SECTION_PARTS = new Set(['tr', 'td', 'th', 'tbody', 'thead', 'tfoot', 'caption', 'colgroup']);
  const top = (): HNode => stack[stack.length - 1] as HNode;
  const implied = (tag: string, at: number): void => push(makeNode(tag, top(), at, '', []));

  /** 省略できる終了タグ・暗黙の要素（`tbody`・`tr`）。HTML の要素だけ（`svg`・`math` の中は、しない） */
  const prepare = (name: string, at: number): void => {
    if (CLOSES_P.has(name)) closeP(at);
    switch (name) {
      case 'li':
        for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
          const t = (stack[j] as HNode).tag;
          if (t === 'li') {
            popTo(j, at, -1);
            return;
          }
          if (SPECIAL.has(t) && t !== 'address' && t !== 'div' && t !== 'p') return;
        }
        return;
      case 'dd':
      case 'dt':
        for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
          const t = (stack[j] as HNode).tag;
          if (t === 'dd' || t === 'dt') {
            popTo(j, at, -1);
            return;
          }
          if (SPECIAL.has(t) && t !== 'address' && t !== 'div' && t !== 'p') return;
        }
        return;
      case 'tr':
        closeNearest(TR, ROW_STOP, at);
        if (top().tag === 'table') implied('tbody', at);
        return;
      case 'td':
      case 'th':
        closeNearest(CELL, CELL_STOP, at);
        if (top().tag === 'table') implied('tbody', at);
        if (TABLE_PARTS.has(top().tag)) implied('tr', at);
        return;
      case 'thead':
      case 'tbody':
      case 'tfoot':
      case 'caption':
      case 'colgroup':
        for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
          const t = (stack[j] as HNode).tag;
          if (t === 'table') {
            popTo(j + 1, at, -1);
            return;
          }
          if (!SECTION_PARTS.has(t)) return;
        }
        return;
      case 'option':
        if (top().tag === 'option') popTo(stack.length - 1, at, -1);
        return;
      case 'optgroup':
        if (top().tag === 'option') popTo(stack.length - 1, at, -1);
        if (top().tag === 'optgroup') popTo(stack.length - 1, at, -1);
        return;
      default:
        if (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(top().tag)) popTo(stack.length - 1, at, -1);
    }
  };

  const headingLevel = (name: string, role: string, ariaLevel: string): number => {
    if (name === 'h1') return 1;
    if (name === 'h2') return 2;
    if (name === 'h3') return 3;
    if (role !== 'heading') return 0;
    if (ariaLevel === '') return 2;
    return ariaLevel === '1' ? 1 : ariaLevel === '2' ? 2 : ariaLevel === '3' ? 3 : 0;
  };

  /** 開始タグ。戻り値：要素を開いたまま（子を持ちうる）か */
  const openTag = (
    name: string,
    start: number,
    end: number,
    id: string,
    cls: readonly string[],
    role: string,
    ariaLevel: string,
    selfClose: boolean,
    sid: string,
  ): boolean => {
    if (tmpl > 0) {
      if (name === 'template') tmpl++;
      return false;
    }
    if (name === 'html' && foreign === 0 && stack.length === 1 && !bodyStarted) {
      root.start = start;
      root.id = id;
      root.cls = cls;
      return false;
    }
    if (name === 'head' && foreign === 0) {
      if (!bodyStarted && !head) {
        head = makeNode('head', root, start, id, cls);
        push(head);
      }
      return false;
    }
    if (name === 'body' && foreign === 0) {
      startBody(start, id, cls);
      return false;
    }
    if (!bodyStarted) {
      if (HEAD_TAGS.has(name) && foreign === 0) {
        if (!head) {
          head = makeNode('head', root, start, '', []);
          push(head);
        }
      } else startBody(start);
    }
    const isForeignEl = foreign > 0 || name === 'svg' || name === 'math';
    if (!isForeignEl) prepare(name, start);
    const node = makeNode(name, top(), start, id, cls);
    if (name === 'section' && foreign === 0 && cls.includes('slide'))
      node.slideId = SLIDE_ID.test(sid) ? sid : SLIDE_ID.test(id) ? id : '';
    const closed = VOID.has(name) ? !isForeignEl : selfClose && isForeignEl;
    // 見出し・文字を数えない要素
    if (!closed || name === 'br') {
      if (hd && name === hd.name && !closed) hd.depth++;
      if (hd && name === 'br' && hd.buf && !hd.buf.endsWith(' ')) hd.buf += ' ';
    }
    if (!closed) {
      const level = foreign === 0 || name === 'svg' ? headingLevel(name, role, ariaLevel) : 0;
      if (level > 0 && !(hd && name === hd.name)) {
        finishHeading();
        hd = { name, depth: 1, level, at: start, buf: '' };
      }
      if (skipDepth === 0) {
        if ((foreign === 0 && NO_TEXT.has(name)) || (foreign > 0 && NO_TEXT_SVG.has(name))) {
          skipName = name;
          skipDepth = 1;
        }
      } else if (name === skipName) skipDepth++;
    }
    if (closed) {
      node.end = end;
      return false;
    }
    push(node);
    if (name === 'template') tmpl = 1;
    return true;
  };

  /** 終了タグ（`start`〜`end`） */
  const closeTag = (name: string, start: number, end: number): void => {
    if (tmpl > 0) {
      if (name !== 'template') return;
      if (--tmpl > 0) return;
    }
    if (name === 'body' || name === 'html') return; // 終了タグのあとも、中身は body に入る
    if (name === 'head') {
      closeHead(start);
      return;
    }
    if (hd && name === hd.name && --hd.depth <= 0) finishHeading();
    if (skipDepth > 0 && name === skipName) skipDepth--;
    for (let j = stack.length - 1; j >= Math.max(1, stack.length - SCAN); j--) {
      const t = (stack[j] as HNode).tag;
      if (t === name) {
        popTo(j, start, end);
        return;
      }
      if (END_STOP.has(t) && !END_STOP.has(name)) return; // 表の外の要素は、表の中の終了タグで、閉じない
    }
  };

  // ---- 走査 ----
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) text(i, textEnd);
    if (lt < 0) break;
    i = lt;
    const c1 = html.charCodeAt(i + 1);
    if (c1 === 33 /* ! */) {
      if (html.startsWith('<!--', i)) {
        if (html.startsWith('>', i + 4)) i += 5;
        else if (html.startsWith('->', i + 4)) i += 6;
        else {
          const j = html.indexOf('-->', i + 4);
          i = j < 0 ? n : j + 3;
        }
      } else {
        const j = html.indexOf('>', i + 2);
        i = j < 0 ? n : j + 1;
      }
      continue;
    }
    if (c1 === 63 /* ? */) {
      const j = html.indexOf('>', i + 2);
      i = j < 0 ? n : j + 1;
      continue;
    }
    if (c1 === 47 /* / */) {
      const c2 = html.charCodeAt(i + 2);
      if (!isAlpha(c2)) {
        // `</>`・`</ …>` ：なかったものとして飛ばす（`</>` は何も出さない。それ以外は、ブラウザではコメント）
        const j = html.indexOf('>', i + 2);
        i = j < 0 ? n : j + 1;
        continue;
      }
      let j = i + 2;
      while (j < n && !isNameEnd(html.charCodeAt(j))) j++;
      const name = html.slice(i + 2, j).toLowerCase();
      const gt = html.indexOf('>', j);
      const end = gt < 0 ? n : gt + 1;
      closeTag(name, i, end);
      i = end;
      continue;
    }
    if (!isAlpha(c1)) {
      // 単なる `<`（文字）
      text(i, i + 1);
      i++;
      continue;
    }
    // 開始タグ
    let j = i + 1;
    while (j < n && !isNameEnd(html.charCodeAt(j))) j++;
    const name = html.slice(i + 1, j).toLowerCase();
    let id = '';
    let cls: string[] = [];
    let role = '';
    let ariaLevel = '';
    let sid = '';
    let selfClose = false;
    let closedTag = false;
    while (j < n) {
      let c = html.charCodeAt(j);
      while (j < n && (isSpace(c) || c === 47)) {
        if (c === 47 && html.charCodeAt(j + 1) === 62) break;
        j++;
        c = html.charCodeAt(j);
      }
      if (j >= n) break;
      if (c === 62) {
        j++;
        closedTag = true;
        break;
      }
      if (c === 47) {
        selfClose = true;
        j += 2;
        closedTag = true;
        break;
      }
      // 属性の名前
      const a0 = j;
      j++; // 先頭の `=` も、名前の一部（仕様どおり）
      while (j < n) {
        c = html.charCodeAt(j);
        if (isSpace(c) || c === 47 || c === 62 || c === 61) break;
        j++;
      }
      const an = j - a0 <= 13 ? html.slice(a0, j).toLowerCase() : '';
      while (j < n && isSpace(html.charCodeAt(j))) j++;
      let value = '';
      if (html.charCodeAt(j) === 61) {
        j++;
        while (j < n && isSpace(html.charCodeAt(j))) j++;
        const q = html.charCodeAt(j);
        if (q === 34 || q === 39) {
          const close = html.indexOf(q === 34 ? '"' : "'", j + 1);
          const v1 = close < 0 ? n : close;
          if (an) value = html.slice(j + 1, v1);
          j = close < 0 ? n : close + 1;
        } else {
          const v0 = j;
          while (j < n && !isSpace(html.charCodeAt(j)) && html.charCodeAt(j) !== 62) j++;
          if (an) value = html.slice(v0, j);
        }
      }
      if (an === 'id') id = value;
      else if (an === 'class') cls = value.split(/\s+/).filter(Boolean);
      else if (an === 'role') role = value;
      else if (an === 'aria-level') ariaLevel = value;
      else if (an === 'data-slide-id') sid = value;
    }
    if (!closedTag) {
      i = n; // 閉じていないタグ：残りは、タグの中（ブラウザも、文書の終わりまでタグの中として捨てる）
      continue;
    }
    const opened = openTag(name, i, j, id, cls, role, ariaLevel, selfClose, sid);
    i = j;
    if (RAW.has(name) && !selfClose) {
      // 中身が、タグを含まない文字：終了タグまで飛ばす
      const re = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
      re.lastIndex = i;
      const m = re.exec(html);
      const contentEnd = m ? m.index : n;
      if ((name === 'xmp' || (name === 'title' && foreign === 0)) && bodyStarted && opened) text(i, contentEnd);
      i = contentEnd;
      if (m) {
        const gt = html.indexOf('>', i);
        const end = gt < 0 ? n : gt + 1;
        closeTag(name, i, end);
        i = end;
      }
    }
  }
  // 文書の終わりで、開いているものを閉じる
  finishHeading();
  popTo(1, n, -1);
  root.cTo = len;
  root.end = n;

  let cs = '';
  for (let a = 0; a < len; a += 16384)
    cs += String.fromCharCode.apply(null, codes.subarray(a, Math.min(len, a + 16384)) as unknown as number[]);
  return { html, lineStarts: lineStartsOf(html), cs, starts, ents, headings, byTag };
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
    (h) => own.includes(h) || h.includes(own) || (!strict && similarity(head, h.slice(0, EXCERPT)) >= SAME_BLOCK),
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

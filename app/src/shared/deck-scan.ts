// 規約の検出（親が「スライドのあるページ」を決める）：HTML のソースの字句の検査（`scanDeck`・`hasDeck`）。純粋・依存なし。
// スライドの数え方（`SLIDE_RULE`・`SLIDES_MAX`）は `slides.ts`（枠の中の橋と同じ規則）。ソースの読み取り器（`html-index.ts`）と、中身が文字として扱われる要素の集合（`RAW_TEXT_ELEMENTS`）を共有する。

import { has } from './frame-check';
import { SLIDES_MAX } from './slides';

/** 「このページを、スライドとして扱う」最小の枚数（1 枚だけなら、スライドではない） */
const DECK_MIN_SLIDES = 2;

/**
 * スクリプトありの文書（枠）で、中身が要素にならず文字として扱われる要素（終了タグまで、そのまま）。枠の `querySelectorAll('section.slide')` が数えないものを、数えない（`scanDeck`）。
 * `html-index.ts` の読み取り器も、同じ集合で中身を飛ばす（食い違うと、`hasDeck` と `where` の数え方が違う）
 */
export const RAW_TEXT_ELEMENTS = [
  'script',
  'style',
  'textarea',
  'title',
  'noscript',
  'iframe',
  'noembed',
  'noframes',
  'xmp',
] as const;
const RAW_END: Record<string, RegExp> = Object.fromEntries(
  RAW_TEXT_ELEMENTS.map((name) => [name, new RegExp(`</${name}[\\s/>]`, 'gi')]),
);
const TEMPLATE_TAG = /<(\/?)template(?=[\s/>])/gi;
const WS = /[\s/]/;

/** 開始タグの、属性（名前は小文字・値はそのまま。同じ名前は、最初のもの）。`nameEnd`：タグ名の終わりの位置。終わりの位置（`>` の次）も返す。閉じていなければ、`end` は長さ */
function readTag(src: string, nameEnd: number): { attrs: Map<string, string>; end: number } {
  const attrs = new Map<string, string>();
  let p = nameEnd;
  const n = src.length;
  while (p < n) {
    while (p < n && WS.test(src[p] as string)) p++;
    if (p >= n) break;
    if (src[p] === '>') return { attrs, end: p + 1 };
    const ns = p;
    while (p < n && !WS.test(src[p] as string) && src[p] !== '=' && src[p] !== '>') p++;
    const name = src.slice(ns, p).toLowerCase();
    while (p < n && /\s/.test(src[p] as string)) p++;
    let value = '';
    if (src[p] === '=') {
      p++;
      while (p < n && /\s/.test(src[p] as string)) p++;
      const q = src[p];
      if (q === '"' || q === "'") {
        const close = src.indexOf(q, p + 1);
        const stop = close === -1 ? n : close;
        value = src.slice(p + 1, stop);
        p = close === -1 ? n : close + 1;
      } else {
        const vs = p;
        while (p < n && !/[\s>]/.test(src[p] as string)) p++;
        value = src.slice(vs, p);
      }
    }
    if (name && !attrs.has(name)) attrs.set(name, value);
  }
  return { attrs, end: n };
}

/**
 * ソースの字句の検査で、スライドの枚数（`SLIDE_RULE`：`section.slide`・入れ子は外側だけ・200 まで）と、`data-no-deck`（`<html>`・`<body>`）を数える。
 * **実行時に作られるもの・コメント・`script`・`style`・`textarea`・`title`・`noscript`・`iframe`・`xmp`・`noembed`・`noframes`・`template` の中は、数えない**。`hidden`・`display:none` のスライドは、数える（橋の `querySelectorAll` と同じ）。
 * `class` は、空白で区切った語に `slide` がある（大文字・小文字を区別する：セレクターと同じ）。タグ名・属性名は、大文字・小文字を区別しない
 */
export function scanDeck(source: string): { slides: number; noDeck: boolean } {
  let slides = 0;
  let noDeck = false;
  const stack: boolean[] = []; // 開いている `section`（真＝`section.slide`）
  let open = 0; // 開いている `section.slide` の数
  const n = source.length;
  let i = 0;
  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt === -1 || lt + 1 >= n) break;
    const c = source[lt + 1] as string;
    if (c === '!') {
      if (source.startsWith('<!--', lt)) {
        const close = source.indexOf('-->', lt + 4);
        i = close === -1 ? n : close + 3;
      } else {
        const close = source.indexOf('>', lt + 2);
        i = close === -1 ? n : close + 1;
      }
      continue;
    }
    if (c === '?') {
      const close = source.indexOf('>', lt + 2);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (c === '/') {
      const m = /^<\/([A-Za-z][^\s/>]*)/.exec(source.slice(lt, lt + 40));
      const close = source.indexOf('>', lt + 2);
      i = close === -1 ? n : close + 1;
      if (m && (m[1] as string).toLowerCase() === 'section' && stack.length > 0 && stack.pop()) open--;
      continue;
    }
    if (!/[A-Za-z]/.test(c)) {
      i = lt + 1;
      continue;
    }
    let ne = lt + 1;
    while (ne < n && !/[\s/>]/.test(source[ne] as string)) ne++;
    const name = source.slice(lt + 1, ne).toLowerCase();
    const { attrs, end } = readTag(source, ne);
    i = end;
    if (has.call(RAW_END, name)) {
      const re = RAW_END[name] as RegExp;
      re.lastIndex = end;
      const m = re.exec(source);
      if (!m) break;
      i = m.index; // 終了タグは、通常の走査で読む
    } else if (name === 'template') {
      let depth = 1;
      TEMPLATE_TAG.lastIndex = end;
      for (let m = TEMPLATE_TAG.exec(source); m; m = TEMPLATE_TAG.exec(source)) {
        depth += m[1] ? -1 : 1;
        if (depth === 0) break;
      }
      if (depth > 0) break;
      i = TEMPLATE_TAG.lastIndex;
      const close = source.indexOf('>', i);
      i = close === -1 ? n : close + 1;
    } else if (name === 'section') {
      const isSlide = (attrs.get('class') ?? '').split(/[\t\n\f\r ]+/).includes('slide');
      if (isSlide && open === 0 && slides < SLIDES_MAX) slides++;
      stack.push(isSlide);
      if (isSlide) open++;
    } else if ((name === 'html' || name === 'body') && attrs.has('data-no-deck')) noDeck = true;
  }
  return { slides, noDeck };
}

/** このソース（HTML のページの最新版）が、「スライドのあるページ」か：スライドが 2 枚以上で、`data-no-deck` がない。**ソースの字句の検査**（実行時に作られた `section.slide` は、数えない） */
export function hasDeck(source: string): boolean {
  const d = scanDeck(source);
  return d.slides >= DECK_MIN_SLIDES && !d.noDeck;
}

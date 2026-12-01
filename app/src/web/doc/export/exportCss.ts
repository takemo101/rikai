// HTML の書き出し：CSS。**画面の CSS を、手で写さない**：画面に読み込んだ CSS（`document.styleSheets`：app.css・htmlapp.css・KaTeX の CSS …）から、
// **書き出す文書の要素に、実際に当たる規則だけ**を取る（その文書に対して `querySelector` で確かめる）。画面の本文（`.md`・`#article`）の規則を直せば、書き出しにも、そのまま効く（ドリフトしない）。
// 外観（ライト・ダーク）は、画面と同じ：`:root` の色のトークンは、`light-dark()` と `color-scheme: light dark` なので、書き出した文書は、OS の設定に従う。
import { WIDE_MIN } from './exportScript';

/** 書き出す本文の幅（px）：生成する CSS の `#article`・`.rk-toc` の `max-width`、および html-app の枠の高さを測る幅（`exportPage.ts`）。画面側の列幅（`#article` の幅）とは、別の値 */
export const ARTICLE_WIDTH = 720;

// 取らないもの：`@media print`（印刷は、ブラウザに任せる）・`@font-face`（KaTeX のフォントは、`data:` にして、別に入れる：`interact/katexFonts.ts`）・`cursor`（押しても何も起きない：`zoom-in` を出さない）。
// 画面にだけ要る規則は、当たる要素が書き出した文書にないので、自然に外れる（コメントの強調・番号・差分の印・上のバー …）。

/** 括弧・引用符の外の `sep` で切る（`a, :is(b, c)` や `url("data:…;…")` の中で、切らない） */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out;
}

// 疑似要素・利用者の操作で変わる状態は、要素に当たるかの判定からは、外す（`.md a:hover` は、`.md a` が当たれば、取る）
const PSEUDO_ELEMENT = /::?(?:before|after|first-line|first-letter)\b|::[\w-]+(?:\([^)]*\))?/g;
// `[data-theme=…]`：画面が、利用者の選びで付ける属性。書き出した文書は、ボタンで付ける（ホストのスクリプト）ので、いまは付いていなくても、その規則は取る（判定からは外す）
const THEME_ATTR = /\[data-theme(?:=(?:"[^"]*"|'[^']*'|[\w-]+))?\]/g;
const DYNAMIC_STATE = /:(?:hover|active|focus-visible|focus-within|focus|visited|link|target)\b/g;

/** セレクタ（1 つ）が、`doc` の要素に当たるか */
function matches(doc: Document, selector: string): boolean {
  const testable = selector.replace(PSEUDO_ELEMENT, '').replace(DYNAMIC_STATE, '').replace(THEME_ATTR, '').trim();
  if (!testable || /[>+~]$/.test(testable)) return false;
  try {
    return doc.querySelector(testable) !== null;
  } catch {
    return false; // 判定できないセレクタ（古い構文など）は、取らない
  }
}

const isGroup = (r: CSSRule): r is CSSGroupingRule => 'cssRules' in r && !('selectorText' in r);

/**
 * `rules` のうち、`doc` の要素に当たる規則だけを、CSS の文字にする。
 * `@media`・`@supports`・`@container`・`@layer` の中も、同じ（当たる規則が残れば、その条件ごと）。`@media print`・`@font-face`・`@keyframes` は、取らない
 */
export function pruneCss(rules: Iterable<CSSRule>, doc: Document): string {
  let out = '';
  for (const rule of rules) {
    if ('selectorText' in rule) {
      const r = rule as CSSStyleRule;
      const kept = splitTop(r.selectorText, ',').filter((s) => matches(doc, s));
      // 宣言から `cursor` を除く（書き出した文書では、押しても何も起きない：`zoom-in` を出さない）
      const decls = kept.length
        ? splitTop(r.style.cssText, ';')
            .filter((d) => d.trim() && !/^\s*cursor\s*:/i.test(d))
            .join(';')
        : '';
      if (decls) out += `${kept.map((s) => s.trim()).join(',')}{${decls}}`;
    } else if (isGroup(rule)) {
      const head = rule.cssText.slice(0, rule.cssText.indexOf('{')).trim();
      if (/^@media\b[^{]*\bprint\b/i.test(head)) continue;
      const inner = pruneCss(Array.from(rule.cssRules), doc);
      if (inner) out += `${head}{${inner}}`;
    }
  }
  return out;
}

/** 画面に読み込んだ CSS の規則（読めない CSS〔外のもの〕は、飛ばす） */
export function pageRules(sheets: Iterable<CSSStyleSheet> = document.styleSheets): CSSRule[] {
  const rules: CSSRule[] = [];
  for (const sheet of sheets) {
    try {
      rules.push(...Array.from(sheet.cssRules));
    } catch {
      // 読めない CSS（外のもの）は、飛ばす
    }
  }
  return rules;
}

/** 固定のボタン（右上の外観・左上の目次）の、共通の見た目：36×36px（押す場所は 32px 以上）・画面のトークン */
const BUTTON_LOOK =
  'position:fixed;top:12px;z-index:30;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:1px solid var(--line-strong);border-radius:var(--r);background:var(--card);color:var(--ink);cursor:pointer';

/**
 * 書き出し専用の CSS（これだけは、手で書く：画面にない「ふつうのページ」の枠・外観のボタン）。画面の規則のあとに置く（同じ強さなら、こちらが勝つ）。
 * - 本文の幅：画面の本文と同じ（760px の列から、番号の丸の置き場 40px を除いた 720px）。書体・文字の大きさは、既定（表示の設定〔F66〕は、反映しない）。上の余白は、固定のボタン（右上）の分
 * - ライト・ダークの両方で描いた図（`rk-light`・`rk-dark`）・ボタンの太陽／月：**`data-theme` の有効な値**で切り替える。`data-theme` がなければ OS の設定（`prefers-color-scheme`）。
 *   OS がダークでも、利用者がライトを選べば（`data-theme="light"`）ライト：`:root:not([data-theme=light]) …` で、OS の設定を外す
 * - ボタン：右上に固定・36×36px・フォーカスの輪（外観：右端／「Markdown をダウンロード」：その左 8px。スクリプトが動くときだけ出す）。**印刷では隠す**（`@media print`：本文の印刷の CSS は、入れない）
 */
export const EXPORT_CSS = [
  'html,body{height:auto;min-height:100%}',
  'body{margin:0;padding:56px 24px 96px}',
  `#article{max-width:${ARTICLE_WIDTH}px;margin:0 auto;padding:0}`,
  '@media (max-width:760px){body{padding:56px 12px 72px}}',
  '.rk-dark,.rk-moon{display:none}',
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light,:root:not([data-theme=light]) .rk-sun{display:none}:root:not([data-theme=light]) .rk-dark{display:block}:root:not([data-theme=light]) .rk-moon{display:block}}',
  ':root[data-theme=dark] .rk-light,:root[data-theme=dark] .rk-sun{display:none}',
  ':root[data-theme=dark] .rk-dark,:root[data-theme=dark] .rk-moon{display:block}',
  `.rk-theme{${BUTTON_LOOK};right:12px;display:flex}`,
  '.rk-theme:hover{background:var(--hover)}',
  '.rk-theme:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  `.rk-mdbtn{${BUTTON_LOOK};right:56px;display:none}`,
  '.rk-js .rk-mdbtn{display:flex}',
  '.rk-mdbtn:hover{background:var(--hover)}',
  '.rk-mdbtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '@media print{.rk-theme,.rk-mdbtn{display:none!important}}',
].join('');

/** サイドバーの幅（px） */
const TOC_W = 272;

/**
 * 左サイドバーの目次の CSS（**サイドバーがある文書にだけ**入れる）。色・文字・形は、画面のトークン（`--surface`・`--line`・`--accent` …）：ライト・ダークは、本文と同じ仕組みで、切り替えボタンに追従する。
 * **三つの状態**：
 *  - 広い窓（`WIDE_MIN` 以上）：左に固定・独立してスクロール・本文は、その右（`main` の左の余白）。閉じると、本文が中央へ（`rk-toc-closed`：スクリプトが付ける）。
 *  - 狭い窓＋スクリプトあり（`rk-js`）：既定で閉じたドロワー（左から出る・背景を暗く：`rk-toc-open`）。`visibility` で、閉じている間は、Tab・読み上げの対象から外す。
 *  - **スクリプトなし**（`rk-js` がない）：広い窓は、開いたまま。狭い窓は、本文の上に、ふつうの箱として並べる（高さの上限つき・中でスクロール）：開閉のボタンは、効かないので、出さない。
 * 強調（`aria-current=location`）は、太字＋左の線＋薄い地：色だけにしない。見出しへの移動は、`scroll-margin-top`（固定のボタンに隠れない）・なめらか（`prefers-reduced-motion` のときは、即時）。
 */
export const TOC_CSS = [
  `.rk-tocbtn{${BUTTON_LOOK};left:12px;display:none}`,
  '.rk-js .rk-tocbtn{display:flex}',
  '.rk-tocbtn:hover{background:var(--hover)}',
  '.rk-tocbtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '#article :is(h1,h2,h3){scroll-margin-top:64px}',
  '[tabindex="-1"]:focus{outline:none}',
  '@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}',
  '.rk-skip{position:fixed;left:60px;top:-100px;z-index:40;padding:8px 14px;border:1px solid var(--line-strong);border-radius:var(--r);background:var(--card);color:var(--ink);font:600 13px/1.4 var(--font);text-decoration:none}',
  '.rk-skip:focus{top:12px;outline:2px solid var(--accent);outline-offset:2px}',
  `.rk-toc{max-width:${ARTICLE_WIDTH}px;margin:0 auto 24px;padding:12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--surface);max-height:40vh;overflow:auto;font:13px/1.5 var(--font)}`,
  '.rk-toc-head{display:flex;align-items:center;min-height:36px;padding:0 4px 4px}',
  '.rk-js .rk-toc-head{padding-left:48px}',
  '.rk-toc-title{margin:0;font-size:13px;font-weight:600;line-height:1.45;color:var(--ink);overflow-wrap:anywhere}',
  '.rk-toc-label{margin:10px 0 4px;padding:0 10px;font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--muted)}',
  '.rk-toc-list{margin:0;padding:0;list-style:none}',
  '.rk-toc-a{display:block;min-height:28px;padding:5px 10px;border-left:2px solid transparent;border-radius:0 var(--r-s) var(--r-s) 0;color:var(--ink-2);font-size:13px;line-height:1.5;text-decoration:none;overflow-wrap:anywhere}',
  '.rk-toc-a[data-lv="1"]{padding-left:24px}',
  '.rk-toc-a[data-lv="2"]{padding-left:38px;font-size:12px;color:var(--muted)}',
  '.rk-toc-a:hover{background:var(--hover);color:var(--ink)}',
  '.rk-toc-a:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  '.rk-toc-a[aria-current=location]{border-left-color:var(--accent);background:var(--accent-soft);color:var(--accent-ink);font-weight:600}',
  '.rk-backdrop{display:none;position:fixed;inset:0;z-index:15;background:var(--scrim)}',
  `@media (min-width:${WIDE_MIN}px){.rk-has-toc .rk-toc{position:fixed;top:0;left:0;bottom:0;z-index:20;width:${TOC_W}px;max-width:none;max-height:none;margin:0;padding:12px 8px 24px 10px;border:0;border-right:1px solid var(--line);border-radius:0;overscroll-behavior:contain}.rk-has-toc main{margin-left:${TOC_W}px}.rk-has-toc.rk-toc-closed .rk-toc{display:none}.rk-has-toc.rk-toc-closed main{margin-left:0}.rk-backdrop{display:none!important}}`,
  `@media not all and (min-width:${WIDE_MIN}px){.rk-js .rk-toc{position:fixed;top:0;left:0;bottom:0;z-index:20;width:min(320px,calc(100vw - 64px));max-width:none;max-height:none;margin:0;padding:12px 8px 24px 10px;border:0;border-right:1px solid var(--line);border-radius:0;overscroll-behavior:contain;transform:translateX(-102%);visibility:hidden}.rk-js.rk-toc-open .rk-toc{transform:none;visibility:visible;box-shadow:0 0 24px rgba(0,0,0,.25)}.rk-js.rk-toc-open .rk-backdrop{display:block}}`,
  `@media not all and (min-width:${WIDE_MIN}px) and (prefers-reduced-motion:no-preference){.rk-js .rk-toc{transition:transform .18s ease,visibility 0s linear .18s}.rk-js.rk-toc-open .rk-toc{transition:transform .18s ease,visibility 0s}}`,
  '@media print{.rk-tocbtn,.rk-toc,.rk-backdrop,.rk-skip{display:none!important}.rk-has-toc main{margin-left:0!important}}',
].join('');

/** 完全な HTML のページの書き出しの幅の上限（px）：画面の本文の上限（`#article.htmlpage`）と同じ。枠の高さを測る幅（`exportPage.ts`）も、これ */
export const PAGE_WIDTH = 1280;

/**
 * 完全な HTML のページの書き出し専用の CSS（`EXPORT_CSS` のあとに置く：外観・ダウンロードのボタンは、それをそのまま使う）。ページの枠は、本文の列いっぱい（上限 `PAGE_WIDTH`・中央）。枠の線・角・地は、画面の規則（`.htmlpage .appframe`）が効く。
 * 下の余白は、本文の `96px` を詰める（枠のあとに、続く本文がない）。
 */
export const PAGE_EXPORT_CSS = [
  `#article.htmlpage{max-width:${PAGE_WIDTH}px;margin:0 auto;padding:0}`,
  'body{padding-bottom:24px}',
  '@media (max-width:760px){body{padding-bottom:16px}}',
].join('');

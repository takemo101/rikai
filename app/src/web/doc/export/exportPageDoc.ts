// 完全な HTML のページ（`PageInfo.kind` が `html`）の書き出し（F71）：書き出す文書の組み立てと、書き出した文字列の検査。**隔離した `iframe` のまま**入れる（ページの HTML を、書き出した文書に直接入れない：
// `file://` で開くと、AI の JavaScript が、隔離なしで、動いてしまう）。中身は、画面の枠と同じ：サーバーが `vN.html` を読んで配る文書（`/appframe/…/page`：橋・土台のスタイル・AI の HTML）に、CSP の `<meta>` を足したもの
// （`exportFrames.ts` の `frameSrcdoc`）を `srcdoc` に入れ、`sandbox="allow-scripts"`（`allow-same-origin` なし）で包む。書き出した文書（ホスト）にも、CSP の `<meta>`（`HOST_CSP`）を入れる。
// 文書の形：右上に、外観のボタン・「HTML のソースをダウンロード」のボタン → `<main><article id="article" class="htmlpage">` の中に、枠が 1 つだけ（目次・コメント・印・番号は、入れない）。元の HTML のソースは、
// `<template id="rk-src">` の中に、**base64 の文字**として入れる（HTML として解釈される文字が、そもそもなく、シリアライズ・再解釈で変わらない：バイト単位で元のとおり）。
// **安全（N1・N3）**：ホストのスクリプトは、`exportPageScript.ts` の定数（`PAGE_HOST_SCRIPT`）と完全に一致する 1 つだけ。資料の `<script>`・`</body>` のあとの `<script>`・資料自身の CSP の `<meta>`・`<base>`・`</template>`・`</script>` は、
// すべて `srcdoc`（属性の値：`outerHTML` が `&`・`"` を escape する）の中の文字で、書き出した文書の構造に出ない。`auditPageExport` が、書き出した文字列を、読む側と同じ読み方で、もう一度解釈して、これを確かめる。
import { APP_NOTICE } from '../../htmlapp/appName';
import { auditBody, auditHead, downloadIcon, iconButton, isBase64, newDocument, themeButton } from './exportHtml';
import { PAGE_HOST_SCRIPT, SRC_BUTTON_ID, SRC_TEMPLATE_ID } from './exportPageScript';

export interface PageDocumentParts {
  /** `<title>`（ページの題。`textContent` で入れる） */
  title: string;
  /** `<meta name="generator">` の中身（`rikai <版>`） */
  generator: string;
  /** ホストの CSP（`exportFrames.ts` の `HOST_CSP`） */
  csp: string;
  /** 枠の置き場（`frameBlock` の出力：`.appview` > `.appscale` > iframe） */
  frame: HTMLElement;
  /** 元の HTML のソース（`vN.html` と同じ中身）。`name`：ダウンロードのファイル名（`htmlFileName`）・`base64`：UTF-8 の base64（空のソースは、空文字） */
  source: { name: string; base64: string };
}

/** ダウンロードのファイル名の形（`htmlFileName` が作る：英数字とハイフンだけ・`.html`）。`auditPageExport` も、同じ形を要求する */
const SRC_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*\.html$/;

/**
 * 書き出す文書（`Document`）を作る：骨組み（`newDocument`）→ `<body>` に、外観のボタン・ソースのダウンロードのボタン・`<main><article id="article" class="htmlpage">枠</article></main>`・ソースの `<template>`。
 * `<style>` は、まだ入れない（CSS は、この文書の要素に当たる規則だけを取るので、仕上がった DOM が要る）
 */
export function buildPageDocument(parts: PageDocumentParts): Document {
  if (!SRC_NAME.test(parts.source.name)) throw new Error('ファイル名の形が、想定と違います');
  const doc = newDocument(parts, PAGE_HOST_SCRIPT);
  const art = doc.createElement('article');
  art.id = 'article';
  art.className = 'htmlpage';
  art.append(doc.importNode(parts.frame, true));
  const main = doc.createElement('main');
  main.append(art);
  // ボタンの見た目・位置は、Markdown の書き出しの「ダウンロード」と同じ（`rk-mdbtn`：スクリプトが動くときだけ出す）
  const button = iconButton(doc, SRC_BUTTON_ID, 'rk-mdbtn', 'HTML のソースをダウンロード', downloadIcon(doc));
  button.title = `HTML のソースをダウンロード：元の HTML を ${parts.source.name} として保存します（スクリプトを含みます：ファイルを直接開くと、隔離されずに動きます）`;
  const tpl = doc.createElement('template');
  tpl.id = SRC_TEMPLATE_ID;
  tpl.setAttribute('data-filename', parts.source.name);
  tpl.content.append(doc.createTextNode(parts.source.base64));
  doc.body.append(themeButton(doc), button, main, tpl);
  return doc;
}

/** 枠の `title`（読み上げ）：ページの題と、隔離の注意 */
export const pageFrameTitle = (title: string): string => `ページ「${title}」（${APP_NOTICE}）`;

/** 指示（`name`）が、値（`value`）だけを持つ（`;` で区切った指示の 1 つとして） */
const directive = (name: string, value: string): RegExp => new RegExp(`(?:^|;)\\s*${name}\\s+${value}\\s*(?:;|$)`, 'i');

/**
 * 枠の `srcdoc` の CSP の `<meta>` が、**外へ出る道を、すべて止めている**こと：通信（`connect-src`）に加えて、既定（`default-src`）・画像・フォントは `data:` だけ・入れ子の枠・`object`・`<base>`・フォームの送信。
 * サーバーが配る枠の応答の CSP（`APP_CSP`）から、`<meta>` で効く指示を、そのまま取ったもの（`metaCsp`）：1 つでも欠けるのは、緩められたしるし
 */
export const PAGE_FRAME_CSP: readonly RegExp[] = [
  directive('default-src', "'none'"),
  directive('img-src', 'data:'),
  directive('font-src', 'data:'),
  directive('frame-src', "'none'"),
  directive('object-src', "'none'"),
  directive('base-uri', "'none'"),
  directive('form-action', "'none'"),
];

/**
 * 書き出した HTML のページ（文字列）の検査。問題の説明を返す（空なら、安全）。**説明に、文書の中身を入れない**（N6）。`auditExport`（Markdown の書き出し）と、骨組み・枠・属性の検査を共有する
 * （`auditHead`・`auditBody`）：ホストのスクリプトは、`PAGE_HOST_SCRIPT` と完全に一致する 1 つだけ・CSP・外を読む参照・イベント属性・`<iframe>` が `sandbox="allow-scripts"` だけ・`srcdoc` だけ。
 * それに加えて、このページの書き出しの形：枠が**ちょうど 1 つ**（自動の高さ）・その `srcdoc` の CSP が、外へ出る道をすべて止めている（`PAGE_FRAME_CSP`）・ソースの `<template>` が固定の形・ボタンと対・
 * Markdown の書き出しの印（`data-rk-asset`・`rk-md`・目次）がない
 */
export function auditPageExport(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const problems = new Set<string>();
  auditHead(doc, problems, PAGE_HOST_SCRIPT);
  // ソース：固定の `<template>` が 1 つだけ（`body` の直下・属性は id と data-filename だけ・中身は base64 の文字だけ）。ボタンと対（どちらかだけ、は拒む）
  const tpls = doc.querySelectorAll('template');
  const src = doc.getElementById(SRC_TEMPLATE_ID);
  if (tpls.length !== 1 || !src || src.tagName !== 'TEMPLATE')
    problems.add('ソースの <template> が、1 つではありません');
  else {
    const tpl = src as HTMLTemplateElement;
    if (
      tpl.getAttributeNames().sort().join(',') !== 'data-filename,id' ||
      tpl.parentElement !== doc.body ||
      tpl.childNodes.length
    )
      problems.add('ソースの <template> の形が、想定と違います');
    if (!SRC_NAME.test(tpl.getAttribute('data-filename') ?? '')) problems.add('ソースのファイル名が、想定と違います');
    if ([...tpl.content.childNodes].some((n) => n.nodeType !== 3) || !isBase64(tpl.content.textContent ?? ''))
      problems.add('ソースの中身が、base64 の文字だけではありません');
  }
  if (doc.querySelectorAll(`#${SRC_BUTTON_ID}`).length !== 1) problems.add('ソースのボタンが、1 つではありません');
  // 枠：ちょうど 1 つ・自動の高さ・`#article.htmlpage` の中
  const frames = doc.querySelectorAll('iframe');
  if (frames.length !== 1) problems.add('枠が、1 つではありません');
  for (const f of frames)
    if (!f.hasAttribute('data-auto') || !f.closest('#article.htmlpage')) problems.add('枠の置き場が、想定と違います');
  // Markdown の書き出しの部品は、ここにない
  if (doc.querySelector('[data-rk-asset], #rk-md, #rk-md-btn, #rk-toc'))
    problems.add('Markdown の書き出しの部品があります');
  auditBody(doc, problems, PAGE_FRAME_CSP);
  return [...problems];
}

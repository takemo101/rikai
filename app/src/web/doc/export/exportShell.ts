// フロー・ボードの書き出し（`exportFlowDom.ts`・`exportBoardDom.ts`）が作る**文書の骨組みの頭と尾**と、その検査（`auditFlowExport.ts`・`auditBoardExport.ts`）の、共通の部分。
// 子の数（フロー 8・ボード 9）・`<style>` の数・定数・`id` は、各書き出しが決める：ここは、順序・値が同じ検査だけ（**文言・条件は、どちらの検査でも同じ**）。
// 標準の書き出し（`exportHtml.ts` の `auditHead`）は、順序（文字コードが先）・子の数を決めない作りが違うので、入れない。スライドの書き出し（`exportStandaloneDoc.ts`）は、文字コードの先頭の 1024 バイトの検査（`auditCharsetWindow`：`exportCommon.ts`）だけ使う。
import { VERSION } from '../../../shared/version';
import { type ExportInfo, el } from './exportChrome';
import { auditCharsetWindow, isCspMeta, metaTag } from './exportCommon';

/** 外へ読みに行く CSS の記述（`url(` は、`#`・`data:` の先だけ許す）・古い実行の記述 */
export const CSS_BAD =
  /@import|expression\(|javascript:|(?<![\w-])behavior\s*:|-moz-binding|url\(\s*(?!["']?(?:data:|#))|(?<![\w-])(?:-webkit-)?(?:image-set|image|src|cross-fade|element|paint)\(/i;

export const kidsOf = (e: Element): Element[] => [...e.children];

/** 空の文書に、`<head>` の最初の 6 つ（CSP・文字コード・viewport・generator・題・スクリプト）と、`<style>`（`[id, 中身]`：順に）を置く。CSP が最初の子・文字コードが 2 番目（検査が、この順を求める） */
export function newExportDoc(
  csp: string,
  title: string,
  script: string,
  styles: ReadonlyArray<readonly [id: string, css?: string]>,
): Document {
  const doc = new DOMParser().parseFromString(
    '<!doctype html><html lang="ja"><head></head><body></body></html>',
    'text/html',
  );
  const scriptEl = el(doc, 'script');
  scriptEl.textContent = script;
  doc.head.append(
    metaTag(doc, { 'http-equiv': 'Content-Security-Policy', content: csp }),
    metaTag(doc, { charset: 'utf-8' }),
    metaTag(doc, { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    metaTag(doc, { name: 'generator', content: `rikai ${VERSION}` }),
    el(doc, 'title', {}, title),
    scriptEl,
    ...styles.map(([id, css]) => el(doc, 'style', { id }, css)),
  );
  return doc;
}

/** `<head>` の最初の 2 つ：CSP の `<meta>` が最初の子で定数（`csp`）と完全に一致・文字コードが 2 番目・先頭の 1024 バイト以内 */
export function auditHeadStart(doc: Document, html: string, csp: string, bad: (s: string) => void): void {
  const [cspMeta, charset] = kidsOf(doc.head);
  if (
    !cspMeta ||
    doc.head.firstChild !== cspMeta ||
    cspMeta.localName !== 'meta' ||
    !isCspMeta(cspMeta) ||
    cspMeta.getAttribute('content') !== csp ||
    cspMeta.getAttributeNames().sort().join() !== 'content,http-equiv'
  )
    bad('CSP の <meta> が、<head> の最初の子ではないか、定数と一致しません');
  if (charset?.localName !== 'meta' || charset.getAttribute('charset') !== 'utf-8' || charset.attributes.length !== 1)
    bad('文字コードの <meta> が、2 番目の子ではありません');
  auditCharsetWindow(html, csp, bad);
}

/** `<head>` の 3〜5 番目（`kids`：`<head>` の子）：viewport・generator（`rikai <版>`）・`<title>`（文書の題） */
export function auditHeadMeta(kids: readonly Element[], info: ExportInfo, bad: (s: string) => void): void {
  const [, , viewport, generator, title] = kids;
  if (
    viewport?.localName !== 'meta' ||
    viewport.getAttributeNames().sort().join() !== 'content,name' ||
    viewport.getAttribute('name') !== 'viewport' ||
    viewport.getAttribute('content') !== 'width=device-width, initial-scale=1'
  )
    bad('viewport の <meta> が、想定と違います');
  if (
    generator?.localName !== 'meta' ||
    generator.getAttributeNames().sort().join() !== 'content,name' ||
    generator.getAttribute('name') !== 'generator' ||
    !/^rikai \S{1,40}$/.test(generator.getAttribute('content') ?? '')
  )
    bad('generator の <meta> が、想定と違います');
  if (title?.localName !== 'title' || title.attributes.length || title.textContent !== info.title)
    bad('<title> が、想定と違います');
}

/**
 * 文書の尾：`<base>`・`<link>`・`<meta refresh>`・コメントがない・`<body>` に属性と余りの要素・文字がない。`<body>` の唯一の子（`<main>` のはず）を返す（余りがあれば、undefined：呼び出し側が、骨組みの違いとして扱う）
 */
export function auditTail(doc: Document, bad: (s: string) => void): Element | undefined {
  if (doc.querySelector('base, link, meta[http-equiv="refresh" i]')) bad('<base>・<link>・<meta refresh> があります');
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  if (comments.nextNode()) bad('コメントがあります');
  const stray = [...doc.body.childNodes].some((n) => n.nodeType !== 1 && !(n.nodeType === 3 && !n.textContent?.trim())); // `</html>` のあとの改行は、パーサーが `<body>` の末尾に入れる：空白だけの文字は、許す
  if (doc.body.attributes.length) bad('<body> の属性が、想定と違います');
  return doc.body.children.length === 1 && !stray ? doc.body.children[0] : undefined;
}

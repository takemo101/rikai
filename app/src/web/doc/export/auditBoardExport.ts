// 書き出したボードの HTML（文字列）の検査（F80）：**読む側（ブラウザ）と同じ読み方**で、もう一度解釈して、文書が規約どおりかを、厳密に調べる。問題の説明を返す（空なら、安全）。**説明に、文書の中身（題・説明・メモ）を入れない**（N6）。
// フローの書き出し（`auditFlowExport`）・スライドの書き出しと同じ流儀：**固定の定数との完全一致**で確かめる。AI の文字が、スクリプト・要素・属性として入る道を、持たない。
//
// ## 検査の中身
//  1. **文書の骨組み**：`<head>` の子は、順に、CSP の `<meta>`（`BOARD_CSP` と完全に一致）・文字コード（先頭の 1024 バイト以内）・viewport・generator・`<title>`・スクリプト（属性なし・`STANDALONE_BOARD_SCRIPT` と完全に一致・文書に 1 つだけ）・
//     画面から取った規則の `<style>`（`url(`〔`#`・`data:` 以外〕・`@import` なし）・定数の `<style>`（`BOARD_STYLE` と完全に一致）・画像の `<style>`（1 行 1 規則：`parseImagesCss`）の 9 つだけ。`<body>` の子は `<main>` の 1 つ。コメントなし・`<base>`・`<link>`・`<meta http-equiv="refresh">` なし。
//  2. **画像**（`data:` は、ここだけ）：画像の `<style>` の各行は、`.rk-im-<番号>{background-image:url(data:image/(png|jpeg|gif|webp);base64,…)}`・番号は 1 から順・本体は base64（4 の倍数）・**先頭のバイトが、宣言した形式**（SVG・形式の偽装は通らない）。
//  3. **本文**（上のバー・左のフレーム一覧・view の切り替え・グリッド・舞台・解説・フィルムの帯）：書き出し（`exportBoardDom.ts`）と**同じ関数で、文書を作り直して**、文書の `<main>` と、文字（`outerHTML`）で突き合わせる。
//     フレームの数・順序・`id`・題・説明・メモ・変更の説明・画像の名前（「画像がありません」の札）・位置の数・大きさは、ボード（`board`）から決まる：**表にない要素・属性・クラスは、1 つも通らない**。
//     画像を入れたか（`rk-im-<番号>` の有無）だけは、文書から読む（読み込めなかった画像は、札になる）：その上で、番号は、`embedPlan`（名前の初出の順・同じ名前は同じ番号）と一致し、画像の `<style>` の規則の数と合う。
import type { Board } from '../../../shared/board';
import { type BoardExportInfo, buildBoardDocument, embedPlan } from './exportBoardDom';
import { STANDALONE_BOARD_SCRIPT } from './exportBoardScript';
import {
  BOARD_CSP,
  BOARD_IMAGES_STYLE_ID,
  BOARD_SCREEN_STYLE_ID,
  BOARD_STYLE,
  BOARD_STYLE_ID,
  parseImagesCss,
} from './exportBoardStyle';
import { isCspMeta } from './exportCommon';

/** ファイルの先頭から、文字コードの `<meta>` までの上限（バイト）：これを超えると、ブラウザが、文字コードを見つけられない */
const CHARSET_WINDOW = 1024;
const HEAD_START = `<head><meta http-equiv="Content-Security-Policy" content="${BOARD_CSP}"><meta charset="utf-8">`;

/** 外へ読みに行く CSS の記述（`url(` は、`#`・`data:` の先だけ許す）・古い実行の記述 */
const CSS_BAD =
  /@import|expression\(|javascript:|(?<![\w-])behavior\s*:|-moz-binding|url\(\s*(?!["']?(?:data:|#))|(?<![\w-])(?:-webkit-)?(?:image-set|image|src|cross-fade|element|paint)\(/i;

const kidsOf = (e: Element): Element[] => [...e.children];

export function auditBoardExport(html: string, board: Board, info: BoardExportInfo): string[] {
  const problems = new Set<string>();
  const bad = (s: string): void => void problems.add(s);
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // ---- 骨組み（head） ----
  if (!html.startsWith('<!doctype html>')) bad('<!doctype html> で始まっていません');
  const root = doc.documentElement;
  if (root.getAttributeNames().join() !== 'lang' || root.getAttribute('lang') !== 'ja')
    bad('<html> の属性が、想定と違います');
  const head = [...doc.head.childNodes];
  const kids = kidsOf(doc.head);
  if (head.length !== 9 || kids.length !== 9)
    bad(
      '<head> の子が、想定の 9 つ（CSP・文字コード・viewport・generator・題・スクリプト・規則・定数のスタイル・画像のスタイル）ではありません',
    );
  const [csp, charset, viewport, generator, title, script, screen, style, images] = kids;
  if (
    !csp ||
    doc.head.firstChild !== csp ||
    csp.localName !== 'meta' ||
    !isCspMeta(csp) ||
    csp.getAttribute('content') !== BOARD_CSP ||
    csp.getAttributeNames().sort().join() !== 'content,http-equiv'
  )
    bad('CSP の <meta> が、<head> の最初の子ではないか、定数と一致しません');
  if (charset?.localName !== 'meta' || charset.getAttribute('charset') !== 'utf-8' || charset.attributes.length !== 1)
    bad('文字コードの <meta> が、2 番目の子ではありません');
  const start = html.indexOf(HEAD_START);
  if (start < 0 || new TextEncoder().encode(html.slice(0, start + HEAD_START.length)).length > CHARSET_WINDOW)
    bad('文字コードの <meta> が、ファイルの先頭の 1024 バイト以内にありません');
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
  // スクリプト：定数と完全に一致する 1 つだけ（`<head>` の 6 番目・属性なし）
  const scripts = [...doc.querySelectorAll('script')];
  if (scripts.length !== 1) bad('スクリプトが、1 つではありません');
  if (script?.localName !== 'script' || script.attributes.length || script.textContent !== STANDALONE_BOARD_SCRIPT)
    bad('スクリプトが、6 番目の子ではないか、定数と一致しません');
  if (scripts.some((s) => s !== script)) bad('定数以外のスクリプトがあります');
  // 規則：画面から取ったもの（外を読みに行かないこと）・定数
  if (
    screen?.localName !== 'style' ||
    screen.getAttributeNames().join() !== 'id' ||
    screen.id !== BOARD_SCREEN_STYLE_ID
  )
    bad('規則の <style> が、7 番目の子ではありません');
  else if (CSS_BAD.test(screen.textContent ?? '')) bad('規則の <style> に、外を読みに行く記述があります');
  if (
    style?.localName !== 'style' ||
    style.getAttributeNames().join() !== 'id' ||
    style.id !== BOARD_STYLE_ID ||
    style.textContent !== BOARD_STYLE
  )
    bad('定数の <style> が、8 番目の子ではないか、定数と一致しません');
  // 画像：1 行 1 規則（`data:` は、ここだけ）
  let imageCount = 0;
  if (
    images?.localName !== 'style' ||
    images.getAttributeNames().join() !== 'id' ||
    images.id !== BOARD_IMAGES_STYLE_ID
  )
    bad('画像の <style> が、9 番目の子ではありません');
  else {
    const parsed = parseImagesCss(images.textContent ?? '');
    if (parsed.error) bad(parsed.error);
    imageCount = parsed.images.length;
  }
  if (doc.querySelectorAll('style').length !== 3) bad('<style> の数が、想定と違います');
  if (doc.querySelector('base, link, meta[http-equiv="refresh" i]')) bad('<base>・<link>・<meta refresh> があります');
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  if (comments.nextNode()) bad('コメントがあります');

  // ---- 本文：同じ関数で作り直した文書と、突き合わせる ----
  const stray = [...doc.body.childNodes].some((n) => n.nodeType !== 1 && !(n.nodeType === 3 && !n.textContent?.trim())); // `</html>` のあとの改行は、パーサーが `<body>` の末尾に入れる：空白だけの文字は、許す
  if (doc.body.attributes.length) bad('<body> の属性が、想定と違います');
  const main = doc.body.children.length === 1 && !stray ? doc.body.children[0] : undefined;
  if (main?.localName !== 'main') {
    bad('<body> の中の骨組みが、想定と違います');
    return [...problems];
  }
  // 画像を入れたか：グリッドのカードの画像が、`rk-im`（入れた）か、札か。それ以外は、突き合わせで落ちる
  const cards = [...main.querySelectorAll('ul.bd-grid > li.bd-card')];
  const present = board.frames.map((_, i) => !!cards[i]?.querySelector(':scope > .bd-im > .bd-fimg.rk-im'));
  const ks = embedPlan(board, present);
  const expected = buildBoardDocument(board, info, { ks, css: '' }).body.children[0];
  if (!expected || main.outerHTML !== expected.outerHTML)
    bad('本文が、ボードと一致しません（要素・属性・クラス・文字の、どれかが想定と違います）');
  const used = Math.max(0, ...ks.map((k) => k ?? 0));
  if (imageCount !== used) bad('画像の数が、本文で使う画像の数と一致しません');
  return [...problems];
}

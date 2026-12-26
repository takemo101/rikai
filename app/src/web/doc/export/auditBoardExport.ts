// 書き出したボードの HTML（文字列）の検査（F80）：**読む側（ブラウザ）と同じ読み方**で、もう一度解釈して、文書が規約どおりかを、厳密に調べる。問題の説明を返す（空なら、安全）。**説明に、文書の中身（題・説明・メモ）を入れない**（N6）。
// フローの書き出し（`auditFlowExport`）・スライドの書き出しと同じ流儀：**固定の定数との完全一致**で確かめる。AI の文字が、スクリプト・要素・属性として入る道を、持たない。
//
// ## 検査の中身
//  1. **文書の骨組み**：`<head>` の子は、順に、CSP の `<meta>`（`BOARD_CSP` と完全に一致）・文字コード（先頭の 1024 バイト以内）・viewport・generator・`<title>`・スクリプト（属性なし・`STANDALONE_BOARD_SCRIPT` と完全に一致・文書に 1 つだけ）・
//     画面から取った規則の `<style>`（`url(`〔`#`・`data:` 以外〕・`@import` なし）・定数の `<style>`（`boardStyleOf` と完全に一致）・画像の `<style>`（1 行 1 規則：`parseImagesCss`）の 9 つだけ。`<body>` の子は `<main>` の 1 つ。コメントなし・`<base>`・`<link>`・`<meta http-equiv="refresh">` なし。
//  2. **画像**（`data:` は、ここだけ）：画像の `<style>` の各行は、`.rk-im-<番号>{background-image:url(data:image/(png|jpeg|gif|webp);base64,…)}`・番号は 1 から順・本体は base64（4 の倍数）・**先頭のバイトが、宣言した形式**（SVG・形式の偽装は通らない）。
//  3. **本文**（上のバー・左のフレーム一覧・view の切り替え・グリッド・舞台・解説・フィルムの帯）：書き出し（`exportBoardDom.ts`）と**同じ関数で、文書を作り直して**、文書の `<main>` と、文字（`outerHTML`）で突き合わせる。
//     フレームの数・順序・`id`・題・説明・メモ・変更の説明・画像の名前（「画像がありません」の札）・位置の数・大きさは、ボード（`board`）から決まる：**表にない要素・属性・クラスは、1 つも通らない**。
//     画像を入れたか（`rk-im-<番号>` の有無）だけは、文書から読む（読み込めなかった画像は、札になる）：その上で、番号は、`embedPlan`（名前の初出の順・同じ名前は同じ番号）と一致し、画像の `<style>` の規則の数と合う。
import type { Board } from '../../../shared/board';
import type { PageStates } from '../../board/video/frameStates';
import { buildBoardDocument, embedPlan } from './exportBoardDom';
import { STANDALONE_BOARD_SCRIPT } from './exportBoardScript';
import {
  BOARD_CSP,
  BOARD_IMAGES_STYLE_ID,
  BOARD_SCREEN_STYLE_ID,
  BOARD_STYLE_ID,
  boardStyleOf,
  parseImagesCss,
} from './exportBoardStyle';
import type { ExportInfo } from './exportChrome';
import { auditHeadMeta, auditHeadStart, auditTail, CSS_BAD, kidsOf } from './exportShell';

export function auditBoardExport(html: string, board: Board, info: ExportInfo, states?: PageStates): string[] {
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
  const [, , , , , script, screen, style, images] = kids;
  auditHeadStart(doc, html, BOARD_CSP, bad);
  auditHeadMeta(kids, info, bad);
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
    style.textContent !== boardStyleOf(board)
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
  const main = auditTail(doc, bad);

  // ---- 本文：同じ関数で作り直した文書と、突き合わせる ----
  if (main?.localName !== 'main') {
    bad('<body> の中の骨組みが、想定と違います');
    return [...problems];
  }
  // 画像を入れたか：グリッドのカードの画像が、`rk-im`（入れた）か、札か。それ以外は、突き合わせで落ちる
  const cards = [...main.querySelectorAll('ul.bd-grid > li.bd-card')];
  const present = board.frames.map((_, i) => !!cards[i]?.querySelector(':scope > .bd-im > .bd-fimg.rk-im'));
  const ks = embedPlan(board, present, states);
  const expected = buildBoardDocument(board, info, { ks, css: '' }, states).body.children[0];
  if (!expected || main.outerHTML !== expected.outerHTML)
    bad('本文が、ボードと一致しません（要素・属性・クラス・文字の、どれかが想定と違います）');
  const used = Math.max(0, ...ks.map((k) => k ?? 0));
  if (imageCount !== used) bad('画像の数が、本文で使う画像の数と一致しません');
  return [...problems];
}

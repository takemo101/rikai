// 「PDF で保存」（F76）の、印刷用の枠の文書（`GET /appframe/print`）：**定数の文書**（資料も、トピックも、読まない）。画面が、使い捨ての `iframe`（`sandbox="allow-scripts allow-modals"`）で開き、
// **書き出した HTML を `postMessage` で渡す**。この文書が、それを `document.write` で入れ、読み込みが終わったら `window.print()` を呼ぶ（親から `contentWindow.print()` は、別オリジンなので呼べない）。
// 契約（知らせの型・形・時間）は `shared/print-frame.ts`・`sandbox`/CSP は `shared/htmlapp-csp.ts`（`PRINT_SANDBOX`・`PRINT_CSP`）。なぜ `srcdoc` でなく、サーバーの文書か：`shared/print-frame.ts` の先頭。
//
// **この枠で動く JS は、こちらの実行部だけ**：画面が渡す HTML は、資料の `<script>`・`on*`・`javascript:` URL・枠などを、**取り除いたあとのもの**（`web/doc/export/printInert.ts`。取り除いたあと、解釈し直して検査する）。`allow-modals` を持つ枠で、資料の JS を、動かさない（子 `iframe` の `alert`・知らせの偽造・`Promise` の差し替え、を、起こさせない）。
// 実行部の規則（試験は `test/server/appframe-print.test.ts`〔偽の window〕と `e2e/slide-pdf.spec.ts`〔実際の Chrome〕）：
//   - 受けるのは、**親（`window.parent`）からの `print-doc` だけ**（`e.source`・`__rikai`・`type`・`html` が文字）。**1 回だけ**：受けたら、受け口を外す。
//   - **本物の `print` は、資料を書く前に、ここが持つ**。そのあと `alert`・`confirm`・`prompt`・`print` を、何もしない関数にして、**書き換え・削除を禁じる**（資料の JS が、印刷の間に、ダイアログを出し続けられないように。
//     枠の中に、さらに `iframe` を作れば、迂回できる：**防ぎきる策ではなく、ふつうの呼び出しを止める補助**（多層防御：資料の JS は、上のとおり、そもそも入らない。本当の備えは、印刷が終わったら枠ごと片付けること〔画面側〕）。
//   - `document.open()` は、window の受け口を消す：**印刷の通知（`beforeprint`・`afterprint`）は、`open` のあとに付ける**。印刷は、**読み込み（`load`）とフォントの用意が終わってから**、1 回だけ。
//   - **印刷の間は、外観をライトにする**：`beforeprint` で、外観を持つ文書（書き出しの外観のスクリプトが付ける `<html data-theme>`）だけ、`light` にする。OS がダークだと、外観のスクリプトは `dark` を選び、PDF が黒地になる（背景は `print-color-adjust: exact` で出る）。紙・PDF は、白地が、ふつう。
//   - 親へは、内容のない知らせだけ（`print-ready`・`print-call`〔`print()` を呼ぶ直前〕・`print-begin`・`print-end`・`print-returned`）。資料の中身・タイトルを、送らない（N6）。
import { PRINT_DOC_TYPE } from '../shared/print-frame';

/** 枠の文書のスクリプト（定数）。`window` を引数に取る（試験が、偽の window で動かせる） */
export const PRINT_HOST_SCRIPT = `(function (w) {
  'use strict';
  var up = w.parent;
  var print = w.print.bind(w);
  function say(type) { up.postMessage({ __rikai: 1, type: type }, '*'); }
  function nop() {}
  ['alert', 'confirm', 'prompt', 'print'].forEach(function (k) {
    try { Object.defineProperty(w, k, { value: nop, writable: false, configurable: false, enumerable: true }); } catch (e) {}
  });
  w.addEventListener('message', function onMessage(e) {
    var d = e.data;
    if (e.source !== up || !d || typeof d !== 'object' || d.__rikai !== 1 || d.type !== '${PRINT_DOC_TYPE}' || typeof d.html !== 'string') return;
    w.removeEventListener('message', onMessage);
    var doc = w.document;
    var started = false;
    function go() {
      if (started) return;
      started = true;
      var fonts = doc.fonts && doc.fonts.ready;
      var fire = function () {
        say('print-call');
        try { print(); } catch (err) {}
        say('print-returned');
      };
      Promise.resolve(fonts).then(fire, fire);
    }
    doc.open();
    w.addEventListener('beforeprint', function () {
      var root = doc.documentElement;
      if (root.hasAttribute('data-theme')) root.setAttribute('data-theme', 'light');
      say('print-begin');
    });
    w.addEventListener('afterprint', function () { say('print-end'); });
    doc.write(d.html);
    doc.close();
    if (doc.readyState === 'complete') go();
    else w.addEventListener('load', go);
  });
  say('print-ready');
})(window);`;

/** 枠の文書（定数）。スクリプトは、上の 1 つだけ（属性なし）。外への参照・フォーム・リンクを持たない */
export const PRINT_FRAME_DOC = `<!doctype html>
<meta charset="utf-8">
<title></title>
<script>${PRINT_HOST_SCRIPT}</script>
`;

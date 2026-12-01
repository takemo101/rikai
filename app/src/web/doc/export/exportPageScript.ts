// 完全な HTML のページ（`PageInfo.kind` が `html`）の書き出し（F71）に入れる、**ただ 1 つのスクリプト**。Markdown の書き出しの `HOST_SCRIPT`（`exportScript.ts`）とは別の定数：
// 目次・zip・Markdown の部品がなく、枠の高さの上限が `PAGE_MAX_HEIGHT`（縦長のインフォグラフィックが、2400 を超える）。`HOST_SCRIPT` は、1 バイトも変えない（既存の書き出しの出力を、変えない）。
// **`auditExport(html, 'page')` が、この定数と完全に一致する 1 つだけを許す**（`<head>` の中・属性なし）。**通信しない・`eval` しない・外部の参照なし**。DOM は、属性・class の読み書きだけ（HTML を組み立てない：`innerHTML` を使わない）。
// 役目は 3 つ：
//  (A) 枠の**自動の高さ**の追従：枠の中の橋が `{ __rikai: 1, type: 'resize', height }` を親へ送る（`/appframe/…/page` の文書を、そのまま入れてある）。**`event.source` が、この文書の枠（`iframe[data-auto]`）の `contentWindow` と一致するものだけ**
//      （枠は sandbox で、`origin` は `"null"`：origin では判定できない）。高さは、数（有限・正）だけ。整数に丸めて、`MIN_HEIGHT`〜`PAGE_MAX_HEIGHT` に収める（画面の規則〔`parseResize(data, PAGE_MAX_HEIGHT)`〕と同じ）。
//      書き出し時に測った高さは、`height` 属性に残る（このスクリプトが動かない環境の、初期値）。
//  (B) **ライト／ダークの切り替え**：既定は OS の設定（`<html>` に `data-theme` なし）。ボタンで `<html data-theme="light|dark">` を切り替え、`localStorage` に保存（`try/catch`）・枠へ `{ __rikai: 1, type: 'theme', mode, by: 'auto' }` を送る
//      （枠の橋が受けて、**配色への対応を示したページだけ**が従う〔`data-follow`〕：示さないページは、常にライト：画面と同じ）。枠が読み込まれたときにも、送り直す。保存先のキー・ボタンの `id` は、Markdown の書き出しと同じ（1 度選べば、ほかの書き出しにも効く）。
//  (C) **HTML のソースのダウンロード**：AI が書いた元の HTML（橋・土台は入らない。`vN.html` と同じ中身）は、`<template id="rk-src">` の中に、**base64 の文字**として入っている（書き出し側が作る：`exportPageDoc.ts`）。
//      ボタンを押すと、`atob` → バイト列 → `Blob`（`text/html;charset=utf-8`）→ 一時の `<a download>`（名前は `data-filename`）→ `URL.revokeObjectURL`（少し遅らせて）。バイト単位で、元と一致。通信しない。
//      ボタンは、スクリプトが動くとき（`rk-js`）だけ出す：動かないときは、押しても何も起きないので、出さない。失敗したら、ボタンの `title` で知らせる。
// ここは、**定数の文字列 1 か所**：単体テスト（`test/web/doc/export-page.test.ts`）が、同じ文字列を実行して検証する。
import { MIN_HEIGHT } from '../../../shared/htmlapp-resize';
import { PAGE_MAX_HEIGHT } from '../../../shared/htmlpage-bridge';
import { THEME_BUTTON_ID, THEME_KEY } from './exportScript';

/** 「HTML のソースをダウンロード」のボタンと、元の HTML を持つ `<template>` の `id`（ファイル名は、`<template>` の `data-filename`） */
export const SRC_BUTTON_ID = 'rk-src-btn';
export const SRC_TEMPLATE_ID = 'rk-src';

export const PAGE_HOST_SCRIPT = `(function () {
  'use strict';
  var KEY = '${THEME_KEY}';
  var MIN = ${MIN_HEIGHT};
  var MAX = ${PAGE_MAX_HEIGHT};
  var root = document.documentElement;
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  // ---- 外観（ライト／ダーク）：状態・保存・枠への伝達。ボタンの配線は initTheme ----
  function explicit() {
    var t = root.getAttribute('data-theme');
    return t === 'light' || t === 'dark' ? t : null;
  }
  function effective() {
    return explicit() || (dark && dark.matches ? 'dark' : 'light');
  }
  function load() {
    try {
      var v = window.localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) {
      return null;
    }
  }
  function save(v) {
    try {
      window.localStorage.setItem(KEY, v);
    } catch (e) {}
  }
  function tell(frame) {
    var mode = explicit();
    if (!mode || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ __rikai: 1, type: 'theme', mode: mode, by: 'auto' }, '*');
    } catch (e) {}
  }
  function tellAll() {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) tell(frames[i]);
  }
  // ---- 起動（<head> の中で、描く前に）：保存した外観を付ける。rk-js：スクリプトが動いている印（CSS が、動くときだけ要るボタンを出す） ----
  function boot() {
    var saved = load();
    if (saved) root.setAttribute('data-theme', saved);
    root.classList.add('rk-js');
  }
  // ---- 枠（ページ）の自動の高さ ----
  function initFrames() {
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (!e.source || !d || typeof d !== 'object' || d.__rikai !== 1 || d.type !== 'resize') return;
      var h = d.height;
      if (typeof h !== 'number' || !isFinite(h) || h <= 0) return;
      h = Math.min(MAX, Math.max(MIN, Math.round(h)));
      var frames = document.querySelectorAll('iframe[data-auto]');
      for (var i = 0; i < frames.length; i++) {
        if (frames[i].contentWindow !== e.source) continue;
        if (frames[i].getAttribute('height') !== String(h)) frames[i].setAttribute('height', String(h));
        return;
      }
    });
  }
  // ---- 外観のボタン・枠への伝達 ----
  function initTheme() {
    var button = document.getElementById('${THEME_BUTTON_ID}');
    if (button)
      button.addEventListener('click', function () {
        var next = effective() === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-theme', next);
        save(next);
        tellAll();
      });
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++)
      frames[i].addEventListener('load', function (e) {
        tell(e.target);
      });
    tellAll();
  }
  // ---- ダウンロード：元の HTML のソース ----
  function bytesOfBase64(text) {
    var bin = atob(text);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function saveBlob(blob, name) {
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () {
      window.URL.revokeObjectURL(url);
    }, 1000);
  }
  function initDownload() {
    var button = document.getElementById('${SRC_BUTTON_ID}');
    var tpl = document.getElementById('${SRC_TEMPLATE_ID}');
    if (!button || !tpl) return;
    button.addEventListener('click', function () {
      try {
        var name = tpl.getAttribute('data-filename') || 'page.html';
        saveBlob(new Blob([bytesOfBase64(tpl.content.textContent || '')], { type: 'text/html;charset=utf-8' }), name);
      } catch (e) {
        button.setAttribute('title', 'ダウンロードできませんでした');
      }
    });
  }
  function init() {
    initTheme();
    initDownload();
  }
  boot();
  initFrames();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;

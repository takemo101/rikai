// 書き出しのスクリプト（`exportFlowScript.ts`・`exportBoardScript.ts`）の、フロー・ボードに共通の部分（実行部の文字列）。`ZIP_SOURCE` と同じ作り：`export const X_SOURCE = `…`` を、各文書の定数に `${…}` で埋める。
// **画面の純粋関数・文書に共通の式の写し**：食い違えば、単体テスト（`test/web/doc/export-script-parts.test.ts`）が落ちる。固有の部分（`fitOf`・開いたときの姿勢・ボタンの click・キー…）は、各文書のファイルに置く。
// 文字は、すべて、ASCII だけ（日本語は `jsString` で `\uXXXX` にする：スクリプトの定数に、日本語を直に置かない）。

import { CLICK_SLOP, FIT_H, FIT_W, ZOOM_MAX, ZOOM_STEP } from '../../lib/zoom';
import { THEME_KEY } from './exportCommon';

/** 文字列を、ASCII だけの JS の文字列リテラル（`'…'`）にする（日本語は `\uXXXX`。スクリプトの定数に、日本語を直に置かない） */
export const jsString = (s: string): string =>
  `'${Array.from(s, (c) => {
    const code = c.charCodeAt(0);
    return code >= 0x20 && code < 0x7f && c !== "'" && c !== '\\' ? c : `\\u${code.toString(16).padStart(4, '0')}`;
  }).join('')}'`;

/**
 * 拡大縮小・移動の計算の共通部（フロー・ボードの書き出しのスクリプトに、同じ文字列を入れる）：`lib/zoom.ts` の純粋関数と、**同じ式**（定数は、画面の値を、そのまま埋める）。引数の形も同じ：姿勢 `{scale, x, y}`・中身 `{w, h}`・窓 `{w, h}`。
 * `fitOf`（全体表示の倍率：フロー＝等倍まで・ボード＝ラスタ画像は 2 倍まで）は、各文書が持つ（`resizedPose` が呼ぶ）。
 * 単体テスト（`export-script-parts.test.ts`）が、同じ文字列を実行して、画面の関数と、ランダムな入力で突き合わせる。
 */
export const ZOOM_SOURCE = `
  var FIT_W = ${FIT_W};
  var FIT_H = ${FIT_H};
  var ZOOM_MAX = ${ZOOM_MAX};
  var ZOOM_STEP = ${ZOOM_STEP};
  var CLICK_SLOP = ${CLICK_SLOP};
  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }
  function fitPose(fit) {
    return { scale: fit, x: 0, y: 0 };
  }
  function clampScale(scale, fit) {
    return clamp(scale, fit, Math.max(ZOOM_MAX, fit));
  }
  function clampPan(pose, nat, view) {
    var mx = Math.max(0, (nat.w * pose.scale - view.w) / 2);
    var my = Math.max(0, (nat.h * pose.scale - view.h) / 2);
    return { scale: pose.scale, x: clamp(pose.x, -mx, mx) + 0, y: clamp(pose.y, -my, my) + 0 };
  }
  function zoomAt(pose, nat, view, fit, next, cursor) {
    var scale = clampScale(next, fit);
    var k = scale / pose.scale;
    var moved = { scale: scale, x: cursor.x - (cursor.x - pose.x) * k, y: cursor.y - (cursor.y - pose.y) * k };
    return scale <= fit ? fitPose(fit) : clampPan(moved, nat, view);
  }
  function toggleScale(current, fit) {
    var atFit = Math.abs(current - fit) < 1e-6;
    if (!atFit) return fit;
    return fit < 1 ? 1 : fit * 2;
  }
  function wheelFactor(deltaY, deltaMode) {
    var px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
    return Math.exp(-Math.max(-300, Math.min(300, px)) * 0.0015);
  }
  function zoomWheelFactor(deltaY, mode) {
    return mode === 0 && Math.abs(deltaY) < 20
      ? Math.exp(-Math.max(-20, Math.min(20, deltaY)) * 0.008)
      : wheelFactor(deltaY, mode);
  }
  function wheelPx(delta, mode, page) {
    return mode === 1 ? delta * 16 : mode === 2 ? delta * page : delta;
  }
  function isZoomWheel(e) {
    return !!(e.ctrlKey || e.metaKey);
  }
  function isFitted(pose, fit) {
    return pose.scale <= fit + 1e-6;
  }
  function panByWheel(pose, dx, dy, nat, view) {
    return clampPan({ scale: pose.scale, x: pose.x - dx, y: pose.y - dy }, nat, view);
  }
  function isClickGesture(down, up) {
    if (!down) return true;
    return Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_SLOP;
  }
  function resizedPose(pose, nat, prev, view) {
    if (view.w <= 0 || view.h <= 0) return pose;
    var fit = fitOf(nat, view);
    var known = prev.w > 0 && prev.h > 0;
    if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
    return clampPan({ scale: Math.max(pose.scale, fit), x: pose.x, y: pose.y }, nat, view);
  }
  function fzOf(scale) {
    return Math.min(4, Math.max(0.4, 1 / scale));
  }
  function frOf(scale) {
    return Math.min(10, Math.max(0.6, 1 / scale));
  }
`;

/**
 * 外観（ライト／ダーク）の切り替え：`explicit`・`load`・`store`・`effective`・`wireTheme`（`wireTheme(button)` を、ボタンが見つかった所で呼ぶ）。保存した選びは、読み込み時に付ける（描く前）。保存できなければ `data-unsaved`・説明を付ける。
 * 標準の書き出し（`HOST_SCRIPT`）の外観とは、別（意味が違う：`export-golden` の SHA に縛られる）。
 */
export const THEME_SOURCE = `
  var KEY = '${THEME_KEY}';
  var root = document.documentElement;
  root.classList.add('rk-js');
  function explicit() {
    var t = root.getAttribute('data-theme');
    return t === 'light' || t === 'dark' ? t : null;
  }
  function load() {
    try {
      var v = window.localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) {
      return null;
    }
  }
  function store(mode) {
    try {
      window.localStorage.setItem(KEY, mode);
      return true;
    } catch (e) {
      return false;
    }
  }
  var saved = load();
  if (saved) root.setAttribute('data-theme', saved);
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function effective() {
    return explicit() || (dark && dark.matches ? 'dark' : 'light');
  }
  function wireTheme(button) {
    var note = button.getAttribute('title');
    button.addEventListener('click', function () {
      var next = effective() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      if (store(next)) {
        button.removeAttribute('data-unsaved');
        button.setAttribute('title', note);
      } else {
        button.setAttribute('data-unsaved', '');
        button.setAttribute('title', note + ${jsString('（この環境では、選びを保存できません）')});
      }
    });
  }
`;

/**
 * 左の一覧の開閉（広い窓＝並べて出す・狭い窓＝重ねて出す〔ドロワー〕）と、見出しの畳み：`init()` の中に入れる。`app`・`sideBtn`・`list`・`foldBtn`・`wideClosed`・`drawer` は、各文書の `init()` が持つ。
 * 「☰」を押したときの動き（`sideBtn` の click）は、各文書が持つ（フローは、詳細のモーダルを開いている間は、無視する）。
 */
export const SIDE_SOURCE = `
    function wide() {
      return window.innerWidth >= SIDE_WIDE_MIN;
    }
    function syncSide() {
      if (wideClosed) app.setAttribute('data-side', 'closed');
      else app.removeAttribute('data-side');
      if (drawer && !wide()) app.setAttribute('data-drawer', 'open');
      else app.removeAttribute('data-drawer');
      sideBtn.setAttribute('aria-expanded', String(wide() ? !wideClosed : drawer));
    }
    function closeDrawer() {
      if (!drawer) return;
      drawer = false;
      syncSide();
    }
    function wireFold() {
      if (foldBtn) {
        foldBtn.addEventListener('click', function () {
          var ul = list.querySelector('ul');
          var count = foldBtn.querySelector('.side-hn');
          var wasOpen = foldBtn.getAttribute('aria-expanded') === 'true';
          foldBtn.setAttribute('aria-expanded', String(!wasOpen));
          var alt = foldBtn.getAttribute('data-alt');
          foldBtn.setAttribute('data-alt', foldBtn.getAttribute('title') || '');
          foldBtn.setAttribute('title', alt || '');
          var chevrons = foldBtn.querySelectorAll('svg');
          for (var k = 0; k < chevrons.length; k++) chevrons[k].toggleAttribute('hidden', chevrons[k].getAttribute('data-fold') === (wasOpen ? 'open' : 'closed'));
          if (ul) ul.hidden = wasOpen;
          if (count) count.hidden = !wasOpen;
        });
      }
    }
`;

/**
 * 左の一覧のキーボードの移動の共通部（↑↓・Home・End）：`lib/keys.ts` の `stepIndex`・`layout/cardNav.ts` の `isNavKey`・`nextRow`・`stopIndex` と、**同じ式**。
 * 単体テスト（`export-script-parts.test.ts`）が、同じ文字列を実行して、画面の関数と、すべてのキーの組み合わせで突き合わせる。
 */
export const LIST_NAV_SOURCE = `
  var NAV_COLUMN = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  var NAV_ROW = ['ArrowLeft', 'ArrowRight'];
  function stepIndex(key, i, count) {
    switch (key) {
      case 'ArrowDown':
      case 'ArrowRight':
        return Math.min(count - 1, i + 1);
      case 'ArrowUp':
      case 'ArrowLeft':
        return Math.max(0, i - 1);
      case 'Home':
        return 0;
      case 'End':
        return count - 1;
      default:
        return null;
    }
  }
  function isNavKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.keyCode === 229) return null;
    if (NAV_COLUMN.indexOf(e.key) >= 0) return 'column';
    return NAV_ROW.indexOf(e.key) >= 0 ? 'row' : null;
  }
  function nextRow(key, i, count) {
    return NAV_COLUMN.indexOf(key) >= 0 && count > 0 ? stepIndex(key, i, count) : null;
  }
  function stopIndex(focused, selected, count) {
    return Math.max(0, Math.min(focused === null ? Math.max(selected, 0) : focused, count - 1));
  }
`;

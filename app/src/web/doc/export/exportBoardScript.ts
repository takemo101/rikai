// ボードの HTML の書き出し（F80）に入れる、**ただ 1 つのスクリプト**（`STANDALONE_BOARD_SCRIPT`）。フローの書き出し（`exportFlowScript.ts`）・スライドの書き出しと同じ流儀：
// **固定の定数の文字列**で、AI の文字（フレームの題・説明・メモ・変更の説明）を、1 字も含まない。`auditBoardExport` が、この定数と完全に一致する `<script>` を、`<head>` に、ちょうど 1 つだけ許す。
// さらに、書き出した文書の CSP（`BOARD_CSP`）は、**このスクリプトの SHA-256 だけ**に、スクリプトの実行を許す（`BOARD_SCRIPT_SHA256`）：書き出した文書に、あとから足されたスクリプト・イベント属性は、ブラウザが動かさない。
// 通信しない・`eval` しない・外部の参照なし・`innerHTML` なし。DOM は、属性・class・`textContent`・`createElement` だけ。**文字は、すべて、文書の DOM から読む**：フレームごとの解説・画像の窓・縮小図は、**書き出すときに、すべて文書の DOM として作ってある**（`exportBoardDom.ts`）。このスクリプトは、どれを見せるか（`hidden`）と、位置の計算を決めるだけ。
//
// ## 役目（**画面（`board/BoardView.tsx`・`BoardGrid.tsx`・`BoardStage.tsx`・`BoardControls.tsx`・`BoardStrip.tsx`・`useStageViewport.ts`・`boardNav.ts`・`boardEsc.ts`・`layout/FrameList.tsx`）と、同じ操作**）
//   0. **外観（ライト／ダーク）の切り替え**（上のバーの右端のアイコン 1 つ：標準の書き出しと同じ `#rk-theme`）：押すたびに、いま見えている外観の反対を、`<html data-theme="light|dark">` で明示する（選ぶ前は、付けない＝OS の設定に従う）。
//      選びは `localStorage`（キーは、標準の書き出しと同じ）に保存する。保存できなければ（`file://` など）、選びは、この文書を開いている間だけ有効（`data-unsaved`・説明を付ける：黙って握り潰さない）。保存した選びは、**描く前に**（`<head>` の中で）付ける。
//   1. **view の切り替え**（グリッド・ストリップ・フォーカス：上のバーのアイコンのボタン。`aria-pressed`）。フォーカス（書き込み）に入るとき、いまの view（グリッド・ストリップ）を覚え、**Esc で戻る**（ストリップ → グリッド・フォーカス → 入る前の view：`backView`）。
//   2. **グリッド**：カードを 1 回押す＝そのフレームを選ぶ（`cur`）・ダブルクリック・Enter・「フォーカスで開く」＝フォーカスで開く。**← →は、グリッドでは、効かない**。
//   3. **ストリップ・フォーカス**：◀ ▶（前・次のフレーム）・進み具合の線（押すと、そのあたりのフレームへ）・縮小・拡大・全体に合わせる・フィルムの帯（ストリップだけ）。**← ＝前・→ ＝次のフレーム**（`boardKeyDir`・`keyTargetBlocked`：画面の `boardNav.ts` と同じ式。押しっぱなしは 200ms に 1 回）。
//      **拡大縮小・移動**（画面の `useStageViewport.ts` と同じ操作・同じ式）：**ふつうのホイール＝移動**（拡大していなければ、何もしない：`preventDefault` しない）・**Ctrl／⌘ ＋ ホイール（つまむ動きも）＝カーソルを中心に拡大縮小**・4px 超のドラッグ＝移動・ダブルクリック（全体 ↔ 等倍）・ボタン。下限は「全体に合わせる」・上限は 800%。
//      フレームを移ると、全体に戻る。グリッドへ出て、同じフレームで戻ると、姿勢を戻す（メモリだけ）。
//   4. **左のフレーム一覧**（画面の `FrameList` と同じ：`aside#side` の `nav.bd-list`）：押す＝選ぶ（グリッドなら、見える所へ寄せる）。**キーボード**：Tab の止まりは 1 つ・↑↓・Home・End でフレームの間（`BOARD_NAV_SOURCE`：画面の `frameNav.ts`・`cardNav.ts` と同じ式）。見出し「フレーム」を押すと、一覧を畳む・開く。
//      開閉は、上のバーの「☰」（広い窓＝並べて出す・狭い窓＝重ねて出す〔ドロワー〕。既定は、広い窓だけ開く）。Esc は、狭い窓で、重ねて出している一覧が先に閉じる。
//   5. スクリプトが動かない（`rk-js` が付かない）とき：グリッドだけが、ふつうに縦に並ぶ（CSS：`exportBoardStyle.ts`）。
// 付けるのは、`<html>` の class（`rk-js`）・`data-theme`・要素の class（`cur`）・`aria-pressed`・`aria-current`・`aria-expanded`・`tabindex`・`hidden`・`disabled`・`transform`・`data-view`・`data-mode`・`data-zoomed`・`data-side`・`data-drawer`・`--fz`・`--fr`・進み具合の幅・位置の文字・倍率の文字だけ。

import { SLIDE_KEY_ROLES, SLIDE_KEY_TAGS } from '../../../shared/slides';
import { BOARD_KEY_REPEAT_MS } from '../../board/boardNav';
import { SIDE_WIDE_MIN } from '../../lib/breakpoints';
import { CLICK_SLOP, FIT_H, FIT_W, RASTER_FIT_CAP, ZOOM_MAX, ZOOM_STEP } from '../../lib/zoom';
import { THEME_BUTTON_ID, THEME_KEY } from './exportCommon';

/** 書き出した文書の、要素の `id`（実行部が、`getElementById` で探す）。`side`・`article`・`docscroll` は、画面と同じ id（画面の CSS が、そのまま当たる） */
export const BOARD_IDS = {
  article: 'article',
  docscroll: 'docscroll',
  grid: 'rk-grid',
  stage: 'rk-stage',
  viewport: 'rk-vp',
  prev: 'rk-prev',
  next: 'rk-next',
  bar: 'rk-bar',
  zoomOut: 'rk-out',
  zoomIn: 'rk-in',
  fit: 'rk-fit',
  pct: 'rk-pct',
  theme: THEME_BUTTON_ID,
  sideBtn: 'rk-side-btn',
  side: 'side',
} as const;

/** 文字列を、ASCII だけの JS の文字列リテラル（`'…'`）にする（日本語は `\uXXXX`。スクリプトの定数に、日本語を直に置かない） */
const jsString = (s: string): string =>
  `'${Array.from(s, (c) => {
    const code = c.charCodeAt(0);
    return code >= 0x20 && code < 0x7f && c !== "'" && c !== '\\' ? c : `\\u${code.toString(16).padStart(4, '0')}`;
  }).join('')}'`;

/**
 * 拡大縮小・移動の計算：`lib/zoom.ts`・`flow/viewport.ts`・`board/viewport.ts` の純粋関数と、**同じ式**（定数は、画面の値を、そのまま埋める）。引数の形も同じ：姿勢 `{scale, x, y}`・中身 `{w, h}`・窓 `{w, h}`。
 * 単体テストが、同じ文字列を実行して、画面の関数と、ランダムな入力で突き合わせる。
 */
export const BOARD_MATH_SOURCE = `
  var FIT_W = ${FIT_W};
  var FIT_H = ${FIT_H};
  var RASTER_FIT_CAP = ${RASTER_FIT_CAP};
  var ZOOM_MAX = ${ZOOM_MAX};
  var ZOOM_STEP = ${ZOOM_STEP};
  var CLICK_SLOP = ${CLICK_SLOP};
  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }
  function fitPose(fit) {
    return { scale: fit, x: 0, y: 0 };
  }
  function fitScale(nat, view) {
    if (nat.w <= 0 || nat.h <= 0 || view.w <= 0 || view.h <= 0) return 1;
    return Math.min((view.w * FIT_W) / nat.w, (view.h * FIT_H) / nat.h);
  }
  function fitOf(nat, view) {
    return Math.min(fitScale(nat, view), RASTER_FIT_CAP);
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
  function wheelPose(pose, e, rect, nat, view, fit) {
    if (isZoomWheel(e)) {
      var cursor = { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
      return zoomAt(pose, nat, view, fit, pose.scale * zoomWheelFactor(e.deltaY, e.deltaMode), cursor);
    }
    if (isFitted(pose, fit)) return null;
    return panByWheel(pose, wheelPx(e.deltaX, e.deltaMode, view.w), wheelPx(e.deltaY, e.deltaMode, view.h), nat, view);
  }
  function transformOf(pose, nat, view) {
    var x = view.w / 2 + pose.x - (nat.w * pose.scale) / 2;
    var y = view.h / 2 + pose.y - (nat.h * pose.scale) / 2;
    return 'translate(' + Math.round(x * 100) / 100 + 'px, ' + Math.round(y * 100) / 100 + 'px) scale(' + pose.scale + ')';
  }
  function refitted(nat, view) {
    return fitPose(fitOf(nat, view));
  }
  function resizedPose(pose, nat, prev, view) {
    if (view.w <= 0 || view.h <= 0) return pose;
    var fit = fitOf(nat, view);
    var known = prev.w > 0 && prev.h > 0;
    if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
    return clampPan({ scale: Math.max(pose.scale, fit), x: pose.x, y: pose.y }, nat, view);
  }
  function pctOf(scale) {
    return Math.round(scale * 100);
  }
  function fzOf(scale) {
    return Math.min(4, Math.max(0.4, 1 / scale));
  }
  function frOf(scale) {
    return Math.min(10, Math.max(0.6, 1 / scale));
  }
`;

/**
 * キーボードの式：左のフレーム一覧の ↑↓・Home・End（`layout/frameNav.ts`・`layout/cardNav.ts`・`lib/keys.ts` の `stepIndex`）・フレームの ← →（`board/boardNav.ts` の `boardKeyDir`・`keyTargetBlocked`）・Esc で戻る先（`board/boardEsc.ts` の `backView`）と、**同じ式**。
 * 単体テストが、同じ文字列を実行して、画面の関数と、すべてのキーの組み合わせで突き合わせる。
 */
export const BOARD_NAV_SOURCE = `
  var NAV_COLUMN = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  var NAV_ROW = ['ArrowLeft', 'ArrowRight'];
  var KEY_TAGS = ${JSON.stringify(SLIDE_KEY_TAGS)};
  var KEY_ROLES = ${JSON.stringify(SLIDE_KEY_ROLES)};
  var KEY_REPEAT_MS = ${BOARD_KEY_REPEAT_MS};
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
  function nextFrameIndex(e, i, count) {
    return isNavKey(e) === 'column' ? nextRow(e.key, i, count) : null;
  }
  function stopIndex(focused, selected, count) {
    return Math.max(0, Math.min(focused === null ? Math.max(selected, 0) : focused, count - 1));
  }
  function boardKeyDir(e) {
    if (e.defaultPrevented) return null;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.keyCode === 229) return null;
    if (e.key === 'ArrowLeft') return 'prev';
    if (e.key === 'ArrowRight') return 'next';
    return null;
  }
  function keyTargetBlocked(el) {
    if (!el || el.nodeType !== 1) return false;
    if (KEY_TAGS.indexOf(el.localName) >= 0) return true;
    if (el.isContentEditable) return true;
    var ce = el.getAttribute('contenteditable');
    if (ce !== null && ['', 'true', 'plaintext-only'].indexOf(ce) >= 0) return true;
    var role = (el.getAttribute('role') || '').trim().split(/\\s+/, 1)[0].toLowerCase();
    return !!role && KEY_ROLES.indexOf(role) >= 0;
  }
  function backView(view, prevView) {
    if (view === 'grid') return null;
    if (view === 'strip') return 'grid';
    return prevView;
  }
`;

export const STANDALONE_BOARD_SCRIPT = `(function () {
  'use strict';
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
  ${BOARD_MATH_SOURCE}
  ${BOARD_NAV_SOURCE}
  var SIDE_WIDE_MIN = ${SIDE_WIDE_MIN};
  function init() {
    function $(id) {
      return document.getElementById(id);
    }
    function all(parent, sel) {
      return Array.prototype.slice.call(parent.querySelectorAll(sel));
    }
    var app = document.querySelector('.rk-app');
    var article = $('${BOARD_IDS.article}');
    var grid = $('${BOARD_IDS.grid}');
    var stage = $('${BOARD_IDS.stage}');
    var vp = $('${BOARD_IDS.viewport}');
    var prevBtn = $('${BOARD_IDS.prev}');
    var nextBtn = $('${BOARD_IDS.next}');
    var barBtn = $('${BOARD_IDS.bar}');
    var zoomOut = $('${BOARD_IDS.zoomOut}');
    var zoomIn = $('${BOARD_IDS.zoomIn}');
    var fitBtn = $('${BOARD_IDS.fit}');
    var pct = $('${BOARD_IDS.pct}');
    var themeBtn = $('${BOARD_IDS.theme}');
    var sideBtn = $('${BOARD_IDS.sideBtn}');
    var side = $('${BOARD_IDS.side}');
    if (themeBtn) wireTheme(themeBtn);
    if (!app || !article || !grid || !stage || !vp || !prevBtn || !nextBtn || !barBtn) return;
    if (!zoomOut || !zoomIn || !fitBtn || !pct || !sideBtn || !side) return;
    var list = side.querySelector('nav');
    var cards = all(grid, 'li.bd-card');
    var worlds = all(vp, '.bd-world');
    var caps = all(stage, '.bd-cap');
    var film = stage.querySelector('.bd-film');
    var filmItems = film ? all(film, '.bd-si') : [];
    var items = list ? all(list, '.bd-item') : [];
    var segBtns = all(article, '.bd-seg [data-view]');
    var pos = stage.querySelector('[data-pos]');
    var barFill = barBtn.querySelector('i');
    var foldBtn = list ? list.querySelector('.side-hb') : null;
    var n = cards.length;
    if (!n || worlds.length !== n || caps.length !== n || items.length !== n || filmItems.length !== n || !film || !pos || !barFill) return;
    var ids = [];
    var nats = [];
    var index = Object.create(null);
    var i;
    for (i = 0; i < n; i++) {
      var id = cards[i].getAttribute('data-frame');
      ids.push(id);
      index[id] = i;
      nats.push({ w: Number(worlds[i].getAttribute('data-w')), h: Number(worlds[i].getAttribute('data-h')) });
    }

    var view = 'grid';
    var prevView = 'grid';
    var cur = 0;
    var size = { w: 0, h: 0 };
    var pose = fitPose(1);
    var opened = false;
    var mem = null;
    var focused = null;
    var drag = null;
    var dragged = false;
    var lastKey = -Infinity;
    var wideClosed = false;
    var drawer = false;

    function nat() {
      return nats[cur];
    }
    // pose: transform on the current frame's world, --fz/--fr (constant on-screen size for text), zoomed flag, percent, memory
    function commit(next) {
      pose = next;
      var v = nat();
      worlds[cur].style.transform = transformOf(next, v, size);
      vp.style.setProperty('--fz', String(fzOf(next.scale)));
      vp.style.setProperty('--fr', String(frOf(next.scale)));
      vp.setAttribute('data-zoomed', String(!isFitted(next, fitOf(v, size))));
      pct.textContent = pctOf(next.scale) + '%';
      mem = { id: ids[cur], scale: next.scale, x: next.x, y: next.y };
    }
    function openPose() {
      var v = nat();
      if (mem && mem.id === ids[cur]) {
        var fit = fitOf(v, size);
        commit(clampPan({ scale: clampScale(mem.scale, fit), x: mem.x, y: mem.y }, v, size));
      } else commit(refitted(v, size));
    }
    function measure() {
      var r = vp.getBoundingClientRect();
      var prev = size;
      size = { w: r.width, h: r.height };
      if (!opened) {
        if (size.w <= 0 || size.h <= 0) return;
        opened = true;
        openPose();
        return;
      }
      commit(resizedPose(pose, nat(), prev, size));
    }

    function stops() {
      var stop = stopIndex(focused, cur, items.length);
      for (var j = 0; j < items.length; j++) items[j].setAttribute('tabindex', j === stop ? '0' : '-1');
    }
    function mark(el, on) {
      el.classList.toggle('cur', on);
    }
    function current(el, on) {
      if (on) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    }
    function paint() {
      for (var k = 0; k < n; k++) {
        var on = k === cur;
        mark(cards[k], on);
        current(cards[k].querySelector('.bd-card-main'), on);
        var row = items[k].closest('li');
        if (row) mark(row, on);
        current(items[k], on);
        mark(filmItems[k], on);
        current(filmItems[k], on);
        worlds[k].hidden = !on;
        caps[k].hidden = !on;
      }
      pos.textContent = cur + 1 + ' / ' + n;
      barFill.style.width = ((cur + 1) / n) * 100 + '%';
      prevBtn.disabled = cur <= 0;
      nextBtn.disabled = cur >= n - 1;
      stops();
    }
    function bringTo(el, opts) {
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView(opts);
    }
    function select(k, reveal) {
      if (k < 0 || k >= n) return;
      var changed = k !== cur;
      cur = k;
      paint();
      if (changed && opened) commit(refitted(nat(), size));
      bringTo(items[cur], { block: 'nearest' });
      if (view === 'strip') bringTo(filmItems[cur], { inline: 'center', block: 'nearest' });
      if (view === 'grid' && reveal) bringTo(cards[cur], { block: 'nearest' });
    }
    function step(dir) {
      select(cur + (dir === 'next' ? 1 : -1), true);
    }

    function setView(v) {
      if (v === view) return;
      if (v === 'draw' && (view === 'grid' || view === 'strip')) prevView = view;
      view = v;
      var staged = view !== 'grid';
      article.setAttribute('data-view', view);
      for (var k = 0; k < segBtns.length; k++) segBtns[k].setAttribute('aria-pressed', String(segBtns[k].getAttribute('data-view') === view));
      grid.hidden = staged;
      stage.hidden = !staged;
      film.hidden = view !== 'strip';
      if (staged) {
        stage.setAttribute('data-mode', view);
        measure();
        if (view === 'strip') bringTo(filmItems[cur], { inline: 'center', block: 'nearest' });
      } else {
        opened = false;
        size = { w: 0, h: 0 };
        bringTo(cards[cur], { block: 'nearest' });
      }
    }
    function openFrame(k) {
      select(k, false);
      setView('draw');
    }

    // ---- list toggle: wide = side by side, narrow = drawer ----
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
    sideBtn.addEventListener('click', function () {
      if (wide()) wideClosed = !wideClosed;
      else drawer = !drawer;
      syncSide();
    });
    window.addEventListener('resize', syncSide);
    syncSide();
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
    // ---- list: click and keyboard ----
    if (list) {
      list.addEventListener('click', function (ev) {
        var t = ev.target;
        var it = t && t.closest ? t.closest('.bd-item') : null;
        if (!it) return;
        select(items.indexOf(it), true);
        closeDrawer();
      });
      list.addEventListener('focusin', function (ev) {
        var it = ev.target && ev.target.closest ? ev.target.closest('.bd-item') : null;
        if (it) {
          focused = items.indexOf(it);
          stops();
        }
      });
      list.addEventListener('focusout', function (ev) {
        if (!ev.relatedTarget || !list.contains(ev.relatedTarget)) {
          focused = null;
          stops();
        }
      });
      list.addEventListener('keydown', function (ev) {
        var at = items.indexOf(document.activeElement);
        if (at < 0) return;
        var next = nextFrameIndex(ev, at, items.length);
        if (next === null) return;
        ev.preventDefault();
        items[next].focus();
      });
    }

    // ---- top bar: view switch ----
    for (i = 0; i < segBtns.length; i++)
      segBtns[i].addEventListener('click', function (ev) {
        setView(ev.currentTarget.getAttribute('data-view'));
      });

    // ---- grid: press = select, double click / Enter / button = open in focus ----
    function cardIndex(el) {
      var li = el && el.closest ? el.closest('li.bd-card') : null;
      var id = li ? li.getAttribute('data-frame') : null;
      return id !== null && Object.prototype.hasOwnProperty.call(index, id) ? index[id] : -1;
    }
    grid.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var k = cardIndex(t);
      if (k < 0) return;
      if (t.closest('.bd-quick button')) openFrame(k);
      else if (t.closest('.bd-card-main')) select(k, false);
    });
    grid.addEventListener('dblclick', function (ev) {
      var t = ev.target;
      if (!t || !t.closest || !t.closest('.bd-card-main')) return;
      var k = cardIndex(t);
      if (k >= 0) openFrame(k);
    });
    grid.addEventListener('keydown', function (ev) {
      var t = ev.target;
      if (ev.key !== 'Enter' || ev.repeat || ev.isComposing || ev.keyCode === 229 || !t || !t.closest || !t.closest('.bd-card-main')) return;
      var k = cardIndex(t);
      if (k < 0) return;
      ev.preventDefault();
      openFrame(k);
    });

    // ---- film: press = select ----
    film.addEventListener('click', function (ev) {
      var t = ev.target;
      var it = t && t.closest ? t.closest('.bd-si') : null;
      if (it) select(filmItems.indexOf(it), false);
    });

    // ---- controls ----
    function zoomBy(factor) {
      var v = nat();
      commit(zoomAt(pose, v, size, fitOf(v, size), pose.scale * factor, { x: 0, y: 0 }));
    }
    prevBtn.addEventListener('click', function () {
      step('prev');
    });
    nextBtn.addEventListener('click', function () {
      step('next');
    });
    barBtn.addEventListener('click', function (ev) {
      var r = barBtn.getBoundingClientRect();
      if (r.width > 0) select(Math.min(n - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * n))), false);
    });
    zoomOut.addEventListener('click', function () {
      zoomBy(1 / ZOOM_STEP);
    });
    zoomIn.addEventListener('click', function () {
      zoomBy(ZOOM_STEP);
    });
    fitBtn.addEventListener('click', function () {
      commit(refitted(nat(), size));
    });

    // ---- figure: wheel (move; Ctrl/Cmd = zoom), drag, double click ----
    vp.addEventListener(
      'wheel',
      function (ev) {
        var v = nat();
        var next = wheelPose(pose, ev, vp.getBoundingClientRect(), v, size, fitOf(v, size));
        if (!next) return;
        ev.preventDefault();
        commit(next);
      },
      { passive: false }
    );
    vp.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return;
      dragged = false;
      drag = { x: ev.clientX, y: ev.clientY, pose: pose, id: ev.pointerId };
    });
    vp.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      if (!dragged) {
        if (isClickGesture(drag, { x: ev.clientX, y: ev.clientY })) return;
        dragged = true;
        try {
          vp.setPointerCapture(drag.id);
        } catch (e) {}
      }
      commit(clampPan({ scale: drag.pose.scale, x: drag.pose.x + ev.clientX - drag.x, y: drag.pose.y + ev.clientY - drag.y }, nat(), size));
    });
    function endPointer(ev) {
      try {
        if (drag && vp.hasPointerCapture(ev.pointerId)) vp.releasePointerCapture(ev.pointerId);
      } catch (e) {}
      drag = null;
    }
    vp.addEventListener('pointerup', endPointer);
    vp.addEventListener('pointercancel', endPointer);
    vp.addEventListener('dblclick', function (ev) {
      var r = vp.getBoundingClientRect();
      var v = nat();
      var fit = fitOf(v, size);
      var cursor = { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 };
      commit(zoomAt(pose, v, size, fit, toggleScale(pose.scale, fit), cursor));
    });

    // ---- keyboard: <- -> (strip / focus), Esc ----
    document.addEventListener('keydown', function (ev) {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        if (drawer && !wide()) {
          closeDrawer();
          sideBtn.focus();
          return;
        }
        var to = backView(view, prevView);
        if (to) setView(to);
        return;
      }
      var dir = boardKeyDir(ev);
      if (!dir || view === 'grid' || keyTargetBlocked(ev.target) || keyTargetBlocked(document.activeElement)) return;
      ev.preventDefault();
      var now = Date.now();
      if (ev.repeat && now - lastKey < KEY_REPEAT_MS) return;
      lastKey = now;
      step(dir);
    });

    paint();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(vp);
    else window.addEventListener('resize', measure);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;

/**
 * `STANDALONE_BOARD_SCRIPT` の SHA-256（base64）。書き出した文書の CSP が、この値のスクリプトだけを許す（`BOARD_CSP`）。
 * **スクリプトを変えたら、この値も変える**：単体テストが、スクリプトから求めた値と比べ、食い違えば、正しい値を示して落ちる
 */
export const BOARD_SCRIPT_SHA256 = 'MY7h2ZIN2uj1tZePEN2Lo3cWuJGtRGC4i90RjAwiCkU=';

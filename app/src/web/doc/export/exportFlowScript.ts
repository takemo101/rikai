// フローの HTML の書き出し（F77）に入れる、**ただ 1 つのスクリプト**（`STANDALONE_FLOW_SCRIPT`）。スライドの書き出し（`exportStandaloneScript.ts` の `STANDALONE_DECK_SCRIPT`）と同じ流儀：
// **固定の定数の文字列**で、AI の文字（カードの題・あらすじ・子ページ）を、1 字も含まない。`auditFlowExport` が、この定数と完全に一致する `<script>` を、`<head>` に、ちょうど 1 つだけ許す。
// さらに、書き出した文書の CSP（`FLOW_CSP`）は、**このスクリプトの SHA-256 だけ**に、スクリプトの実行を許す（`FLOW_SCRIPT_SHA256`）：書き出した文書に、あとから足されたスクリプト・イベント属性は、ブラウザが動かさない。
// 通信しない・`eval` しない・外部の参照なし・`innerHTML` なし。DOM は、属性・class・`textContent`・`createElement` だけ。**文字は、すべて、文書の DOM から読み、`textContent` で書く**（HTML を組み立てない）：
// カードの詳細（種類・題・あらすじ・つながる線・線の詳細）は、書き出すときに、**すべて、文書の DOM として作ってある**（`exportFlowDom.ts` の `detailEl`）。このスクリプトは、どれを見せるか（`hidden`）を決めるだけ。
//
// ## 役目（**画面（`flow/FlowCanvas.tsx`・`FlowStrip.tsx`・`FlowModal.tsx`・`layout/CardList.tsx`）と、同じ操作**）
//   0. **外観（ライト／ダーク）の選び**（上の操作帯：自動｜ライト｜ダーク）：`<html data-theme="light|dark">` を付ける（自動は、付けない＝OS の設定に従う：CSS が、`data-theme` と `prefers-color-scheme` で、文書・図・カード・モーダルの色と、ライト／ダークの両方で描いた図を、切り替える）。
//      選びは `localStorage`（キーは、標準の書き出しと同じ：1 度選べば、どの書き出しにも効く）に保存する。保存できなければ（`file://` など）、選びは、この文書を開いている間だけ有効（`data-unsaved`・説明を付ける：黙って握り潰さない）。保存した選びは、**描く前に**（`<head>` の中で）付ける。
//   1. **図の拡大縮小・移動**（画面の `FlowCanvas` と同じ操作・同じ規則）：**ホイール・2 本指のスクロール＝移動**・**Ctrl／⌘ ＋ ホイール（トラックパッドのピンチ）＝カーソルを中心に拡大縮小**・2 本指のピンチ（タッチ）・ドラッグ＝移動・ダブルクリック（背景：全体 ↔ 等倍）・ボタン（縮小・拡大・全体に合わせる）。
//      倍率の下限は「全体に合わせる」・上限は 800%。**開いたときの倍率**：全体が収まる倍率が OPEN_FIT_MIN（0.75）以上なら全体・未満なら READ_SCALE（0.9） で、開始カードを左寄り（`TB` は上寄り）・中央に見せる。密度（LOD）：縮小が進むと、あらすじ・題を出さない（`data-lod`）。
//      計算（`FLOW_MATH_SOURCE`）は、画面の純粋関数（`focus/zoom.ts`・`flow/viewport.ts`）と同じ式：**単体テストが、同じ文字列を実行して、画面の関数と、答えを突き合わせる**（食い違えば、落ちる）。
//   2. **選ぶ（1 回押す）／詳細を開く（もう一度押す・ダブルクリック・「詳細を見る」）**：カード・線・線の札を押すと、**選ぶだけ**（図は動かない）：カードに `sel`・つながる線に `fe-rel`（線の札に `fe-label-rel`）・つながるカードに `rel`（線を選べば、線に `fe-sel`・両端のカードに `rel`）・選んだカードに「✓」（`.fc-check`）。
//      図の下の操作帯（`.flowstrip`）が、「✓ 選択中・種類・題・詳細を見る・外す」に変わる。選んでいるものを**もう一度押す**（ダブルクリック・「詳細を見る」）と、**詳細のモーダル**（`role="dialog"`・`aria-modal="true"`：このスクリプトが付ける）が開く：
//      種類・題・あらすじ・つながる線（押すと、そのカードの詳細へ移る＝モーダルの中で前後に移れる。「線」で、線の詳細）・子ページ（書き出した文書に、描いて入れてある `section.rk-doc`）。子ページ内の `a[href="#card=<id>"]`（`page:` のリンク）を押すと、そのカードの詳細へ移る。
//      開いている間：背景（上の操作帯・左の一覧・図・線の一覧）は `inert`・図の拡大縮小・移動は止まる・焦点はモーダルの中に閉じ込める（Tab・Shift+Tab は、中を回る）・背景（幕）を押す・「×」・Esc で、モーダルだけ閉じる（**選びは残る**）。閉じたら、焦点は、開いた要素へ戻る。
//      選びを外す：図の背景を押す・「外す」（画面と同じ：Esc では、外さない）。Esc は、モーダル → 重ねて開いている左の一覧、の順（IME 中の Esc は除く）：この文書の中だけ。ほかのグローバルなショートカットは、持たない。
//      **選んだカードは、URL のハッシュに残す**（`history.replaceState`：履歴を積まない）：選んでいるだけ＝`#card=<id>`・詳細まで開いている＝`#card=<id>&detail`（線は残さない）。開いたとき・ハッシュが変わったとき、ハッシュのとおりにする。
//   3. **左のカード一覧**（画面の `CardList` と同じ：`aside#side` の `nav.fl-list`）：押す＝選んで、図の中央へ寄せる・選んでいるものをもう一度押す＝詳細。**キーボード**：Tab の止まりは 1 つ・↑↓・Home・End でカードの間・←→で、行の中（項目 ↔ 子ページのリンク）：部品の中の移動で、グローバルなショートカットではない（`FLOW_NAV_SOURCE`：画面の `cardNav.ts` と同じ式）。
//      見出し「カード」を押すと、一覧を畳む・開く。図で選ぶと、その行が一覧の見える所へ動く。開閉は、上の操作帯の「☰」（広い窓＝並べて出す・狭い窓＝重ねて出す〔ドロワー〕。既定は、広い窓だけ開く）。
//   4. スクリプトが動かない（`rk-js` が付かない）とき：図は、スクロールで見られ、子ページは、図の下に、全部並ぶ（CSS：`exportFlowParts.ts`）。
// 付けるのは、`<html>` の class（`rk-js`・`fl-modal-open`）・`data-theme`・要素の class（`sel`・`rel`・`cur`・`fe-plain`／`fe-rel`／`fe-sel`・`fe-label-plain`／`fe-label-rel`／`fe-label-sel`）・`aria-pressed`・`aria-current`・`aria-expanded`・`aria-label`・`tabindex`・`hidden`・`inert`・`role`・`aria-modal`・`transform`・
// `data-lod`・`data-sel`・`data-open`・`data-side`・`data-drawer`・`--fz`・`--fr`・`--gs`・`--gx`・`--gy`・選んだカードの「✓」（`.fc-check`）・一覧の「✓」（`.fl-check`）・線の光（`.fe-halo`）だけ。

import { FIT_CAP, LOD_SUMMARY, LOD_TITLE, OPEN_FIT_MIN, PAD, READ_SCALE } from '../../flow/viewport';
import { CLICK_SLOP, FIT_H, FIT_W, ZOOM_MAX, ZOOM_STEP } from '../../focus/zoom';
import { THEME_KEY } from './exportCommon';

/** 書き出した文書の、要素の `id`（実行部が、`getElementById` で探す）。`side`：左の一覧（画面の `#side` と同じ id：画面の CSS が、そのまま当たる） */
export const FLOW_IDS = {
  viewport: 'rk-vp',
  world: 'rk-world',
  zoomOut: 'rk-out',
  zoomIn: 'rk-in',
  fit: 'rk-fit',
  pct: 'rk-pct',
  body: 'rk-body',
  appearance: 'rk-appearance',
  sideBtn: 'rk-side-btn',
  side: 'side',
  strip: 'rk-strip',
  stripKind: 'rk-strip-kind',
  stripTitle: 'rk-strip-title',
  stripDetail: 'rk-strip-detail',
  stripOff: 'rk-strip-off',
  modal: 'rk-modal',
  pane: 'rk-pane',
  paneClose: 'rk-pane-close',
  paneScroll: 'rk-pane-scroll',
} as const;

/** URL のハッシュ：`#card=<カードの id>`（カードの `id` の形：`FLOW_ID`）。詳細まで開いているときは、末尾に `&detail` */
export const CARD_HASH_PREFIX = '#card=';
export const DETAIL_HASH_SUFFIX = '&detail';

/** 左の一覧を、本文の横に並べる窓の幅（px）：これ以上は並べる・未満は重ねて出す（ドロワー）。画面の `SIDE_AUTO_HIDE_BELOW`（`layout/geometry.ts`）と同じ。CSS（`exportFlowParts.ts`）も同じ値を読む */
export const SIDE_WIDE_MIN = 1101;

/**
 * 拡大縮小・移動の計算：`focus/zoom.ts`・`flow/viewport.ts` の純粋関数と、**同じ式**（定数は、画面の値を、そのまま埋める）。引数の形も同じ：姿勢 `{scale, x, y}`・外接 `{x, y, w, h}`・窓 `{w, h}`。
 * 単体テストが、同じ文字列を実行して、画面の関数と、ランダムな入力で突き合わせる。
 */
export const FLOW_MATH_SOURCE = `
  var FIT_W = ${FIT_W};
  var FIT_H = ${FIT_H};
  var ZOOM_MAX = ${ZOOM_MAX};
  var ZOOM_STEP = ${ZOOM_STEP};
  var CLICK_SLOP = ${CLICK_SLOP};
  var PAD = ${PAD};
  var FIT_CAP = ${FIT_CAP};
  var OPEN_FIT_MIN = ${OPEN_FIT_MIN};
  var READ_SCALE = ${READ_SCALE};
  var LOD_SUMMARY = ${LOD_SUMMARY};
  var LOD_TITLE = ${LOD_TITLE};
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
  function natOf(bounds) {
    return { w: bounds.w + PAD * 2, h: bounds.h + PAD * 2 };
  }
  function fitOf(nat, view) {
    var fit = 1;
    if (nat.w > 0 && nat.h > 0 && view.w > 0 && view.h > 0)
      fit = Math.min((view.w * FIT_W) / nat.w, (view.h * FIT_H) / nat.h);
    return Math.min(fit, FIT_CAP);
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
  function panByWheel(pose, dx, dy, nat, view) {
    return clampPan({ scale: pose.scale, x: pose.x - dx, y: pose.y - dy }, nat, view);
  }
  function isClickGesture(down, up) {
    if (!down) return true;
    return Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_SLOP;
  }
  function lodOf(scale) {
    return scale < LOD_TITLE ? 'box' : scale < LOD_SUMMARY ? 'title' : 'full';
  }
  function readableScale(fit) {
    return fit >= OPEN_FIT_MIN ? fit : READ_SCALE;
  }
  function screenOf(pose, bounds, view, q) {
    return {
      x: view.w / 2 + pose.x + (q.x - bounds.w / 2) * pose.scale,
      y: view.h / 2 + pose.y + (q.y - bounds.h / 2) * pose.scale
    };
  }
  function transformOf(pose, bounds, view) {
    var t = screenOf(pose, bounds, view, { x: 0, y: 0 });
    return 'translate(' + Math.round(t.x * 100) / 100 + 'px, ' + Math.round(t.y * 100) / 100 + 'px) scale(' + pose.scale + ')';
  }
  function centerOn(pose, bounds, view, fit, q) {
    var scale = clampScale(Math.max(pose.scale, readableScale(fit)), fit);
    var next = { scale: scale, x: -(q.x - bounds.w / 2) * scale, y: -(q.y - bounds.h / 2) * scale };
    return clampPan(next, natOf(bounds), view);
  }
  function openPose(bounds, view, direction, start) {
    var nat = natOf(bounds);
    var fit = fitOf(nat, view);
    var scale = readableScale(fit);
    if (!start || scale <= fit + 1e-6) return fitPose(fit);
    var qx = start.x - bounds.x;
    var qy = start.y - bounds.y;
    var edge = PAD * scale;
    var pose =
      direction === 'TB'
        ? { scale: scale, x: -(qx + start.w / 2 - bounds.w / 2) * scale, y: edge - view.h / 2 - (qy - bounds.h / 2) * scale }
        : { scale: scale, x: edge - view.w / 2 - (qx - bounds.w / 2) * scale, y: -(qy + start.h / 2 - bounds.h / 2) * scale };
    return clampPan(pose, nat, view);
  }
  function isFitted(pose, fit) {
    return pose.scale <= fit + 1e-6;
  }
  function resizedPose(pose, nat, prev, view) {
    if (view.w <= 0 || view.h <= 0) return pose;
    var fit = fitOf(nat, view);
    var known = prev.w > 0 && prev.h > 0;
    if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
    return clampPan({ scale: Math.max(pose.scale, fit), x: pose.x, y: pose.y }, nat, view);
  }
  function isShown(pose, bounds, view, r) {
    var a = screenOf(pose, bounds, view, { x: r.x, y: r.y });
    var b = screenOf(pose, bounds, view, { x: r.x + r.w, y: r.y + r.h });
    return a.x >= 0 && a.y >= 0 && b.x <= view.w && b.y <= view.h;
  }
`;

/**
 * 左のカード一覧のキーボードの移動：`layout/cardNav.ts`（`isNavKey`・`nextRow`・`nextInRow`・`stopIndex`）と `overlay/strip.ts` の `stepIndex` と、**同じ式**。
 * 単体テストが、同じ文字列を実行して、画面の関数と、すべてのキーの組み合わせで突き合わせる。
 */
export const FLOW_NAV_SOURCE = `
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
  function nextInRow(key, at, count) {
    if (NAV_ROW.indexOf(key) < 0 || at < 0 || count <= 0) return null;
    var to = stepIndex(key, at, count);
    return to === null || to === at ? null : to;
  }
  function stopIndex(focused, selected, count) {
    return Math.max(0, Math.min(focused === null ? Math.max(selected, 0) : focused, count - 1));
  }
`;

/** 文書の中で、カードの `id` を、ハッシュ（`#card=<id>`）から読む正規表現の元（`FLOW_ID` と同じ形：`shared/flow.ts`）。実行部が、これで、ハッシュを検査する */
const ID_SOURCE = '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$';

export const STANDALONE_FLOW_SCRIPT = `(function () {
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
      if (mode) window.localStorage.setItem(KEY, mode);
      else window.localStorage.removeItem(KEY);
      return true;
    } catch (e) {
      return false;
    }
  }
  var saved = load();
  if (saved) root.setAttribute('data-theme', saved);
  function wireAppearance(group) {
    var buttons = group.querySelectorAll('button[data-mode]');
    var note = group.getAttribute('title');
    function mark() {
      var cur = explicit() || 'auto';
      for (var k = 0; k < buttons.length; k++)
        buttons[k].setAttribute('aria-pressed', String(buttons[k].getAttribute('data-mode') === cur));
    }
    group.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-mode]') : null;
      var mode = b ? b.getAttribute('data-mode') : null;
      if (mode !== 'auto' && mode !== 'light' && mode !== 'dark') return;
      if (mode === 'auto') root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', mode);
      if (store(mode === 'auto' ? null : mode)) {
        group.removeAttribute('data-unsaved');
        group.setAttribute('title', note);
      } else {
        group.setAttribute('data-unsaved', '');
        group.setAttribute('title', note + '\\uff08\\u3053\\u306e\\u74b0\\u5883\\u3067\\u306f\\u3001\\u9078\\u3073\\u3092\\u4fdd\\u5b58\\u3067\\u304d\\u307e\\u305b\\u3093\\uff09');
      }
      mark();
    });
    mark();
  }
  ${FLOW_MATH_SOURCE}
  ${FLOW_NAV_SOURCE}
  var ID = /${ID_SOURCE}/;
  var PREFIX = '${CARD_HASH_PREFIX}';
  var DETAIL = '${DETAIL_HASH_SUFFIX}';
  var SIDE_WIDE_MIN = ${SIDE_WIDE_MIN};
  var NS = 'http://www.w3.org/2000/svg';
  function init() {
    function $(id) {
      return document.getElementById(id);
    }
    var app = document.querySelector('.rk-app');
    var vp = $('${FLOW_IDS.viewport}');
    var world = $('${FLOW_IDS.world}');
    var body = $('${FLOW_IDS.body}');
    var group = $('${FLOW_IDS.appearance}');
    var sideBtn = $('${FLOW_IDS.sideBtn}');
    var side = $('${FLOW_IDS.side}');
    var strip = $('${FLOW_IDS.strip}');
    var stripKind = $('${FLOW_IDS.stripKind}');
    var stripTitle = $('${FLOW_IDS.stripTitle}');
    var stripDetail = $('${FLOW_IDS.stripDetail}');
    var stripOff = $('${FLOW_IDS.stripOff}');
    var modal = $('${FLOW_IDS.modal}');
    var pane = $('${FLOW_IDS.pane}');
    var zoomOut = $('${FLOW_IDS.zoomOut}');
    var zoomIn = $('${FLOW_IDS.zoomIn}');
    var fitBtn = $('${FLOW_IDS.fit}');
    var pct = $('${FLOW_IDS.pct}');
    var paneClose = $('${FLOW_IDS.paneClose}');
    var paneScroll = $('${FLOW_IDS.paneScroll}');
    var links = document.querySelector('.rk-app > .rk-links');
    if (group) wireAppearance(group);
    if (!app || !vp || !world || !body || !modal || !pane || !links || !zoomOut || !zoomIn || !fitBtn || !pct) return;
    if (!sideBtn || !side || !strip || !stripKind || !stripTitle || !stripDetail || !stripOff || !paneClose || !paneScroll) return;
    var header = document.querySelector('.rk-app > .rk-bar');
    var cols = document.querySelector('.rk-app > .rk-cols');
    if (!header || !cols) return;
    pane.setAttribute('role', 'dialog');
    pane.setAttribute('aria-modal', 'true');
    var list = side.querySelector('nav');
    var direction = vp.getAttribute('data-direction') === 'TB' ? 'TB' : 'LR';
    var bounds = { x: 0, y: 0, w: world.offsetWidth, h: world.offsetHeight };
    var nat = natOf(bounds);
    var cards = Array.prototype.slice.call(world.querySelectorAll('.fc'));
    var byId = Object.create(null);
    var i;
    for (i = 0; i < cards.length; i++) {
      var cid = cards[i].getAttribute('data-card');
      if (cid && ID.test(cid) && !Object.prototype.hasOwnProperty.call(byId, cid)) byId[cid] = cards[i];
      cards[i].setAttribute('aria-pressed', 'false');
    }
    var edges = [];
    var edgeById = Object.create(null);
    var labels = Object.create(null);
    var labelEls = world.querySelectorAll('.fe-label');
    for (i = 0; i < labelEls.length; i++) {
      labels[labelEls[i].getAttribute('data-edge-label')] = labelEls[i];
      labelEls[i].setAttribute('aria-pressed', 'false');
    }
    var gs = world.querySelectorAll('g.fe');
    for (i = 0; i < gs.length; i++) {
      var eid = gs[i].getAttribute('data-edge');
      var item = {
        id: eid,
        g: gs[i],
        from: gs[i].getAttribute('data-from'),
        to: gs[i].getAttribute('data-to'),
        label: Object.prototype.hasOwnProperty.call(labels, eid) ? labels[eid] : null
      };
      edges.push(item);
      edgeById[eid] = item;
    }
    var details = Object.create(null);
    var detailEls = paneScroll.querySelectorAll(':scope > [data-detail]');
    for (i = 0; i < detailEls.length; i++) {
      detailEls[i].hidden = true;
      details[detailEls[i].getAttribute('data-detail')] = detailEls[i];
    }
    var docs = Object.create(null);
    var docEls = pane.querySelectorAll('.rk-docs > .rk-doc');
    for (i = 0; i < docEls.length; i++) {
      docEls[i].hidden = true;
      docs[docEls[i].getAttribute('data-doc')] = docEls[i];
    }
    var items = list ? Array.prototype.slice.call(list.querySelectorAll('.fl-item')) : [];
    var foldBtn = list ? list.querySelector('.side-hb') : null;
    var checkText = strip.querySelector('.fs-sel') ? strip.querySelector('.fs-sel').textContent : '';
    function has(map, key) {
      return key !== null && Object.prototype.hasOwnProperty.call(map, key);
    }
    function text(el, sel) {
      var t = el ? el.querySelector(sel) : null;
      return t ? t.textContent : '';
    }

    var size = { w: 0, h: 0 };
    var pose = fitPose(1);
    var opened = false;
    var sel = null;
    var open = false;
    var focused = null;
    var back = null;
    var firstKey = '';
    var movedTo = null;
    var dragged = false;
    var drag = null;
    var ptrs = {};
    var pinch = null;
    var downOnVeil = null;
    var wideClosed = false;
    var drawer = false;

    function geometry() {
      return { view: size, fit: fitOf(nat, size) };
    }
    function commit(next) {
      pose = next;
      world.style.transform = transformOf(next, bounds, size);
      var at = screenOf(next, bounds, size, { x: 0, y: 0 });
      vp.style.setProperty('--gs', String(next.scale));
      vp.style.setProperty('--gx', Math.round(at.x * 10) / 10 + 'px');
      vp.style.setProperty('--gy', Math.round(at.y * 10) / 10 + 'px');
      vp.setAttribute('data-lod', lodOf(next.scale));
      vp.style.setProperty('--fz', String(Math.min(4, Math.max(0.4, 1 / next.scale))));
      vp.style.setProperty('--fr', String(Math.min(10, Math.max(0.6, 1 / next.scale))));
      pct.textContent = Math.round(next.scale * 100) + '%';
    }
    function measure() {
      var r = vp.getBoundingClientRect();
      var prev = size;
      size = { w: r.width, h: r.height };
      if (!opened) {
        if (size.w <= 0 || size.h <= 0) return;
        opened = true;
        var first = null;
        for (var k = 0; k < cards.length; k++) {
          if (cards[k].classList.contains('k-start')) {
            first = cards[k];
            break;
          }
        }
        if (!first && cards.length) first = cards[0];
        var start = first ? { x: first.offsetLeft, y: first.offsetTop, w: first.offsetWidth, h: first.offsetHeight } : null;
        commit(openPose(bounds, size, direction, start));
        fromHash(true);
        return;
      }
      commit(resizedPose(pose, nat, prev, size));
    }
    // center the card/edge (like the app: from the list or the links, not from a click on the figure)
    function reveal(kind, id) {
      var g = geometry();
      var q = null;
      if (kind === 'card' && has(byId, id)) {
        var c = byId[id];
        q = { x: c.offsetLeft + c.offsetWidth / 2, y: c.offsetTop + c.offsetHeight / 2 };
      } else if (kind === 'edge' && has(edgeById, id)) {
        var e = edgeById[id];
        if (e.label) q = { x: e.label.offsetLeft + e.label.offsetWidth / 2, y: e.label.offsetTop + e.label.offsetHeight / 2 };
        else {
          var line = e.g.querySelector('.fe-line');
          var vb = (world.querySelector('svg.flowedges').getAttribute('viewBox') || '0 0 0 0').split(' ');
          if (line && typeof line.getTotalLength === 'function') {
            var p = line.getPointAtLength(line.getTotalLength() / 2);
            q = { x: p.x - Number(vb[0]), y: p.y - Number(vb[1]) };
          }
        }
      }
      if (q) commit(centerOn(pose, bounds, g.view, g.fit, q));
    }

    function keyOf(s) {
      return s ? s.kind + ':' + s.id : '';
    }
    function setHash() {
      try {
        var h = sel && sel.kind === 'card' ? PREFIX + sel.id + (open ? DETAIL : '') : '';
        window.history.replaceState(null, '', window.location.pathname + window.location.search + h);
      } catch (e) {}
    }
    function makeCheck(cls, title) {
      var mark = document.createElement('span');
      mark.className = cls;
      mark.title = title;
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'lucide');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS(NS, 'path');
      path.setAttribute('d', 'M20 6 9 17l-5-5');
      svg.appendChild(path);
      mark.appendChild(svg);
      return mark;
    }
    function setEdge(e, st) {
      e.g.classList.remove('fe-plain', 'fe-rel', 'fe-sel');
      e.g.classList.add('fe-' + st);
      var halo = e.g.querySelector('.fe-halo');
      if (st === 'sel' && !halo) {
        var line = e.g.querySelector('.fe-line');
        halo = document.createElementNS(NS, 'path');
        halo.setAttribute('class', 'fe-halo');
        halo.setAttribute('d', line ? line.getAttribute('d') : '');
        e.g.insertBefore(halo, e.g.firstChild);
      } else if (st !== 'sel' && halo) e.g.removeChild(halo);
      if (e.label) {
        e.label.classList.remove('fe-label-plain', 'fe-label-rel', 'fe-label-sel');
        e.label.classList.add('fe-label-' + st);
        e.label.setAttribute('aria-pressed', String(st === 'sel'));
      }
    }
    // marks on the figure: selected, related, dimmed
    function paint() {
      var k;
      for (k = 0; k < cards.length; k++) {
        cards[k].classList.remove('sel', 'rel');
        cards[k].setAttribute('aria-pressed', 'false');
      }
      var marks = world.querySelectorAll('.fc-check');
      for (k = 0; k < marks.length; k++) marks[k].parentNode.removeChild(marks[k]);
      for (k = 0; k < edges.length; k++) {
        var e = edges[k];
        var st = 'plain';
        if (sel && sel.kind === 'edge' && e.id === sel.id) st = 'sel';
        else if (sel && sel.kind === 'card' && (e.from === sel.id || e.to === sel.id)) st = 'rel';
        setEdge(e, st);
        if (st !== 'plain') {
          var ends = [e.from, e.to];
          for (var m = 0; m < ends.length; m++) if (has(byId, ends[m]) && !(sel.kind === 'card' && ends[m] === sel.id)) byId[ends[m]].classList.add('rel');
        }
      }
      if (sel) vp.setAttribute('data-sel', sel.kind);
      else vp.removeAttribute('data-sel');
      if (sel && sel.kind === 'card' && has(byId, sel.id)) {
        var card = byId[sel.id];
        card.classList.remove('rel');
        card.classList.add('sel');
        card.setAttribute('aria-pressed', 'true');
        var head = card.querySelector('.fc-head');
        if (head) head.insertBefore(makeCheck('fc-check', checkText), head.firstChild);
      }
    }
    // strip below the figure: hint, or the selected item
    function paintStrip() {
      var block = sel ? details[keyOf(sel)] : null;
      var kids = strip.children;
      for (var k = 0; k < kids.length; k++) kids[k].hidden = (kids[k].getAttribute('data-fs') === 'sel') !== !!block;
      if (block) {
        var name = block.getAttribute('data-name') || '';
        stripKind.textContent = text(block, '.flm-kind');
        stripTitle.textContent = name;
        stripTitle.setAttribute('title', name);
        strip.setAttribute('aria-label', (strip.getAttribute(sel.kind === 'card' ? 'data-l-card' : 'data-l-edge') || '') + name);
        strip.setAttribute('data-sel-bar', '');
      } else {
        strip.setAttribute('aria-label', strip.getAttribute('data-l-none') || '');
        strip.removeAttribute('data-sel-bar');
      }
    }
    // card list: current row and the single tab stop
    function paintList() {
      var at = -1;
      for (var k = 0; k < items.length; k++) {
        var on = !!sel && sel.kind === 'card' && items[k].getAttribute('data-card') === sel.id;
        if (on) at = k;
        var row = items[k].closest('li');
        if (row) row.classList.toggle('cur', on);
        if (on) items[k].setAttribute('aria-current', 'true');
        else items[k].removeAttribute('aria-current');
        var mark = items[k].querySelector('.fl-check');
        if (on && !mark) {
          mark = makeCheck('fl-check', checkText);
          mark.setAttribute('aria-hidden', 'true');
          items[k].appendChild(mark);
        } else if (!on && mark) items[k].removeChild(mark);
      }
      stops(at);
      if (at >= 0 && typeof items[at].scrollIntoView === 'function') items[at].scrollIntoView({ block: 'nearest' });
    }
    function stops(selected) {
      if (selected === undefined) {
        selected = -1;
        for (var k = 0; k < items.length; k++) if (sel && sel.kind === 'card' && items[k].getAttribute('data-card') === sel.id) selected = k;
      }
      var stop = stopIndex(focused, selected, items.length);
      for (var j = 0; j < items.length; j++) items[j].setAttribute('tabindex', j === stop ? '0' : '-1');
    }
    // modal content: show only the selected detail and its child page
    function renderDetail() {
      var block = sel ? details[keyOf(sel)] : null;
      var page = sel && sel.kind === 'card' && has(byId, sel.id) ? byId[sel.id].getAttribute('data-page') : null;
      for (var key in details) if (Object.prototype.hasOwnProperty.call(details, key)) details[key].hidden = details[key] !== block;
      for (var d in docs) if (Object.prototype.hasOwnProperty.call(docs, d)) docs[d].hidden = d !== page;
      pane.setAttribute('aria-label', block ? block.getAttribute('data-label') || '' : '');
      paneScroll.scrollTop = 0;
      var title = block ? block.querySelector('.flm-title') : null;
      if (title) title.focus({ preventScroll: true });
    }
    function select(kind, id, withReveal) {
      var known = kind === 'card' ? has(byId, id) : has(edgeById, id);
      if (!known) return;
      sel = { kind: kind, id: id };
      paint();
      paintStrip();
      paintList();
      if (withReveal) reveal(kind, id);
      if (open) {
        movedTo = keyOf(sel) !== firstKey ? sel : null;
        renderDetail();
      }
      setHash();
    }
    function inertBehind(on) {
      var kids = app.children;
      for (var k = 0; k < kids.length; k++) {
        if (kids[k] === modal) continue;
        if (on) kids[k].setAttribute('inert', '');
        else kids[k].removeAttribute('inert');
      }
    }
    function openDetail() {
      if (sel === null || open) return;
      var at = document.activeElement;
      back = at && at !== document.body ? at : null;
      firstKey = keyOf(sel);
      movedTo = null;
      open = true;
      modal.setAttribute('data-open', '');
      root.classList.add('fl-modal-open');
      inertBehind(true);
      renderDetail();
      setHash();
    }
    function closeDetail() {
      if (!open) return;
      open = false;
      modal.removeAttribute('data-open');
      root.classList.remove('fl-modal-open');
      inertBehind(false);
      var to = null;
      if (movedTo && movedTo.kind === 'card' && has(byId, movedTo.id)) to = byId[movedTo.id];
      else if (back && back.isConnected) to = back;
      else if (sel && sel.kind === 'card' && has(byId, sel.id)) to = byId[sel.id];
      if (to) to.focus({ preventScroll: true });
      back = null;
      movedTo = null;
      setHash();
    }
    function clearSel() {
      closeDetail();
      if (sel === null) return;
      sel = null;
      paint();
      paintStrip();
      paintList();
      setHash();
    }
    function show(kind, id) {
      select(kind, id, true);
      openDetail();
    }
    // press: select, or open the detail when already selected
    function pick(kind, id) {
      if (sel && sel.kind === kind && sel.id === id) openDetail();
      else select(kind, id, false);
    }
    function fromHash(initial) {
      var h = window.location.hash;
      if (h.slice(0, PREFIX.length) === PREFIX) {
        var rest = h.slice(PREFIX.length);
        var wantDetail = rest.length > DETAIL.length && rest.slice(rest.length - DETAIL.length) === DETAIL;
        var id = wantDetail ? rest.slice(0, rest.length - DETAIL.length) : rest;
        if (ID.test(id) && has(byId, id)) {
          if (!sel || sel.kind !== 'card' || sel.id !== id) select('card', id, true);
          if (wantDetail) openDetail();
          else if (open) closeDetail();
          return;
        }
      }
      if (!initial && sel !== null) clearSel();
    }
    function focusables() {
      var all = pane.querySelectorAll('button, a[href], [tabindex="0"]');
      var out = [];
      for (var k = 0; k < all.length; k++) if (!all[k].disabled && !all[k].closest('[hidden]')) out.push(all[k]);
      return out;
    }
    function trap(ev) {
      var order = focusables();
      var first = order[0];
      var last = order[order.length - 1];
      var at = document.activeElement;
      var inside = pane.contains(at);
      var block = sel ? details[keyOf(sel)] : null;
      var title = block ? block.querySelector('.flm-title') : null;
      if (!first) {
        ev.preventDefault();
        if (title) title.focus();
        else paneScroll.focus();
      } else if (ev.shiftKey ? at === first || at === title || !inside : at === last || !inside) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      }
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
      if (open) return;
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
        if (!t || !t.closest) return;
        var link = t.closest('a.fl-open');
        var itemEl = t.closest('.fl-item');
        if (link) {
          ev.preventDefault();
          var row = link.closest('li');
          var cardItem = row ? row.querySelector('.fl-item') : null;
          if (cardItem && !open) {
            show('card', cardItem.getAttribute('data-card'));
            closeDrawer();
          }
          return;
        }
        if (!itemEl || open) return;
        var id = itemEl.getAttribute('data-card');
        if (sel && sel.kind === 'card' && sel.id === id) openDetail();
        else select('card', id, true);
        closeDrawer();
      });
      list.addEventListener('focusin', function (ev) {
        var row = ev.target && ev.target.closest ? ev.target.closest('li') : null;
        var it = row ? row.querySelector('.fl-item') : null;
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
        var kind = isNavKey(ev);
        if (!kind) return;
        var here = document.activeElement;
        var row = here && list.contains(here) ? here.closest('li') : null;
        var inRow = row ? Array.prototype.slice.call(row.querySelectorAll('.fl-item, .fl-open')) : [];
        if (kind === 'row') {
          var to = nextInRow(ev.key, inRow.indexOf(here), inRow.length);
          if (to === null) return;
          ev.preventDefault();
          inRow[to].focus();
          return;
        }
        var at = inRow[0] ? items.indexOf(inRow[0]) : -1;
        var next = at < 0 ? null : nextRow(ev.key, at, items.length);
        if (next === null) return;
        ev.preventDefault();
        items[next].focus();
      });
    }

    // ---- strip ----
    stripDetail.addEventListener('click', openDetail);
    stripOff.addEventListener('click', function () {
      if (!open) clearSel();
    });

    // ---- buttons and modal ----
    function zoomBy(factor) {
      var g = geometry();
      commit(zoomAt(pose, nat, g.view, g.fit, pose.scale * factor, { x: 0, y: 0 }));
    }
    zoomOut.addEventListener('click', function () {
      if (!open) zoomBy(1 / ZOOM_STEP);
    });
    zoomIn.addEventListener('click', function () {
      if (!open) zoomBy(ZOOM_STEP);
    });
    fitBtn.addEventListener('click', function () {
      if (!open) commit(fitPose(geometry().fit));
    });
    paneClose.addEventListener('click', closeDetail);
    modal.addEventListener('pointerdown', function (ev) {
      downOnVeil = ev.target === modal;
    });
    modal.addEventListener('click', function (ev) {
      var veil = ev.target === modal && downOnVeil !== false;
      downOnVeil = null;
      if (veil && ev.detail < 2) closeDetail();
    });
    modal.addEventListener(
      'wheel',
      function (ev) {
        if (ev.target === modal) ev.preventDefault();
      },
      { passive: false }
    );
    pane.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var go = t.closest('button[data-go]');
      if (go) {
        select('card', go.getAttribute('data-go'), true);
        return;
      }
      var edge = t.closest('button[data-go-edge]');
      if (edge) {
        select('edge', edge.getAttribute('data-go-edge'), true);
        return;
      }
      var link = t.closest('a.rk-cardlink');
      if (link) {
        var h = link.getAttribute('href') || '';
        var id = h.slice(0, PREFIX.length) === PREFIX ? h.slice(PREFIX.length) : '';
        if (ID.test(id) && has(byId, id)) {
          ev.preventDefault();
          select('card', id, true);
        }
      }
    });

    // ---- figure: wheel, pinch, drag, double click ----
    vp.addEventListener(
      'wheel',
      function (ev) {
        if (open) return;
        ev.preventDefault();
        var r = vp.getBoundingClientRect();
        var g = geometry();
        if (isZoomWheel(ev)) {
          var cursor = { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 };
          commit(zoomAt(pose, nat, g.view, g.fit, pose.scale * zoomWheelFactor(ev.deltaY, ev.deltaMode), cursor));
          return;
        }
        commit(panByWheel(pose, wheelPx(ev.deltaX, ev.deltaMode, g.view.w), wheelPx(ev.deltaY, ev.deltaMode, g.view.h), nat, g.view));
      },
      { passive: false }
    );
    function count() {
      return Object.keys(ptrs).length;
    }
    function two() {
      var ks = Object.keys(ptrs);
      var a = ptrs[ks[0]];
      var b = ptrs[ks[1]];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    vp.addEventListener('pointerdown', function (ev) {
      if (open || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      ptrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (count() === 1) {
        dragged = false;
        drag = { x: ev.clientX, y: ev.clientY, pose: pose, id: ev.pointerId };
      } else if (count() === 2) {
        var t = two();
        pinch = { d: t.d, pose: pose };
        drag = null;
        dragged = true;
      }
    });
    vp.addEventListener('pointermove', function (ev) {
      if (!has(ptrs, String(ev.pointerId))) return;
      ptrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var g = geometry();
      if (pinch && count() === 2) {
        var t = two();
        var r = vp.getBoundingClientRect();
        if (pinch.d > 0) {
          var cursor = { x: t.x - r.left - r.width / 2, y: t.y - r.top - r.height / 2 };
          commit(zoomAt(pinch.pose, nat, g.view, g.fit, pinch.pose.scale * (t.d / pinch.d), cursor));
        }
        return;
      }
      if (!drag) return;
      if (!dragged) {
        if (isClickGesture(drag, { x: ev.clientX, y: ev.clientY })) return;
        dragged = true;
        try {
          vp.setPointerCapture(drag.id);
        } catch (e) {}
      }
      commit(clampPan({ scale: drag.pose.scale, x: drag.pose.x + ev.clientX - drag.x, y: drag.pose.y + ev.clientY - drag.y }, nat, g.view));
    });
    function endPointer(ev) {
      delete ptrs[ev.pointerId];
      if (count() < 2) pinch = null;
      if (count() === 0) drag = null;
    }
    vp.addEventListener('pointerup', endPointer);
    vp.addEventListener('pointercancel', endPointer);
    vp.addEventListener('click', function (ev) {
      if (open) return;
      if (dragged) {
        dragged = false;
        return;
      }
      var t = ev.target;
      if (!t || !t.closest) return;
      var card = t.closest('.fc');
      if (card) {
        pick('card', card.getAttribute('data-card'));
        return;
      }
      var lab = t.closest('.fe-label');
      if (lab) {
        pick('edge', lab.getAttribute('data-edge-label'));
        return;
      }
      var hit = t.closest('.fe-hit');
      var g = hit ? hit.closest('g.fe') : null;
      if (g) {
        pick('edge', g.getAttribute('data-edge'));
        return;
      }
      clearSel();
    });
    vp.addEventListener('dblclick', function (ev) {
      if (open) return;
      var t = ev.target;
      var card = t && t.closest ? t.closest('.fc') : null;
      if (card) {
        var id = card.getAttribute('data-card');
        if (!sel || sel.kind !== 'card' || sel.id !== id) select('card', id, false);
        openDetail();
        return;
      }
      if (ev.target !== vp && ev.target !== world) return;
      var r = vp.getBoundingClientRect();
      var cursor = { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 };
      var g = geometry();
      commit(zoomAt(pose, nat, g.view, g.fit, toggleScale(pose.scale, g.fit), cursor));
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        if (open) {
          ev.preventDefault();
          closeDetail();
        } else if (drawer && !wide()) {
          ev.preventDefault();
          closeDrawer();
          sideBtn.focus();
        }
      } else if (ev.key === 'Tab' && open) trap(ev);
    });
    document.addEventListener('focusin', function (ev) {
      if (!open || !(ev.target instanceof Node) || modal.contains(ev.target)) return;
      var block = sel ? details[keyOf(sel)] : null;
      var title = block ? block.querySelector('.flm-title') : null;
      if (title) title.focus();
      else paneScroll.focus();
    });
    window.addEventListener('hashchange', function () {
      fromHash(false);
    });
    paintStrip();
    paintList();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(vp);
    else window.addEventListener('resize', measure);
    measure();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;

/**
 * `STANDALONE_FLOW_SCRIPT` の SHA-256（base64）。書き出した文書の CSP が、この値のスクリプトだけを許す（`FLOW_CSP`）。
 * **スクリプトを変えたら、この値も変える**：単体テストが、スクリプトから求めた値と比べ、食い違えば、正しい値を示して落ちる
 */
export const FLOW_SCRIPT_SHA256 = 'qFPypVb7NrLLKl9XrWMD+JCNgP/N6nqdVTfCoSp+3m8=';

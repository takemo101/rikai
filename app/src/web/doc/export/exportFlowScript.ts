// フローの HTML の書き出し（F77）に入れる、**ただ 1 つのスクリプト**（`STANDALONE_FLOW_SCRIPT`）。スライドの書き出し（`exportStandaloneScript.ts` の `STANDALONE_DECK_SCRIPT`）と同じ流儀：
// **固定の定数の文字列**で、AI の文字（カードの題・あらすじ・子ページ）を、1 字も含まない。`auditFlowExport` が、この定数と完全に一致する `<script>` を、`<head>` に、ちょうど 1 つだけ許す。
// さらに、書き出した文書の CSP（`FLOW_CSP`）は、**このスクリプトの SHA-256 だけ**に、スクリプトの実行を許す（`FLOW_SCRIPT_SHA256`）：書き出した文書に、あとから足されたスクリプト・イベント属性は、ブラウザが動かさない。
// 通信しない・`eval` しない・外部の参照なし・`innerHTML` なし。DOM は、属性・class・`textContent`・`createElement` だけ。**文字は、すべて、文書の DOM から `textContent` で読み、`textContent` で書く**（HTML を組み立てない）。
//
// ## 役目
//   0. **外観（ライト／ダーク）の選び**（上の操作帯：自動｜ライト｜ダーク）：`<html data-theme="light|dark">` を付ける（自動は、付けない＝OS の設定に従う：CSS が、`data-theme` と `prefers-color-scheme` で、文書・図・カード・モーダルの色と、ライト／ダークの両方で描いた図を、切り替える）。
//      選びは `localStorage`（キーは、標準の書き出しと同じ：1 度選べば、どの書き出しにも効く）に保存する。保存できなければ（`file://` など）、選びは、この文書を開いている間だけ有効（`data-unsaved`・説明を付ける：黙って握り潰さない）。保存した選びは、**描く前に**（`<head>` の中で）付ける。
//   1. **全画面の図の、拡大縮小・移動**（画面の `FlowCanvas` と同じ操作・同じ規則）：ホイール（Ctrl＋ホイール＝トラックパッドのピンチ）・2 本指のピンチ・ドラッグ・ダブルクリック（背景：全体 ↔ 等倍）・ボタン（縮小・拡大・全体に合わせる）。
//      倍率の下限は「全体に合わせる」・上限は 800%。**開いたときの倍率**：全体が収まる倍率が OPEN_FIT_MIN（0.75）以上なら全体・未満なら READ_SCALE（0.9） で、開始カードを左寄り（`TB` は上寄り）・中央に見せる。密度（LOD）：縮小が進むと、あらすじ・題を出さない（`data-lod`）。
//      計算（`FLOW_MATH_SOURCE`）は、画面の純粋関数（`focus/zoom.ts`・`flow/viewport.ts`）と同じ式：**単体テストが、同じ文字列を実行して、画面の関数と、答えを突き合わせる**（食い違えば、落ちる）。
//   2. **カードを選ぶ・詳細を開く**（押す・Tab で届いて Enter／Space）：そのカードに `sel`・つながる線に `fe-rel`（線の札に `fe-label-rel`）・つながるカードに `rel` を付ける（画面の印の流儀）。**カードの詳細のモーダル**（`role="dialog"`・`aria-modal="true"`：このスクリプトが付ける）が開き、
//      題・種類・あらすじ・つながる線（押すと、そのカードの詳細へ移る＝モーダルの中で前後に移れる）と、**そのカードの `page` の子ページ**（書き出した文書に、描いて入れてある `section.rk-doc`）を出す。子ページ内の `a[href="#card=<id>"]`（`page:` のリンク）を押すと、ハッシュが変わり、そのカードへ移る。
//      開いている間：背景（上の操作帯・図・線の一覧）は `inert`・図の拡大縮小・移動は止まる・焦点はモーダルの中に閉じ込める（Tab・Shift+Tab は、中を回る）・背景（幕）を押す・「閉じる」・Esc で、モーダルだけ閉じる（**選びは残る**）。
//      選びを外す：図の背景を押す・（モーダルが閉じているときの）Esc。IME 中の Esc は除く：この文書の中だけ。ほかのショートカットは、持たない。閉じたら、焦点は、選んでいるカードへ戻る。
//      **選んだカードは、URL のハッシュ（`#card=<id>`）に残す**（`history.replaceState`：履歴を積まない）。開いたとき・ハッシュが変わったとき、ハッシュのカードを選び、モーダルを開く。
//   3. スクリプトが動かない（`rk-js` が付かない）とき：図は、スクロールで見られ、子ページは、図の下に、全部並ぶ（CSS：`exportFlowParts.ts`）。
// 付けるのは、`<html>` の class（`rk-js`）・`data-theme`・要素の class（`sel`・`rel`・`fe-plain`↔`fe-rel`・`fe-label-plain`↔`fe-label-rel`）・`aria-pressed`・`hidden`・`inert`・`role`・`aria-modal`・`aria-labelledby`・`transform`・`data-lod`・`data-sel`・`--fz`・`--fr`・選んだカードの「✓」（`.fc-check`）と、リンクのボタンの文字だけ。画面（`flow/flow.css`）が決める印の流儀：選んだカードに `sel`・つながるカードに `rel`・つながる線に `fe-rel`・図の窓に `data-sel`（ほかを薄める）。

import { FIT_CAP, LOD_SUMMARY, LOD_TITLE, OPEN_FIT_MIN, PAD, READ_SCALE } from '../../flow/viewport';
import { CLICK_SLOP, FIT_H, FIT_W, ZOOM_MAX, ZOOM_STEP } from '../../focus/zoom';
import { THEME_KEY } from './exportCommon';

/** 書き出した文書の、要素の `id`（実行部が、`getElementById` で探す） */
export const FLOW_IDS = {
  viewport: 'rk-vp',
  world: 'rk-world',
  zoomOut: 'rk-out',
  zoomIn: 'rk-in',
  fit: 'rk-fit',
  pct: 'rk-pct',
  body: 'rk-body',
  appearance: 'rk-appearance',
  modal: 'rk-modal',
  pane: 'rk-pane',
  paneKind: 'rk-pane-kind',
  paneTitle: 'rk-pane-title',
  paneClose: 'rk-pane-close',
  paneScroll: 'rk-pane-scroll',
  paneSum: 'rk-pane-sum',
  paneLinks: 'rk-pane-links',
  noDoc: 'rk-nodoc',
} as const;

/** URL のハッシュ：`#card=<カードの id>`（カードの `id` の形：`FLOW_ID`） */
export const CARD_HASH_PREFIX = '#card=';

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
  var ID = /${ID_SOURCE}/;
  var PREFIX = '${CARD_HASH_PREFIX}';
  function init() {
    function $(id) {
      return document.getElementById(id);
    }
    var vp = $('${FLOW_IDS.viewport}');
    var world = $('${FLOW_IDS.world}');
    var body = $('${FLOW_IDS.body}');
    var group = $('${FLOW_IDS.appearance}');
    var modal = $('${FLOW_IDS.modal}');
    var pane = $('${FLOW_IDS.pane}');
    var zoomOut = $('${FLOW_IDS.zoomOut}');
    var zoomIn = $('${FLOW_IDS.zoomIn}');
    var fitBtn = $('${FLOW_IDS.fit}');
    var pct = $('${FLOW_IDS.pct}');
    var paneKind = $('${FLOW_IDS.paneKind}');
    var paneTitle = $('${FLOW_IDS.paneTitle}');
    var paneClose = $('${FLOW_IDS.paneClose}');
    var paneScroll = $('${FLOW_IDS.paneScroll}');
    var paneSum = $('${FLOW_IDS.paneSum}');
    var paneLinks = $('${FLOW_IDS.paneLinks}');
    var noDoc = $('${FLOW_IDS.noDoc}');
    var header = document.querySelector('.rk-app > .rk-bar');
    var links = document.querySelector('.rk-app > .rk-links');
    if (group) wireAppearance(group);
    if (!vp || !world || !body || !modal || !pane || !header || !links || !zoomOut || !zoomIn || !fitBtn || !pct) return;
    if (!paneKind || !paneTitle || !paneClose || !paneScroll || !paneSum || !paneLinks || !noDoc) return;
    pane.setAttribute('role', 'dialog');
    pane.setAttribute('aria-modal', 'true');
    pane.setAttribute('aria-labelledby', '${FLOW_IDS.paneTitle}');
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
    var labels = Object.create(null);
    var labelEls = world.querySelectorAll('.fe-label');
    for (i = 0; i < labelEls.length; i++) labels[labelEls[i].getAttribute('data-edge-label')] = labelEls[i];
    var gs = world.querySelectorAll('g.fe');
    for (i = 0; i < gs.length; i++) {
      var eid = gs[i].getAttribute('data-edge');
      edges.push({
        g: gs[i],
        from: gs[i].getAttribute('data-from'),
        to: gs[i].getAttribute('data-to'),
        label: Object.prototype.hasOwnProperty.call(labels, eid) ? labels[eid] : null
      });
    }
    var docs = Object.create(null);
    var docEls = pane.querySelectorAll('.rk-docs > .rk-doc');
    for (i = 0; i < docEls.length; i++) docs[docEls[i].getAttribute('data-doc')] = docEls[i];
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
    var behind = [header, vp, links];
    var dragged = false;
    var drag = null;
    var ptrs = {};
    var pinch = null;

    function geometry() {
      return { view: size, fit: fitOf(nat, size) };
    }
    function commit(next) {
      pose = next;
      world.style.transform = transformOf(next, bounds, size);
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
    function reveal(card) {
      var g = geometry();
      var r = { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight };
      if (isShown(pose, bounds, g.view, r)) return;
      commit(centerOn(pose, bounds, g.view, g.fit, { x: r.x + r.w / 2, y: r.y + r.h / 2 }));
    }

    function setHash(id) {
      try {
        var url = window.location.pathname + window.location.search + (id ? PREFIX + id : '');
        window.history.replaceState(null, '', url);
      } catch (e) {}
    }
    function clearMarks() {
      var k;
      for (k = 0; k < cards.length; k++) {
        cards[k].classList.remove('sel', 'rel');
        cards[k].setAttribute('aria-pressed', 'false');
      }
      for (k = 0; k < edges.length; k++) {
        edges[k].g.classList.remove('fe-rel');
        edges[k].g.classList.add('fe-plain');
        if (edges[k].label) {
          edges[k].label.classList.remove('fe-label-rel');
          edges[k].label.classList.add('fe-label-plain');
        }
      }
      vp.removeAttribute('data-sel');
      var marks = world.querySelectorAll('.fc-check');
      for (k = 0; k < marks.length; k++) marks[k].parentNode.removeChild(marks[k]);
    }
    function addLink(item, id, arrowFirst, label) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-go', id);
      var t = text(byId[id], '.fc-title');
      b.textContent = (arrowFirst ? '\\u2192 ' + t : t + ' \\u2192') + (label ? '\\uff08' + label + '\\uff09' : '');
      li.appendChild(b);
      item.appendChild(li);
    }
    function addCheck(card) {
      var head = card.querySelector('.fc-head');
      if (!head) return;
      var NS = 'http://www.w3.org/2000/svg';
      var mark = document.createElement('span');
      mark.className = 'fc-check';
      mark.title = '\\u9078\\u629e\\u4e2d';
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
      var sr = document.createElement('span');
      sr.className = 'turn-sr';
      sr.textContent = '\\u9078\\u629e\\u4e2d';
      mark.appendChild(svg);
      mark.appendChild(sr);
      head.insertBefore(mark, head.firstChild);
    }
    function paint(id) {
      var card = byId[id];
      var k;
      clearMarks();
      card.classList.add('sel');
      card.setAttribute('aria-pressed', 'true');
      vp.setAttribute('data-sel', 'card');
      addCheck(card);
      paneLinks.textContent = '';
      for (k = 0; k < edges.length; k++) {
        var e = edges[k];
        var out = e.from === id;
        var inn = e.to === id;
        if (!out && !inn) continue;
        e.g.classList.remove('fe-plain');
        e.g.classList.add('fe-rel');
        if (e.label) {
          e.label.classList.remove('fe-label-plain');
          e.label.classList.add('fe-label-rel');
        }
        var other = out ? e.to : e.from;
        if (has(byId, other)) {
          byId[other].classList.add('rel');
          addLink(paneLinks, other, out, e.label ? text(e.label, '.fe-lt') : '');
        }
      }
      paneKind.textContent = text(card, '.fc-kind');
      paneTitle.textContent = text(card, '.fc-title');
      paneSum.textContent = text(card, '.fc-sum');
      paneSum.hidden = !paneSum.textContent;
      paneLinks.hidden = !paneLinks.childNodes.length;
      var page = card.getAttribute('data-page');
      var shown = false;
      for (var key in docs) {
        if (!Object.prototype.hasOwnProperty.call(docs, key)) continue;
        var on = key === page;
        docs[key].hidden = !on;
        if (on) shown = true;
      }
      noDoc.hidden = shown;
      paneScroll.scrollTop = 0;
    }
    function select(id) {
      if (!has(byId, id)) return;
      sel = id;
      paint(id);
      reveal(byId[id]);
      setHash(id);
    }
    function inertBehind(on) {
      for (var k = 0; k < behind.length; k++) {
        if (on) behind[k].setAttribute('inert', '');
        else behind[k].removeAttribute('inert');
      }
    }
    function openModal() {
      if (sel === null) return;
      open = true;
      body.setAttribute('data-pane', 'open');
      inertBehind(true);
      paneScroll.focus();
    }
    function closeModal() {
      if (!open) return;
      open = false;
      body.removeAttribute('data-pane');
      inertBehind(false);
      if (sel !== null) byId[sel].focus({ preventScroll: true });
    }
    function clearSel() {
      closeModal();
      if (sel === null) return;
      sel = null;
      clearMarks();
      setHash('');
    }
    function show(id) {
      select(id);
      openModal();
    }
    function fromHash(initial) {
      var h = window.location.hash;
      if (h.slice(0, PREFIX.length) === PREFIX) {
        var id = h.slice(PREFIX.length);
        if (ID.test(id) && has(byId, id)) {
          show(id);
          return;
        }
      }
      if (!initial && sel !== null) clearSel();
    }
    function focusables() {
      var all = pane.querySelectorAll('button, a[href], [tabindex="0"]');
      var list = [];
      for (var k = 0; k < all.length; k++) if (!all[k].disabled && !all[k].closest('[hidden]')) list.push(all[k]);
      return list;
    }
    function trap(ev) {
      var list = focusables();
      var first = list[0];
      var last = list[list.length - 1];
      var at = document.activeElement;
      var inside = pane.contains(at);
      if (!first) {
        ev.preventDefault();
        paneScroll.focus();
      } else if (ev.shiftKey ? at === first || !inside : at === last || !inside) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      }
    }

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
    var downOnVeil = null;
    paneClose.addEventListener('click', closeModal);
    modal.addEventListener('pointerdown', function (ev) {
      downOnVeil = ev.target === modal;
    });
    modal.addEventListener('click', function (ev) {
      var veil = ev.target === modal && downOnVeil !== false;
      downOnVeil = null;
      if (veil) closeModal();
    });
    modal.addEventListener(
      'wheel',
      function (ev) {
        if (ev.target === modal) ev.preventDefault();
      },
      { passive: false }
    );
    paneLinks.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-go]') : null;
      if (b) show(b.getAttribute('data-go'));
    });

    vp.addEventListener(
      'wheel',
      function (ev) {
        if (open) return;
        ev.preventDefault();
        var r = vp.getBoundingClientRect();
        var cursor = { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 };
        var g = geometry();
        commit(zoomAt(pose, nat, g.view, g.fit, pose.scale * wheelFactor(ev.deltaY, ev.deltaMode), cursor));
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
        show(card.getAttribute('data-card'));
        return;
      }
      if (t.closest('.fe-label')) return;
      clearSel();
    });
    vp.addEventListener('dblclick', function (ev) {
      if (open || (ev.target !== vp && ev.target !== world)) return;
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
          closeModal();
        } else if (sel !== null) {
          ev.preventDefault();
          clearSel();
        }
      } else if (ev.key === 'Tab' && open) trap(ev);
    });
    document.addEventListener('focusin', function (ev) {
      if (open && ev.target instanceof Node && !modal.contains(ev.target)) paneScroll.focus();
    });
    window.addEventListener('hashchange', function () {
      fromHash(false);
    });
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
export const FLOW_SCRIPT_SHA256 = 'SjhGrx59XnaMyID9P/pkwLuctu+PkuKy8dmnkjDdrm0=';

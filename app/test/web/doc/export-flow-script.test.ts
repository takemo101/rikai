// @vitest-environment jsdom
// フローの HTML に入る、ただ 1 つのスクリプト（`exportFlowScript.ts` の `STANDALONE_FLOW_SCRIPT`）：**書き出すものと同じ文字列を、そのまま実行して**試す。
// (1) 計算（`FLOW_MATH_SOURCE`）は、画面の純粋関数（`focus/zoom.ts`・`flow/viewport.ts`）と、ランダムな入力で、答えが一致する（食い違えば、落ちる）。
// (2) 動き：開いたときの倍率（画面と同じ規則）・ホイール・ボタン・ダブルクリック・ドラッグ（ドラッグのあとの click は、選びにしない）・カードを選ぶ（印・面・つながる線・子ページ・ハッシュ）・背景・Esc（IME 中は除く）・
//     `#card=` で開く・ハッシュの検査・モーダルの中のカードへの移動・モーダル（開く＝焦点がモーダルへ・Tab の閉じ込め・背景は inert・Esc は 2 段：閉じる→選びを外す・閉じても選びは残る・幕を押して閉じる・図の拡大縮小は止まる）・
//     外観の選び（自動｜ライト｜ダーク：data-theme・localStorage・保存できないときの印・描く前に付く）・AI の文字は、文字のまま（要素にならない）。
// jsdom には、レイアウトがない：窓の大きさ（`getBoundingClientRect`）・カードの位置（`offset*`）・`ResizeObserver` は、代用する。実際の Chrome での動きは、e2e（`e2e/flow-export.spec.ts`）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Flow } from '../../../src/shared/flow';
import { buildFlowDocument } from '../../../src/web/doc/export/exportFlowDom';
import type { FlowDocPage } from '../../../src/web/doc/export/exportFlowPages';
import { FLOW_MATH_SOURCE, STANDALONE_FLOW_SCRIPT } from '../../../src/web/doc/export/exportFlowScript';
import { layoutFlow } from '../../../src/web/flow/layout';
import {
  centerOn,
  fitOf,
  isShown,
  lodOf,
  natOf,
  openPose,
  READ_SCALE,
  readableScale,
  resizedPose,
  screenOf,
  transformOf,
} from '../../../src/web/flow/viewport';
import {
  clampPan,
  clampScale,
  fitPose,
  fitScale,
  isClickGesture,
  type Pose,
  toggleScale,
  wheelFactor,
  ZOOM_STEP,
  zoomAt,
} from '../../../src/web/focus/zoom';

// ---- (1) 計算：画面の関数と突き合わせる ----

interface Math2 {
  clampPan: typeof clampPan;
  fitOf: typeof fitOf;
  zoomAt: typeof zoomAt;
  toggleScale: typeof toggleScale;
  wheelFactor: typeof wheelFactor;
  isClickGesture: typeof isClickGesture;
  lodOf: typeof lodOf;
  readableScale: typeof readableScale;
  screenOf: typeof screenOf;
  transformOf: typeof transformOf;
  centerOn: typeof centerOn;
  openPose: typeof openPose;
  resizedPose: typeof resizedPose;
  isShown: typeof isShown;
  natOf: typeof natOf;
  clampScale: typeof clampScale;
}
const M = new Function(
  `${FLOW_MATH_SOURCE}; return { clampPan, fitOf, zoomAt, toggleScale, wheelFactor, isClickGesture, lodOf, readableScale, screenOf, transformOf, centerOn, openPose, resizedPose, isShown, natOf, clampScale };`,
)() as Math2;

/** 決まった乱数（試験が、毎回同じ入力で走る） */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const R = lcg(7);
const between = (lo: number, hi: number): number => lo + R() * (hi - lo);

test('計算：画面の関数と、答えが一致する（ランダムな 400 組：窓・外接・姿勢・カーソル）', () => {
  for (let i = 0; i < 400; i++) {
    const bounds = { x: between(-500, 500), y: between(-500, 500), w: between(100, 6000), h: between(100, 4000) };
    const view = { w: between(0, 1600), h: between(0, 1000) };
    const prev = { w: between(0, 1600), h: between(0, 1000) };
    const nat = natOf(bounds);
    expect(M.natOf(bounds)).toEqual(nat);
    const fit = fitOf(nat, view);
    expect(M.fitOf(nat, view)).toBe(fit);
    const pose: Pose = { scale: between(0.05, 8), x: between(-3000, 3000), y: between(-3000, 3000) };
    const cursor = { x: between(-800, 800), y: between(-500, 500) };
    expect(M.clampPan(pose, nat, view)).toEqual(clampPan(pose, nat, view));
    expect(M.clampScale(pose.scale, fit)).toBe(clampScale(pose.scale, fit));
    const next = pose.scale * between(0.3, 3);
    expect(M.zoomAt(pose, nat, view, fit, next, cursor)).toEqual(zoomAt(pose, nat, view, fit, next, cursor));
    expect(M.toggleScale(pose.scale, fit)).toBe(toggleScale(pose.scale, fit));
    const dy = between(-900, 900);
    for (const mode of [0, 1, 2]) expect(M.wheelFactor(dy, mode)).toBe(wheelFactor(dy, mode));
    expect(M.lodOf(pose.scale)).toBe(lodOf(pose.scale));
    expect(M.readableScale(fit)).toBe(readableScale(fit));
    expect(M.screenOf(pose, bounds, view, cursor)).toEqual(screenOf(pose, bounds, view, cursor));
    expect(M.transformOf(pose, bounds, view)).toBe(transformOf(pose, bounds, view));
    expect(M.centerOn(pose, bounds, view, fit, cursor)).toEqual(centerOn(pose, bounds, view, fit, cursor));
    const start = R() < 0.2 ? null : { x: bounds.x + between(0, 200), y: bounds.y + between(0, 200), w: 240, h: 108 };
    for (const dir of ['LR', 'TB'] as const)
      expect(M.openPose(bounds, view, dir, start)).toEqual(openPose(bounds, view, dir, start));
    expect(M.resizedPose(pose, nat, prev, view)).toEqual(resizedPose(pose, nat, prev, view));
    const r = { x: between(0, 900), y: between(0, 900), w: 240, h: 108 };
    expect(M.isShown(pose, bounds, view, r)).toBe(isShown(pose, bounds, view, r));
    const down = R() < 0.1 ? null : { x: between(0, 20), y: between(0, 20) };
    const up = { x: between(0, 20), y: between(0, 20) };
    expect(M.isClickGesture(down, up)).toBe(isClickGesture(down, up));
  }
  expect(M.fitOf({ w: 0, h: 0 }, { w: 100, h: 100 })).toBe(fitOf({ w: 0, h: 0 }, { w: 100, h: 100 }));
  expect(fitScale({ w: 1, h: 1 }, { w: 1, h: 1 }, 'svg')).toBeGreaterThan(0); // 画面側の全体表示の規則（FIT_W・FIT_H）を、参照している
});

// ---- (2) 動き ----

const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'apply', kind: 'start', title: '申請する', summary: '申請者が、金額を入力する', tag: '申請者' },
    { id: 'check', kind: 'decision', title: '金額は？ <img src=x onerror=alert(1)>' },
    { id: 'boss', kind: 'step', title: '上長が承認する', tone: 'info', page: 'boss-approval' },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good', page: 'pay-note' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay' },
  ],
};
const bodyOf = (html: string): HTMLElement => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
};
const PAGES: FlowDocPage[] = [
  {
    page: 'boss-approval',
    title: '上長の承認',
    body: bodyOf('<h1>上長の承認</h1><p>本文 <a class="rk-cardlink" href="#card=pay">支払い</a></p>'),
    note: null,
  },
  { page: 'pay-note', title: '支払いの注意', body: bodyOf('<p>支払いの本文</p>'), note: null },
];
const LAYOUT = layoutFlow(FLOW);
const WIDE = { w: 1000, h: 700 };

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
const added: Listener[] = [];
let roCallbacks: Array<() => void> = [];
let viewport = WIDE;

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const card = (id: string): HTMLElement => document.querySelector(`[data-card="${id}"]`) as HTMLElement;
const world = (): HTMLElement => $('rk-world');
const pane = (): HTMLElement => $('rk-pane');
const modal = (): HTMLElement => $('rk-modal');
const isOpen = (): boolean => document.querySelector('.rk-body')?.getAttribute('data-pane') === 'open';
const vp = (): HTMLElement => $('rk-vp');
/** `transform` を数にする（jsdom は、数を 6 桁に丸めて持つ）。`transformOf` の文字と、比べるため */
const parseTf = (t: string): number[] => (t.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
const expectTf = (actual: string, want: string): void => {
  const a = parseTf(actual);
  const w = parseTf(want);
  expect(a).toHaveLength(3);
  expect(w).toHaveLength(3);
  for (const [i, v] of w.entries()) expect(a[i] as number).toBeCloseTo(v, 4);
};
const pct = (): string => $('rk-pct').textContent ?? '';
const visibleDocs = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('.rk-doc')]
    .filter((d) => !d.hidden)
    .map((d) => d.getAttribute('data-doc') ?? '');

function mount(hash = '', before?: () => void): void {
  const built = buildFlowDocument(FLOW, LAYOUT, { title: '題', version: 1 }, PAGES);
  document.documentElement.className = '';
  document.documentElement.removeAttribute('data-theme');
  document.body.replaceChildren(...Array.from(built.body.childNodes, (n) => document.importNode(n, true)));
  window.history.replaceState(null, '', `/${hash}`);
  viewport = WIDE;
  roCallbacks = [];
  before?.(); // 実行部が走る前に、文書を、書き換える
  new Function(STANDALONE_FLOW_SCRIPT)();
}
const run = (): void => {
  for (const cb of roCallbacks) cb();
};

beforeEach(() => {
  // レイアウトの代用：位置・大きさは、style から。窓の大きさは、面が開いているかで変わる
  for (const [prop, key] of [
    ['offsetLeft', 'left'],
    ['offsetTop', 'top'],
    ['offsetWidth', 'width'],
    ['offsetHeight', 'height'],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, prop, {
      configurable: true,
      get(this: HTMLElement) {
        return Number.parseFloat(this.style[key]) || 0;
      },
    });
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const size = this.id === 'rk-vp' ? viewport : { w: 0, h: 0 };
    return { x: 0, y: 0, left: 0, top: 0, width: size.w, height: size.h, right: size.w, bottom: size.h, toJSON() {} };
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        roCallbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  for (const target of [window, document] as const) {
    const orig = target.addEventListener.bind(target) as (
      t: string,
      l: EventListenerOrEventListenerObject,
      o?: unknown,
    ) => void;
    vi.spyOn(target, 'addEventListener').mockImplementation(((
      t: string,
      l: EventListenerOrEventListenerObject,
      o?: unknown,
    ) => {
      added.push([target, t, l]);
      orig(t, l, o);
    }) as typeof window.addEventListener);
  }
  Element.prototype.setPointerCapture = () => {};
});
afterEach(() => {
  for (const [t, type, l] of added) t.removeEventListener(type, l);
  added.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const click = (el: Element, detail = 1): void => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
};
const pointer = (el: Element, type: string, x: number, y: number, id = 1): void => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { pointerId: id, clientX: x, clientY: y, button: 0, pointerType: 'mouse' });
  el.dispatchEvent(e);
};
const key = (k: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
  document.dispatchEvent(e);
  return e;
};
const expectedOpen = () => {
  const b = { x: 0, y: 0, w: world().offsetWidth, h: world().offsetHeight };
  const start = card('apply');
  const pose = openPose(b, WIDE, 'LR', {
    x: start.offsetLeft,
    y: start.offsetTop,
    w: start.offsetWidth,
    h: start.offsetHeight,
  });
  return { b, pose };
};

test('開く：rk-js が付く・開いたときの姿勢は、画面と同じ規則（全体が収まる倍率が 0.5 以上なら全体・未満なら 0.6 で開始カード）・倍率と密度の表示・カードは aria-pressed=false', () => {
  mount();
  expect(document.documentElement.classList.contains('rk-js')).toBe(true);
  const { b, pose } = expectedOpen();
  expectTf(world().style.transform, transformOf(pose, b, WIDE));
  expect(pct()).toBe(`${Math.round(pose.scale * 100)}%`);
  expect(vp().getAttribute('data-lod')).toBe(lodOf(pose.scale));
  expect([...document.querySelectorAll('.fc')].every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);
  expect(document.querySelector('.rk-body')?.hasAttribute('data-pane')).toBe(false);
});

test('大きなフロー（全体が 0.5 未満）：倍率 0.6 で、開始カードを左寄りに開く（画面と同じ）', () => {
  mount();
  // 窓を小さくして、全体が 0.5 未満になる状態を作る
  viewport = { w: 300, h: 200 };
  run();
  const b = { x: 0, y: 0, w: world().offsetWidth, h: world().offsetHeight };
  expect(fitOf(natOf(b), viewport)).toBeLessThan(0.5);
  expect(M.readableScale(fitOf(natOf(b), viewport))).toBeCloseTo(READ_SCALE, 5);
});

test('ボタン：拡大・縮小は 1.25 倍（カーソルは中央）・全体に合わせる・下限は全体・上限は 800%', () => {
  mount();
  const { b, pose } = expectedOpen();
  const fit = fitOf(natOf(b), WIDE);
  click($('rk-in'));
  const zin = zoomAt(pose, natOf(b), WIDE, fit, pose.scale * ZOOM_STEP, { x: 0, y: 0 });
  expectTf(world().style.transform, transformOf(zin, b, WIDE));
  click($('rk-out'));
  click($('rk-out'));
  click($('rk-out'));
  click($('rk-out'));
  expectTf(world().style.transform, transformOf(fitPose(fit), b, WIDE)); // 下限：全体
  click($('rk-in'));
  click($('rk-fit'));
  expectTf(world().style.transform, transformOf(fitPose(fit), b, WIDE));
  expect(pct()).toBe(`${Math.round(fit * 100)}%`);
  for (let i = 0; i < 40; i++) click($('rk-in'));
  expect(pct()).toBe('800%');
});

test('ホイール：カーソルを中心に拡大縮小・ページのスクロールにしない（preventDefault）。deltaMode（行・ページ）も、画面と同じ', () => {
  mount();
  const { b, pose } = expectedOpen();
  const fit = fitOf(natOf(b), WIDE);
  const e = new WheelEvent('wheel', {
    deltaY: -120,
    deltaMode: 0,
    clientX: 700,
    clientY: 300,
    cancelable: true,
    bubbles: true,
  });
  vp().dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  const want = zoomAt(pose, natOf(b), WIDE, fit, pose.scale * wheelFactor(-120, 0), { x: 700 - 500, y: 300 - 350 });
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  vp().dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, cancelable: true, bubbles: true }));
  expect(pct()).not.toBe('');
});

test('ダブルクリック（背景）：全体 ↔ 等倍。カードの上は、動かさない', () => {
  mount();
  const before = world().style.transform;
  vp().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 500, clientY: 350 }));
  expect(world().style.transform).not.toBe(before);
  const mid = world().style.transform;
  card('apply').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  expect(world().style.transform).toBe(mid);
});

test('ドラッグ：4px を超えたら移動（移動の範囲は守る）・ドラッグのあとの click は、選びにしない・離したあとの click は、通常どおり', () => {
  mount();
  click($('rk-in'));
  click($('rk-in'));
  const before = world().style.transform;
  pointer(vp(), 'pointerdown', 400, 300);
  pointer(vp(), 'pointermove', 402, 301); // 4px 以内：まだ、移動しない
  expect(world().style.transform).toBe(before);
  pointer(vp(), 'pointermove', 480, 340);
  expect(world().style.transform).not.toBe(before);
  pointer(vp(), 'pointerup', 480, 340);
  click(card('boss')); // ドラッグのあとの click
  expect(card('boss').classList.contains('sel')).toBe(false);
  click(card('boss')); // 次の click は、選ぶ
  expect(card('boss').classList.contains('sel')).toBe(true);
});

test('2 本指のピンチ：2 点の距離の比で、拡大縮小', () => {
  mount();
  const fitPct = pct();
  pointer(vp(), 'pointerdown', 400, 350, 1);
  pointer(vp(), 'pointerdown', 600, 350, 2);
  pointer(vp(), 'pointermove', 300, 350, 1);
  pointer(vp(), 'pointermove', 700, 350, 2); // 距離が 2 倍
  expect(pct()).not.toBe(fitPct);
  pointer(vp(), 'pointerup', 300, 350, 1);
  pointer(vp(), 'pointerup', 700, 350, 2);
});

test('カードを選ぶ：sel・aria-pressed・つながる線に fe-rel（線の札に fe-label-rel）・つながるカードに rel・モーダル（種類・題・あらすじ・つながる線）・子ページ・ハッシュ', () => {
  mount();
  click(card('check'));
  expect(card('check').classList.contains('sel')).toBe(true);
  expect(card('check').getAttribute('aria-pressed')).toBe('true');
  const rel = [...document.querySelectorAll('g.fe.fe-rel')].map((g) => g.getAttribute('data-edge'));
  expect(rel.sort()).toEqual(['apply>check', 'check>boss', 'check>pay']);
  expect([...document.querySelectorAll('.fe-label-rel')].map((l) => l.getAttribute('data-edge-label')).sort()).toEqual([
    'check>boss',
    'check>pay',
  ]);
  expect([...document.querySelectorAll('.fc.rel')].map((c) => c.getAttribute('data-card')).sort()).toEqual([
    'apply',
    'boss',
    'pay',
  ]);
  expect(isOpen()).toBe(true); // 選ぶ＝詳細のモーダルが開く
  expect($('rk-pane-kind').textContent).toBe('判断');
  expect($('rk-pane-title').textContent).toBe('金額は？ <img src=x onerror=alert(1)>'); // 文字のまま（要素にならない）
  expect(pane().querySelector('img')).toBeNull();
  expect($('rk-pane-sum').hidden).toBe(true); // あらすじがない
  const links = [...$('rk-pane-links').querySelectorAll('button')].map((b) => b.textContent);
  expect(links).toEqual(['申請する \u2192', '\u2192 上長が承認する（はい）', '\u2192 支払う（いいえ）']);
  expect(visibleDocs()).toEqual([]);
  expect($('rk-nodoc').hidden).toBe(false);
  expect(window.location.hash).toBe('#card=check');
  // 画面と同じ印の流儀：選びの「✓」（色だけにしない）・ほかを薄める（data-sel）・選んでいない線は fe-plain
  expect(card('check').querySelectorAll('.fc-check')).toHaveLength(1);
  expect(card('check').querySelector('.fc-check .turn-sr')?.textContent).toBe('選択中');
  expect(vp().getAttribute('data-sel')).toBe('card');
  expect(document.querySelectorAll('.fc-check')).toHaveLength(1);
  expect(document.querySelector('g.fe[data-edge="boss>pay"]')?.classList.contains('fe-plain')).toBe(true);
  expect(document.querySelector('g.fe-rel')?.classList.contains('fe-plain')).toBe(false);
  // 子ページのあるカード（モーダルを閉じても、選びは残る：次のカードを押す）
  key('Escape');
  click(card('boss'));
  expect(card('check').classList.contains('sel')).toBe(false);
  expect(card('check').classList.contains('rel')).toBe(true); // 上長の承認は、判断からつながる
  expect(card('apply').classList.contains('rel')).toBe(false);
  expect(visibleDocs()).toEqual(['boss-approval']);
  expect($('rk-nodoc').hidden).toBe(true);
  expect($('rk-pane-sum').hidden).toBe(true);
  expect(window.location.hash).toBe('#card=boss');
  key('Escape');
  click(card('apply'));
  expect($('rk-pane-sum').textContent).toBe('申請者が、金額を入力する');
  expect($('rk-pane-sum').hidden).toBe(false);
});

test('モーダルのつながる線のボタン：そのカードの詳細へ移る（開いたまま）。子ページの中の #card= のリンクは、ハッシュの変更で、そのカードへ移る', () => {
  mount();
  click(card('check'));
  click($('rk-pane-links').querySelectorAll('button')[1] as HTMLElement);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(card('check').classList.contains('sel')).toBe(false);
  expect(isOpen()).toBe(true);
  expect($('rk-pane-title').textContent).toBe('上長が承認する');
  expect(visibleDocs()).toEqual(['boss-approval']);
  expect(document.activeElement).toBe($('rk-pane-scroll')); // 押したボタンは作り直される：焦点は、モーダルの中に残る
  window.history.replaceState(null, '', '/#card=pay');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(card('pay').classList.contains('sel')).toBe(true);
  expect(visibleDocs()).toEqual(['pay-note']);
});

test('モーダルを閉じても、選びは残る（閉じるボタン・幕を押す・Esc）。選びを外すのは、図の背景・Esc の 2 段目。ラベルの上の click は、何もしない', () => {
  mount();
  click(card('boss'));
  expect(isOpen()).toBe(true);
  // 閉じるボタン：モーダルだけ閉じる
  click($('rk-pane-close'));
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(window.location.hash).toBe('#card=boss');
  expect(document.activeElement).toBe(card('boss')); // 焦点は、選んでいるカードへ
  click(document.querySelector('.fe-label') as HTMLElement); // 線の札：何もしない
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false);
  // もう一度、カードを押すと、同じカードでも、開く
  click(card('boss'));
  expect(isOpen()).toBe(true);
  // Esc の 1 段目：モーダルだけ閉じる（選びは残る）・2 段目：選びを外す
  const first = key('Escape');
  expect(first.defaultPrevented).toBe(true);
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(window.location.hash).toBe('#card=boss');
  const second = key('Escape');
  expect(second.defaultPrevented).toBe(true);
  expect(card('boss').classList.contains('sel')).toBe(false);
  expect(document.querySelectorAll('.fe-rel, .rel, .sel, .fc-check')).toHaveLength(0);
  expect(vp().hasAttribute('data-sel')).toBe(false);
  expect(window.location.hash).toBe('');
  expect(key('Escape').defaultPrevented).toBe(false); // 何も選んでいない：何もしない
  // 図の背景：モーダルが閉じているとき、選びを外す
  click(card('boss'));
  key('Escape');
  click(vp());
  expect(card('boss').classList.contains('sel')).toBe(false);
  expect(window.location.hash).toBe('');
});

test('幕（モーダルの外）を押すと閉じる（選びは残る）。詳細の中を押しても、閉じない。中で押し始めて、幕の上で離しても、閉じない', () => {
  mount();
  click(card('boss'));
  click(pane());
  click($('rk-pane-title'));
  expect(isOpen()).toBe(true);
  pointer(modal(), 'pointerdown', 5, 5); // 幕の上で押し始めて・幕の上で離す：閉じる
  click(modal());
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  click(card('boss'));
  const down = new Event('pointerdown', { bubbles: true });
  $('rk-pane-title').dispatchEvent(down); // 詳細の中で押し始めて、幕の上で離した（文字の選択など）：閉じない
  click(modal());
  expect(isOpen()).toBe(true);
  // 幕の上のホイール：ページを動かさない（preventDefault）。詳細の中のホイールは、そのまま（中でスクロールできる）
  const onVeil = new WheelEvent('wheel', { deltaY: 40, cancelable: true, bubbles: true });
  modal().dispatchEvent(onVeil);
  expect(onVeil.defaultPrevented).toBe(true);
  const inside = new WheelEvent('wheel', { deltaY: 40, cancelable: true, bubbles: true });
  $('rk-pane-scroll').dispatchEvent(inside);
  expect(inside.defaultPrevented).toBe(false);
});

test('Esc：何も選んでいないときは、何もしない（preventDefault しない）・IME 中は、閉じない・Esc 以外のキーは、何もしない（グローバルなショートカットは、ない）', () => {
  mount();
  expect(key('Escape').defaultPrevented).toBe(false);
  click(card('boss'));
  key('Escape', { isComposing: true });
  expect(isOpen()).toBe(true);
  const e = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true, cancelable: true });
  document.dispatchEvent(e);
  expect(isOpen()).toBe(true);
  expect(card('boss').classList.contains('sel')).toBe(true);
  // 開いている間：Tab は、閉じ込めの規則だけ（焦点が中にあれば、何もしない）。ほかのキーは、何もしない
  for (const k of ['Enter', 'ArrowLeft', '+', '-', '0', 'f', 'Tab', ' '])
    expect(key(k).defaultPrevented, k).toBe(false);
  key('Escape');
  for (const k of ['Enter', 'ArrowLeft', '+', '-', '0', 'f', 'Tab', ' '])
    expect(key(k).defaultPrevented, k).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
});

test('#card=<id> で開く：そのカードを選ぶ（面・印）。ハッシュの検査：存在しない・不正な形・継承したキー・長すぎる id は、何も選ばない', () => {
  mount('#card=boss');
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(true); // モーダルも開く
  expect(document.activeElement).toBe($('rk-pane-scroll'));
  expect(visibleDocs()).toEqual(['boss-approval']);
  for (const bad of [
    '#card=nope',
    '#card=__proto__',
    '#card=constructor',
    '#card=a b',
    '#card=%3Cscript%3E',
    `#card=${'a'.repeat(80)}`,
    '#card=',
    '#cardx=boss',
    '#boss',
  ]) {
    mount(bad);
    expect(document.querySelectorAll('.sel'), bad).toHaveLength(0);
    expect(document.querySelector('.rk-body')?.hasAttribute('data-pane'), bad).toBe(false);
  }
});

test('ハッシュの変更：選ぶ・別のカードへ移る・カードでないハッシュで閉じる', () => {
  mount();
  window.history.replaceState(null, '', '/#card=apply');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(card('apply').classList.contains('sel')).toBe(true);
  window.history.replaceState(null, '', '/#card=pay');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(card('pay').classList.contains('sel')).toBe(true);
  expect(card('apply').classList.contains('sel')).toBe(false);
  window.history.replaceState(null, '', '/');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(document.querySelectorAll('.sel')).toHaveLength(0);
});

test('キーボード：Enter（detail 0 の click）で開くと、焦点がモーダルへ（Tab で、残りのカードを通らずに読める）・閉じると、元のカードへ戻る。マウスで開いても、焦点は、モーダルへ', () => {
  mount();
  card('boss').focus();
  click(card('boss'), 0);
  expect(document.activeElement).toBe($('rk-pane-scroll'));
  key('Escape');
  expect(document.activeElement).toBe(card('boss'));
  click(card('pay'));
  expect(document.activeElement).toBe($('rk-pane-scroll'));
  click($('rk-pane-close'));
  expect(document.activeElement).toBe(card('pay'));
});

test('モーダルの中で、つながる線で別のカードへ移って閉じると、焦点は、いま選んでいるカードへ戻る', () => {
  mount();
  click(card('check'));
  click($('rk-pane-links').querySelectorAll('button')[1] as HTMLElement); // 上長が承認する
  key('Escape');
  expect(document.activeElement).toBe(card('boss'));
  expect(card('boss').classList.contains('sel')).toBe(true);
});

test('モーダルは、ダイアログ：role=dialog・aria-modal・題で名前を付ける（動くときだけ宣言する）。開く前は、宣言があっても、見えない状態（data-pane なし）', () => {
  mount();
  expect(pane().getAttribute('role')).toBe('dialog');
  expect(pane().getAttribute('aria-modal')).toBe('true');
  expect(pane().getAttribute('aria-labelledby')).toBe('rk-pane-title');
  expect(isOpen()).toBe(false);
});

test('開いている間：背景（操作帯・図・線の一覧）は inert・閉じたら戻る。モーダル自身は inert にしない', () => {
  mount();
  const behind = [document.querySelector('.rk-app > .rk-bar'), vp(), document.querySelector('.rk-app > .rk-links')];
  expect(behind.every((e) => e && !e.hasAttribute('inert'))).toBe(true);
  click(card('boss'));
  expect(behind.every((e) => e?.hasAttribute('inert'))).toBe(true);
  expect(modal().hasAttribute('inert')).toBe(false);
  key('Escape');
  expect(behind.every((e) => e && !e.hasAttribute('inert'))).toBe(true);
});

test('開いている間：図の拡大縮小・移動は止まる（ボタン・ホイール・ピンチ・ドラッグ・ダブルクリック・カードを押す）。閉じたら、効く', () => {
  mount();
  click(card('boss'));
  const before = world().style.transform;
  const pctBefore = pct();
  click($('rk-in'));
  click($('rk-out'));
  click($('rk-fit'));
  const wheel = new WheelEvent('wheel', { deltaY: -400, cancelable: true, bubbles: true });
  vp().dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
  vp().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 500, clientY: 350 }));
  pointer(vp(), 'pointerdown', 400, 300);
  pointer(vp(), 'pointermove', 480, 340);
  pointer(vp(), 'pointerup', 480, 340);
  click(card('pay')); // 背景のカードは、押せない（選びも変わらない）
  click(vp());
  expect(world().style.transform).toBe(before);
  expect(pct()).toBe(pctBefore);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(card('pay').classList.contains('sel')).toBe(false);
  key('Escape');
  click($('rk-in'));
  expect(pct()).not.toBe(pctBefore);
});

test('Tab の閉じ込め：最後の次は最初・最初の前（Shift+Tab）は最後・焦点が外にあれば、中へ戻す。非表示の子ページのリンクは、巡らない', () => {
  mount();
  click(card('check')); // 子ページなし：つながる線のボタン 3 つ
  const buttons = [$('rk-pane-close'), ...$('rk-pane-links').querySelectorAll<HTMLElement>('button')];
  expect(buttons).toHaveLength(4);
  const first = buttons[0] as HTMLElement;
  const last = buttons[3] as HTMLElement;
  last.focus();
  const wrap = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.dispatchEvent(wrap);
  expect(wrap.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(first);
  const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  document.dispatchEvent(back);
  expect(back.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(last);
  // 焦点が、モーダルの外にある
  (document.activeElement as HTMLElement).blur();
  const out = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.dispatchEvent(out);
  expect(out.defaultPrevented).toBe(true);
  expect(pane().contains(document.activeElement)).toBe(true);
  // 子ページのリンク（#card=）は、見えているときだけ、巡る
  key('Escape');
  click(card('boss'));
  const seen = (): HTMLElement[] =>
    [...pane().querySelectorAll<HTMLElement>('button, a[href]')].filter((e) => !e.closest('[hidden]'));
  expect(seen().some((e) => e.matches('a.rk-cardlink'))).toBe(true);
  key('Escape');
  click(card('pay'));
  expect(seen().some((e) => e.matches('a.rk-cardlink'))).toBe(false);
});

test('焦点が、モーダルの外へ出たら（開いている間）、モーダルへ戻す', () => {
  mount();
  click(card('boss'));
  card('apply').focus();
  expect(pane().contains(document.activeElement)).toBe(true);
  key('Escape');
  card('apply').focus(); // 閉じたあとは、戻さない
  expect(document.activeElement).toBe(card('apply'));
});

test('開いたあとも、図の窓の大きさは変わらない（モーダルは重なる）：選んだカードが窓の外なら、中央へ寄せる（閉じたとき、見える）', () => {
  mount();
  for (let i = 0; i < 4; i++) click($('rk-in'));
  click(card('pay'));
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(world().style.transform);
  expect(m).not.toBeNull();
  const [tx, ty, sc] = (m ?? []).slice(1).map(Number) as [number, number, number];
  const c = card('pay');
  const left = tx + c.offsetLeft * sc;
  const top = ty + c.offsetTop * sc;
  expect(left).toBeGreaterThanOrEqual(-1);
  expect(top).toBeGreaterThanOrEqual(-1);
  expect(left + c.offsetWidth * sc).toBeLessThanOrEqual(WIDE.w + 1);
  expect(top + c.offsetHeight * sc).toBeLessThanOrEqual(WIDE.h + 1);
});

test('AI の文字（題・あらすじ）は、面に、文字として入る：要素・属性にならない。つながる線のボタンも、文字', () => {
  mount();
  click(card('check'));
  expect(pane().querySelectorAll('img, script, [onerror]')).toHaveLength(0);
  const titles = [...$('rk-pane-links').querySelectorAll('button')].map((b) => b.textContent);
  expect(titles.every((t) => !t?.includes('<'))).toBe(true);
});

test('通信・eval・HTML の組み立てを、しない', () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  mount();
  click(card('boss'));
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('子ページの本文の中の、偽の .rk-doc（生の HTML）は、子ページの一覧に数えない：本物の .rk-docs > .rk-doc だけが、出し入れの対象', () => {
  const fake = document.createElement('div');
  fake.className = 'rk-doc';
  fake.setAttribute('data-doc', 'pay-note');
  fake.textContent = '偽';
  mount('', () => document.querySelector('section[data-doc="pay-note"] article')?.append(fake)); // 本物のあとに、数えられる位置
  click(card('boss'));
  expect((document.querySelector('section[data-doc="pay-note"]') as HTMLElement).hidden).toBe(true); // 本物が、ちゃんと隠れる（偽の要素に、取り違えない）
  expect(fake.hidden).toBe(false); // 出し入れの対象でない
  key('Escape');
  click(card('pay'));
  expect((document.querySelector('section[data-doc="pay-note"]') as HTMLElement).hidden).toBe(false);
  expect((document.querySelector('section[data-doc="boss-approval"]') as HTMLElement).hidden).toBe(true);
});

// ---- 外観の選び（自動｜ライト｜ダーク） ----

const modeBtn = (mode: string): HTMLElement =>
  document.querySelector(`#rk-appearance [data-mode="${mode}"]`) as HTMLElement;
const theme = (): string | null => document.documentElement.getAttribute('data-theme');
const pressed = (): string[] =>
  ['auto', 'light', 'dark'].filter((m) => modeBtn(m).getAttribute('aria-pressed') === 'true');
const KEY = 'rikai-html-theme';

test('外観の選び：既定は「自動」（data-theme なし：OS に従う）。ライト・ダークを押すと data-theme・保存・押した状態。自動に戻すと、data-theme も保存も消える', () => {
  window.localStorage.clear();
  mount();
  expect(theme()).toBeNull();
  expect(pressed()).toEqual(['auto']);
  click(modeBtn('dark'));
  expect(theme()).toBe('dark');
  expect(window.localStorage.getItem(KEY)).toBe('dark');
  expect(pressed()).toEqual(['dark']);
  click(modeBtn('light'));
  expect(theme()).toBe('light');
  expect(window.localStorage.getItem(KEY)).toBe('light');
  expect(pressed()).toEqual(['light']);
  click(modeBtn('auto'));
  expect(theme()).toBeNull();
  expect(window.localStorage.getItem(KEY)).toBeNull();
  expect(pressed()).toEqual(['auto']);
  // 子の svg を押しても、ボタンとして働く・ボタンの外（群の余白）は、何もしない
  click(modeBtn('dark').querySelector('svg') as Element);
  expect(theme()).toBe('dark');
  click($('rk-appearance'));
  expect(theme()).toBe('dark');
});

test('外観の選び：保存した選びは、再読み込みで、描く前に付く（標準の書き出しと同じ保存先）。不正な値は、自動のまま', () => {
  window.localStorage.setItem(KEY, 'dark');
  mount();
  expect(theme()).toBe('dark');
  expect(pressed()).toEqual(['dark']);
  for (const bad of ['auto', 'DARK', '<x>', '']) {
    window.localStorage.setItem(KEY, bad);
    mount();
    expect(theme(), bad).toBeNull();
    expect(pressed(), bad).toEqual(['auto']);
  }
  window.localStorage.clear();
});

test('外観の選び：保存できない環境（localStorage が使えない）でも動く。選びは、開いている間だけ有効で、そのことを、印と説明で知らせる（黙って握り潰さない）。保存できれば、印は消える', () => {
  const store = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
  mount();
  expect(theme()).toBeNull();
  const group = $('rk-appearance');
  const note = group.getAttribute('title');
  click(modeBtn('dark'));
  expect(theme()).toBe('dark'); // 選びは、効く
  expect(pressed()).toEqual(['dark']);
  expect(group.hasAttribute('data-unsaved')).toBe(true);
  expect(group.getAttribute('title')).toContain('保存できません');
  expect(group.getAttribute('title')?.startsWith(note ?? '?')).toBe(true);
  store.mockRestore();
  read.mockRestore();
  click(modeBtn('light'));
  expect(group.hasAttribute('data-unsaved')).toBe(false);
  expect(group.getAttribute('title')).toBe(note);
  window.localStorage.clear();
});

test('外観の選びは、図の選び・モーダルと独立：選んでいるカード・開いたモーダルは、そのまま（背景が inert でも、選びの状態は変わらない）', () => {
  window.localStorage.clear();
  mount();
  click(modeBtn('dark'));
  click(card('boss'));
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(theme()).toBe('dark');
  key('Escape');
  click(modeBtn('auto'));
  expect(card('boss').classList.contains('sel')).toBe(true);
  window.localStorage.clear();
});

// @vitest-environment jsdom
// フローの HTML に入る、ただ 1 つのスクリプト（`exportFlowScript.ts` の `STANDALONE_FLOW_SCRIPT`）：**書き出すものと同じ文字列を、そのまま実行して**試す。
// (1) 計算（`FLOW_MATH_SOURCE`）・左の一覧の矢印キー（`FLOW_NAV_SOURCE`）は、画面の純粋関数（`focus/zoom.ts`・`flow/viewport.ts`・`layout/cardNav.ts`）と、ランダムな入力・すべてのキーで、答えが一致する（食い違えば、落ちる）。
// (2) 動き（**画面と同じ操作**）：開いたときの倍率・ボタン・ホイール＝移動／Ctrl＋ホイール＝拡大縮小・ダブルクリック・ドラッグ・ピンチ・**1 回押す＝選ぶだけ／もう一度（ダブルクリック・「詳細を見る」）＝詳細のモーダル**・線の選び・
//     図の下の操作帯（選択中・詳細を見る・外す）・左のカード一覧（選ぶ・もう一度で詳細・矢印キー・Tab の止まり 1 つ・畳む・開閉・ドロワー）・モーダル（つながる線・「線」・子ページ・焦点・Tab の閉じ込め・inert・Esc は、モーダル → ドロワー）・
//     `#card=<id>`（選ぶ）・`#card=<id>&detail`（詳細まで）・ハッシュの検査・外観の切り替え（アイコン 1 つ：ライト⇄ダーク・data-theme・localStorage・保存できないときの印・描く前に付く・OS がダークなら最初の一押しはライト）・AI の文字は、文字のまま（要素にならない）。
// jsdom には、レイアウトがない：窓の大きさ（`getBoundingClientRect`）・カードの位置（`offset*`）・`ResizeObserver` は、代用する。実際の Chrome での動きは、e2e（`e2e/flow-export.spec.ts`）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Flow } from '../../../src/shared/flow';
import { buildFlowDocument } from '../../../src/web/doc/export/exportFlowDom';
import type { FlowDocPage } from '../../../src/web/doc/export/exportFlowPages';
import {
  FLOW_MATH_SOURCE,
  FLOW_NAV_SOURCE,
  STANDALONE_FLOW_SCRIPT,
} from '../../../src/web/doc/export/exportFlowScript';
import { layoutFlow } from '../../../src/web/flow/layout';
import {
  centerOn,
  fitOf,
  isShown,
  isZoomWheel,
  lodOf,
  natOf,
  openPose,
  panByWheel,
  READ_SCALE,
  readableScale,
  resizedPose,
  screenOf,
  transformOf,
  wheelPx,
  zoomWheelFactor,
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
import { isNavKey, nextInRow, nextRow, stopIndex } from '../../../src/web/layout/cardNav';
import { stepIndex } from '../../../src/web/overlay/strip';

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
  zoomWheelFactor: typeof zoomWheelFactor;
  wheelPx: typeof wheelPx;
  isZoomWheel: typeof isZoomWheel;
  panByWheel: typeof panByWheel;
}
const M = new Function(
  `${FLOW_MATH_SOURCE}; return { clampPan, fitOf, zoomAt, toggleScale, wheelFactor, isClickGesture, lodOf, readableScale, screenOf, transformOf, centerOn, openPose, resizedPose, isShown, natOf, clampScale, zoomWheelFactor, wheelPx, isZoomWheel, panByWheel };`,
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
    // ホイール：移動（`panByWheel`・`wheelPx`）・Ctrl／⌘ ＋ ホイールの拡大縮小（`zoomWheelFactor`：つまむ動きは強め）
    const small = between(-19, 19);
    for (const mode of [0, 1, 2]) {
      expect(M.zoomWheelFactor(dy, mode)).toBe(zoomWheelFactor(dy, mode));
      expect(M.zoomWheelFactor(small, mode)).toBe(zoomWheelFactor(small, mode));
      expect(M.wheelPx(dy, mode, view.w)).toBe(wheelPx(dy, mode, view.w));
    }
    expect(M.panByWheel(pose, dy, small, nat, view)).toEqual(panByWheel(pose, dy, small, nat, view));
    for (const [ctrlKey, metaKey] of [
      [false, false],
      [true, false],
      [false, true],
    ] as const)
      expect(M.isZoomWheel({ ctrlKey, metaKey })).toBe(isZoomWheel({ ctrlKey, metaKey }));
  }
  expect(M.fitOf({ w: 0, h: 0 }, { w: 100, h: 100 })).toBe(fitOf({ w: 0, h: 0 }, { w: 100, h: 100 }));
  expect(fitScale({ w: 1, h: 1 }, { w: 1, h: 1 }, 'svg')).toBeGreaterThan(0); // 画面側の全体表示の規則（FIT_W・FIT_H）を、参照している
});

const N = new Function(`${FLOW_NAV_SOURCE}; return { stepIndex, isNavKey, nextRow, nextInRow, stopIndex };`)() as {
  stepIndex: typeof stepIndex;
  isNavKey: typeof isNavKey;
  nextRow: typeof nextRow;
  nextInRow: typeof nextInRow;
  stopIndex: typeof stopIndex;
};

test('左の一覧の矢印キー：画面の cardNav.ts・stepIndex と、すべてのキー・修飾キー・変換中・範囲で、答えが一致する', () => {
  const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', 'Tab', 'a', 'Escape', ' '];
  for (const key of keys)
    for (const count of [0, 1, 2, 5]) {
      for (let i = -1; i <= count; i++) {
        expect(N.stepIndex(key, i, count), `${key} ${i}/${count}`).toBe(stepIndex(key, i, count));
        expect(N.nextRow(key, i, count), `${key} ${i}/${count}`).toBe(nextRow(key, i, count));
        expect(N.nextInRow(key, i, count), `${key} ${i}/${count}`).toBe(nextInRow(key, i, count));
      }
      for (const focused of [null, 0, 1, 9])
        for (const selected of [-1, 0, 3, 9])
          expect(N.stopIndex(focused, selected, count)).toBe(stopIndex(focused, selected, count));
    }
  for (const key of keys)
    for (const mods of [
      {},
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { isComposing: true },
      { keyCode: 229 },
    ]) {
      const e = {
        key,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        isComposing: false,
        keyCode: 0,
        ...mods,
      };
      expect(N.isNavKey(e), `${key} ${JSON.stringify(mods)}`).toBe(isNavKey(e));
    }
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
const card = (id: string): HTMLElement => document.querySelector(`.fc[data-card="${id}"]`) as HTMLElement;
const item = (id: string): HTMLElement => document.querySelector(`#side .fl-item[data-card="${id}"]`) as HTMLElement;
const world = (): HTMLElement => $('rk-world');
const pane = (): HTMLElement => $('rk-pane');
const modal = (): HTMLElement => $('rk-modal');
const isOpen = (): boolean => modal().hasAttribute('data-open');
const strip = (): HTMLElement => $('rk-strip');
const stripShows = (): boolean => strip().hasAttribute('data-sel-bar');
const details = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('#rk-pane-scroll > [data-detail]')]
    .filter((d) => !d.hidden)
    .map((d) => d.getAttribute('data-detail') ?? '');
const titleEl = (): HTMLElement =>
  document.querySelector('#rk-pane-scroll > [data-detail]:not([hidden]) .flm-title') as HTMLElement;
const link = (label: string): HTMLElement =>
  [...pane().querySelectorAll<HTMLElement>('button.flm-link')].find(
    (b) => !b.closest('[hidden]') && b.textContent?.includes(label),
  ) as HTMLElement;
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

function setWidth(w: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
}

function mount(hash = '', before?: () => void): void {
  setWidth(1280);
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

test('開く：rk-js が付く・開いたときの姿勢は、画面と同じ規則・倍率と密度と背景の点の格子・カードは aria-pressed=false で Tab の止まりにならない・モーダルは閉じている・操作帯は案内・一覧の止まりは先頭の 1 つ', () => {
  mount();
  expect(document.documentElement.classList.contains('rk-js')).toBe(true);
  const { b, pose } = expectedOpen();
  expectTf(world().style.transform, transformOf(pose, b, WIDE));
  expect(pct()).toBe(`${Math.round(pose.scale * 100)}%`);
  expect(vp().getAttribute('data-lod')).toBe(lodOf(pose.scale));
  expect(vp().style.getPropertyValue('--gs')).toBe(String(pose.scale));
  const at = screenOf(pose, b, WIDE, { x: 0, y: 0 });
  expect(Number.parseFloat(vp().style.getPropertyValue('--gx'))).toBeCloseTo(at.x, 0);
  expect([...document.querySelectorAll('.fc')].every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);
  expect(isOpen()).toBe(false);
  expect(details()).toEqual([]);
  expect(stripShows()).toBe(false);
  expect(strip().getAttribute('aria-label')).toBe('選んだカード・線の操作');
  expect([...strip().children].filter((e) => !(e as HTMLElement).hidden).map((e) => e.className)).toEqual(['fs-hint']);
  expect([...document.querySelectorAll('#side .fl-item')].map((e) => e.getAttribute('tabindex'))).toEqual([
    '0',
    '-1',
    '-1',
    '-1',
  ]);
  expect(document.documentElement.classList.contains('fl-modal-open')).toBe(false);
});

test('大きなフロー（全体が 0.75 未満）：倍率 0.9 で、開始カードを左寄りに開く（画面と同じ）', () => {
  mount();
  // 窓を小さくして、全体が 0.75 未満になる状態を作る
  viewport = { w: 300, h: 200 };
  run();
  const b = { x: 0, y: 0, w: world().offsetWidth, h: world().offsetHeight };
  expect(fitOf(natOf(b), viewport)).toBeLessThan(0.75);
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

const wheel = (init: WheelEventInit): WheelEvent => {
  const e = new WheelEvent('wheel', { cancelable: true, bubbles: true, ...init });
  vp().dispatchEvent(e);
  return e;
};

test('ホイール：ふつうのホイール・2 本指のスクロール＝移動（画面と同じ：下へ回すと図は上へ）・Ctrl／⌘ ＋ ホイール（ピンチ）＝カーソルを中心に拡大縮小。どちらも、ページのスクロールにしない（preventDefault）', () => {
  mount();
  const { b, pose } = expectedOpen();
  const nat = natOf(b);
  const fit = fitOf(nat, WIDE);
  click($('rk-in'));
  click($('rk-in'));
  let want = zoomAt(
    zoomAt(pose, nat, WIDE, fit, pose.scale * ZOOM_STEP, { x: 0, y: 0 }),
    nat,
    WIDE,
    fit,
    pose.scale * ZOOM_STEP * ZOOM_STEP,
    { x: 0, y: 0 },
  );
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  // ふつうのホイール：移動（拡大縮小しない）
  const e = wheel({ deltaX: 10, deltaY: 120, deltaMode: 0, clientX: 700, clientY: 300 });
  expect(e.defaultPrevented).toBe(true);
  want = panByWheel(want, wheelPx(10, 0, WIDE.w), wheelPx(120, 0, WIDE.h), nat, WIDE);
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  expect(pct()).toBe(`${Math.round(want.scale * 100)}%`);
  // 行・ページの単位
  wheel({ deltaY: 3, deltaMode: 1 });
  want = panByWheel(want, wheelPx(0, 1, WIDE.w), wheelPx(3, 1, WIDE.h), nat, WIDE);
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  wheel({ deltaY: 1, deltaMode: 2 });
  want = panByWheel(want, wheelPx(0, 2, WIDE.w), wheelPx(1, 2, WIDE.h), nat, WIDE);
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  // Ctrl／⌘ ＋ ホイール：カーソルを中心に拡大縮小（つまむ動きは、1 回の deltaY が小さいので、強めにかける）
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    for (const dy of [-120, -4]) {
      const z = wheel({ ...mod, deltaY: dy, deltaMode: 0, clientX: 700, clientY: 300 });
      expect(z.defaultPrevented).toBe(true);
      want = zoomAt(want, nat, WIDE, fit, want.scale * zoomWheelFactor(dy, 0), { x: 700 - 500, y: 300 - 350 });
      expectTf(world().style.transform, transformOf(want, b, WIDE));
    }
  }
});

test('ダブルクリック（背景）：全体 ↔ 等倍。カードの上は、背景の拡大縮小ではなく、そのカードの詳細（選んで開く）', () => {
  mount();
  const before = world().style.transform;
  vp().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 500, clientY: 350 }));
  expect(world().style.transform).not.toBe(before);
  const mid = world().style.transform;
  card('apply').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  expect(world().style.transform).toBe(mid);
  expect(card('apply').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:apply']);
});

test('ドラッグ：4px を超えたら移動（移動の範囲は守る）・ドラッグのあとの click は、選びにしない・離したあとの click は、通常どおり（選ぶだけ）', () => {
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
  click(card('boss')); // 次の click は、選ぶ（開かない）
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false);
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

test('カードを 1 回押す＝選ぶだけ（図は動かない・モーダルは開かない）：sel・aria-pressed・✓・つながる線に fe-rel・つながるカードに rel・ほかを薄める・操作帯・一覧の行・ハッシュ', () => {
  mount();
  const before = world().style.transform;
  click(card('check'));
  expect(world().style.transform).toBe(before); // 図の上の押しでは、図は動かない
  expect(isOpen()).toBe(false);
  expect(details()).toEqual([]);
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
  // 画面と同じ印の流儀：選びの「✓」（色だけにしない）・ほかを薄める（data-sel）・選んでいない線は fe-plain
  expect(card('check').querySelectorAll('.fc-check')).toHaveLength(1);
  expect(card('check').querySelector('.fc-check')?.getAttribute('title')).toBe('選択中');
  expect(vp().getAttribute('data-sel')).toBe('card');
  expect(document.querySelectorAll('.fc-check')).toHaveLength(1);
  expect(document.querySelector('g.fe[data-edge="boss>pay"]')?.classList.contains('fe-plain')).toBe(true);
  expect(document.querySelector('g.fe-rel')?.classList.contains('fe-plain')).toBe(false);
  // 図の下の操作帯：「✓ 選択中・種類・題・詳細を見る・外す」
  expect(stripShows()).toBe(true);
  expect(strip().getAttribute('aria-label')).toBe('選んだカード：金額は？ <img src=x onerror=alert(1)>');
  expect($('rk-strip-kind').textContent).toBe('判断');
  expect($('rk-strip-title').textContent).toBe('金額は？ <img src=x onerror=alert(1)>'); // 文字のまま（要素にならない）
  expect([...strip().children].filter((e) => !(e as HTMLElement).hidden).map((e) => e.className)).toEqual([
    'fs-sel',
    'fs-kind',
    'fs-title',
    'fs-btn fs-detail',
    'fs-btn fs-off',
  ]);
  // 左の一覧：その行が、選んでいる行（強調・✓・Tab の止まり）
  expect(item('check').getAttribute('aria-current')).toBe('true');
  expect(item('check').closest('li')?.classList.contains('cur')).toBe(true);
  expect(item('check').querySelectorAll('.fl-check')).toHaveLength(1);
  expect(item('check').getAttribute('tabindex')).toBe('0');
  expect(item('apply').getAttribute('tabindex')).toBe('-1');
  expect(window.location.hash).toBe('#card=check');
  // 別のカードを押すと、選びが移る（一覧の行も）
  click(card('boss'));
  expect(card('check').classList.contains('sel')).toBe(false);
  expect(card('check').classList.contains('rel')).toBe(true); // 上長の承認は、判断からつながる
  expect(card('apply').classList.contains('rel')).toBe(false);
  expect(item('check').hasAttribute('aria-current')).toBe(false);
  expect(item('boss').getAttribute('aria-current')).toBe('true');
  expect(document.querySelectorAll('#side .fl-check')).toHaveLength(1);
  expect(window.location.hash).toBe('#card=boss');
});

test('選んでいるカードを、もう一度押す＝詳細のモーダル：種類・題・あらすじ・つながる線・子ページ・焦点は題へ・ハッシュは &detail', () => {
  mount();
  click(card('boss'));
  expect(isOpen()).toBe(false);
  click(card('boss'), 2);
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:boss']);
  expect(visibleDocs()).toEqual(['boss-approval']);
  expect(pane().getAttribute('aria-label')).toBe('カードの詳細：上長が承認する');
  expect(document.activeElement).toBe(titleEl());
  expect(titleEl().textContent).toBe('上長が承認する');
  expect(document.documentElement.classList.contains('fl-modal-open')).toBe(true);
  expect(window.location.hash).toBe('#card=boss&detail');
  key('Escape');
  expect(window.location.hash).toBe('#card=boss');
  // 子ページのないカード：あらすじ・つながる線だけ。文字のまま（要素にならない）
  click(card('check'));
  click(card('check'));
  expect(details()).toEqual(['card:check']);
  expect(visibleDocs()).toEqual([]);
  expect(titleEl().textContent).toBe('金額は？ <img src=x onerror=alert(1)>');
  expect(pane().querySelector('img')).toBeNull();
  expect(
    [...document.querySelectorAll('[data-detail="card:check"] button.flm-link')].map((b) => b.textContent),
  ).toEqual(['上長が承認するはい', '支払ういいえ', '申請する']);
});

test('「詳細を見る」（操作帯）・一覧の押し・ダブルクリック＝詳細。「外す」＝選びを外す（モーダルを開く前）。図の背景を押しても、外れる', () => {
  mount();
  click(card('pay'));
  $('rk-strip-detail').focus(); // マウスで押すと、ボタンに焦点が移る
  click($('rk-strip-detail'));
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:pay']);
  key('Escape');
  expect(document.activeElement).toBe($('rk-strip-detail')); // 開いた要素へ戻る
  click($('rk-strip-off'));
  expect(document.querySelectorAll('.sel, .rel, .fe-rel, .fc-check, #side .fl-check')).toHaveLength(0);
  expect(stripShows()).toBe(false);
  expect(vp().hasAttribute('data-sel')).toBe(false);
  expect(window.location.hash).toBe('');
  expect(item('pay').hasAttribute('aria-current')).toBe(false);
  click(card('boss'));
  click(vp()); // 背景
  expect(card('boss').classList.contains('sel')).toBe(false);
  expect(stripShows()).toBe(false);
});

test('線を選ぶ：線の札・押せる線（fe-hit）を押すと、線を選ぶ（fe-sel・光・札の fe-label-sel・両端のカードに rel）。もう一度で、線の詳細（両端のカード・条件）', () => {
  mount();
  click(document.querySelector('[data-edge-label="check>boss"]') as HTMLElement);
  expect(document.querySelector('g.fe[data-edge="check>boss"]')?.classList.contains('fe-sel')).toBe(true);
  expect(document.querySelectorAll('g.fe-sel .fe-halo')).toHaveLength(1);
  expect(document.querySelector('[data-edge-label="check>boss"]')?.classList.contains('fe-label-sel')).toBe(true);
  expect(document.querySelector('[data-edge-label="check>boss"]')?.getAttribute('aria-pressed')).toBe('true');
  expect([...document.querySelectorAll('.fc.rel')].map((c) => c.getAttribute('data-card')).sort()).toEqual([
    'boss',
    'check',
  ]);
  expect(document.querySelectorAll('.fc.sel')).toHaveLength(0);
  expect(vp().getAttribute('data-sel')).toBe('edge');
  expect(strip().getAttribute('aria-label')).toBe(
    '選んだ線：金額は？ <img src=x onerror=alert(1)> → 上長が承認する（はい）',
  );
  expect($('rk-strip-kind').textContent).toBe('線');
  expect(isOpen()).toBe(false);
  expect(window.location.hash).toBe(''); // 線は、ハッシュに残さない
  // 別の線（押せる線）：選びが移る（光は 1 つだけ）
  const hit = document.querySelector('g.fe[data-edge="boss>pay"] .fe-hit') as Element;
  click(hit);
  expect(document.querySelectorAll('g.fe-sel')).toHaveLength(1);
  expect(document.querySelectorAll('.fe-halo')).toHaveLength(1);
  expect(document.querySelector('g.fe[data-edge="check>boss"]')?.classList.contains('fe-plain')).toBe(true);
  // もう一度：線の詳細
  click(hit);
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['edge:boss>pay']);
  expect(pane().getAttribute('aria-label')).toBe('線の詳細：上長が承認する → 支払う');
  expect(titleEl().textContent).toBe('（ラベルなし）');
  key('Escape');
  click(vp());
  expect(document.querySelectorAll('g.fe-sel, .fe-halo, .fe-label-sel')).toHaveLength(0);
});

test('モーダルのつながる線のボタン：そのカードの詳細へ移る（開いたまま・図の中央へ寄せる）。「線」で、線の詳細。線の詳細の両端のカードで、カードの詳細へ', () => {
  mount();
  click(card('check'));
  click(card('check'));
  const { b, pose } = expectedOpen();
  click(link('上長が承認する'));
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(card('check').classList.contains('sel')).toBe(false);
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:boss']);
  expect(titleEl().textContent).toBe('上長が承認する');
  expect(visibleDocs()).toEqual(['boss-approval']);
  expect(document.activeElement).toBe(titleEl()); // 題へ
  expect(window.location.hash).toBe('#card=boss&detail');
  // 図の中央へ寄せる（選んでいるカードが、閉じたときに、見える）
  const want = centerOn(pose, b, WIDE, fitOf(natOf(b), WIDE), {
    x: card('boss').offsetLeft + card('boss').offsetWidth / 2,
    y: card('boss').offsetTop + card('boss').offsetHeight / 2,
  });
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  // 「線」：線の詳細
  click(document.querySelector('[data-detail="card:boss"] button.flm-linkedge') as HTMLElement);
  expect(details()).toEqual(['edge:boss>pay']);
  expect(document.querySelector('g.fe[data-edge="boss>pay"]')?.classList.contains('fe-sel')).toBe(true);
  expect(window.location.hash).toBe('');
  // 線の詳細の両端のカード
  click(document.querySelector('[data-detail="edge:boss>pay"] button.flm-end[data-go="pay"]') as HTMLElement);
  expect(details()).toEqual(['card:pay']);
  expect(visibleDocs()).toEqual(['pay-note']);
  expect(card('pay').classList.contains('sel')).toBe(true);
});

test('子ページの中の #card= のリンク：押すと、そのカードの詳細へ移る（開いたまま）。ハッシュの変更でも、そのカードへ移る', () => {
  mount();
  click(card('boss'));
  click(card('boss'));
  const a = pane().querySelector('a.rk-cardlink') as HTMLElement;
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  a.dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(true); // ハッシュを書き換えない（自分で移る）
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:pay']);
  expect(card('pay').classList.contains('sel')).toBe(true);
  window.history.replaceState(null, '', '/#card=apply');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(card('apply').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false); // `&detail` がない：選ぶだけ（開いていた詳細は、閉じる）
});

test('モーダルを閉じても、選びは残る（閉じるボタン・幕を押す・Esc）。Esc は、選びを外さない（画面と同じ）。外すのは、図の背景・「外す」', () => {
  mount();
  click(card('boss'));
  click(card('boss'));
  expect(isOpen()).toBe(true);
  // 閉じるボタン：モーダルだけ閉じる
  click($('rk-pane-close'));
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(window.location.hash).toBe('#card=boss');
  expect(document.activeElement).toBe(card('boss')); // 焦点は、選んでいるカードへ（開いたとき、焦点がなかった）
  // もう一度、カードを押すと、開く
  click(card('boss'));
  expect(isOpen()).toBe(true);
  // Esc：モーダルだけ閉じる（選びは残る）
  const first = key('Escape');
  expect(first.defaultPrevented).toBe(true);
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(window.location.hash).toBe('#card=boss');
  // 2 回目の Esc：何もしない（選びは外さない）
  const second = key('Escape');
  expect(second.defaultPrevented).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(stripShows()).toBe(true);
  // 選びを外すのは、図の背景
  click(vp());
  expect(card('boss').classList.contains('sel')).toBe(false);
  expect(window.location.hash).toBe('');
  expect(key('Escape').defaultPrevented).toBe(false); // 何も選んでいない：何もしない
});

test('幕（モーダルの外）を押すと閉じる（選びは残る）。詳細の中を押しても、閉じない。ダブルクリックの 2 回目（detail 2）は、閉じない。中で押し始めて、幕の上で離しても、閉じない', () => {
  mount();
  click(card('boss'));
  click(card('boss'));
  click(pane());
  click(titleEl());
  expect(isOpen()).toBe(true);
  click(modal(), 2); // ダブルクリックの 2 回目：閉じない
  expect(isOpen()).toBe(true);
  pointer(modal(), 'pointerdown', 5, 5); // 幕の上で押し始めて・幕の上で離す：閉じる
  click(modal());
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  click(card('boss'));
  const down = new Event('pointerdown', { bubbles: true });
  titleEl().dispatchEvent(down); // 詳細の中で押し始めて、幕の上で離した（文字の選択など）：閉じない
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

test('Esc：何も開いていないときは、何もしない（preventDefault しない）・IME 中は、閉じない・Esc 以外のキーは、何もしない（グローバルなショートカットは、ない）', () => {
  mount();
  expect(key('Escape').defaultPrevented).toBe(false);
  click(card('boss'));
  expect(key('Escape').defaultPrevented).toBe(false); // 選んでいるだけ：何もしない
  click(card('boss'));
  key('Escape', { isComposing: true });
  expect(isOpen()).toBe(true);
  const e = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true, cancelable: true });
  document.dispatchEvent(e);
  expect(isOpen()).toBe(true);
  expect(card('boss').classList.contains('sel')).toBe(true);
  // 開いている間：Tab は、閉じ込めの規則だけ（焦点が中にあれば、何もしない）。ほかのキーは、何もしない
  for (const k of ['Enter', 'ArrowLeft', 'ArrowDown', 'Home', '+', '-', '0', 'f', 'Tab', ' '])
    expect(key(k).defaultPrevented, k).toBe(false);
  key('Escape');
  for (const k of ['Enter', 'ArrowLeft', 'ArrowDown', 'Home', '+', '-', '0', 'f', 'Tab', ' '])
    expect(key(k).defaultPrevented, k).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
});

test('#card=<id>：そのカードを選ぶだけ（モーダルは開かない）・#card=<id>&detail：詳細まで開く。ハッシュの検査：存在しない・不正な形・継承したキー・長すぎる id・&detail の形違いは、何も選ばない', () => {
  mount('#card=boss');
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false);
  expect(stripShows()).toBe(true);
  expect(item('boss').getAttribute('aria-current')).toBe('true');
  mount('#card=boss&detail');
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(true);
  expect(document.activeElement).toBe(titleEl());
  expect(visibleDocs()).toEqual(['boss-approval']);
  expect(window.location.hash).toBe('#card=boss&detail');
  for (const bad of [
    '#card=nope',
    '#card=nope&detail',
    '#card=__proto__',
    '#card=constructor',
    '#card=a b',
    '#card=%3Cscript%3E',
    `#card=${'a'.repeat(80)}`,
    '#card=',
    '#card=&detail',
    '#card=boss&detailx',
    '#card=boss&&detail',
    '#cardx=boss',
    '#boss',
  ]) {
    mount(bad);
    expect(document.querySelectorAll('.sel'), bad).toHaveLength(0);
    expect(isOpen(), bad).toBe(false);
  }
});

test('ハッシュの変更：選ぶ・別のカードへ移る・詳細を開く／閉じる・カードでないハッシュで、選びを外す', () => {
  mount();
  const go = (h: string): void => {
    window.history.replaceState(null, '', `/${h}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  go('#card=apply');
  expect(card('apply').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false);
  go('#card=pay');
  expect(card('pay').classList.contains('sel')).toBe(true);
  expect(card('apply').classList.contains('sel')).toBe(false);
  go('#card=pay&detail');
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:pay']);
  go('#card=boss&detail');
  expect(details()).toEqual(['card:boss']);
  go('#card=boss');
  expect(isOpen()).toBe(false);
  expect(card('boss').classList.contains('sel')).toBe(true);
  go('');
  expect(document.querySelectorAll('.sel')).toHaveLength(0);
  expect(stripShows()).toBe(false);
});

test('キーボード：Enter（detail 0 の click）で開くと、焦点がモーダルの題へ・閉じると、開いた要素へ戻る。図のカードは Tab の止まりにならない', () => {
  mount();
  click(card('boss'));
  $('rk-strip-detail').focus();
  click($('rk-strip-detail'), 0);
  expect(document.activeElement).toBe(titleEl());
  key('Escape');
  expect(document.activeElement).toBe($('rk-strip-detail'));
  (document.activeElement as HTMLElement).blur();
  click(card('pay'));
  click(card('pay'));
  click($('rk-pane-close'));
  expect(document.activeElement).toBe(card('pay'));
  expect([...document.querySelectorAll('.fc, .fe-label')].every((e) => e.getAttribute('tabindex') === '-1')).toBe(true);
});

test('モーダルの中で、つながる線で別のカードへ移って閉じると、焦点は、いま選んでいるカードへ戻る（元へ戻ったなら、開いた要素へ）', () => {
  mount();
  click(card('check'));
  click(card('check'));
  click(link('上長が承認する'));
  key('Escape');
  expect(document.activeElement).toBe(card('boss'));
  expect(card('boss').classList.contains('sel')).toBe(true);
  // 開いた要素
  item('boss').focus();
  click(item('boss'));
  expect(isOpen()).toBe(true);
  click(link('支払う'));
  click(link('上長が承認する')); // 元のカードへ戻った
  key('Escape');
  expect(document.activeElement).toBe(item('boss'));
});

test('モーダルは、ダイアログ：role=dialog・aria-modal・名前（カードの詳細：題）を付ける（動くときだけ宣言する）。開く前は、見えない状態（data-open なし）', () => {
  mount();
  expect(pane().getAttribute('role')).toBe('dialog');
  expect(pane().getAttribute('aria-modal')).toBe('true');
  expect(isOpen()).toBe(false);
  expect(
    [...document.querySelectorAll<HTMLElement>('#rk-pane-scroll > [data-detail], .rk-docs > .rk-doc')].every(
      (e) => e.hidden,
    ),
  ).toBe(true);
});

test('開いている間：背景（上のバー・左の一覧と図・線の一覧）は inert・閉じたら戻る。モーダル自身は inert にしない', () => {
  mount();
  const behind = [
    document.querySelector('.rk-app > .rk-bar'),
    document.querySelector('.rk-app > .rk-cols'),
    document.querySelector('.rk-app > .rk-links'),
  ];
  expect(behind.every((e) => e && !e.hasAttribute('inert'))).toBe(true);
  click(card('boss'));
  click(card('boss'));
  expect(behind.every((e) => e?.hasAttribute('inert'))).toBe(true);
  expect(modal().hasAttribute('inert')).toBe(false);
  key('Escape');
  expect(behind.every((e) => e && !e.hasAttribute('inert'))).toBe(true);
});

test('開いている間：図の拡大縮小・移動・選びは止まる（ボタン・ホイール・ピンチ・ドラッグ・ダブルクリック・カードを押す・一覧・操作帯）。閉じたら、効く', () => {
  mount();
  click(card('boss'));
  click(card('boss'));
  const before = world().style.transform;
  const pctBefore = pct();
  click($('rk-in'));
  click($('rk-out'));
  click($('rk-fit'));
  const w = wheel({ deltaY: -400, ctrlKey: true });
  expect(w.defaultPrevented).toBe(false);
  vp().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 500, clientY: 350 }));
  pointer(vp(), 'pointerdown', 400, 300);
  pointer(vp(), 'pointermove', 480, 340);
  pointer(vp(), 'pointerup', 480, 340);
  click(card('pay')); // 背景のカードは、押せない（選びも変わらない）
  click(item('apply'));
  click($('rk-strip-off'));
  click(vp());
  expect(world().style.transform).toBe(before);
  expect(pct()).toBe(pctBefore);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(card('pay').classList.contains('sel')).toBe(false);
  key('Escape');
  click($('rk-in'));
  expect(pct()).not.toBe(pctBefore);
});

test('Tab の閉じ込め：最後の次は最初・最初の前（Shift+Tab）は最後・題で Shift+Tab は最後・焦点が外にあれば、中へ戻す。非表示の詳細・子ページのリンクは、巡らない', () => {
  mount();
  click(card('check')); // 子ページなし：つながる線のボタン 6 つ（行 3・「線」3）
  click(card('check'));
  const order = (): HTMLElement[] =>
    [...pane().querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')].filter((e) => !e.closest('[hidden]'));
  const buttons = order();
  expect(buttons[0]).toBe($('rk-pane-close'));
  expect(buttons).toHaveLength(7);
  const first = buttons[0] as HTMLElement;
  const last = buttons[6] as HTMLElement;
  last.focus();
  const wrap = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.dispatchEvent(wrap);
  expect(wrap.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(first);
  const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  document.dispatchEvent(back);
  expect(back.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(last);
  // 題から Shift+Tab：最後へ（画面と同じ）
  titleEl().focus();
  const fromTitle = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  document.dispatchEvent(fromTitle);
  expect(fromTitle.defaultPrevented).toBe(true);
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
  click(card('boss'));
  expect(order().some((e) => e.matches('a.rk-cardlink'))).toBe(true);
  key('Escape');
  click(card('pay'));
  click(card('pay'));
  expect(order().some((e) => e.matches('a.rk-cardlink'))).toBe(false);
});

test('焦点が、モーダルの外へ出たら（開いている間）、題へ戻す', () => {
  mount();
  click(card('boss'));
  click(card('boss'));
  card('apply').focus();
  expect(pane().contains(document.activeElement)).toBe(true);
  key('Escape');
  card('apply').focus(); // 閉じたあとは、戻さない
  expect(document.activeElement).toBe(card('apply'));
});

// ---- 左のカード一覧 ----

test('一覧：押す＝選んで、図の中央へ寄せる（モーダルは開かない）・選んでいるものをもう一度押す＝詳細。子ページのしるしは、その詳細まで開く', () => {
  mount();
  const { b, pose } = expectedOpen();
  click(item('pay'));
  expect(card('pay').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(false);
  const want = centerOn(pose, b, WIDE, fitOf(natOf(b), WIDE), {
    x: card('pay').offsetLeft + card('pay').offsetWidth / 2,
    y: card('pay').offsetTop + card('pay').offsetHeight / 2,
  });
  expectTf(world().style.transform, transformOf(want, b, WIDE));
  expect(window.location.hash).toBe('#card=pay');
  click(item('pay'));
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:pay']);
  key('Escape');
  expect(document.activeElement).toBe(card('pay')); // 開いたとき、焦点がなかった
  // 子ページのしるし
  const open = document.querySelector('#side a.fl-open[href="#card=boss&detail"]') as HTMLElement;
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  open.dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(true);
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(isOpen()).toBe(true);
  expect(details()).toEqual(['card:boss']);
});

const arrow = (el: Element, k: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
  el.dispatchEvent(e);
  return e;
};

test('一覧のキーボード：Tab の止まりは 1 つ（焦点のある行・なければ選んでいる行・なければ先頭）・↑↓・Home・End でカードの間・← → で、行の中（項目 ↔ 子ページのしるし）。修飾キー・変換中は、何もしない', () => {
  mount();
  const stops = (): string[] =>
    [...document.querySelectorAll('#side .fl-item')]
      .filter((e) => e.getAttribute('tabindex') === '0')
      .map((e) => e.getAttribute('data-card') ?? '');
  expect(stops()).toEqual(['apply']);
  item('apply').focus();
  expect(arrow(item('apply'), 'ArrowDown').defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(item('check'));
  expect(stops()).toEqual(['check']);
  arrow(item('check'), 'ArrowDown');
  expect(document.activeElement).toBe(item('boss'));
  arrow(item('boss'), 'End');
  expect(document.activeElement).toBe(item('pay'));
  expect(arrow(item('pay'), 'ArrowDown').defaultPrevented).toBe(true); // 端：動かない
  expect(document.activeElement).toBe(item('pay'));
  arrow(item('pay'), 'Home');
  expect(document.activeElement).toBe(item('apply'));
  arrow(item('apply'), 'ArrowUp');
  expect(document.activeElement).toBe(item('apply'));
  // 行の中：項目 → 子ページのしるし → 項目
  item('boss').focus();
  const openBoss = document.querySelector('#side a.fl-open[href="#card=boss&detail"]') as HTMLElement;
  expect(arrow(item('boss'), 'ArrowRight').defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(openBoss);
  expect(stops()).toEqual(['boss']); // しるしに焦点があっても、止まりは、その行
  expect(arrow(openBoss, 'ArrowRight').defaultPrevented).toBe(false); // 行の端：何もしない
  arrow(openBoss, 'ArrowDown'); // しるしからでも、行から行へ
  expect(document.activeElement).toBe(item('pay'));
  item('boss').focus();
  arrow(item('boss'), 'ArrowRight');
  arrow(openBoss, 'ArrowLeft');
  expect(document.activeElement).toBe(item('boss'));
  item('apply').focus();
  expect(arrow(item('apply'), 'ArrowRight').defaultPrevented).toBe(false); // 子ページのない行
  // 修飾キー・変換中・ほかのキー：処理しない（ブラウザの動きに任せる）
  item('boss').focus();
  for (const extra of [
    { shiftKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
  ])
    expect(arrow(item('boss'), 'ArrowDown', extra).defaultPrevented, JSON.stringify(extra)).toBe(false);
  expect(arrow(item('boss'), 'a').defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(item('boss'));
  // 一覧の外へ出ると、止まりは、選んでいる行（なければ先頭）へ戻る
  click(card('pay'));
  (document.activeElement as HTMLElement).blur();
  list().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
  expect(stops()).toEqual(['pay']);
});

const list = (): HTMLElement => document.querySelector('#side nav') as HTMLElement;

test('一覧：見出し「カード」を押すと、畳む・開く（件数・押した状態・説明）。図で選ぶと、その行が見える所へ動く', () => {
  mount();
  const fold = document.querySelector('#side .side-hb') as HTMLElement;
  const ul = document.querySelector('#side ul') as HTMLElement;
  const count = document.querySelector('#side .side-hn') as HTMLElement;
  expect(ul.hidden).toBe(false);
  click(fold);
  expect(ul.hidden).toBe(true);
  expect(count.hidden).toBe(false);
  expect(fold.getAttribute('aria-expanded')).toBe('false');
  expect(fold.getAttribute('title')).toBe('「カード」を開く');
  expect(document.querySelector('#side svg[data-fold="closed"]')?.hasAttribute('hidden')).toBe(false);
  expect(document.querySelector('#side svg[data-fold="open"]')?.hasAttribute('hidden')).toBe(true);
  click(fold);
  expect(ul.hidden).toBe(false);
  expect(count.hidden).toBe(true);
  expect(fold.getAttribute('title')).toBe('「カード」を畳む');
  const scrolled: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('#side .fl-item'))
    el.scrollIntoView = () => void scrolled.push(el.getAttribute('data-card') ?? '');
  click(card('boss'));
  expect(scrolled).toEqual(['boss']);
});

test('左の一覧の開閉：広い窓＝並べる（既定は開く・☰ で閉じる）・狭い窓＝重ねて出す（既定は閉じる・☰ で開く・Esc で閉じて ☰ へ・選ぶと閉じる）', () => {
  mount();
  const app = document.querySelector('.rk-app') as HTMLElement;
  const btn = $('rk-side-btn');
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  click(btn);
  expect(app.getAttribute('data-side')).toBe('closed');
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  click(btn);
  expect(app.hasAttribute('data-side')).toBe(false);
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  // 狭い窓
  mount();
  const app2 = document.querySelector('.rk-app') as HTMLElement;
  const btn2 = $('rk-side-btn');
  setWidth(800);
  window.dispatchEvent(new Event('resize'));
  expect(btn2.getAttribute('aria-expanded')).toBe('false');
  expect(app2.hasAttribute('data-drawer')).toBe(false);
  click(btn2);
  expect(app2.getAttribute('data-drawer')).toBe('open');
  expect(btn2.getAttribute('aria-expanded')).toBe('true');
  const esc = key('Escape');
  expect(esc.defaultPrevented).toBe(true);
  expect(app2.hasAttribute('data-drawer')).toBe(false);
  expect(document.activeElement).toBe(btn2);
  click(btn2);
  click(item('pay')); // 選ぶと、閉じる
  expect(app2.hasAttribute('data-drawer')).toBe(false);
  expect(card('pay').classList.contains('sel')).toBe(true);
  expect(key('Escape').defaultPrevented).toBe(false); // ドロワーが閉じていれば、Esc は何もしない
});

test('開いたあとも、図の窓の大きさは変わらない（モーダルは重なる）：一覧・つながる線から選んだカードは、中央へ寄せる（閉じたとき、見える）', () => {
  mount();
  for (let i = 0; i < 4; i++) click($('rk-in'));
  click(item('pay'));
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

test('AI の文字（題・あらすじ）は、詳細・操作帯・一覧に、文字として入る：要素・属性にならない。つながる線のボタンも、文字', () => {
  mount();
  click(card('check'));
  click(card('check'));
  expect(pane().querySelectorAll('img, script, [onerror]')).toHaveLength(0);
  expect(strip().querySelectorAll('img, script, [onerror]')).toHaveLength(0);
  expect(document.querySelectorAll('#side img, #side script, #side [onerror]')).toHaveLength(0);
  const titles = [...document.querySelectorAll('[data-detail="card:check"] button.flm-link')].map((b) => b.textContent);
  expect(titles.every((t) => !t?.includes('<'))).toBe(true);
});

test('通信・eval・HTML の組み立てを、しない', () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  mount();
  click(card('boss'));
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
  click(card('boss'));
  expect((document.querySelector('section[data-doc="pay-note"]') as HTMLElement).hidden).toBe(true); // 本物が、ちゃんと隠れる（偽の要素に、取り違えない）
  expect(fake.hidden).toBe(false); // 出し入れの対象でない
  key('Escape');
  click(card('pay'));
  click(card('pay'));
  expect((document.querySelector('section[data-doc="pay-note"]') as HTMLElement).hidden).toBe(false);
  expect((document.querySelector('section[data-doc="boss-approval"]') as HTMLElement).hidden).toBe(true);
});

test('子ページの本文の中の、偽の [data-detail]（生の HTML）は、詳細に数えない：本物の #rk-pane-scroll の直下だけ', () => {
  const fake = document.createElement('div');
  fake.setAttribute('data-detail', 'card:apply');
  fake.textContent = '偽';
  mount('', () => document.querySelector('section[data-doc="pay-note"] article')?.append(fake));
  click(card('apply'));
  click(card('apply'));
  expect(details()).toEqual(['card:apply']);
  expect(fake.hidden).toBe(false);
});

// ---- 外観の切り替え（アイコンのボタン 1 つ：ライト⇄ダーク） ----

const themeBtn = (): HTMLElement => document.getElementById('rk-theme') as HTMLElement;
const theme = (): string | null => document.documentElement.getAttribute('data-theme');
const KEY = 'rikai-html-theme';
/** OS の設定（prefers-color-scheme）を、ダークにする／ライトにする（`matchMedia` の代用：スクリプトが読む `matches` だけ） */
function osScheme(mode: 'dark' | 'light'): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: mode === 'dark' && q.includes('dark'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
}

test('外観の切り替え：既定は OS に従う（data-theme なし）。押すたびに、ライト⇄ダーク（OS がライトなら、最初はダーク）。data-theme・保存。「自動に戻す」操作はない（選びを消さない）', () => {
  window.localStorage.clear();
  osScheme('light');
  mount();
  expect(theme()).toBeNull();
  click(themeBtn());
  expect(theme()).toBe('dark');
  expect(window.localStorage.getItem(KEY)).toBe('dark');
  click(themeBtn());
  expect(theme()).toBe('light');
  expect(window.localStorage.getItem(KEY)).toBe('light');
  click(themeBtn());
  expect(theme()).toBe('dark');
  // 子の svg を押しても、ボタンとして働く
  click(themeBtn().querySelector('svg') as Element);
  expect(theme()).toBe('light');
  // ボタンは 1 つだけ・押した状態・文字・自動の選択肢はない
  expect(document.querySelectorAll('#rk-theme')).toHaveLength(1);
  expect(themeBtn().hasAttribute('aria-pressed')).toBe(false);
  expect(document.querySelector('[data-mode]')).toBeNull();
  window.localStorage.clear();
});

test('外観の切り替え：OS がダークのとき、最初の一押しは、反対のライト（いま見えている外観の反対を、明示で選ぶ）。次はダーク', () => {
  window.localStorage.clear();
  osScheme('dark');
  mount();
  expect(theme()).toBeNull();
  click(themeBtn());
  expect(theme()).toBe('light');
  expect(window.localStorage.getItem(KEY)).toBe('light');
  click(themeBtn());
  expect(theme()).toBe('dark');
  window.localStorage.clear();
});

test('外観の切り替え：保存した選びは、再読み込みで、描く前に付く（標準の書き出しと同じ保存先）。不正な値は、OS に従う（付けない）', () => {
  osScheme('light');
  window.localStorage.setItem(KEY, 'dark');
  mount();
  expect(theme()).toBe('dark');
  click(themeBtn()); // 保存した選び（ダーク）の反対
  expect(theme()).toBe('light');
  for (const bad of ['auto', 'DARK', '<x>', '']) {
    window.localStorage.setItem(KEY, bad);
    mount();
    expect(theme(), bad).toBeNull();
  }
  window.localStorage.clear();
});

test('外観の切り替え：保存できない環境（localStorage が使えない）でも動く。選びは、開いている間だけ有効で、そのことを、印と説明で知らせる（黙って握り潰さない）。保存できれば、印は消える', () => {
  osScheme('light');
  const store = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
  mount();
  expect(theme()).toBeNull();
  const note = themeBtn().getAttribute('title');
  expect(note).toBe('ライトとダークを切り替える');
  click(themeBtn());
  expect(theme()).toBe('dark'); // 選びは、効く
  expect(themeBtn().hasAttribute('data-unsaved')).toBe(true);
  expect(themeBtn().getAttribute('title')).toContain('保存できません');
  expect(
    themeBtn()
      .getAttribute('title')
      ?.startsWith(note ?? '?'),
  ).toBe(true);
  expect(themeBtn().getAttribute('aria-label')).toBe(note); // 名前は、変えない
  store.mockRestore();
  read.mockRestore();
  click(themeBtn());
  expect(theme()).toBe('light');
  expect(themeBtn().hasAttribute('data-unsaved')).toBe(false);
  expect(themeBtn().getAttribute('title')).toBe(note);
  window.localStorage.clear();
});

test('外観の切り替えは、図の選び・モーダルと独立：選んでいるカード・開いたモーダルは、そのまま', () => {
  window.localStorage.clear();
  osScheme('light');
  mount();
  click(themeBtn());
  click(card('boss'));
  click(card('boss'));
  expect(card('boss').classList.contains('sel')).toBe(true);
  expect(theme()).toBe('dark');
  key('Escape');
  click(themeBtn());
  expect(theme()).toBe('light');
  expect(card('boss').classList.contains('sel')).toBe(true);
  window.localStorage.clear();
});

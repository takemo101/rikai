// @vitest-environment jsdom
// ボードの HTML に入る、ただ 1 つのスクリプト（`exportBoardScript.ts` の `STANDALONE_BOARD_SCRIPT`）：**書き出すものと同じ文字列を、そのまま実行して**試す。
// (1) 計算（`BOARD_MATH_SOURCE`）・キーボードの式（`BOARD_NAV_SOURCE`）は、画面の純粋関数（`lib/zoom.ts`・`flow/viewport.ts`・`board/viewport.ts`・`board/boardNav.ts`・`board/boardEsc.ts`・`layout/frameNav.ts`・`layout/cardNav.ts`）と、ランダムな入力・すべてのキーで、答えが一致する（食い違えば、落ちる）。
// (2) 動き（**画面と同じ操作**）：view の切り替え・グリッド（1 回押す＝選ぶ／ダブルクリック・Enter・「フォーカスで開く」＝フォーカス）・Esc（フォーカス → 入る前の view・ストリップ → グリッド・狭い窓では一覧のドロワーが先）・
// ← →（ストリップ・フォーカスだけ・グリッドでは効かない・入力欄・スライダー・修飾キー・変換中・押しっぱなし）・開いたときの倍率・ボタン・ホイール＝移動／Ctrl＋ホイール＝拡大縮小（拡大していなければ、ふつうのホイールは何もしない）・ダブルクリック・ドラッグ・
// フレームを移ると全体に戻る・グリッドへ出て戻ると姿勢を戻す・進み具合の線・左の一覧（選ぶ・矢印キー・Tab の止まり 1 つ・畳む・開閉・ドロワー）・外観の切り替え（アイコン 1 つ：ライト⇄ダーク・data-theme・localStorage・保存できないときの印）・AI の文字は、文字のまま。
// jsdom には、レイアウトがない：窓の大きさ（`getBoundingClientRect`）・`ResizeObserver` は、代用する。実際の Chrome での動きは、e2e（`e2e/board-export.spec.ts`）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Board } from '../../../src/shared/board';
import { SLIDE_KEY_ROLES, SLIDE_KEY_TAGS } from '../../../src/shared/slides';
import { backView } from '../../../src/web/board/boardEsc';
import { BOARD_KEY_REPEAT_MS, boardKeyDir, keyTargetBlocked } from '../../../src/web/board/boardNav';
import { fitOf, pctOf, refitted, resizedPose, transformOf, wheelPose } from '../../../src/web/board/viewport';
import { buildBoardDocument } from '../../../src/web/doc/export/exportBoardDom';
import {
  BOARD_MATH_SOURCE,
  BOARD_NAV_SOURCE,
  STANDALONE_BOARD_SCRIPT,
} from '../../../src/web/doc/export/exportBoardScript';
import {
  frOf,
  fzOf,
  isFitted,
  isZoomWheel,
  panByWheel,
  wheelPx,
  zoomWheelFactor,
} from '../../../src/web/flow/viewport';
import { isNavKey, nextRow, stopIndex } from '../../../src/web/layout/cardNav';
import { nextFrameIndex } from '../../../src/web/layout/frameNav';
import { stepIndex } from '../../../src/web/lib/keys';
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
} from '../../../src/web/lib/zoom';

// ---- (1) 計算：画面の関数と突き合わせる ----

interface MathFns {
  fitScale: typeof fitScale;
  fitOf: typeof fitOf;
  clampPan: typeof clampPan;
  clampScale: typeof clampScale;
  zoomAt: typeof zoomAt;
  toggleScale: typeof toggleScale;
  wheelFactor: typeof wheelFactor;
  zoomWheelFactor: typeof zoomWheelFactor;
  wheelPx: typeof wheelPx;
  isZoomWheel: typeof isZoomWheel;
  isFitted: typeof isFitted;
  panByWheel: typeof panByWheel;
  isClickGesture: typeof isClickGesture;
  wheelPose: typeof wheelPose;
  transformOf: typeof transformOf;
  refitted: typeof refitted;
  resizedPose: typeof resizedPose;
  pctOf: typeof pctOf;
  fzOf: typeof fzOf;
  frOf: typeof frOf;
}
const M = new Function(
  `${BOARD_MATH_SOURCE}; return { fitScale, fitOf, clampPan, clampScale, zoomAt, toggleScale, wheelFactor, zoomWheelFactor, wheelPx, isZoomWheel, isFitted, panByWheel, isClickGesture, wheelPose, transformOf, refitted, resizedPose, pctOf, fzOf, frOf };`,
)() as MathFns;

/** 決まった乱数（試験が、毎回同じ入力で走る） */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const R = lcg(11);
const between = (lo: number, hi: number): number => lo + R() * (hi - lo);

test('計算：画面の関数と、答えが一致する（ランダムな 500 組：窓・中身・姿勢・カーソル・ホイール）', () => {
  for (let i = 0; i < 500; i++) {
    const nat = { w: between(1, 6000), h: between(1, 6000) };
    const view = { w: between(0, 1800), h: between(0, 1100) };
    const prev = { w: between(0, 1800), h: between(0, 1100) };
    expect(M.fitScale(nat, view)).toBe(fitScale(nat, view));
    const fit = fitOf(nat, view);
    expect(M.fitOf(nat, view)).toBe(fit);
    const pose: Pose = { scale: between(0.05, 9), x: between(-4000, 4000), y: between(-4000, 4000) };
    const cursor = { x: between(-900, 900), y: between(-600, 600) };
    expect(M.clampPan(pose, nat, view)).toEqual(clampPan(pose, nat, view));
    expect(M.clampScale(pose.scale, fit)).toBe(clampScale(pose.scale, fit));
    const next = pose.scale * between(0.3, 3);
    expect(M.zoomAt(pose, nat, view, fit, next, cursor)).toEqual(zoomAt(pose, nat, view, fit, next, cursor));
    expect(M.toggleScale(pose.scale, fit)).toBe(toggleScale(pose.scale, fit));
    expect(M.toggleScale(fit, fit)).toBe(toggleScale(fit, fit));
    const dy = between(-900, 900);
    const small = between(-19, 19);
    for (const mode of [0, 1, 2]) {
      expect(M.wheelFactor(dy, mode)).toBe(wheelFactor(dy, mode));
      expect(M.zoomWheelFactor(dy, mode)).toBe(zoomWheelFactor(dy, mode));
      expect(M.zoomWheelFactor(small, mode)).toBe(zoomWheelFactor(small, mode));
      expect(M.wheelPx(dy, mode, view.w)).toBe(wheelPx(dy, mode, view.w));
    }
    expect(M.panByWheel(pose, dy, small, nat, view)).toEqual(panByWheel(pose, dy, small, nat, view));
    expect(M.isFitted(pose, fit)).toBe(isFitted(pose, fit));
    expect(M.isFitted(fitPose(fit), fit)).toBe(true);
    const down = R() < 0.1 ? null : { x: between(0, 20), y: between(0, 20) };
    const up = { x: between(0, 20), y: between(0, 20) };
    expect(M.isClickGesture(down, up)).toBe(isClickGesture(down, up));
    // ホイール：Ctrl／⌘ ＝ 拡大縮小・ふつう＝移動（全体表示なら、null）
    const rect = { left: between(0, 300), top: between(0, 100), width: view.w, height: view.h };
    for (const [ctrlKey, metaKey] of [
      [false, false],
      [true, false],
      [false, true],
    ] as const) {
      const e = {
        deltaX: between(-300, 300),
        deltaY: dy,
        deltaMode: Math.floor(between(0, 3)),
        ctrlKey,
        metaKey,
        clientX: between(0, 1400),
        clientY: between(0, 900),
      };
      expect(M.isZoomWheel({ ctrlKey, metaKey })).toBe(isZoomWheel({ ctrlKey, metaKey }));
      expect(M.wheelPose(pose, e, rect, nat, view, fit)).toEqual(wheelPose(pose, e, rect, nat, view, fit));
      expect(M.wheelPose(fitPose(fit), e, rect, nat, view, fit)).toEqual(
        wheelPose(fitPose(fit), e, rect, nat, view, fit),
      );
    }
    expect(M.transformOf(pose, nat, view)).toBe(transformOf(pose, nat, view));
    expect(M.refitted(nat, view)).toEqual(refitted(nat, view));
    expect(M.resizedPose(pose, nat, prev, view)).toEqual(resizedPose(pose, nat, prev, view));
    expect(M.pctOf(pose.scale)).toBe(pctOf(pose.scale));
    expect(M.fzOf(pose.scale)).toBe(fzOf(pose.scale));
    expect(M.frOf(pose.scale)).toBe(frOf(pose.scale));
  }
  expect(M.fitOf({ w: 0, h: 0 }, { w: 100, h: 100 })).toBe(fitOf({ w: 0, h: 0 }, { w: 100, h: 100 }));
});

test('ふつうのホイールは、全体表示では何もしない（null）。Ctrl／⌘ つきだけが拡大縮小', () => {
  const nat = { w: 800, h: 600 };
  const view = { w: 1000, h: 700 };
  const fit = fitOf(nat, view);
  const rect = { left: 0, top: 0, width: 1000, height: 700 };
  const e = { deltaX: 0, deltaY: -120, deltaMode: 0, ctrlKey: false, metaKey: false, clientX: 500, clientY: 350 };
  expect(M.wheelPose(fitPose(fit), e, rect, nat, view, fit)).toBeNull();
  expect(M.wheelPose(fitPose(fit), { ...e, ctrlKey: true }, rect, nat, view, fit)?.scale).toBeGreaterThan(fit);
  expect(M.wheelPose(fitPose(fit), { ...e, metaKey: true }, rect, nat, view, fit)?.scale).toBeGreaterThan(fit);
});

interface NavFns {
  stepIndex: typeof stepIndex;
  isNavKey: typeof isNavKey;
  nextRow: typeof nextRow;
  nextFrameIndex: typeof nextFrameIndex;
  stopIndex: typeof stopIndex;
  boardKeyDir: typeof boardKeyDir;
  keyTargetBlocked: typeof keyTargetBlocked;
  backView: typeof backView;
  KEY_TAGS: string[];
  KEY_ROLES: string[];
  KEY_REPEAT_MS: number;
}
const N = new Function(
  `${BOARD_NAV_SOURCE}; return { stepIndex, isNavKey, nextRow, nextFrameIndex, stopIndex, boardKeyDir, keyTargetBlocked, backView, KEY_TAGS, KEY_ROLES, KEY_REPEAT_MS };`,
)() as NavFns;

const KEYS = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', 'Tab', 'a', 'Escape', ' '];
const MODS = [
  {},
  { altKey: true },
  { ctrlKey: true },
  { metaKey: true },
  { shiftKey: true },
  { isComposing: true },
  { keyCode: 229 },
  { defaultPrevented: true },
];
const keyEvent = (key: string, mods: object = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  isComposing: false,
  keyCode: 0,
  defaultPrevented: false,
  ...mods,
});

test('キーボードの式：画面の frameNav.ts・cardNav.ts・stepIndex・boardNav.ts・boardEsc.ts と、すべてのキー・修飾キー・変換中・範囲で、答えが一致する', () => {
  for (const key of KEYS)
    for (const count of [0, 1, 2, 5]) {
      for (let i = -1; i <= count; i++) {
        expect(N.stepIndex(key, i, count), `${key} ${i}/${count}`).toBe(stepIndex(key, i, count));
        expect(N.nextRow(key, i, count), `${key} ${i}/${count}`).toBe(nextRow(key, i, count));
      }
      for (const focused of [null, 0, 1, 9])
        for (const selected of [-1, 0, 3, 9])
          expect(N.stopIndex(focused, selected, count)).toBe(stopIndex(focused, selected, count));
    }
  for (const key of KEYS)
    for (const mods of MODS) {
      const e = keyEvent(key, mods);
      expect(N.isNavKey(e), `${key} ${JSON.stringify(mods)}`).toBe(isNavKey(e));
      expect(N.boardKeyDir(e), `${key} ${JSON.stringify(mods)}`).toBe(boardKeyDir(e));
      for (const at of [0, 2])
        expect(N.nextFrameIndex(e, at, 5), `${key} ${JSON.stringify(mods)}`).toBe(nextFrameIndex(e, at, 5));
    }
  for (const v of ['grid', 'strip', 'draw', 'compare'] as const)
    for (const prev of ['grid', 'strip'] as const) expect(N.backView(v, prev), `${v}/${prev}`).toBe(backView(v, prev));
  expect(N.KEY_TAGS).toEqual([...SLIDE_KEY_TAGS]);
  expect(N.KEY_ROLES).toEqual([...SLIDE_KEY_ROLES]);
  expect(N.KEY_REPEAT_MS).toBe(BOARD_KEY_REPEAT_MS);
});

test('← → を使わない場所：画面の keyTargetBlocked と、同じ答え（入力欄・スライダー・編集できる要素・ほかの要素）', () => {
  const make = (tag: string, attrs: Record<string, string> = {}): Element => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const cases = [
    make('input'),
    make('textarea'),
    make('select'),
    make('video'),
    make('div', { role: 'slider' }),
    make('div', { role: 'tab' }),
    make('div', { role: ' Slider extra' }),
    make('div', { contenteditable: '' }),
    make('div', { contenteditable: 'true' }),
    make('div', { contenteditable: 'false' }),
    make('button'),
    make('div'),
    make('div', { role: 'button' }),
  ];
  for (const el of cases) expect(N.keyTargetBlocked(el), el.outerHTML).toBe(keyTargetBlocked(el));
  expect(N.keyTargetBlocked(null)).toBe(false);
  expect(N.keyTargetBlocked(document)).toBe(false);
});

// ---- (2) 動き ----

const BOARD: Board = {
  aspect: '4:3',
  frames: [
    {
      id: 'a',
      image: 'a.png',
      title: '一つ目',
      caption: '説明 1',
      note: 'メモ 1',
      asset: { w: 800, h: 600, sha: '0123456789abcdef', rev: 1, hist: [] },
    },
    {
      id: 'b',
      image: 'b.png',
      title: '二つ目 <img src=x onerror=alert(1)>',
      caption: '<script>alert(2)</script>',
      asset: { w: 1600, h: 600, sha: '0123456789abcdef', rev: 1, hist: [] },
    },
    { id: 'c', image: 'c.png', title: '三つ目' },
    { id: 'd', image: 'd.png', title: '四つ目', asset: { w: 600, h: 1200, sha: '0123456789abcdef', rev: 1, hist: [] } },
  ],
};
const WIDE = { w: 1000, h: 700 };

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
const added: Listener[] = [];
let roCallbacks: Array<() => void> = [];
let viewport = WIDE;

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const card = (id: string): HTMLElement => document.querySelector(`li.bd-card[data-frame="${id}"]`) as HTMLElement;
const cardMain = (id: string): HTMLElement => card(id).querySelector('.bd-card-main') as HTMLElement;
const item = (id: string): HTMLElement => document.querySelector(`#side .bd-item[data-frame="${id}"]`) as HTMLElement;
const film = (id: string): HTMLElement => document.querySelector(`.bd-film .bd-si[data-frame="${id}"]`) as HTMLElement;
const article = (): HTMLElement => $('article');
const stage = (): HTMLElement => $('rk-stage');
const vp = (): HTMLElement => $('rk-vp');
const worldOf = (id: string): HTMLElement => document.querySelector(`.bd-world[data-frame="${id}"]`) as HTMLElement;
const viewBtn = (v: string): HTMLElement => document.querySelector(`.bd-seg [data-view="${v}"]`) as HTMLElement;
const view = (): string | null => article().getAttribute('data-view');
const pct = (): string => $('rk-pct').textContent ?? '';
const pos = (): string => document.querySelector('[data-pos]')?.textContent ?? '';
const curId = (): string | null => document.querySelector('li.bd-card.cur')?.getAttribute('data-frame') ?? null;
const shownWorld = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('.bd-world')].filter((w) => !w.hidden).map((w) => w.dataset.frame ?? '');
const shownCap = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('.bd-cap')].filter((w) => !w.hidden).map((w) => w.dataset.frame ?? '');
const NAT: Record<string, { w: number; h: number }> = {
  a: { w: 800, h: 600 },
  b: { w: 1600, h: 600 },
  c: { w: 1200, h: 900 }, // asset なし：枠の縦横比（4:3）の仮の大きさ
  d: { w: 600, h: 1200 },
};
/** `transform` を数にする（jsdom は、数を 6 桁に丸めて持つ）。`transformOf` の文字と、比べるため */
const parseTf = (t: string): number[] => (t.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
const expectTf = (actual: string, want: string): void => {
  const a = parseTf(actual);
  const w = parseTf(want);
  expect(a).toHaveLength(3);
  for (const [i, v] of w.entries()) expect(a[i] as number).toBeCloseTo(v, 4);
};
const fitTf = (id: string): string => transformOf(fitPose(fitOf(NAT[id] as never, WIDE)), NAT[id] as never, WIDE);
const tfOf = (id: string): string => worldOf(id).style.transform;

function setWidth(w: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
}

function mount(width = 1280, before?: () => void): void {
  setWidth(width);
  const built = buildBoardDocument(BOARD, { title: '題', version: 1 }, { ks: [1, 2, null, 4], css: '' });
  document.documentElement.className = '';
  document.documentElement.removeAttribute('data-theme');
  document.body.replaceChildren(...Array.from(built.body.childNodes, (n) => document.importNode(n, true)));
  viewport = WIDE;
  roCallbacks = [];
  before?.(); // 実行部が走る前に、文書を、書き換える
  new Function(STANDALONE_BOARD_SCRIPT)();
}
/** 窓の大きさの変化を、実行部に知らせる（`ResizeObserver` の代用） */
const run = (): void => {
  for (const cb of roCallbacks) cb();
};
const click = (el: Element): void => void el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const dbl = (el: Element): void => void el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
const key = (k: string, mods: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  target.dispatchEvent(e);
  return e;
};
const wheel = (init: WheelEventInit): WheelEvent => {
  const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 500, clientY: 350, ...init });
  vp().dispatchEvent(e);
  return e;
};
const ptr = (el: Element, type: string, x: number, y: number): void =>
  void el.dispatchEvent(
    Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
      pointerId: 1,
    }),
  );

beforeEach(() => {
  // レイアウトの代用：窓（`#rk-vp`）は、舞台が見えているときだけ、大きさがある。進み具合の線は 200px 幅
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const size =
      this.id === 'rk-vp'
        ? stage()?.hidden
          ? { w: 0, h: 0 }
          : viewport
        : this.id === 'rk-bar'
          ? { w: 200, h: 16 }
          : { w: 0, h: 0 };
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
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  for (const [t, type, l] of added) t.removeEventListener(type, l);
  added.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.className = '';
  document.documentElement.removeAttribute('data-theme');
});

const strip = (): void => {
  click(viewBtn('strip'));
  run();
};

test('初めの姿：グリッド・先頭のフレームを選んでいる・舞台は見えない・view の切り替えはグリッドが押された状態・rk-js が付く', () => {
  mount();
  expect(document.documentElement.classList.contains('rk-js')).toBe(true);
  expect(view()).toBe('grid');
  expect($('rk-grid').hidden).toBe(false);
  expect(stage().hidden).toBe(true);
  expect(curId()).toBe('a');
  expect(viewBtn('grid').getAttribute('aria-pressed')).toBe('true');
  expect(viewBtn('strip').getAttribute('aria-pressed')).toBe('false');
  expect(cardMain('a').getAttribute('aria-current')).toBe('true');
  expect(cardMain('b').hasAttribute('aria-current')).toBe(false);
  expect(item('a').getAttribute('tabindex')).toBe('0');
  expect(item('b').getAttribute('tabindex')).toBe('-1');
});

test('グリッド：1 回押す＝選ぶ（view は変わらない）。カード・左の一覧・フィルム・窓・解説・位置・◀ ▶ が、そろって変わる', () => {
  mount();
  click(cardMain('c'));
  expect(view()).toBe('grid');
  expect(curId()).toBe('c');
  expect(cardMain('c').getAttribute('aria-current')).toBe('true');
  expect(cardMain('a').hasAttribute('aria-current')).toBe(false);
  expect(item('c').closest('li')?.classList.contains('cur')).toBe(true);
  expect(item('c').getAttribute('aria-current')).toBe('true');
  expect(item('c').getAttribute('tabindex')).toBe('0');
  expect(film('c').classList.contains('cur')).toBe(true);
  expect(shownWorld()).toEqual(['c']);
  expect(shownCap()).toEqual(['c']);
  expect(pos()).toBe('3 / 4');
  expect(($('rk-next') as HTMLButtonElement).disabled).toBe(false);
  click(cardMain('d'));
  expect(($('rk-next') as HTMLButtonElement).disabled).toBe(true);
  expect(($('rk-prev') as HTMLButtonElement).disabled).toBe(false);
  expect((document.querySelector('#rk-bar i') as HTMLElement).style.width).toBe('100%');
});

test('グリッド：ダブルクリック・Enter・「フォーカスで開く」＝そのフレームをフォーカスで開く（Esc で、グリッドへ）。変換中・押しっぱなしの Enter は開かない', () => {
  mount();
  dbl(cardMain('b'));
  expect(view()).toBe('draw');
  expect(curId()).toBe('b');
  expect(stage().hidden).toBe(false);
  expect(stage().getAttribute('data-mode')).toBe('draw');
  expect(($('rk-vp').closest('.bd-stage') as HTMLElement).querySelector('.bd-film')?.hasAttribute('hidden')).toBe(true); // フォーカスは、フィルムの帯なし
  key('Escape');
  expect(view()).toBe('grid');
  // Enter
  const enter = key('Enter', {}, cardMain('c'));
  expect(enter.defaultPrevented).toBe(true);
  expect(view()).toBe('draw');
  expect(curId()).toBe('c');
  key('Escape');
  key('Enter', { isComposing: true }, cardMain('a'));
  key('Enter', { repeat: true }, cardMain('a'));
  expect(view()).toBe('grid');
  expect(curId()).toBe('c');
  // 「フォーカスで開く」
  click(card('d').querySelector('.bd-quick button') as Element);
  expect(view()).toBe('draw');
  expect(curId()).toBe('d');
});

test('Esc の順：フォーカス → 入る前の view（グリッド／ストリップ）・ストリップ → グリッド・グリッド → 何もしない。切り替えのボタンで出たあとも、入る前の view を覚えている', () => {
  mount();
  click(viewBtn('strip'));
  expect(view()).toBe('strip');
  click(viewBtn('draw'));
  expect(view()).toBe('draw');
  key('Escape');
  expect(view()).toBe('strip'); // 入る前
  key('Escape');
  expect(view()).toBe('grid');
  key('Escape');
  expect(view()).toBe('grid');
  click(viewBtn('draw')); // グリッドから
  key('Escape');
  expect(view()).toBe('grid');
  // フォーカスの中で、ストリップへ切り替えても、Esc の戻り先は、入る前（グリッド）のまま
  click(viewBtn('draw'));
  click(viewBtn('strip'));
  key('Escape');
  expect(view()).toBe('grid');
  // 変換中の Esc は、処理しない
  click(viewBtn('strip'));
  key('Escape', { isComposing: true });
  key('Escape', { keyCode: 229 });
  expect(view()).toBe('strip');
});

test('view を替えると、グリッド・舞台・フィルムの帯・押した状態が替わる（ストリップ＝フィルムあり・フォーカス＝なし）', () => {
  mount();
  strip();
  expect($('rk-grid').hidden).toBe(true);
  expect(stage().hidden).toBe(false);
  expect(stage().getAttribute('data-mode')).toBe('strip');
  expect(document.querySelector<HTMLElement>('.bd-film')?.hidden).toBe(false);
  expect(viewBtn('strip').getAttribute('aria-pressed')).toBe('true');
  expect(viewBtn('grid').getAttribute('aria-pressed')).toBe('false');
  click(viewBtn('draw'));
  expect(document.querySelector<HTMLElement>('.bd-film')?.hidden).toBe(true);
  click(viewBtn('grid'));
  expect($('rk-grid').hidden).toBe(false);
  expect(stage().hidden).toBe(true);
});

test('← →：ストリップ・フォーカスで、前・次のフレーム（端では動かない）。グリッドでは、効かない。入力欄・スライダー・修飾キー・変換中・ほかが止めたキーでは、効かない', () => {
  mount();
  key('ArrowRight');
  expect(curId()).toBe('a'); // グリッドでは、効かない
  strip();
  expect(key('ArrowRight').defaultPrevented).toBe(true);
  expect(curId()).toBe('b');
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowRight'); // 末尾
  expect(curId()).toBe('d');
  key('ArrowLeft');
  expect(curId()).toBe('c');
  for (const mods of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { shiftKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])
    key('ArrowLeft', mods);
  expect(curId()).toBe('c');
  // 入力欄・スライダー
  const input = document.body.appendChild(document.createElement('input'));
  input.focus();
  key('ArrowLeft', {}, input);
  expect(curId()).toBe('c');
  input.remove();
  const slider = document.body.appendChild(Object.assign(document.createElement('div'), { tabIndex: 0 }));
  slider.setAttribute('role', 'slider');
  slider.focus();
  key('ArrowLeft', {}, slider);
  expect(curId()).toBe('c');
  slider.remove();
  // ほかの処理が、先に止めたキー
  const pre = (e: Event): void => e.preventDefault();
  document.body.addEventListener('keydown', pre);
  key('ArrowLeft');
  document.body.removeEventListener('keydown', pre);
  expect(curId()).toBe('c');
  // フォーカスでも
  click(viewBtn('draw'));
  key('ArrowLeft');
  expect(curId()).toBe('b');
});

test('← →：押しっぱなし（repeat）は、200ms に 1 回まで。1 回の押下は、いつも効く', () => {
  vi.useFakeTimers();
  try {
    mount();
    strip();
    key('ArrowRight');
    expect(curId()).toBe('b');
    key('ArrowRight', { repeat: true });
    expect(curId()).toBe('b'); // 間隔が短い：捨てる
    vi.advanceTimersByTime(BOARD_KEY_REPEAT_MS + 1);
    key('ArrowRight', { repeat: true });
    expect(curId()).toBe('c');
    key('ArrowRight'); // 押し直しは、間隔に関わらず効く
    expect(curId()).toBe('d');
  } finally {
    vi.useRealTimers();
  }
});

test('ボタン・フィルム・進み具合の線・左の一覧で、フレームを移る。◀ ▶ は、端で無効', () => {
  mount();
  strip();
  click($('rk-next'));
  expect(curId()).toBe('b');
  click($('rk-prev'));
  click($('rk-prev'));
  expect(curId()).toBe('a');
  expect(($('rk-prev') as HTMLButtonElement).disabled).toBe(true);
  click(film('c'));
  expect(curId()).toBe('c');
  expect(film('c').getAttribute('aria-current')).toBe('true');
  // 進み具合の線（幅 200px）：左端＝先頭・右端＝末尾・中ほど＝そのあたり
  const bar = $('rk-bar');
  const at = (x: number): void => void bar.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x }));
  at(0);
  expect(curId()).toBe('a');
  at(199);
  expect(curId()).toBe('d');
  at(110);
  expect(curId()).toBe('c');
  click(item('b'));
  expect(curId()).toBe('b');
});

test('姿勢：開いたとき、全体に合わせる（画面と同じ式）。窓の大きさが決まる前は、動かさない。フレームを移ると、そのフレームの全体に戻る', () => {
  mount();
  strip();
  expect(shownWorld()).toEqual(['a']);
  expectTf(tfOf('a'), fitTf('a'));
  expect(pct()).toBe(`${pctOf(fitOf(NAT.a as never, WIDE))}%`);
  expect(vp().getAttribute('data-zoomed')).toBe('false');
  click($('rk-next')); // b：横長
  expectTf(tfOf('b'), fitTf('b'));
  click($('rk-next')); // c：画像なし（仮の大きさ）
  expectTf(tfOf('c'), fitTf('c'));
  click($('rk-next')); // d：縦長
  expectTf(tfOf('d'), fitTf('d'));
  expect(vp().style.getPropertyValue('--fz')).toBe(String(fzOf(fitOf(NAT.d as never, WIDE))));
});

test('ホイール：ふつうのホイールは、全体表示では何もしない（preventDefault しない：ページを止めない）。Ctrl／⌘ ＋ ホイール＝カーソルを中心に拡大縮小', () => {
  mount();
  strip();
  const before = tfOf('a');
  const plain = wheel({ deltaY: -120 });
  expect(plain.defaultPrevented).toBe(false);
  expect(tfOf('a')).toBe(before);
  expect(pct()).toBe(`${pctOf(fitOf(NAT.a as never, WIDE))}%`);
  const zoomed = wheel({ deltaY: -120, ctrlKey: true });
  expect(zoomed.defaultPrevented).toBe(true);
  expect(Number.parseInt(pct(), 10)).toBeGreaterThan(pctOf(fitOf(NAT.a as never, WIDE)));
  expect(vp().getAttribute('data-zoomed')).toBe('true');
  // 画面の式と同じ結果
  const fit = fitOf(NAT.a as never, WIDE);
  const want = wheelPose(
    fitPose(fit),
    { deltaX: 0, deltaY: -120, deltaMode: 0, ctrlKey: true, metaKey: false, clientX: 500, clientY: 350 },
    { left: 0, top: 0, width: 1000, height: 700 },
    NAT.a as never,
    WIDE,
    fit,
  ) as Pose;
  expectTf(tfOf('a'), transformOf(want, NAT.a as never, WIDE));
  // 拡大中のふつうのホイール＝移動
  const moved = wheel({ deltaY: 80, deltaX: 40 });
  expect(moved.defaultPrevented).toBe(true);
  expect(tfOf('a')).not.toBe(transformOf(want, NAT.a as never, WIDE));
  // ⌘ でも拡大縮小
  wheel({ deltaY: 120, metaKey: true });
  expect(Number.parseInt(pct(), 10)).toBeLessThan(800);
});

test('ボタン：拡大（×1.25）・縮小（下限＝全体）・全体に合わせる・倍率の表示。ダブルクリック＝全体 ↔ 等倍', () => {
  mount();
  strip();
  const fit = fitOf(NAT.a as never, WIDE);
  click($('rk-in'));
  expect(Number.parseInt(pct(), 10)).toBe(pctOf(fit * ZOOM_STEP));
  click($('rk-out'));
  click($('rk-out'));
  expect(pct()).toBe(`${pctOf(fit)}%`); // 下限は、全体
  click($('rk-in'));
  click($('rk-in'));
  click($('rk-fit'));
  expect(pct()).toBe(`${pctOf(fit)}%`);
  expect(vp().getAttribute('data-zoomed')).toBe('false');
  dbl(vp());
  expect(pct()).toBe(`${pctOf(toggleScale(fit, fit))}%`);
  dbl(vp());
  expect(pct()).toBe(`${pctOf(fit)}%`);
});

test('ドラッグ：4px 以下は押す（動かない）・超えたら移動（拡大していれば）。全体表示では、動かない', () => {
  mount();
  strip();
  const base = tfOf('a');
  ptr(vp(), 'pointerdown', 100, 100);
  ptr(vp(), 'pointermove', 140, 130);
  ptr(vp(), 'pointerup', 140, 130);
  expect(tfOf('a')).toBe(base); // 全体表示：動く範囲がない
  click($('rk-in'));
  click($('rk-in'));
  click($('rk-in'));
  const zoomed = tfOf('a');
  ptr(vp(), 'pointerdown', 100, 100);
  ptr(vp(), 'pointermove', 103, 102);
  expect(tfOf('a')).toBe(zoomed); // 4px 以下
  ptr(vp(), 'pointermove', 140, 130);
  ptr(vp(), 'pointerup', 140, 130);
  expect(tfOf('a')).not.toBe(zoomed);
  // 右ボタンでは、始まらない
  const after = tfOf('a');
  vp().dispatchEvent(
    Object.assign(new MouseEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0, button: 2 }), {
      pointerId: 1,
    }),
  );
  ptr(vp(), 'pointermove', 300, 300);
  expect(tfOf('a')).toBe(after);
});

test('グリッドへ出て、同じフレームで戻ると、姿勢を戻す。別のフレームで戻ると、全体', () => {
  mount();
  strip();
  click($('rk-in'));
  click($('rk-in'));
  const zoomed = tfOf('a');
  const zoomedPct = pct();
  click(viewBtn('grid'));
  expect(stage().hidden).toBe(true);
  click(viewBtn('strip'));
  run();
  expect(pct()).toBe(zoomedPct);
  expectTf(tfOf('a'), zoomed);
  // グリッドで別のフレームを選んでから戻ると、そのフレームの全体
  click(viewBtn('grid'));
  click(cardMain('b'));
  click(viewBtn('strip'));
  run();
  expectTf(tfOf('b'), fitTf('b'));
});

test('窓の大きさが変わる：全体表示のままなら、新しい窓の全体表示に合わせ直す。拡大していれば、倍率を保つ', () => {
  mount();
  strip();
  viewport = { w: 600, h: 500 };
  run();
  expectTf(tfOf('a'), transformOf(fitPose(fitOf(NAT.a as never, viewport)), NAT.a as never, viewport));
  click($('rk-in'));
  click($('rk-in'));
  click($('rk-in'));
  const scale = pct();
  viewport = { w: 700, h: 500 };
  run();
  expect(pct()).toBe(scale);
});

test('左の一覧：↑↓・Home・End でフレームの間を動く（焦点だけ。選びは、押したとき）・Tab の止まりは 1 つ（焦点のある行）・外へ出ると、選んでいる行へ戻る', () => {
  mount();
  const ids = ['a', 'b', 'c', 'd'];
  const items = ids.map(item);
  items[0]?.focus();
  expect(key('ArrowDown', {}, items[0] as Element).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(items[1]);
  key('ArrowDown', {}, items[1] as Element);
  expect(document.activeElement).toBe(items[2]);
  expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1']);
  key('End', {}, items[2] as Element);
  expect(document.activeElement).toBe(items[3]);
  key('Home', {}, items[3] as Element);
  expect(document.activeElement).toBe(items[0]);
  key('ArrowUp', {}, items[0] as Element);
  expect(document.activeElement).toBe(items[0]); // 端
  expect(curId()).toBe('a'); // 選びは、変わらない
  // ← → は、一覧では、使わない（グリッドでは効かない・ストリップでは、フレームを移る）
  expect(key('ArrowRight', {}, items[0] as Element).defaultPrevented).toBe(false);
  // 修飾キーつきは、処理しない
  key('ArrowDown', { shiftKey: true }, items[0] as Element);
  expect(document.activeElement).toBe(items[0]);
  // 外へ出る
  (items[0] as HTMLElement).blur();
  items[0]?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
  expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
  click(item('c'));
  expect(items.map((i) => i.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1']);
});

test('左の一覧：見出し「フレーム」を押すと、畳む・開く（aria-expanded・タイトル・数の表示）', () => {
  mount();
  const fold = document.querySelector('.side-hb') as HTMLElement;
  const ul = document.querySelector('#side ul') as HTMLElement;
  const count = document.querySelector('.side-hn') as HTMLElement;
  expect(fold.getAttribute('aria-expanded')).toBe('true');
  expect(ul.hidden).toBe(false);
  const open = fold.getAttribute('title');
  const alt = fold.getAttribute('data-alt');
  click(fold);
  expect(fold.getAttribute('aria-expanded')).toBe('false');
  expect(ul.hidden).toBe(true);
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe('4');
  expect(fold.getAttribute('title')).toBe(alt);
  click(fold);
  expect(fold.getAttribute('aria-expanded')).toBe('true');
  expect(ul.hidden).toBe(false);
  expect(count.hidden).toBe(true);
  expect(fold.getAttribute('title')).toBe(open);
});

test('左の一覧の開閉：広い窓は、☰ で閉じる・開く（並べて出す）。狭い窓は、重ねて出す（ドロワー）：☰・選ぶ・Esc で閉じる。Esc は、ドロワーが先（view は、そのまま）', () => {
  mount(1280);
  const app = document.querySelector('.rk-app') as HTMLElement;
  const btn = $('rk-side-btn');
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  click(btn);
  expect(app.getAttribute('data-side')).toBe('closed');
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  click(btn);
  expect(app.hasAttribute('data-side')).toBe(false);
  // 狭い窓
  mount(900);
  const narrow = $('rk-side-btn');
  expect(narrow.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('.rk-app')?.hasAttribute('data-drawer')).toBe(false);
  click(narrow);
  expect(document.querySelector('.rk-app')?.getAttribute('data-drawer')).toBe('open');
  expect(narrow.getAttribute('aria-expanded')).toBe('true');
  strip();
  key('Escape');
  expect(document.querySelector('.rk-app')?.hasAttribute('data-drawer')).toBe(false); // ドロワーが先
  expect(view()).toBe('strip');
  expect(document.activeElement).toBe(narrow);
  key('Escape');
  expect(view()).toBe('grid');
  click(narrow);
  click(item('c')); // 選ぶと、閉じる
  expect(document.querySelector('.rk-app')?.hasAttribute('data-drawer')).toBe(false);
  expect(curId()).toBe('c');
});

// ---- 外観 ----

test('外観：アイコン 1 つ。押すたびに、いま見えている外観の反対を data-theme に付け、localStorage に保存する（キーは標準の書き出しと同じ）。OS がダークなら、最初の一押しはライト', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('dark'),
    addEventListener() {},
    removeEventListener() {},
  }));
  mount();
  expect(document.querySelectorAll('#rk-theme')).toHaveLength(1);
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  click($('rk-theme'));
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  expect(window.localStorage.getItem('rikai-html-theme')).toBe('light');
  click($('rk-theme'));
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  expect(window.localStorage.getItem('rikai-html-theme')).toBe('dark');
});

test('外観：保存した選びは、描く前に付く。保存できない環境でも動く（選びは、この文書の間だけ：data-unsaved・説明）', () => {
  window.localStorage.setItem('rikai-html-theme', 'dark');
  mount();
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  mount();
  const btn = $('rk-theme');
  const title = btn.getAttribute('title') ?? '';
  click(btn);
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  expect(btn.hasAttribute('data-unsaved')).toBe(true);
  expect(btn.getAttribute('title')).not.toBe(title);
  expect(btn.getAttribute('title')?.startsWith(title)).toBe(true);
});

// ---- 安全 ----

test('AI の文字は、文字のまま：どの操作のあとでも、<img>・<script> 要素は増えない（定数のスクリプト 1 つ以外）。通信しない', () => {
  mount();
  strip();
  click($('rk-next'));
  click(viewBtn('draw'));
  wheel({ deltaY: -100, ctrlKey: true });
  key('Escape');
  click(viewBtn('grid'));
  expect(document.querySelectorAll('img')).toHaveLength(0);
  expect(document.querySelectorAll('script')).toHaveLength(0); // 差し替えた文書に、スクリプトは入っていない（実行は、別に）
  expect(card('b').querySelector('.bd-tt')?.textContent).toBe(BOARD.frames[1]?.title);
  expect(document.querySelector('.bd-cap[data-frame=b] .bd-caption')?.textContent).toBe('<script>alert(2)</script>');
  expect(fetch).not.toHaveBeenCalled();
});

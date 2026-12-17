// jsdom で、書き出したスクリプト（`new Function(SCRIPT)()`）を実行する試験の補助。
// スクリプトが付けた聞き手の後始末・レイアウトの代用（`ResizeObserver`・位置の窓・ポインタの捕捉）・`transform` の比べ方。

import { expect, vi } from 'vitest';

type Listener = [EventTarget, string, EventListenerOrEventListenerObject, unknown];

/**
 * スクリプトが `window`／`document` に付ける聞き手を覚える。`release()` で全部外す（実行のたびに、聞き手が積み重ならないように）。
 * 呼ぶのは、スクリプトを実行する前（`beforeEach`）。`vi.restoreAllMocks()` は、呼び側が `afterEach` で行う。
 */
export function trackListeners(): { release(): void } {
  const added: Listener[] = [];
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
      added.push([target, t, l, o]);
      orig(t, l, o);
    }) as typeof window.addEventListener);
  }
  return {
    release() {
      for (const [t, type, l, o] of added) t.removeEventListener(type, l, o as boolean | undefined);
      added.length = 0;
    },
  };
}

export type Size = { w: number; h: number };

/**
 * レイアウトの代用：`getBoundingClientRect` は `sizeOf(要素)` の大きさ（位置は 0）、`ResizeObserver` は窓の変化を `resize()` で知らせる、
 * ポインタの捕捉は何もしない。`ResizeObserver` は `vi.unstubAllGlobals()` で戻る。
 */
export function stubLayout(sizeOf: (el: Element) => Size): { resize(): void; reset(): void } {
  let callbacks: Array<() => void> = [];
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const size = sizeOf(this);
    return { x: 0, y: 0, left: 0, top: 0, width: size.w, height: size.h, right: size.w, bottom: size.h, toJSON() {} };
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        callbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  return {
    /** 窓の大きさの変化を、実行部に知らせる */
    resize() {
      for (const cb of callbacks) cb();
    },
    /** 登録を忘れる（文書を作り直して、実行部を走らせ直すとき） */
    reset() {
      callbacks = [];
    },
  };
}

export function setWidth(w: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
}

/** `transform` を数にする（jsdom は、数を 6 桁に丸めて持つ）。`transformOf` の文字と、比べるため */
export const parseTf = (t: string): number[] => (t.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
export const expectTf = (actual: string, want: string): void => {
  const a = parseTf(actual);
  const w = parseTf(want);
  expect(a).toHaveLength(3);
  expect(w).toHaveLength(3);
  for (const [i, v] of w.entries()) expect(a[i] as number).toBeCloseTo(v, 4);
};

// @vitest-environment jsdom
// 完全な HTML のページの枠を、本文の見える高さに固定する（`100vh` の循環：`htmlpage/pageFit.ts`）。枠の座標・縮小率・本文の容器の余白・窓の大きさの追従・固定の解除・枠の中へのスクロール。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PAGE_MAX_HEIGHT } from '../../src/shared/htmlpage-bridge';
import { createPageFit, FIT_ATTR, FIT_DEBOUNCE_MS, fitHeight, scrollFrame } from '../../src/web/htmlpage/pageFit';

describe('fitHeight：固定の高さ（枠の座標）', () => {
  test('縮小していない：見える高さ（切り捨て）。縮小しているとき：枠の高さ × 縮小率が、見える高さに収まる', () => {
    expect(fitHeight(825, 1)).toBe(825);
    expect(fitHeight(825.9, 1)).toBe(825);
    expect(fitHeight(825, 0.5)).toBe(1650);
    expect(fitHeight(800, 0.3)).toBe(2666); // 2666 × 0.3 = 799.8 ≤ 800
  });
  test('下限（120）・上限（PAGE_MAX_HEIGHT）。窓が極端に小さい・縮小が極端に強い・縮小率が壊れていても、範囲に収まる（NaN・0・負）', () => {
    expect(fitHeight(40, 1)).toBe(120);
    expect(fitHeight(-5, 1)).toBe(120);
    expect(fitHeight(900, 0.01)).toBe(PAGE_MAX_HEIGHT);
    for (const k of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(fitHeight(500, k)).toBe(500); // 縮小率が壊れていれば、縮小なし
    expect(fitHeight(Number.NaN, 1)).toBe(120);
  });
});

describe('createPageFit：固定する・追従する・解く', () => {
  let scroller: HTMLElement;
  let article: HTMLElement;
  let iframe: HTMLIFrameElement;
  let observers: Array<() => void>;
  let visible: number | null;
  const pushed: number[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    observers = [];
    pushed.length = 0;
    visible = 800;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    document.body.innerHTML =
      '<div id="docscroll" style="padding:32px 40px 120px 36px"><article id="article"><iframe></iframe></article></div>';
    scroller = document.getElementById('docscroll') as HTMLElement;
    article = document.getElementById('article') as HTMLElement;
    iframe = article.querySelector('iframe') as HTMLIFrameElement;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const make = (flush = true) =>
    createPageFit(iframe, { visible: () => visible, ...(flush ? { flush: article } : {}) });

  test('pin：すぐ、見える高さにする。枠に印（data-fit）。本文の容器の上下の余白を、枠の置き場の負の余白で打ち消す（容器が、スクロールしない）', () => {
    const fit = make();
    fit.pin((h) => pushed.push(h));
    expect(pushed).toEqual([800]);
    expect(iframe.getAttribute(FIT_ATTR)).toBe('window');
    expect(article.style.marginTop).toBe('-32px');
    expect(article.style.marginBottom).toBe('-120px');
    fit.dispose();
  });

  test('余白を打ち消さない欄（版を並べて比べる画面）：flush を渡さなければ、余白に触れない', () => {
    const fit = make(false);
    fit.pin((h) => pushed.push(h));
    expect(pushed).toEqual([800]);
    expect(article.style.marginTop).toBe('');
    fit.dispose();
  });

  test('窓の大きさが変わる（容器・枠の観察・window の resize）：100ms でまとめて、1 回だけ、固定の高さを更新する。測れない・0 以下のときは、触らない', () => {
    const fit = make();
    fit.pin((h) => pushed.push(h));
    visible = 640;
    for (let i = 0; i < 5; i++) {
      for (const cb of observers) cb();
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(FIT_DEBOUNCE_MS / 10);
    }
    expect(pushed).toEqual([800]); // まだ、100ms 未満
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS);
    expect(pushed).toEqual([800, 640]);
    visible = null;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS * 2);
    visible = 0;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS * 2);
    expect(pushed).toEqual([800, 640]);
    fit.dispose();
  });

  test('もう一度 pin（読み込み直した）：印は 1 つ・観察を増やさない。測り直すだけ', () => {
    const fit = make();
    fit.pin((h) => pushed.push(h));
    const n = observers.length;
    visible = 700;
    fit.pin((h) => pushed.push(h));
    expect(observers.length).toBe(n);
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS * 2);
    expect(pushed).toEqual([800, 700]);
    fit.dispose();
  });

  test('release：印・余白を戻す。以後、窓が変わっても、高さに触れない。固定していなければ、何もしない', () => {
    const fit = make();
    fit.release(); // 何も起きない
    expect(pushed).toEqual([]);
    fit.pin((h) => pushed.push(h));
    fit.release();
    expect(iframe.hasAttribute(FIT_ATTR)).toBe(false);
    expect(article.style.marginTop).toBe('');
    expect(article.style.marginBottom).toBe('');
    visible = 500;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS * 3);
    expect(pushed).toEqual([800]);
    // 解いたあと、もう一度 pin できる
    fit.pin((h) => pushed.push(h));
    expect(pushed).toEqual([800, 500]);
    fit.dispose();
  });

  test('dispose：枠が消える：印・余白・タイマー・観察を、後始末する（待っていた測りは、走らない）', () => {
    const fit = make();
    fit.pin((h) => pushed.push(h));
    window.dispatchEvent(new Event('resize')); // 100ms の測りを待っている
    fit.dispose();
    vi.advanceTimersByTime(FIT_DEBOUNCE_MS * 3);
    expect(pushed).toEqual([800]);
    expect(iframe.hasAttribute(FIT_ATTR)).toBe(false);
    expect(article.style.marginTop).toBe('');
    void scroller;
  });
});

describe('scrollFrame：固定している枠の中の文書を、スクロールする', () => {
  test('固定していない枠：false（呼ぶ側が、本文をスクロールする）。メッセージも送らない', () => {
    document.body.innerHTML = '<iframe></iframe>';
    const f = document.querySelector('iframe') as HTMLIFrameElement;
    const post = vi.fn();
    Object.defineProperty(f, 'contentWindow', { value: { postMessage: post } });
    expect(scrollFrame(f, 100, true)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  test('固定している枠：枠の座標（縮小率で割る）の dy・smooth だけを送る（宛先は *：枠はオリジンのない文書）。有限でない dy は、送らない', () => {
    document.body.innerHTML = '<iframe></iframe>';
    const f = document.querySelector('iframe') as HTMLIFrameElement;
    const post = vi.fn();
    Object.defineProperty(f, 'contentWindow', { value: { postMessage: post } });
    Object.defineProperty(f, 'offsetWidth', { value: 1280 });
    f.getBoundingClientRect = () => ({ width: 640 }) as DOMRect; // 縮小率 0.5
    f.setAttribute(FIT_ATTR, 'window');
    expect(scrollFrame(f, 100, true)).toBe(true);
    expect(post).toHaveBeenCalledWith({ __rikai: 1, type: 'scroll', dy: 200, smooth: true }, '*');
    expect(scrollFrame(f, Number.NaN, false)).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

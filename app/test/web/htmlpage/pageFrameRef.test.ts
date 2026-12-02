// @vitest-environment jsdom
// 完全な HTML のページの枠の窓口（`htmlpage/pageFrameRef.ts`）：枠の座標 ⇄ 画面の座標（縮小率）・固定中の枠の中のスクロール・見える範囲の中央へ。
// jsdom は、レイアウトを測れない：枠・容器の箱は、テストが決める。
import { beforeEach, describe, expect, type Mock, test, vi } from 'vitest';
import { FIT_ATTR, makeFrameRef } from '../../../src/web/htmlpage/pageFrameRef';

let iframe: HTMLIFrameElement;
let post: Mock;

/** 枠：幅 1280（offsetWidth）を 640 に縮小して、画面の (40, 60) に置く（k = 0.5） */
beforeEach(() => {
  document.body.innerHTML = '<div id="docscroll"><iframe></iframe></div>';
  iframe = document.querySelector('iframe') as HTMLIFrameElement;
  post = vi.fn();
  Object.defineProperty(iframe, 'contentWindow', { value: { postMessage: post } });
  Object.defineProperty(iframe, 'offsetWidth', { value: 1280 });
  iframe.getBoundingClientRect = () => new DOMRect(40, 60, 640, 400);
});

describe('toScreen・toFrame：縮小率を吸収して、往復する', () => {
  test('枠の矩形を、枠の左上＋座標×縮小率にする。toFrame は、その逆', () => {
    const f = makeFrameRef(iframe);
    const b = f.toScreen({ x: 100, y: 200, w: 300, h: 40 });
    expect([b.left, b.top, b.width, b.height]).toEqual([90, 160, 150, 20]);
    expect(f.toFrame({ left: 90, top: 160, width: 150, height: 20 })).toEqual({ x: 100, y: 200, w: 300, h: 40 });
  });
});

describe('scrollBy：固定している枠の中の文書を、スクロールする', () => {
  test('固定していない枠：false（呼ぶ側が、本文をスクロールする）。メッセージも送らない', () => {
    expect(makeFrameRef(iframe).scrollBy(100, true)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  test('固定している枠：枠の座標（縮小率で割る）の dy・smooth だけを送る（宛先は *：枠はオリジンのない文書）。有限でない dy は、送らない', () => {
    iframe.setAttribute(FIT_ATTR, 'window');
    const f = makeFrameRef(iframe);
    expect(f.fitted()).toBe(true);
    expect(f.scrollBy(100, true)).toBe(true);
    expect(post).toHaveBeenCalledWith({ __rikai: 1, type: 'scroll', dy: 200, smooth: true }, '*');
    expect(f.scrollBy(Number.NaN, false)).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe('scrollToCenter：矩形を、見える範囲の中央へ', () => {
  test('固定中：枠の中の文書を、枠の見える範囲（枠の箱）の真ん中へ。本文は動かさない', () => {
    iframe.setAttribute(FIT_ATTR, 'window');
    const scroller = document.getElementById('docscroll') as HTMLElement;
    scroller.scrollBy = vi.fn();
    makeFrameRef(iframe).scrollToCenter({ top: 360, height: 40 }); // 矩形の中央 380・枠の中央 60 + 200 = 260：120 下へ（枠の座標で 240）
    expect(post).toHaveBeenCalledWith({ __rikai: 1, type: 'scroll', dy: 240, smooth: true }, '*');
    expect(scroller.scrollBy).not.toHaveBeenCalled();
  });

  test('固定していない：本文の容器を、滑らかにスクロールする（見える範囲の真ん中へ）。容器がなければ、何もしない', () => {
    const scroller = document.getElementById('docscroll') as HTMLElement;
    scroller.scrollBy = vi.fn();
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
    Object.defineProperty(scroller, 'clientHeight', { value: 500 });
    makeFrameRef(iframe).scrollToCenter({ top: 560, height: 40 }); // 矩形の中央 580・容器の中央 250
    expect(scroller.scrollBy).toHaveBeenCalledWith({ top: 330, behavior: 'smooth' });
    expect(post).not.toHaveBeenCalled();
    document.body.innerHTML = '<iframe></iframe>';
    const lone = document.querySelector('iframe') as HTMLIFrameElement;
    expect(() => makeFrameRef(lone).scrollToCenter({ top: 0, height: 10 })).not.toThrow();
  });
});

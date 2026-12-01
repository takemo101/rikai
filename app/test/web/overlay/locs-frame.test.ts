// @vitest-environment jsdom
// 位置（ThreadLoc）を測る窓口（`overlay/locs.ts`）の、枠の中の位置（`'frame'`）：枠の座標の矩形を、読むときに画面の座標へ（縮小率・枠の位置）。枠の箱の外へ出た矩形・枠が本文から外れたものは、見えない。
// 番号の丸（`badgeTop`）・密度ストリップ（`locTop`）・関連の線（`locLines`・`locBoxes`）・カードの選択のスクロール（`scrollToLoc`）が、これを通す。jsdom は、レイアウトを測れない：枠の矩形を、テストが決める。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { badgeTop, locBoxes, locLines, locRegion, locTop, scrollToLoc } from '../../../src/web/overlay/locs';
import type { PageFrameRef, ThreadLoc } from '../../../src/web/store/doc';

let scroller: HTMLElement;
let iframe: HTMLIFrameElement;
/** 枠：幅 1000（offsetWidth）を 500 に縮小して、画面の (40, 60) に置いている（k = 0.5） */
const setBox = (left = 40, top = 60, width = 500, height = 300): void => {
  iframe.getBoundingClientRect = () => new DOMRect(left, top, width, height);
};
const ref = (): PageFrameRef => ({
  iframe,
  toScreen(r) {
    const b = iframe.getBoundingClientRect();
    const k = iframe.offsetWidth ? b.width / iframe.offsetWidth : 1;
    return new DOMRect(b.left + r.x * k, b.top + r.y * k, r.w * k, r.h * k);
  },
});
const loc = (rects: { x: number; y: number; w: number; h: number }[], shape: 'text' | 'block' = 'text'): ThreadLoc => ({
  kind: 'frame',
  frame: ref(),
  shape,
  order: 0,
  rects,
});

beforeEach(() => {
  document.body.innerHTML = '<div id="docscroll"><article id="article"><iframe></iframe></article></div>';
  scroller = document.getElementById('docscroll') as HTMLElement;
  iframe = document.querySelector('iframe') as HTMLIFrameElement;
  Object.defineProperty(iframe, 'offsetWidth', { value: 1000, configurable: true });
  setBox();
});
afterEach(() => vi.restoreAllMocks());

const line1 = { x: 100, y: 200, w: 400, h: 20 };
const line2 = { x: 0, y: 220, w: 120, h: 20 };

test('locBoxes：枠の座標 → 画面の座標（枠の左上 ＋ 座標 × 縮小率）。文は行ごと・ブロックは箱。大きさのない・枠の外の矩形は除く', () => {
  expect(locBoxes(loc([line1, line2]))).toEqual([new DOMRect(90, 160, 200, 10), new DOMRect(40, 170, 60, 10)]);
  expect(locBoxes(loc([line1], 'block'))).toEqual([new DOMRect(90, 160, 200, 10)]);
  expect(locBoxes(loc([{ x: 5, y: 5, w: 0, h: 0 }]))).toEqual([]); // 大きさがない（隠れている）
  expect(locBoxes(loc([{ x: 5, y: 9000, w: 10, h: 10 }]))).toEqual([]); // 枠の箱の外（枠の中でスクロールして隠れた）
  expect(locBoxes(loc([]))).toEqual([]); // まだ測っていない・隠れた文字
});

test('枠が本文から外れた・大きさがない：見えない（空・null）', () => {
  const l = loc([line1]);
  iframe.remove();
  expect(locBoxes(l)).toEqual([]);
  expect(locTop(l)).toBeNull();
  expect(badgeTop(l, undefined)).toBeNull();
  document.getElementById('article')?.append(iframe);
  setBox(40, 60, 0, 0);
  expect(locBoxes(l)).toEqual([]);
  expect(locTop(l)).toBeNull();
});

test('locTop・badgeTop：最初の矩形の上端（目盛り・丸の高さ）。本文のスクロール（枠の位置が動く）は、読むたびに反映し、測り直さない。矩形がなければ null（丸を出さない）', () => {
  const l = loc([line1, line2]);
  expect(locTop(l)).toBe(160);
  expect(badgeTop(l, undefined)).toBe(160);
  expect(badgeTop(l, 999)).toBe(160); // 範囲の上端（regionTop）は、使わない
  setBox(40, -40);
  expect(locTop(l)).toBe(60);
  expect(locTop(loc([]))).toBeNull();
  expect(badgeTop(loc([]), undefined)).toBeNull();
});

test('locLines：文だけ（行ごとの矩形・行の高さは不明 NaN・横スクロールの隠れはない）。ブロックは null。locRegion は、枠の位置では null（範囲ではない）', () => {
  const lines = locLines(loc([line1, line2]));
  expect(lines?.rects).toEqual([new DOMRect(90, 160, 200, 10), new DOMRect(40, 170, 60, 10)]);
  expect(lines?.lineHeight()).toBeNaN();
  expect(lines?.hidden({ x: 0, y: 0 }, document.body)).toBe(false);
  expect(locLines(loc([line1], 'block'))).toBeNull();
  expect(locRegion(loc([line1]))).toBeNull();
});

test('scrollToLoc：その位置が、本文（#docscroll）の見える範囲の中央に来るように、本文だけをスクロールする。位置がなければ、何もしない', () => {
  const by = vi.fn();
  scroller.scrollBy = by as never;
  scroller.getBoundingClientRect = () => new DOMRect(0, 40, 800, 600);
  Object.defineProperty(scroller, 'clientHeight', { value: 600, configurable: true });
  scrollToLoc(loc([line1])); // 矩形の中央 y = 160 + 5 = 165。本文の中央 = 40 + 300 = 340
  expect(by).toHaveBeenCalledWith({ top: 165 - 340, behavior: 'smooth' });
  by.mockClear();
  scrollToLoc(loc([]));
  scrollToLoc({ kind: 'none' });
  scrollToLoc(undefined);
  expect(by).not.toHaveBeenCalled();
});

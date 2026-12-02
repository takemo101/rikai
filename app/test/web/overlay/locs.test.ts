// @vitest-environment jsdom
// 位置（ThreadLoc）を測る窓口（`overlay/locs.ts`）：本文の位置を、種類（文・ブロック・範囲・位置なし）ごとに、どう測るかを固定する。
// 番号の丸（`place.ts`）・範囲の枠・関連の線（`Connectors.tsx`）・密度ストリップ（`DensityStrip.tsx`）・カードのスクロール（`chooseThread.ts`）が、これを通して読む。窓口に集める前の、それぞれの場所の計算を、そのまま写した値で試す。
// jsdom は、レイアウトを測れない：要素の矩形を、テストが決める（実際の位置は、実ブラウザの e2e と、前後の実測の差 0 で確かめる）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { clampRegionRect } from '../../../src/web/overlay/layout';
import {
  badgeTop,
  locBoxes,
  locLines,
  locRegion,
  locTop,
  markLines,
  regionGeom,
  scrollToLoc,
} from '../../../src/web/overlay/locs';
import type { ThreadLoc } from '../../../src/web/store/doc';

type R = [left: number, top: number, width: number, height: number];
const domRect = ([left, top, width, height]: R): DOMRect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON: () => ({}),
});

/** 要素の矩形を決める（`getBoundingClientRect`・`getClientRects`） */
function setRect(el: Element, r: R, lines: R[] = [r]): void {
  el.getBoundingClientRect = () => domRect(r);
  el.getClientRects = () => lines.map(domRect) as unknown as DOMRectList;
}

const make = <T extends HTMLElement>(html: string): T => {
  const host = document.createElement('div');
  host.innerHTML = html;
  const el = host.firstElementChild as T;
  document.body.append(el);
  return el;
};

/** 文の印（mark）：行ごとの矩形を持つ */
const mark = (lines: R[]): HTMLElement => {
  const m = make<HTMLElement>('<p>文 <mark class="hl" data-tid="t">印</mark></p>').querySelector('mark') as HTMLElement;
  setRect(m, lines[0] as R, lines);
  return m;
};

beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  vi.restoreAllMocks();
});

// ---- locTop：密度ストリップの目盛りの高さ ----

test('locTop 文：最初の強調の、最初の行の上端。本文から外れた・行のない（見えない）ものは null。2 つ目以降の強調は、見ない', () => {
  expect(locTop({ kind: 'text', marks: [mark([[10, 120, 80, 20]])] })).toBe(120);
  expect(
    locTop({
      kind: 'text',
      marks: [
        mark([
          [10, 120, 80, 20],
          [10, 140, 40, 20],
        ]),
      ],
    }),
  ).toBe(120); // 複数行でも、最初の行
  const gone = mark([[0, 50, 10, 10]]);
  gone.closest('p')?.remove();
  expect(locTop({ kind: 'text', marks: [gone] })).toBeNull();
  const hidden = mark([[0, 50, 10, 10]]);
  hidden.getClientRects = () => [] as unknown as DOMRectList; // 閉じた <details> の中
  const visible = mark([[0, 300, 10, 10]]);
  expect(locTop({ kind: 'text', marks: [hidden, visible] })).toBeNull();
  expect(locTop({ kind: 'text', marks: [] })).toBeNull();
});

test('locTop ブロック：要素の上端。大きさのない（閉じた <details> の中）・本文から外れたものは null', () => {
  const el = make('<div class="blk"></div>');
  setRect(el, [0, 300, 600, 40]);
  expect(locTop({ kind: 'block', el })).toBe(300);
  setRect(el, [0, 300, 0, 0]);
  expect(locTop({ kind: 'block', el })).toBeNull();
  setRect(el, [0, 300, 0, 5]); // 幅だけ 0 でも、高さがあれば見える
  expect(locTop({ kind: 'block', el })).toBe(300);
  el.remove();
  expect(locTop({ kind: 'block', el })).toBeNull();
});

test('locTop 範囲：基準の上端 + 比率 × 高さ。極端な比率は、ブロックの上下の内へ収める。基準が測れなければ、ブロックの上端', () => {
  const el = make('<div class="blk"><svg></svg></div>');
  const svg = el.querySelector('svg') as SVGElement;
  setRect(el, [0, 100, 600, 400]); // 上 100・下 500
  setRect(svg, [0, 100, 600, 200]);
  const at = (y: number, frame: Element = svg): ThreadLoc => ({
    kind: 'region',
    el,
    frame,
    rect: { x: 0, y, w: 1, h: 0.2 },
  });
  expect(locTop(at(0.5))).toBe(200); // 100 + 0.5 × 200
  expect(locTop(at(5))).toBe(500); // 1100 → ブロックの下端へ
  expect(locTop(at(-3))).toBe(100); // -500 → ブロックの上端へ
  setRect(svg, [0, 100, 600, 0]);
  expect(locTop(at(0.5))).toBe(100); // 基準に高さがない → ブロックの上端
  // 作った時点の基準が、本文から外れたら（画像の読み込みなどで、要素が変わった）、測り直す（`frameOf`：ブロックの中の svg）
  setRect(svg, [0, 100, 600, 200]);
  const old = document.createElement('svg');
  setRect(old, [0, 0, 600, 1000]);
  expect(locTop(at(0.5, old))).toBe(200);
  // 作った時点の基準が、まだ本文にあるときは、それを使う
  const still = make('<div></div>');
  setRect(still, [0, 100, 600, 100]);
  expect(locTop(at(0.5, still))).toBe(150);
  setRect(el, [0, 100, 0, 0]);
  expect(locTop(at(0.5))).toBeNull(); // ブロックが見えない
});

test('locTop 位置なし・locs にない（undefined）は null', () => {
  expect(locTop({ kind: 'none' })).toBeNull();
  expect(locTop(undefined)).toBeNull();
});

// ---- badgeTop：番号の丸の高さ ----

test('badgeTop 文・ブロック：locTop と同じ。見えなければ null', () => {
  const text: ThreadLoc = { kind: 'text', marks: [mark([[10, 120, 80, 20]])] };
  expect(badgeTop(text, undefined)).toBe(locTop(text));
  const el = make('<div class="blk"></div>');
  setRect(el, [0, 300, 600, 40]);
  const block: ThreadLoc = { kind: 'block', el };
  expect(badgeTop(block, undefined)).toBe(300);
  expect(badgeTop(block, 999)).toBe(300); // ブロックは、範囲の上端を使わない
  setRect(el, [0, 300, 0, 0]);
  expect(badgeTop(block, undefined)).toBeNull();
  expect(badgeTop({ kind: 'none' }, 5)).toBeNull();
  expect(badgeTop(undefined, 5)).toBeNull();
});

test('badgeTop 範囲：範囲の上端（regionTop）をそのまま使う（ブロックの内へは収めない：目盛りと違う）。なければ、ブロックの上端。ブロックが見えなければ null', () => {
  const el = make('<div class="blk"></div>');
  setRect(el, [0, 100, 600, 400]);
  const loc: ThreadLoc = { kind: 'region', el, frame: el, rect: { x: 0, y: 5, w: 1, h: 0.2 } };
  expect(badgeTop(loc, 1100)).toBe(1100);
  expect(locTop(loc)).toBe(500); // 同じ範囲でも、目盛りは、ブロックの下端に収める
  expect(badgeTop(loc, undefined)).toBe(100);
  setRect(el, [0, 100, 0, 0]);
  expect(badgeTop(loc, 1100)).toBeNull();
  el.remove();
  setRect(el, [0, 100, 600, 400]);
  expect(badgeTop(loc, 1100)).toBeNull(); // 本文から外れた
});

// ---- locBoxes・locLines：関連の線の端点 ----

test('locBoxes 文：見える行の矩形を、強調の順に。大きさのない矩形・本文から外れた強調は、入れない', () => {
  const a = mark([
    [10, 100, 300, 20],
    [10, 120, 0, 0],
    [10, 140, 120, 20],
  ]);
  const b = mark([[10, 200, 50, 20]]);
  const gone = mark([[10, 300, 50, 20]]);
  gone.closest('p')?.remove();
  const boxes = locBoxes({ kind: 'text', marks: [a, gone, b] });
  expect(boxes.map((r) => [r.left, r.top, r.width, r.height])).toEqual([
    [10, 100, 300, 20],
    [10, 140, 120, 20],
    [10, 200, 50, 20],
  ]);
  expect(locBoxes({ kind: 'text', marks: [gone] })).toEqual([]);
});

test('locBoxes ブロック：対象の要素（画像・図は、その要素）の矩形。見えない・本文から外れたものは空。範囲・位置なしは空', () => {
  const el = make('<div class="blk"><svg></svg></div>');
  const svg = el.querySelector('svg') as SVGElement;
  setRect(el, [0, 100, 600, 400]);
  setRect(svg, [20, 120, 560, 200]);
  expect(locBoxes({ kind: 'block', el }).map((r) => [r.left, r.top, r.width, r.height])).toEqual([[20, 120, 560, 200]]);
  setRect(svg, [20, 120, 0, 0]);
  expect(locBoxes({ kind: 'block', el })).toEqual([]);
  setRect(svg, [20, 120, 560, 200]);
  el.remove();
  expect(locBoxes({ kind: 'block', el })).toEqual([]);
  expect(locBoxes({ kind: 'region', el, frame: el, rect: { x: 0, y: 0, w: 1, h: 1 } })).toEqual([]);
  expect(locBoxes({ kind: 'none' })).toEqual([]);
  expect(locBoxes(undefined)).toEqual([]);
});

test('locLines 文：見える行（rects）・最後の強調の行の高さ・隠れの判定。文でなければ null', () => {
  const m = mark([
    [10, 100, 300, 20],
    [10, 120, 120, 20],
  ]);
  const p = m.closest('p') as HTMLElement;
  m.style.lineHeight = '28px';
  const lines = locLines({ kind: 'text', marks: [m] });
  expect(lines?.rects).toHaveLength(2);
  expect(lines?.lineHeight()).toBe(28);
  expect(lines?.hidden({ x: 0, y: 0 }, document.body)).toBe(false); // はみ出す祖先がない
  m.style.lineHeight = 'normal';
  expect(Number.isNaN(lines?.lineHeight())).toBe(true);

  // 横にスクロールする箱（`pre`・表）の中の強調：点が、その箱の外なら、隠れている（±1px の余裕）
  const box = document.createElement('div');
  box.style.overflowX = 'auto';
  p.replaceWith(box);
  box.append(p);
  setRect(box, [0, 100, 200, 100]);
  Object.defineProperty(box, 'scrollWidth', { value: 500 });
  Object.defineProperty(box, 'clientWidth', { value: 200 });
  const scrolled = locLines({ kind: 'text', marks: [m] });
  expect(scrolled?.hidden({ x: 150, y: 150 }, document.body)).toBe(false); // 箱の中
  expect(scrolled?.hidden({ x: 201, y: 150 }, document.body)).toBe(false); // 右端の 1px の内
  expect(scrolled?.hidden({ x: 202, y: 150 }, document.body)).toBe(true); // 箱の外
  expect(scrolled?.hidden({ x: 202, y: 150 }, box)).toBe(false); // `stop`（本文の容器）の手前までしか見ない

  expect(locLines({ kind: 'none' })).toBeNull();
  expect(locLines({ kind: 'block', el: box })).toBeNull();
  expect(locLines(undefined)).toBeNull();
});

test('markLines：見える行がなければ null（閉じた <details> の中・本文から外れた強調）。入力中の強調にも使える', () => {
  const hidden = mark([[0, 0, 0, 0]]);
  expect(markLines([hidden])).toBeNull();
  const gone = mark([[0, 0, 10, 10]]);
  gone.closest('p')?.remove();
  expect(markLines([gone])).toBeNull();
  expect(markLines([])).toBeNull();
  expect(markLines([mark([[0, 0, 10, 10]])])?.rects).toHaveLength(1);
});

// ---- locRegion・regionGeom：範囲の枠 ----

test('regionGeom：基準（frameOf）の箱を、plain な Box で。大きさのない基準・本文から外れた要素は base が null（比率は、返す）', () => {
  const el = make('<div class="blk"><svg></svg></div>');
  const svg = el.querySelector('svg') as SVGElement;
  setRect(svg, [20, 120, 560, 200]);
  const rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
  const g = regionGeom(el, rect);
  expect(g?.rect).toBe(rect); // 画像・図・文の範囲は、そのまま
  expect(g?.base).toEqual({ left: 20, top: 120, width: 560, height: 200 });
  expect(g?.base).not.toBe(svg.getBoundingClientRect());
  setRect(svg, [20, 120, 560, 0]);
  expect(regionGeom(el, rect)?.base).toBeNull();
  setRect(svg, [20, 120, 0, 200]);
  expect(regionGeom(el, rect)?.base).toBeNull();
  setRect(svg, [20, 120, 560, 200]);
  el.remove();
  const gone = regionGeom(el, rect);
  expect(gone?.base).toBeNull();
  expect(gone?.rect).toBe(rect);
});

test('regionGeom：html-app の枠のブロックは、基準の周りに収める（古い基準の極端な値）。収めた結果が空なら null', () => {
  const app = make('<div class="blk htmlapp"><div class="appview"></div></div>');
  setRect(app.querySelector('.appview') as Element, [0, 0, 600, 300]);
  const extreme = { x: -5, y: 0, w: 40, h: 8 };
  const g = regionGeom(app, extreme);
  expect(g?.rect).toEqual(clampRegionRect(extreme));
  expect(g?.rect).not.toEqual(extreme);
  expect(g?.base).toEqual({ left: 0, top: 0, width: 600, height: 300 }); // 基準は、枠の置き場（.appview）
  expect(regionGeom(app, { x: 9, y: 0, w: 1, h: 1 })).toBeNull(); // 周りの外：描かない
  // html-app でなければ、広い範囲も、そのまま
  const plain = make('<div class="blk"></div>');
  expect(regionGeom(plain, extreme)?.rect).toBe(extreme);
});

test('locRegion：範囲の位置だけが、描く値を持つ（文・ブロック・位置なしは null）', () => {
  const el = make('<div class="blk"></div>');
  setRect(el, [0, 100, 600, 400]);
  const rect = { x: 0, y: 0.5, w: 0.5, h: 0.25 };
  expect(locRegion({ kind: 'region', el, frame: el, rect })).toEqual({
    rect,
    base: { left: 0, top: 100, width: 600, height: 400 },
  });
  expect(locRegion({ kind: 'block', el })).toBeNull();
  expect(locRegion({ kind: 'text', marks: [mark([[0, 0, 1, 1]])] })).toBeNull();
  expect(locRegion({ kind: 'none' })).toBeNull();
  expect(locRegion(undefined)).toBeNull();
});

// ---- scrollToLoc ----

test('scrollToLoc：先頭の要素（文は最初の強調）を、画面の中央へ、滑らかに。位置なしは何もしない', () => {
  const spy = vi.fn();
  Element.prototype.scrollIntoView = spy;
  const m1 = mark([[0, 0, 1, 1]]);
  const m2 = mark([[0, 0, 1, 1]]);
  const el = make('<div class="blk"></div>');
  const opt = { block: 'center', behavior: 'smooth' };

  scrollToLoc({ kind: 'text', marks: [m1, m2] });
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.contexts[0]).toBe(m1);
  expect(spy).toHaveBeenLastCalledWith(opt);

  scrollToLoc({ kind: 'block', el });
  expect(spy.mock.contexts[1]).toBe(el);
  scrollToLoc({ kind: 'region', el, frame: el, rect: { x: 0, y: 0, w: 1, h: 1 } });
  expect(spy.mock.contexts[2]).toBe(el);
  expect(spy).toHaveBeenLastCalledWith(opt);

  scrollToLoc({ kind: 'none' });
  scrollToLoc(undefined);
  scrollToLoc({ kind: 'text', marks: [] });
  expect(spy).toHaveBeenCalledTimes(3);
});

// @vitest-environment jsdom
// 位置（ThreadLoc）を読む窓口（`store/doc.ts`）に足した、枠の中の位置（`'frame'`：完全な HTML のページ）：種類・形・順。DOM の要素を持たない：`locEl`・`locEls`・`locBlockEl`・`locRatio` は、空・null。
// 本文の順（`docOrder`）は、枠の位置どうしは文書の中の位置（`order`）の順・DOM の位置と枠の位置が混ざっても、位置のあるものが先。
import { expect, test } from 'vitest';
import {
  type DocModel,
  docOrder,
  locBlockEl,
  locEl,
  locEls,
  locKind,
  locOrder,
  locRatio,
  locShape,
  type PageFrameRef,
  type ThreadLoc,
} from '../../../src/web/store/doc';

const frame = {
  iframe: document.createElement('iframe'),
  toScreen: (r) => new DOMRect(r.x, r.y, r.w, r.h),
} as PageFrameRef;
const text = (order: number): ThreadLoc => ({ kind: 'frame', frame, shape: 'text', order, rects: [] });
const block = (order: number): ThreadLoc => ({ kind: 'frame', frame, shape: 'block', order, rects: [] });
const none: ThreadLoc = { kind: 'none' };
const modelOf = (locs: Record<string, ThreadLoc>): DocModel => ({ locs: new Map(Object.entries(locs)) }) as DocModel;

test('種類は frame・形（locShape）は、枠が持つ形（文・ブロック）。枠でないものは、種類と同じ。位置なしは none', () => {
  expect(locKind(text(0))).toBe('frame');
  expect(locShape(text(0))).toBe('text');
  expect(locShape(block(0))).toBe('block');
  expect(locShape(none)).toBe('none');
  expect(locShape(undefined)).toBe('none');
  const el = document.createElement('p');
  expect(locShape({ kind: 'text', marks: [] })).toBe('text');
  expect(locShape({ kind: 'block', el })).toBe('block');
  expect(locShape({ kind: 'region', el, frame: el, rect: { x: 0, y: 0, w: 1, h: 1 } })).toBe('region');
});

test('枠の位置は、DOM の要素を持たない：locEl は null・locEls は空・locBlockEl は null・locRatio は null', () => {
  for (const l of [text(3), block(3)]) {
    expect(locEl(l)).toBeNull();
    expect(locEls(l)).toEqual([]);
    expect(locBlockEl(l)).toBeNull();
    expect(locRatio(l)).toBeNull();
  }
});

test('locOrder：枠の位置の、文書の中の順。枠でない（DOM・位置なし・undefined）は null', () => {
  expect(locOrder(text(7))).toBe(7);
  expect(locOrder(block(0))).toBe(0);
  expect(locOrder(none)).toBeNull();
  expect(locOrder(undefined)).toBeNull();
  expect(locOrder({ kind: 'text', marks: [] })).toBeNull();
});

test('docOrder：枠どうしは order の順（0 の先頭も）。位置のあるものが先・位置なしは、順を変えない', () => {
  const m = modelOf({ a: text(30), b: block(5), c: text(0), n: none });
  const sorted = ['a', 'b', 'c', 'n', 'x'].sort((p, q) => docOrder(m, p, q));
  expect(sorted).toEqual(['c', 'b', 'a', 'n', 'x']);
  expect(docOrder(m, 'n', 'x')).toBe(0);
  expect(docOrder(m, 'a', 'n')).toBe(-1);
  expect(docOrder(m, 'n', 'a')).toBe(1);
  expect(docOrder(null, 'a', 'b')).toBe(0);
});

test('docOrder：同じ order は 0（並べ替えの順を、変えない）。DOM の位置と枠の位置が混ざっても（ありえない）、順が矛盾しない：DOM が先', () => {
  const p = document.createElement('p');
  document.body.append(p);
  const mark = document.createElement('mark');
  p.append(mark);
  const m = modelOf({ f: text(4), g: text(4), d: { kind: 'text', marks: [mark] } });
  expect(docOrder(m, 'f', 'g')).toBe(0);
  expect(docOrder(m, 'd', 'f')).toBe(-1);
  expect(docOrder(m, 'f', 'd')).toBe(1);
});

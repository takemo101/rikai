// @vitest-environment jsdom
// 位置（ThreadLoc）を読む窓口（`store/doc.ts`）：種類・要素・ブロック・比率・本文の順。位置の種類（文・ブロック・範囲・位置なし）ごとに、何を返すかを固定する。
import { beforeEach, expect, test } from 'vitest';
import {
  type DocModel,
  docOrder,
  locBlockEl,
  locEl,
  locEls,
  locKind,
  locRatio,
  nextEpoch,
  type ThreadLoc,
} from '../../../src/web/store/doc';

const rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
let p1: HTMLElement;
let p2: HTMLElement;
let m1: HTMLElement;
let m2: HTMLElement;
let text: ThreadLoc;
let block: ThreadLoc;
let region: ThreadLoc;
const none: ThreadLoc = { kind: 'none' };

beforeEach(() => {
  document.body.innerHTML = '<p id="p1"><mark id="m1">a</mark><mark id="m2">b</mark></p><div id="p2"><svg></svg></div>';
  p1 = document.getElementById('p1') as HTMLElement;
  p2 = document.getElementById('p2') as HTMLElement;
  m1 = document.getElementById('m1') as HTMLElement;
  m2 = document.getElementById('m2') as HTMLElement;
  text = { kind: 'text', marks: [m1, m2] };
  block = { kind: 'block', el: p1 };
  region = { kind: 'region', el: p2, frame: p2.querySelector('svg') as SVGElement, rect };
});

test('locKind：位置の種類。locs にない（undefined）は none', () => {
  expect(locKind(text)).toBe('text');
  expect(locKind(block)).toBe('block');
  expect(locKind(region)).toBe('region');
  expect(locKind(none)).toBe('none');
  expect(locKind(undefined)).toBe('none');
});

test('locEl：先頭の要素（文は最初の mark・ブロックと範囲は、そのブロック）。なければ null', () => {
  expect(locEl(text)).toBe(m1);
  expect(locEl(block)).toBe(p1);
  expect(locEl(region)).toBe(p2);
  expect(locEl({ kind: 'text', marks: [] })).toBeNull();
  expect(locEl(none)).toBeNull();
  expect(locEl(undefined)).toBeNull();
});

test('locEls：位置を表す DOM の要素のすべて（文は、すべての mark）。なければ空', () => {
  expect(locEls(text)).toEqual([m1, m2]);
  expect(locEls(block)).toEqual([p1]);
  expect(locEls(region)).toEqual([p2]);
  expect(locEls(none)).toEqual([]);
  expect(locEls(undefined)).toEqual([]);
});

test('locBlockEl：ブロックと範囲だけ、ブロックの要素。文・位置なしは null', () => {
  expect(locBlockEl(block)).toBe(p1);
  expect(locBlockEl(region)).toBe(p2);
  expect(locBlockEl(text)).toBeNull();
  expect(locBlockEl(none)).toBeNull();
  expect(locBlockEl(undefined)).toBeNull();
});

test('locRatio：範囲だけ、保存した比率（同じオブジェクト）。それ以外は null', () => {
  expect(locRatio(region)).toBe(rect);
  expect(locRatio(block)).toBeNull();
  expect(locRatio(text)).toBeNull();
  expect(locRatio(none)).toBeNull();
  expect(locRatio(undefined)).toBeNull();
});

function modelOf(locs: [string, ThreadLoc][]): DocModel {
  return {
    epoch: nextEpoch(),
    key: 'demo/root/1',
    blocks: [],
    locs: new Map(locs),
    nums: new Map(),
    approx: new Map(),
    follow: new Map(),
    pending: null,
    diff: null,
  };
}

test('docOrder：本文の順。位置のあるものが先・位置が同じ（位置なし同士・同じ要素）は 0。model が null なら 0', () => {
  const model = modelOf([
    ['text', text],
    ['block', block],
    ['region', region],
    ['none', none],
  ]);
  const ids = ['region', 'none', 'text', 'block', 'missing'];
  // p1 の中の mark（text）は、p1（block）より後・p2（region）より前（文書の順：p1 → m1 → m2 → p2）
  expect(ids.sort((a, b) => docOrder(model, a, b)).slice(0, 3)).toEqual(['block', 'text', 'region']);
  expect(docOrder(model, 'block', 'text')).toBe(-1); // 含む要素は、含まれる要素の前
  expect(docOrder(model, 'text', 'block')).toBe(1);
  expect(docOrder(model, 'text', 'region')).toBe(-1);
  expect(docOrder(model, 'region', 'none')).toBe(-1);
  expect(docOrder(model, 'none', 'region')).toBe(1);
  expect(docOrder(model, 'none', 'missing')).toBe(0);
  expect(docOrder(null, 'text', 'block')).toBe(0);
});

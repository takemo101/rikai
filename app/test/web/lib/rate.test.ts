// @vitest-environment jsdom
// 頻度の上限（1 秒の窓）：`rateWindow`（超えた分は通さない・数えない・窓が動けば通る）と `holdLast`（超えた分は最後の 1 つだけ覚えて、窓が空いたあとで渡す・`dispose` で捨てる）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { holdLast, rateWindow } from '../../../src/web/lib/rate';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(10_000);
});
afterEach(() => vi.useRealTimers());

test('rateWindow：1 秒に perSec 回まで。超えた分は通さず、数えない。窓が動けば、また通る', () => {
  const r = rateWindow(3);
  expect([r.allow(), r.allow(), r.allow(), r.allow(), r.allow()]).toEqual([true, true, true, false, false]);
  vi.advanceTimersByTime(999);
  expect(r.allow()).toBe(false); // 最初の印が、まだ窓の中
  vi.advanceTimersByTime(1);
  expect(r.allow()).toBe(true); // 最初の 1 回が窓を出た：1 回ぶんだけ空く（落とした 2 回は数えていない）
  expect(r.allow()).toBe(true);
  expect(r.allow()).toBe(true);
  expect(r.allow()).toBe(false);
});

test('rateWindow：retryIn は、次に通るまでの時間。注入した時計を使う', () => {
  let t = 5000;
  const r = rateWindow(1, () => t);
  expect(r.allow()).toBe(true);
  t = 5300;
  expect(r.allow()).toBe(false);
  expect(r.retryIn()).toBe(700);
  t = 6000;
  expect(r.retryIn()).toBe(0);
  expect(r.allow()).toBe(true);
});

test('holdLast：上限までは、すぐ渡す。超えた分は、最後の 1 つだけを、窓が空いたあとで渡す', () => {
  const got: number[] = [];
  const g = holdLast(2, (d: { n: number }) => got.push(d.n));
  for (const n of [1, 2, 3, 4, 5]) g.push({ n });
  expect(got).toEqual([1, 2]);
  vi.advanceTimersByTime(999);
  expect(got).toEqual([1, 2]);
  vi.advanceTimersByTime(1);
  expect(got).toEqual([1, 2, 5]); // 3・4 は、5 に置き換わった
  vi.advanceTimersByTime(5000);
  expect(got).toEqual([1, 2, 5]); // 覚えたものは、1 回だけ
});

test('holdLast：覚えている間に、窓が空いて、より新しいものが通ったら、覚えていたものは古いので渡さない', () => {
  const got: number[] = [];
  const g = holdLast(1, (d: { n: number }) => got.push(d.n));
  g.push({ n: 1 });
  g.push({ n: 2 }); // 覚える（タイマー：1000ms 後）
  vi.setSystemTime(11_000); // タイマーが動く前に、時計だけが進んだ
  g.push({ n: 3 }); // 通る：2 は古い
  expect(got).toEqual([1, 3]);
  vi.advanceTimersByTime(5000);
  expect(got).toEqual([1, 3]);
});

test('holdLast：dispose で、覚えているものとタイマーを捨てる', () => {
  const handle = vi.fn();
  const g = holdLast(1, handle);
  g.push({});
  g.push({ held: true });
  g.dispose();
  vi.advanceTimersByTime(5000);
  expect(handle).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

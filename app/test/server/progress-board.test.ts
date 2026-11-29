// AI の進捗メッセージの置き場（メモリ）：置き換え・消す・期限・通知。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createProgressBoard, PROGRESS_TTL_MS } from '../../src/server/progressBoard';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('既定の期限は 5 分。期限で消え、そのとき 1 回だけ通知する', () => {
  expect(PROGRESS_TTL_MS).toBe(5 * 60 * 1000);
  let n = 0;
  const b = createProgressBoard(() => n++);
  b.set('a', '書いています');
  expect(b.get('a')).toBe('書いています');
  expect(n).toBe(1);
  vi.advanceTimersByTime(PROGRESS_TTL_MS - 1);
  expect(b.get('a')).toBe('書いています');
  vi.advanceTimersByTime(1);
  expect(b.get('a')).toBeNull();
  expect(n).toBe(2);
});

test('次の set で置き換わり、期限も数え直す。トピックごとに独立', () => {
  let n = 0;
  const b = createProgressBoard(() => n++, 1000);
  b.set('a', '1 つめ');
  b.set('b', '別のトピック');
  vi.advanceTimersByTime(800);
  b.set('a', '2 つめ');
  vi.advanceTimersByTime(800); // 最初の期限は過ぎたが、置き換えで数え直した
  expect(b.get('a')).toBe('2 つめ');
  expect(b.get('b')).toBeNull(); // b は、自分の期限で消えた
  vi.advanceTimersByTime(200);
  expect(b.get('a')).toBeNull();
});

test('clear：消して通知する。置いていなければ、何もしない（通知もしない）。消したあと、期限は、もう来ない', () => {
  let n = 0;
  const b = createProgressBoard(() => n++, 1000);
  b.clear('a');
  expect(n).toBe(0);
  b.set('a', 'x');
  b.clear('a');
  expect(b.get('a')).toBeNull();
  expect(n).toBe(2);
  vi.advanceTimersByTime(5000);
  expect(n).toBe(2);
});

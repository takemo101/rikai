// @vitest-environment jsdom
// ワンクリックのラベルの「押している間の門」（`panel/useLabelBusy.ts`）：押している間は 2 度押せない・最長 3 秒で外れる・結果が届いた（`sig` が変わった）らタイマーごと外れる。
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useLabelBusy } from '../../../src/web/panel/useLabelBusy';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const setup = () => renderHook(({ sig }) => useLabelBusy<'a' | 'b'>(sig, 0), { initialProps: { sig: 'x' } });

test('押している間は held・最長 3 秒で外れる（ほかのラベルは、そのまま）', () => {
  const { result } = setup();
  act(() => result.current.enter('a'));
  act(() => result.current.enter('b'));
  expect(result.current.held('a')).toBe(true);
  expect([...result.current.busy].sort()).toEqual(['a', 'b']);
  act(() => result.current.release('b'));
  expect(result.current.held('b')).toBe(false);
  expect([...result.current.busy]).toEqual(['a']);
  act(() => vi.advanceTimersByTime(2999));
  expect(result.current.held('a')).toBe(true);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.held('a')).toBe(false);
  expect(result.current.busy.size).toBe(0);
});

test('結果が届いたら外れ、前の押下のタイマーは、次の押下の門を早く外さない', () => {
  const { result, rerender } = setup();
  act(() => result.current.enter('a')); // t=0：3000 で外れる予定
  act(() => vi.advanceTimersByTime(1000));
  rerender({ sig: 'y' }); // 結果が届いた
  expect(result.current.held('a')).toBe(false);
  act(() => result.current.enter('a')); // t=1000：4000 で外れる予定（もう一度押した）
  act(() => vi.advanceTimersByTime(2500)); // t=3500：前のタイマーの時刻（3000）を過ぎた
  expect(result.current.held('a')).toBe(true);
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.held('a')).toBe(false);
});

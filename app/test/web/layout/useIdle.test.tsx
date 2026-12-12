// @vitest-environment jsdom
// `useIdle`（最大表示の、下の操作帯・取っ手が、マウスを止めて 2 秒で薄くなる）：偽のタイマーで、時間・戻る操作・**消さない理由（帯の上・中のフォーカス・タッチ）**・**解除漏れがない**（`active` が偽・アンマウント・タブが隠れる）を見る。
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IDLE_MS, useIdle } from '../../../src/web/layout/useIdle';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  document.body.replaceChildren();
});

const pointer = (type: string, pointerType: string): Event =>
  Object.assign(new Event(type, { bubbles: true }), { pointerType });
const fire = (e: Event): void => {
  act(() => {
    document.dispatchEvent(e);
  });
};
const tick = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

test('操作がないまま 2 秒たつと、idle。その前は、idle でない', () => {
  const { result } = renderHook(() => useIdle(true));
  tick(IDLE_MS - 1);
  expect(result.current).toBe(false);
  tick(1);
  expect(result.current).toBe(true);
});

test('ポインターの動き・キー・フォーカスの移動で、戻る（数え直す）。止めてから、また 2 秒', () => {
  const { result } = renderHook(() => useIdle(true));
  tick(IDLE_MS);
  expect(result.current).toBe(true);
  fire(pointer('pointermove', 'mouse'));
  expect(result.current).toBe(false);
  tick(IDLE_MS - 1);
  expect(result.current).toBe(false);
  fire(new KeyboardEvent('keydown', { key: 'Tab' })); // 数え直し
  tick(IDLE_MS - 1);
  expect(result.current).toBe(false);
  tick(1);
  expect(result.current).toBe(true);
  fire(new FocusEvent('focusin', { bubbles: true }));
  expect(result.current).toBe(false);
});

test('操作帯（`.max-float`）の中にフォーカスがある間は、消えない。外へ出ると（focusout）、数え直して、消える', () => {
  const bar = document.createElement('div');
  bar.className = 'max-float';
  const btn = document.createElement('button');
  bar.append(btn);
  document.body.append(bar);
  const { result } = renderHook(() => useIdle(true));
  btn.focus();
  tick(IDLE_MS * 3);
  expect(result.current).toBe(false);
  btn.blur();
  fire(new FocusEvent('focusout', { bubbles: true }));
  tick(IDLE_MS);
  expect(result.current).toBe(true);
});

test('消さない理由（`keep`）が真の間は、消えない。偽になったあと、次の操作から数え直す', () => {
  let kept = true;
  const { result } = renderHook(() => useIdle(true, IDLE_MS, () => kept));
  tick(IDLE_MS * 2);
  expect(result.current).toBe(false);
  kept = false;
  fire(pointer('pointermove', 'mouse'));
  tick(IDLE_MS);
  expect(result.current).toBe(true);
});

test('タッチ（pointerType が touch）の直後は、消えない。マウスが動くと、消えるようになる', () => {
  const { result } = renderHook(() => useIdle(true));
  fire(pointer('pointerdown', 'touch'));
  tick(IDLE_MS * 3);
  expect(result.current).toBe(false);
  fire(pointer('pointermove', 'mouse'));
  tick(IDLE_MS);
  expect(result.current).toBe(true);
});

test('解除漏れがない：最大表示を、切ったり入れたりを繰り返しても、偽のとき・アンマウントのあと、タイマーは 0。リスナーも外れる', () => {
  const add = vi.spyOn(document, 'addEventListener');
  const remove = vi.spyOn(document, 'removeEventListener');
  const { result, rerender, unmount } = renderHook(({ on }) => useIdle(on), { initialProps: { on: true } });
  expect(vi.getTimerCount()).toBe(1);
  for (let i = 0; i < 5; i++) {
    rerender({ on: false });
    expect(vi.getTimerCount()).toBe(0);
    expect(result.current).toBe(false);
    fire(pointer('pointermove', 'mouse')); // 解いたあとの操作が、予約を作らない
    expect(vi.getTimerCount()).toBe(0);
    rerender({ on: true });
    expect(vi.getTimerCount()).toBe(1);
  }
  tick(IDLE_MS);
  expect(result.current).toBe(true);
  rerender({ on: false });
  expect(result.current).toBe(false); // 最大表示を終えたら、idle も解ける
  rerender({ on: true });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  fire(pointer('pointermove', 'mouse'));
  expect(vi.getTimerCount()).toBe(0);
  const added = add.mock.calls.filter(([t]) => t !== 'selectionchange').length;
  const removed = remove.mock.calls.filter(([t]) => t !== 'selectionchange').length;
  expect(removed).toBe(added); // 付けた数だけ、外した
  add.mockRestore();
  remove.mockRestore();
});

test('タブが隠れると、予約を解いて、idle も解ける。見えるようになると、数え直す', () => {
  const { result } = renderHook(() => useIdle(true));
  tick(IDLE_MS);
  expect(result.current).toBe(true);
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fire(new Event('visibilitychange'));
  expect(result.current).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  fire(new Event('visibilitychange'));
  expect(vi.getTimerCount()).toBe(1);
  tick(IDLE_MS);
  expect(result.current).toBe(true);
});

// @vitest-environment jsdom
// 「外を押したら閉じる」（`lib/outside.ts`）：内を押したら閉じない・外（または、判定を渡さないとき、どこでも）なら閉じる・`active` が偽の間は何も付けない・最新の `close` を呼ぶ。
import { renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useOutsideClose } from '../../../src/web/lib/outside';

afterEach(() => document.body.replaceChildren());

const press = (el: Element): void => {
  el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
};
const spot = (id: string): HTMLElement => {
  const el = document.createElement('div');
  el.id = id;
  document.body.append(el);
  return el;
};

test('isInside が真の先を押しても閉じない。外を押すと閉じる', () => {
  const inside = spot('in');
  const outside = spot('out');
  const close = vi.fn();
  renderHook(() => useOutsideClose(true, close, (t) => t.id === 'in'));
  press(inside);
  expect(close).not.toHaveBeenCalled();
  press(outside);
  expect(close).toHaveBeenCalledTimes(1);
});

test('isInside を渡さなければ、どこを押しても閉じる', () => {
  const close = vi.fn();
  renderHook(() => useOutsideClose(true, close));
  press(spot('any'));
  expect(close).toHaveBeenCalledTimes(1);
});

test('active が偽の間は、付けない。真になると付き、偽に戻ると外れる', () => {
  const el = spot('x');
  const close = vi.fn();
  const { rerender } = renderHook(({ on }) => useOutsideClose(on, close), { initialProps: { on: false } });
  press(el);
  expect(close).not.toHaveBeenCalled();
  rerender({ on: true });
  press(el);
  expect(close).toHaveBeenCalledTimes(1);
  rerender({ on: false });
  press(el);
  expect(close).toHaveBeenCalledTimes(1);
});

test('描き直しで渡した最新の close・isInside を使う（付け直さない）', () => {
  const el = spot('x');
  const first = vi.fn();
  const second = vi.fn();
  const { rerender } = renderHook(({ close, id }) => useOutsideClose(true, close, (t) => t.id === id), {
    initialProps: { close: first, id: 'x' },
  });
  press(el);
  expect(first).not.toHaveBeenCalled();
  rerender({ close: second, id: 'other' });
  press(el);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

test('捕捉で受ける：押した先が、バブリングを止めても届く', () => {
  const el = spot('x');
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  const close = vi.fn();
  renderHook(() => useOutsideClose(true, close, () => false));
  press(el);
  expect(close).toHaveBeenCalledTimes(1);
});

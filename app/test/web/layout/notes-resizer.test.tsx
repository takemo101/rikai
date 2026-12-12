// @vitest-environment jsdom
// 解説欄の高さの仕切り（`layout/NotesResizer.tsx`）：属性（separator・横・名前・値）・ドラッグ（Pointer Events の取り込み・1 フレームに 1 回・範囲で止まる・離したとき保存）・ダブルクリック（既定）・
// キー（↑ ↓ 16px・PageUp／PageDown 64px・Home／End・修飾キー／変換中は無視）・右ボタンでは始まらない。高さは割合で、ストア（`ui.notesH`）へ。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { NotesResizer } from '../../../src/web/layout/NotesResizer';
import { UI_KEY } from '../../../src/web/lib/storage';
import { useUi } from '../../../src/web/store/ui';
import { installPointerCapture, resetAll } from '../helpers';

beforeAll(installPointerCapture);

// 1 フレームの代用：`flush()` で、積んだものを 1 回だけ実行する
let queue: Array<(t: number) => void> = [];
const flush = (): void => {
  const q = queue;
  queue = [];
  act(() => {
    for (const f of q) f(0);
  });
};
beforeEach(() => {
  resetAll();
  queue = [];
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => queue.push(f));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue[id - 1] = () => {};
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sep = (): HTMLElement => screen.getByRole('separator', { name: '解説の高さ' });
const saved = (): { notesH?: number } => JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { notesH?: number };
const ratio = (): number => useUi.getState().ui.notesH;
const up = (id: number): void => void act(() => sep().releasePointerCapture(id));
/** 全体：高さ 1000・最小 96・最大 600・いま 260（既定 0.26）。ストアの割合に、描画を合わせる */
function Harness({ total = 1000, min = 96, max = 600 }: { total?: number; min?: number; max?: number }) {
  const r = useUi((s) => s.ui.notesH);
  const px = Math.min(Math.max(Math.round(r * total), min), max);
  return <NotesResizer px={px} min={min} max={max} total={total} />;
}

test('属性：separator・横・名前「解説の高さ」・Tab で届く・値（いまの高さ・最小・最大）', () => {
  render(<Harness />);
  expect(sep()).toHaveAttribute('aria-orientation', 'horizontal');
  expect(sep()).toHaveAttribute('tabindex', '0');
  expect(sep()).toHaveAttribute('aria-valuenow', '260');
  expect(sep()).toHaveAttribute('aria-valuemin', '96');
  expect(sep()).toHaveAttribute('aria-valuemax', '600');
});

test('ドラッグ：上へ動かすと高くなる（始めた位置からの差）。1 フレームに 1 回だけ反映する（最後の位置）。途中は保存せず、離したとき保存。範囲で止まる', () => {
  render(<Harness />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 1, clientY: 500 });
  expect(sep()).toHaveClass('drag');
  expect(document.body).toHaveClass('resizing-row');
  fireEvent.pointerMove(sep(), { pointerId: 1, clientY: 480 });
  fireEvent.pointerMove(sep(), { pointerId: 1, clientY: 440 }); // 同じフレームの 2 回目
  expect(queue.length).toBe(1); // 1 フレームに 1 回
  expect(ratio()).toBe(0.26); // まだ反映していない
  flush();
  expect(ratio()).toBe(0.32); // 260 + (500 − 440) = 320
  expect(saved().notesH).toBeUndefined(); // 途中は、保存しない
  expect(sep()).toHaveAttribute('aria-valuenow', '320');
  fireEvent.pointerMove(sep(), { pointerId: 1, clientY: 0 }); // 上限
  flush();
  expect(ratio()).toBe(0.6);
  fireEvent.pointerMove(sep(), { pointerId: 1, clientY: 5000 }); // 下限
  flush();
  expect(ratio()).toBe(0.096);
  fireEvent.pointerMove(sep(), { pointerId: 1, clientY: 450 });
  flush();
  up(1);
  expect(sep()).not.toHaveClass('drag');
  expect(document.body).not.toHaveClass('resizing-row');
  expect(ratio()).toBe(0.31);
  expect(saved().notesH).toBe(0.31); // 離したとき、保存
});

test('離したとき、まだ反映していない最後の位置を、反映して保存する（1 フレームを待たない）', () => {
  render(<Harness />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 2, clientY: 500 });
  fireEvent.pointerMove(sep(), { pointerId: 2, clientY: 400 });
  expect(ratio()).toBe(0.26);
  up(2); // フレームが来る前に離した
  expect(ratio()).toBe(0.36);
  expect(saved().notesH).toBe(0.36);
  flush(); // 取り消されたフレームが、あとで走っても、変わらない
  expect(ratio()).toBe(0.36);
});

test('右ボタンでは始まらない。取り込みのない移動は、無視', () => {
  render(<Harness />);
  fireEvent.pointerDown(sep(), { button: 2, pointerId: 3, clientY: 500 });
  expect(sep()).not.toHaveClass('drag');
  fireEvent.pointerMove(sep(), { pointerId: 3, clientY: 300 });
  flush();
  expect(ratio()).toBe(0.26);
});

test('ダブルクリック：既定（0.26）へ。保存する', () => {
  render(<Harness />);
  act(() => useUi.getState().setNotesH(0.45, { save: false }));
  expect(sep()).toHaveAttribute('aria-valuenow', '450');
  fireEvent.doubleClick(sep());
  expect(ratio()).toBe(0.26);
  expect(saved().notesH).toBe(0.26);
});

test('キー：↑ ↓ で 16px・PageUp／PageDown で 64px・Home／End で最小／最大。保存する。範囲で止まる', () => {
  render(<Harness />);
  fireEvent.keyDown(sep(), { key: 'ArrowUp' });
  expect(sep()).toHaveAttribute('aria-valuenow', '276');
  expect(saved().notesH).toBe(0.276);
  fireEvent.keyDown(sep(), { key: 'ArrowDown' });
  fireEvent.keyDown(sep(), { key: 'ArrowDown' });
  expect(sep()).toHaveAttribute('aria-valuenow', '244');
  fireEvent.keyDown(sep(), { key: 'PageUp' });
  expect(sep()).toHaveAttribute('aria-valuenow', '308');
  fireEvent.keyDown(sep(), { key: 'PageDown' });
  expect(sep()).toHaveAttribute('aria-valuenow', '244');
  fireEvent.keyDown(sep(), { key: 'End' });
  expect(sep()).toHaveAttribute('aria-valuenow', '600');
  fireEvent.keyDown(sep(), { key: 'ArrowUp' });
  expect(sep()).toHaveAttribute('aria-valuenow', '600'); // 最大で止まる
  fireEvent.keyDown(sep(), { key: 'Home' });
  expect(sep()).toHaveAttribute('aria-valuenow', '96');
  fireEvent.keyDown(sep(), { key: 'ArrowDown' });
  expect(sep()).toHaveAttribute('aria-valuenow', '96'); // 最小で止まる
});

test('キー：効いたキーだけ `preventDefault`（スクロールなどを起こさない）。ほかのキー・修飾キーつき・変換中は、何もしない（`preventDefault` もしない）', () => {
  render(<Harness />);
  expect(fireEvent.keyDown(sep(), { key: 'ArrowUp' })).toBe(false); // preventDefault された
  for (const init of [
    { key: 'ArrowUp', shiftKey: true },
    { key: 'ArrowUp', ctrlKey: true },
    { key: 'ArrowUp', altKey: true },
    { key: 'ArrowUp', metaKey: true },
    { key: 'ArrowUp', isComposing: true },
    { key: 'ArrowUp', keyCode: 229 },
    { key: 'Enter' },
    { key: 'ArrowLeft' },
    { key: 'ArrowRight' },
    { key: 'a' },
  ]) {
    expect(fireEvent.keyDown(sep(), init), JSON.stringify(init)).toBe(true);
  }
  expect(sep()).toHaveAttribute('aria-valuenow', '276'); // 最初の ↑ だけ
});

test('割合は、窓の高さの違いを越えて保つ：同じ割合で、高さ 800 の領域では 208px・1000 では 260px', () => {
  const { rerender } = render(<Harness total={800} />);
  expect(sep()).toHaveAttribute('aria-valuenow', '208');
  rerender(<Harness total={1000} />);
  expect(sep()).toHaveAttribute('aria-valuenow', '260');
});

test('アンマウント：積んだフレームを取り消す', () => {
  const { unmount } = render(<Harness />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 5, clientY: 500 });
  fireEvent.pointerMove(sep(), { pointerId: 5, clientY: 400 });
  unmount();
  flush();
  expect(ratio()).toBe(0.26);
});

// @vitest-environment jsdom
// 最大表示の小さな帯（`layout/MaxBar.tsx`）の「解説」：スライドのあるページ（枠が出ていて、どこかに解説がある）だけ出る・解説のないスライドでも押せる（シートは、同じ高さで「解説がありません」を出す）・押すと `stage.notes` が切り替わる（`aria-expanded`）。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { MaxBar } from '../../../src/web/layout/MaxBar';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture } from '../../support/page-frame';
import { resetAll } from '../helpers';

const withNotes = deckFixture([{ blocks: ['a'], note: '一枚目の解説' }, { blocks: ['b'] }]);
const noNotes = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }]);
const button = (): HTMLButtonElement | null =>
  screen.queryByRole('button', { name: '解説' }) as HTMLButtonElement | null;

function publish(fx: typeof withNotes): void {
  act(() => {
    useSlides.getState().begin('k', { go: () => {}, move: () => {} });
    useSlides.getState().publish(fx.slides.rev, fx.slides.items);
  });
}

beforeEach(() => {
  resetAll();
  useSlides.getState().clear('k');
  useUi.getState().enterMax();
});
afterEach(cleanup);

test('スライドのあるページ（解説がある）だけ出す：枠がない・解説が 1 つもない・Markdown のページでは、出さない', () => {
  render(<MaxBar view={null} />);
  expect(button()).toBeNull(); // 枠がない（Markdown・規約のないページ）
  publish(noNotes);
  expect(button()).toBeNull(); // 解説が、どのスライドにもない
  publish(withNotes);
  expect(button()).not.toBeNull();
});

test('押すと `stage.notes` が切り替わる（`aria-expanded`）。解説のないスライドでも、押せる（シートは、「解説がありません」で、同じ高さ）。シートが開いたままスライドを移っても、開いたまま', () => {
  publish(withNotes);
  render(<MaxBar view={null} />);
  expect(button()?.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button() as HTMLButtonElement);
  expect(useUi.getState().notes).toBe(true);
  expect(button()?.getAttribute('aria-expanded')).toBe('true');
  expect(button()?.getAttribute('aria-controls')).toBe('slide-notes-body');
  fireEvent.click(button() as HTMLButtonElement);
  expect(useUi.getState().notes).toBe(false);
  // 2 枚目：解説なし：押せる。開いたシートは、そのまま（本文は「解説がありません」）
  act(() => useSlides.getState().setCur(1));
  expect(button()?.disabled).toBe(false);
  expect(button()?.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button() as HTMLButtonElement);
  expect(useUi.getState().notes).toBe(true);
  expect(button()?.getAttribute('aria-expanded')).toBe('true');
  expect(button()?.getAttribute('title')).toContain('このスライドには、解説がありません');
  act(() => useSlides.getState().setCur(0)); // 解説のあるスライドへ戻っても、開いたまま
  expect(button()?.getAttribute('aria-expanded')).toBe('true');
  act(() => useSlides.getState().setCur(1));
  expect(button()?.getAttribute('aria-expanded')).toBe('true'); // 解説のないスライドへ移っても、開いたまま
});

// @vitest-environment jsdom
// 最大表示の小さな帯（`layout/MaxBar.tsx`）の「解説」：スライドのあるページ（枠が出ていて、どこかに解説がある）だけ出る・このスライドに解説がなければ押せない・押すと `stage.notes` が切り替わる（`aria-expanded`）。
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

test('押すと `stage.notes` が切り替わる（`aria-expanded`）。このスライドに解説がなければ、押せない', () => {
  publish(withNotes);
  render(<MaxBar view={null} />);
  expect(button()?.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button() as HTMLButtonElement);
  expect(useUi.getState().notes).toBe(true);
  expect(button()?.getAttribute('aria-expanded')).toBe('true');
  expect(button()?.getAttribute('aria-controls')).toBe('slide-notes-body');
  fireEvent.click(button() as HTMLButtonElement);
  expect(useUi.getState().notes).toBe(false);
  // 2 枚目：解説なし
  act(() => useSlides.getState().setPos(1, 0));
  expect(button()?.disabled).toBe(true);
  expect(button()?.getAttribute('aria-expanded')).toBe('false');
});

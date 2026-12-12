// @vitest-environment jsdom
// 「表示」ポップオーバー（F66）の Esc：日本語の変換中（isComposing・keyCode 229）は、変換の取り消しなので、閉じない。スライド表示のあいだも、項目は本文の幅・書体・文字サイズだけ（スライドの動きの設定はない）。
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { ViewMenu } from '../../src/web/layout/ViewMenu';
import { useSlides } from '../../src/web/store/slides';
import { deckFixture } from '../support/page-frame';
import { resetAll } from './helpers';

beforeEach(() => resetAll());

test('Esc：変換中（isComposing・keyCode 229）は、閉じない。変換が終われば、閉じて、焦点はボタンへ戻る', () => {
  render(<ViewMenu />);
  const btn = document.getElementById('btn-view') as HTMLButtonElement;
  fireEvent.click(btn);
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  const radio = document.querySelector<HTMLInputElement>('.viewpop input:checked') as HTMLInputElement;
  fireEvent.keyDown(radio, { key: 'Escape', isComposing: true });
  fireEvent.keyDown(radio, { key: 'Escape', keyCode: 229 });
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(radio, { key: 'Escape' });
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(btn);
});

test('スライド表示のあいだに開いても、動きの設定（`[data-key="slide-fx"]`・`select`・「スライドの動き」「スライドの切り替え」）はない。項目は、幅・書体・文字サイズだけ', () => {
  const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }]);
  act(() => {
    useSlides.getState().begin('k', { go: () => {}, move: () => {} });
    useSlides.getState().publish(fx.slides.rev, fx.slides.items);
  });
  try {
    render(<ViewMenu />);
    fireEvent.click(document.getElementById('btn-view') as HTMLButtonElement);
    const pop = document.querySelector('.viewpop') as HTMLElement;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('[data-key="slide-fx"]')).toBeNull();
    expect(pop.querySelector('select')).toBeNull();
    expect(pop.textContent).not.toContain('スライドの動き');
    expect(pop.textContent).not.toContain('スライドの切り替え');
    expect([...pop.querySelectorAll('fieldset')].map((f) => f.getAttribute('data-key'))).toEqual([
      'width',
      'font',
      'size',
    ]);
  } finally {
    act(() => useSlides.getState().clear('k'));
  }
});

// @vitest-environment jsdom
// 「表示」ポップオーバー（F66）の Esc：日本語の変換中（isComposing・keyCode 229）は、変換の取り消しなので、閉じない。
import { fireEvent, render } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { ViewMenu } from '../../src/web/layout/ViewMenu';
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

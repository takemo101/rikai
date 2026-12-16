// @vitest-environment jsdom
// 対象を失った下書き（F44）の注記：パネルの上に、文を文字として出し、コピー・破棄を選ばせる
import { act, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LostDraft } from '../../../src/web/panel/LostDraft';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';

beforeEach(resetAll);
afterEach(() => vi.unstubAllGlobals());

const lose = (text: string): void => {
  act(() =>
    useUi.setState({ lostDraft: { text, imgs: ['c-0123456789abcdef.png'], reason: '新しい版でなくなりました' } }),
  );
};
const note = (): HTMLElement => document.querySelector('[data-lost-draft]') as HTMLElement;

test('下書きがなければ、何も出さない', () => {
  render(<LostDraft />);
  expect(note()).toBeNull();
});

test('注記つきで出る：文は、そのまま（文字として）・画像は枚数だけ。コピーは文を書き、破棄で消える', () => {
  render(<LostDraft />);
  lose('書きかけの<b>コメント</b>');
  expect(note()).toHaveTextContent('対象を失った下書き');
  expect(note()).toHaveTextContent('書きかけの<b>コメント</b>'); // HTML として解釈しない
  expect(note().querySelector('b')).toBeNull();
  expect(note()).toHaveTextContent('画像：1 枚');
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  fireEvent.click(within(note()).getByRole('button', { name: 'コピー' }));
  expect(writeText).toHaveBeenCalledWith('書きかけの<b>コメント</b>');
  fireEvent.click(within(note()).getByRole('button', { name: '破棄' }));
  expect(note()).toBeNull();
  expect(useUi.getState().lostDraft).toBeNull();
});

test('クリップボードがないときは、コピーできないと知らせる（文は残る）', () => {
  render(<LostDraft />);
  lose('文');
  vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
  fireEvent.click(within(note()).getByRole('button', { name: 'コピー' }));
  expect(useUi.getState().toast?.err).toBe(true);
  expect(note()).not.toBeNull();
});

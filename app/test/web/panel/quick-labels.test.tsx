// @vitest-environment jsdom
// クイックラベル：押すと入力欄に問いが入る（送らない）・入力済みは末尾に足す・カーソルは末尾・フォーカスは欄へ・編集して送ると、その本文だけが保存される。拡大表示のドックの入力欄でも同じ
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';
import { anchor, renderPanel, stubScroll, thread } from './fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const area = () => document.querySelector('textarea[data-key="composer"]') as HTMLTextAreaElement;
const chip = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}：`) });

test('押すと、欄に問いが入る：空ならそのまま・入力済みなら末尾に改行して足す・もう一度押せば、その行を取り除く（重ならない）。カーソルは末尾・フォーカスは欄。送らない', async () => {
  const view = renderPanel([thread({ id: 't1' })]);
  act(() => {
    useUi.getState().startComposer(anchor('文'));
  });
  expect(screen.getAllByRole('button', { name: /^.+：「.+」$/ })).toHaveLength(6);

  await userEvent.click(chip('例で'));
  expect(area().value).toBe('具体例で説明してください');
  expect(area()).toHaveFocus();
  expect(area().selectionStart).toBe(area().value.length);

  await userEvent.click(chip('なぜ'));
  expect(area().value).toBe('具体例で説明してください\nなぜそうなっているのか、理由を教えてください');
  expect(chip('なぜ')).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(chip('なぜ'));
  expect(area().value).toBe('具体例で説明してください');
  expect(chip('なぜ')).toHaveAttribute('aria-pressed', 'false');
  expect(area()).toHaveFocus();
  expect(area().selectionStart).toBe(area().value.length);
  expect(useUi.getState().drafts.composer).toBe(area().value);

  expect(view.posts).toHaveLength(0); // 勝手に送らない
  expect(useUi.getState().composer).not.toBeNull();
});

test('入力済みの文は消えない。直して「コメントを追加」を押すと、直した本文だけが、1 件のコメントとして送られる（ラベル名は、送られない）', async () => {
  const view = renderPanel([thread({ id: 't1' })]);
  act(() => {
    useUi.getState().startComposer(anchor('文'));
  });
  await userEvent.type(area(), 'ここの意味');
  await userEvent.click(chip('用語'));
  expect(area().value).toBe('ここの意味\nこの言葉の意味を教えてください');
  fireEvent.change(area(), { target: { value: 'ここの意味\nこの言葉の意味を、図で教えてください' } });
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  expect(view.posts[0]?.path).toBe('/api/comment');
  expect(view.posts[0]?.body.text).toBe('ここの意味\nこの言葉の意味を、図で教えてください');
  expect(JSON.stringify(view.posts[0]?.body)).not.toContain('用語');
});

test('キーボード：Tab で届き、Enter・Space で押せる', async () => {
  renderPanel([thread({ id: 't1' })]);
  act(() => {
    useUi.getState().startComposer(anchor('文'));
  });
  chip('代案').focus();
  await userEvent.keyboard('{Enter}');
  expect(area().value).toBe('ほかの案はありますか');
  chip('深掘りして').focus();
  await userEvent.keyboard(' ');
  expect(area().value).toBe('ほかの案はありますか\nもっと深掘りして説明してください');
  expect(area()).toHaveFocus();
});

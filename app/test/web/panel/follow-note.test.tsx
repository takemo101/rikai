// @vitest-environment jsdom
// カードの位置の知らせ（F70）：moved（いまの文）・review（候補・「ここに付ける」・理由の文字）・orphan（別の文に付け直す）・付け直しの記録（元に戻す）。
// 付け直せるのは、最新版で、トピックが開いているとき。付け直しの POST は、本文から作ったアンカー・見ている版を送る。
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { FollowView } from '../../../src/web/store/doc';
import { useDoc } from '../../../src/web/store/doc';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';
import { anchor, blocks, docModel, renderPanel, stubScroll, thread, user } from './fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const q = (sel: string, root: ParentNode = document) => root.querySelector<HTMLElement>(sel);
const card = (id: string) => q(`.thread[data-tid="${id}"]`) as HTMLElement;

const review: FollowView = {
  state: 'review',
  reason: 'number',
  score: 0.92,
  now: null,
  candidates: [{ start: 0, end: 5, score: 0.92, text: '再試行は最大 5 回までです。' }],
};

function setup(
  follow: Record<string, FollowView>,
  opts: { readOnly?: boolean; version?: number; versions?: number } = {},
) {
  const [b] = blocks(1);
  const model = docModel('demo/root/1', { moved: b ?? null, rev: null, gone: null }, { nums: { moved: 1 } });
  model.follow = new Map(Object.entries(follow));
  useDoc.setState({ model });
  return renderPanel(
    ['moved', 'rev', 'gone'].map((id) => thread({ id, anchor: anchor(`${id} の文`), messages: [user('質問')] })),
    { versions: opts.versions ?? 1, version: opts.version },
  );
}

test('札：moved は「文が少し変わりました」＋いまの文。review は「要確認」＋理由＋候補（近さ）。orphan は「修正で文が変わりました」。どれも文字とアイコン', () => {
  setup({
    moved: { state: 'moved', reason: 'similar', score: 0.97, now: 'いまの文です', candidates: [] },
    rev: review,
  });
  expect(q('.chip.moved', card('moved'))?.textContent).toBe('文が少し変わりました');
  expect(q('.follow-note.moved .fn-text', card('moved'))?.textContent).toBe('いまの文です');
  expect(q('.chip.warn', card('rev'))?.textContent).toBe('要確認');
  expect(q('.follow-note.review', card('rev'))?.textContent).toContain('数字が違います');
  expect(q('.fn-cands li', card('rev'))?.textContent).toContain('再試行は最大 5 回までです。');
  expect(q('.fn-cands li', card('rev'))?.textContent).toContain('近さ 92%');
  expect(q('.chip.warn', card('gone'))?.textContent).toBe('修正で文が変わりました');
  expect(q('.follow-note.orphan', card('gone'))?.textContent).toContain('元の文は、この版では見つかりません');
  for (const id of ['rev', 'gone'])
    expect(within(card(id)).getByRole('button', { name: '別の文に付け直す' })).toBeTruthy();
  expect(q('.chip.warn', card('moved'))).toBeNull();
});

test('過去の版を見ている間は、付け直しの入口がない（札と候補は、読むだけで出る）', () => {
  setup({ rev: review }, { versions: 2, version: 1 });
  // 過去の版では、本文の探し直しは、その版で行う（ここでは、DocModel を、そのまま見せる）
  expect(q('.chip.warn', card('rev'))?.textContent).toBe('要確認');
  expect(screen.queryByRole('button', { name: 'ここに付ける' })).toBeNull();
  expect(screen.queryByRole('button', { name: '別の文に付け直す' })).toBeNull();
  expect(screen.queryByRole('button', { name: '本文で見る' })).not.toBeNull();
});

test('「別の文に付け直す」：選ぶ状態に入る（案内と「やめる」）。入力欄を開いている間は入らない（トースト）。やめると抜ける', async () => {
  setup({ rev: review });
  await userEvent.click(within(card('gone')).getByRole('button', { name: '別の文に付け直す' }));
  expect(useUi.getState().reanchor).toBe('gone'); // 孤児のカード（最初の入口）
  expect(q('.fn-pick', card('gone'))?.textContent).toContain('付け直す先の文を、本文で選んでください');
  await userEvent.click(screen.getByRole('button', { name: 'やめる' }));
  expect(useUi.getState().reanchor).toBeNull();
  act(() => {
    useUi.getState().startComposer(anchor('別の文'));
  });
  expect(useUi.getState().startReanchor('gone')).toBe(false);
  expect(useUi.getState().reanchor).toBeNull();
  expect(useUi.getState().toast?.msg).toContain('入力中のコメントを');
  // 入力欄を開くと、選ぶ状態は抜ける
  act(() => {
    useUi.getState().cancelReanchor();
    useUi.setState({ composer: null });
    useUi.getState().startReanchor('gone');
    useUi.getState().startComposer(anchor('別の文'));
  });
  expect(useUi.getState().reanchor).toBeNull();
});

test('付け直しの記録：「元に戻す」は、unreanchor を POST する', async () => {
  const [b] = blocks(1);
  useDoc.setState({ model: docModel('demo/root/1', { t1: b ?? null }, { nums: { t1: 1 } }) });
  const view = renderPanel([
    {
      ...thread({ id: 't1', anchor: anchor('新しい文'), messages: [user('質問')] }),
      reanchor: { from: anchor('前の文'), fromVersion: 1, at: '2026-01-01T00:00:00Z' },
    },
  ]);
  expect(q('.follow-note.done', card('t1'))?.textContent).toContain('v1 の「前の文」から、付け直しました');
  await userEvent.click(screen.getByRole('button', { name: '付け直しを元に戻す' }));
  await waitFor(() => expect(view.posts.map((p) => p.path)).toEqual(['/api/unreanchor']));
  expect(view.posts[0]?.body).toEqual({ topic: 'demo', thread: 't1' });
});

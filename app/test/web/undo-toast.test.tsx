// @vitest-environment jsdom
// 削除の「元に戻す」（F60）：トースト（5 秒・ボタン・キーボード・失敗の知らせ）と、削除ボタン → トーストの経路。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UNDO_WINDOW_MS } from '../../src/shared/undo';
import { queryClient } from '../../src/web/api/queryClient';
import { Toast } from '../../src/web/layout/Toast';
import { useUi } from '../../src/web/store/ui';
import { mockFetch, resetAll, topicState } from './helpers';
import { renderPanel, stubScroll, thread, user } from './panel/fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const showUndo = (focus = false) =>
  act(() => useUi.getState().showUndoToast('コメントを削除しました', { topic: 'demo', undo: 'u-1', round: 0, focus }));
const renderToast = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Toast />
    </QueryClientProvider>,
  );

test('「元に戻す」：POST /api/restore（topic・undo）→ ボタンが消え、「元に戻しました」。押せる（pointer-events の対象）', async () => {
  const { calls } = mockFetch((req) =>
    req.path === '/api/restore' ? { body: { ok: true, thread: 't1' } } : { body: topicState() },
  );
  renderToast();
  showUndo();
  expect(document.getElementById('toast')).toHaveClass('undo');
  expect(document.getElementById('toast-region')).toHaveAttribute('aria-live', 'polite');
  await userEvent.click(screen.getByRole('button', { name: '元に戻す' }));
  await waitFor(() => expect(useUi.getState().toast?.msg).toBe('元に戻しました'));
  expect(calls.find((c) => c.path === '/api/restore')?.body).toEqual({ topic: 'demo', undo: 'u-1' });
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull();
});

test('戻せなかった（時間切れ・送信後など）：理由をエラーのトーストで言う。ボタンは残らない', async () => {
  mockFetch((req) =>
    req.path === '/api/restore'
      ? { status: 410, body: { ok: false, error: '元に戻せる時間（5 秒）が過ぎました' } }
      : { body: topicState() },
  );
  renderToast();
  showUndo();
  await userEvent.click(screen.getByRole('button', { name: '元に戻す' }));
  await waitFor(() =>
    expect(useUi.getState().toast).toMatchObject({ msg: '元に戻せる時間（5 秒）が過ぎました', err: true }),
  );
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull();
});

test('5 秒で消える（それまでは、消えない）', () => {
  vi.useFakeTimers();
  renderToast();
  showUndo();
  act(() => vi.advanceTimersByTime(UNDO_WINDOW_MS - 1));
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(useUi.getState().toast).toBeNull();
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull();
});

test('フォーカス：削除ボタンにフォーカスがあった（focus）ときだけ、ボタンに移る。マウスで消したあと、入力中の欄から、フォーカスを奪わない', () => {
  renderToast();
  showUndo(true);
  expect(screen.getByRole('button', { name: '元に戻す' })).toHaveFocus();

  act(() => useUi.getState().clearToast(useUi.getState().toast?.id ?? 0));
  const input = document.body.appendChild(document.createElement('input'));
  input.focus();
  showUndo(false);
  expect(input).toHaveFocus();
});

test('削除ボタン：POST → 取り直し → 「元に戻す」つきのトースト（サーバーが返した undo と round を持つ）。返信は「返信を削除しました」', async () => {
  renderPanel(
    [
      thread({
        id: 't1',
        messages: [user('送信済み', { id: 's1' }), user('下書きの返信', { id: 'd1', kind: 'followup', sent: false })],
      }),
    ],
    {
      onPost: (path, body, server) => {
        if (path !== '/api/delete') return undefined;
        server.threads = server.threads.map((t) => ({ ...t, messages: t.messages.filter((m) => m.id !== body.msg) }));
        return { undo: 'abc', round: 3 };
      },
    },
  );
  await userEvent.click(screen.getByRole('button', { name: '削除' }));
  await waitFor(() => expect(useUi.getState().toast?.undo).toMatchObject({ topic: 'demo', undo: 'abc', round: 3 }));
  expect(useUi.getState().toast?.msg).toBe('返信を削除しました');
});

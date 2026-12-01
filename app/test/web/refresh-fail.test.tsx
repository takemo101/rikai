// @vitest-environment jsdom
// 操作のあとの取り直し（refreshTopic）が失敗したとき：通知（SSE）がつながっていても、画面が古いまま止まらない。
// 通知で起きた取り直しが、refreshTopic の cancelQueries で取り消されると、失敗が Query に記録されず、取得の間隔が「止める」のままになる。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { refreshTopic, useTopic } from '../../src/web/api/queries';
import { POLL_MS, queryClient } from '../../src/web/api/queryClient';
import { useUi } from '../../src/web/store/ui';
import { mockFetch, resetAll, thread, topicState } from './helpers';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(resetAll);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * 通知（SSE）がつながっている。サーバーは rev 1 → 2（コメントが 1 件増えた）。
 * 通知で起きた取り直し（since 付き）は応答を保留し、操作のあとの取り直し（since なし）は、`failRefresh` の間、失敗させる。
 */
function setup() {
  const held: Array<() => void> = [];
  const ctl = { failRefresh: true, failAll: false, holdNext: false, serverRev: 1 };
  const state = () => topicState({ rev: ctl.serverRev, threads: ctl.serverRev === 2 ? [thread({ id: 'new' })] : [] });
  const { calls } = mockFetch(async (req) => {
    if (req.path !== '/api/topic/demo') return undefined;
    const since = req.query.get('since');
    if (since === '1' && ctl.holdNext) {
      ctl.holdNext = false;
      await new Promise<void>((r) => held.push(r)); // 通知で起きた取り直し：refreshTopic が取り消す
    }
    if ((since === null || ctl.failAll) && ctl.failRefresh) throw new TypeError('Failed to fetch');
    return { body: since === String(ctl.serverRev) ? { unchanged: true, rev: ctl.serverRev } : state() };
  });
  return { calls, ctl, held };
}

test('取り直しが失敗し、通知で起きた取り直しが取り消されても：画面は古いまま止まらない（取得が再開し、新しいコメントが出る）', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { calls, ctl } = setup();
  queryClient.setQueryData(['topic', 'demo'], topicState({ rev: 1 }));
  act(() => useUi.getState().setLive(true));
  const { result } = renderHook(() => useTopic('demo'), { wrapper });
  await waitFor(() => expect(result.current.data?.rev).toBe(1));
  // サーバーは rev 2 になり、通知（changed）で起きた取り直しが、進行中（応答は保留）
  ctl.serverRev = 2;
  ctl.holdNext = true;
  void queryClient.invalidateQueries({ queryKey: ['topic', 'demo'] });
  await waitFor(() => expect(calls.some((c) => c.query.get('since') === '1')).toBe(true));
  // 追加（POST）は成功し、直後の取り直しは失敗する（進行中の取り直しを取り消してから、失敗）
  await act(async () => {
    await refreshTopic(queryClient, 'demo').catch(() => undefined);
  });
  ctl.failRefresh = false; // サーバーとの通信は、戻った
  // 通知は来ない。取得が再開すれば、1.5 秒ごとの取得（または、失敗後の取り直し）で、追いつく
  await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
  await waitFor(() => expect(result.current.data?.rev).toBe(2));
  expect(result.current.data?.threads.map((t) => t.id)).toEqual(['new']);
});

test('通信が、しばらく戻らないときも：取得が 1.5 秒ごとに戻り、戻ったとき、新しいコメントが出る', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { calls, ctl } = setup();
  ctl.failAll = true;
  queryClient.setQueryData(['topic', 'demo'], topicState({ rev: 1 }));
  act(() => useUi.getState().setLive(true));
  ctl.failRefresh = false; // 最初の取得は通す
  const { result } = renderHook(() => useTopic('demo'), { wrapper });
  await waitFor(() => expect(result.current.data?.rev).toBe(1));
  ctl.serverRev = 2;
  ctl.holdNext = true;
  void queryClient.invalidateQueries({ queryKey: ['topic', 'demo'] });
  await waitFor(() => expect(calls.some((c) => c.query.get('since') === '1')).toBe(true));
  ctl.failRefresh = true; // ここから、通信が落ちる
  await act(async () => {
    await refreshTopic(queryClient, 'demo').catch(() => undefined);
  });
  const before = calls.length;
  await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
  expect(calls.length).toBeGreaterThan(before + 1); // 失敗が記録され、取得が続く
  ctl.failRefresh = false;
  await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2));
  await waitFor(() => expect(result.current.data?.rev).toBe(2));
});

test('取り直しが成功したときは、従来どおり、追加の取り直しを 1 回だけ行う（失敗後の取り直しを足さない）', async () => {
  const calls: string[] = [];
  mockFetch((req) => {
    calls.push(`${req.method} ${req.path}${req.query.has('since') ? '?since' : ''}`);
    return { body: topicState({ rev: 2 }) };
  });
  queryClient.setQueryData(['topic', 'demo'], topicState({ rev: 1 }));
  const d = await refreshTopic(queryClient, 'demo');
  expect(d.rev).toBe(2);
  expect(calls).toEqual(['GET /api/topic/demo']);
});

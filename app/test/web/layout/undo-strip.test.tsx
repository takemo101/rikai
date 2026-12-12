// @vitest-environment jsdom
// 削除の「元に戻す」（F60）：削除した場所の帯（ボタン・キーボード・失敗の知らせ・時間切れ・置く場所）と、読み上げだけのトースト。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UNDO_WINDOW_MS } from '../../../src/shared/undo';
import { useTopic } from '../../../src/web/api/queries';
import { queryClient } from '../../../src/web/api/queryClient';
import { Toast } from '../../../src/web/layout/Toast';
import { buildView } from '../../../src/web/lib/view';
import { UndoStrip } from '../../../src/web/panel/UndoStrip';
import { useUndoStripGuard } from '../../../src/web/panel/useUndoStripGuard';
import { useUi } from '../../../src/web/store/ui';
import { meta, mockFetch, resetAll, topicState } from '../helpers';
import { renderPanel, stubScroll, thread, user } from '../panel/fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const STRIP = {
  topic: 'demo',
  page: 'root',
  undo: 'u-1',
  round: 0,
  thread: 't1',
  msg: 'm1',
  where: 'panel',
  before: null,
  beforeMsg: null,
  height: 120,
  focus: false,
} as const;
const showUndo = (over: Partial<Parameters<ReturnType<typeof useUi.getState>['showUndo']>[1]> = {}) =>
  act(() => useUi.getState().showUndo('コメントを削除しました', { ...STRIP, ...over }));

function Guard() {
  const topic = useTopic('demo');
  useUndoStripGuard(buildView({ slug: 'demo', page: 'root', version: null }, topic.data));
  return null;
}
const renderGuard = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Toast />
      <Guard />
    </QueryClientProvider>,
  );

test('トーストは、読み上げの窓口だけ（見えない：quiet）。ボタンも残り時間の線も持たない。2.8 秒で消える', () => {
  vi.useFakeTimers();
  render(<Toast />);
  showUndo();
  const t = document.getElementById('toast');
  expect(t).toHaveClass('quiet');
  expect(t).not.toHaveClass('err');
  expect(t).toHaveTextContent(/^コメントを削除しました$/);
  expect(document.getElementById('toast-region')).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryByRole('button')).toBeNull();
  expect(useUi.getState().undoStrip).toMatchObject({ undo: 'u-1', replaced: false }); // 帯は、トーストと別の寿命
  act(() => vi.advanceTimersByTime(2800));
  expect(useUi.getState().toast).toBeNull();
  expect(useUi.getState().undoStrip).not.toBeNull();
});

test('続けて削除すると、帯は最後の 1 件だけ（前の帯は置き換わり、replaced になる）', () => {
  showUndo();
  const first = useUi.getState().undoStrip?.id;
  showUndo({ undo: 'u-2' });
  expect(useUi.getState().undoStrip).toMatchObject({ undo: 'u-2', replaced: true });
  expect(useUi.getState().undoStrip?.id).not.toBe(first);
});

test('時間切れ：UNDO_WINDOW_MS（削除の応答から）の、ちょうどで消える。それまでは、消えない', () => {
  vi.useFakeTimers();
  mockFetch(() => ({ body: topicState() }));
  queryClient.setQueryData(['topic', 'demo'], topicState());
  renderGuard();
  showUndo();
  act(() => vi.advanceTimersByTime(UNDO_WINDOW_MS - 1));
  expect(useUi.getState().undoStrip).not.toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(useUi.getState().undoStrip).toBeNull();
});

test('AI に送った（round が進んだ）・トピックが終了した・別のページへ移った：帯が消える', async () => {
  const key = ['topic', 'demo'];
  mockFetch(() => ({ body: queryClient.getQueryData(key) ?? topicState() })); // 取り直しは、いまの値を返す
  queryClient.setQueryData(key, topicState());
  renderGuard();
  await waitFor(() => expect(queryClient.isFetching()).toBe(0)); // 最初の取得が済んでから（あとから届いて、値を上書きしない）
  showUndo();
  expect(useUi.getState().undoStrip).not.toBeNull(); // round 0 のまま：残る

  act(() => queryClient.setQueryData(key, { ...topicState({ rev: 2 }), meta: meta({ rev: 2, round: 1 }) }));
  await waitFor(() => expect(useUi.getState().undoStrip).toBeNull());

  act(() => queryClient.setQueryData(key, topicState({ rev: 4 })));
  showUndo();
  act(() => queryClient.setQueryData(key, { ...topicState({ rev: 3 }), meta: meta({ rev: 3, closed: true }) }));
  await waitFor(() => expect(useUi.getState().undoStrip).toBeNull());

  act(() => queryClient.setQueryData(key, topicState({ rev: 4 })));
  showUndo({ page: 'sub' }); // 見ているのは root：別のページの帯は、残さない
  await waitFor(() => expect(useUi.getState().undoStrip).toBeNull());
});

const T = (id: string, msgs: ReturnType<typeof user>[]) => thread({ id, messages: msgs });
const del = async (card: HTMLElement) => userEvent.click(within(card).getByRole('button', { name: '削除' }));
const onDelete = (path: string, body: Record<string, unknown>, server: { threads: ReturnType<typeof thread>[] }) => {
  if (path !== '/api/delete') return undefined;
  server.threads = server.threads
    .map((t) => ({ ...t, messages: t.messages.filter((m) => m.id !== body.msg) }))
    .filter((t) => t.messages.length);
  return { undo: 'abc', round: 0 };
};
const cardOf = (tid: string) =>
  document.querySelector<HTMLElement>(`#threads .thread[data-tid="${tid}"]`) as HTMLElement;

test('スレッドごと消した：消したカードの場所（残るカードの間）に帯が出る。押すと、POST /api/restore（topic・undo）→ 帯が消え「元に戻しました」', async () => {
  const { posts, server } = renderPanel(
    [
      T('t1', [user('一つ目', { id: 'a', sent: false })]),
      T('t2', [user('二つ目', { id: 'b', sent: false })]),
      T('t3', [user('三つ目', { id: 'c', sent: false })]),
    ],
    { onPost: onDelete },
  );
  await del(cardOf('t2'));
  const strip = await waitFor(() => {
    const el = document.querySelector<HTMLElement>('#threads [data-undo-strip]');
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  expect(strip.previousElementSibling).toBe(cardOf('t1')); // 同じ並び：1 つ目と 3 つ目の間
  expect(strip.nextElementSibling).toBe(cardOf('t3'));
  expect(strip.querySelector('.us-timer')).not.toBeNull();
  expect(useUi.getState().toast).toMatchObject({ quiet: true });

  server.threads = [
    T('t1', [user('一つ目', { id: 'a', sent: false })]),
    T('t2', [user('二つ目', { id: 'b', sent: false })]),
    T('t3', [user('三つ目', { id: 'c', sent: false })]),
  ];
  await userEvent.click(within(strip).getByRole('button', { name: '元に戻す' }));
  await waitFor(() => expect(useUi.getState().toast?.msg).toBe('元に戻しました'));
  expect(posts.find((p) => p.path === '/api/restore')?.body).toEqual({ topic: 'demo', undo: 'abc' });
  expect(document.querySelector('#threads [data-undo-strip]')).toBeNull();
  expect(useUi.getState().undoStrip).toBeNull();
});

test('発言だけ消した（返信）：カードは残り、その発言があった場所（次の発言の前）に、カードの中の帯が出る。返信は「返信を削除しました」', async () => {
  renderPanel(
    [
      T('t1', [
        user('送信済み', { id: 's1' }),
        user('下書き返信その 1', { id: 'd1', kind: 'followup', sent: false }),
        user('下書き返信その 2', { id: 'd2', kind: 'followup', sent: false }),
      ]),
    ],
    { onPost: onDelete },
  );
  const card = cardOf('t1');
  await userEvent.click(within(card).getAllByRole('button', { name: '削除' })[0] as HTMLElement);
  const strip = await waitFor(() => {
    const el = card.querySelector<HTMLElement>('[data-undo-strip]');
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  expect(strip).toHaveClass('in-card');
  expect(strip.previousElementSibling).toHaveTextContent('送信済み');
  expect(strip.nextElementSibling).toHaveTextContent('下書き返信その 2');
  expect(useUi.getState().toast?.msg).toContain('返信を削除しました');
  expect(document.querySelectorAll('#threads [data-undo-strip]')).toHaveLength(1);
});

test('SSE などで、カードの一覧が引き直されても、帯は残る（同じ場所・同じ DOM）', async () => {
  const { server } = renderPanel(
    [T('t1', [user('一つ目', { id: 'a', sent: false })]), T('t2', [user('二つ目', { id: 'b', sent: false })])],
    { onPost: onDelete },
  );
  await del(cardOf('t1'));
  const strip = await waitFor(() => document.querySelector<HTMLElement>('#threads [data-undo-strip]') as HTMLElement);
  expect(strip).not.toBeNull();
  await act(async () => {
    server.threads = [...server.threads];
    await queryClient.invalidateQueries({ queryKey: ['topic', 'demo'] });
  });
  expect(document.querySelector('#threads [data-undo-strip]')).toBe(strip);
});

test('戻せなかった（時間切れ・送信後など）：理由をエラーのトーストで言い、帯は残さない', async () => {
  renderPanel([T('t1', [user('一つ目', { id: 'a', sent: false })])]);
  mockFetch((req) =>
    req.path === '/api/restore'
      ? { status: 410, body: { ok: false, error: `元に戻せる時間（${UNDO_WINDOW_MS / 1000} 秒）が過ぎました` } }
      : { body: topicState() },
  );
  act(() => useUi.getState().showUndo('x', { ...STRIP, thread: 'gone' }));
  const strip = await waitFor(() => document.querySelector<HTMLElement>('#threads [data-undo-strip]') as HTMLElement);
  await userEvent.click(within(strip).getByRole('button', { name: '元に戻す' }));
  await waitFor(() => expect(useUi.getState().toast).toMatchObject({ err: true }));
  expect(useUi.getState().toast?.msg).toContain(`${UNDO_WINDOW_MS / 1000} 秒`);
  expect(useUi.getState().undoStrip).toBeNull();
});

test('フォーカス：削除ボタンにフォーカスがあった（focus）ときだけ、帯のボタンに移る。マウスで消したあと、ほかの欄から、フォーカスを奪わない', async () => {
  renderPanel([T('t1', [user('一つ目', { id: 'a', sent: false })])]);
  act(() => useUi.getState().showUndo('x', { ...STRIP, thread: 'gone', focus: true }));
  const btn = await screen.findByRole('button', { name: '元に戻す' });
  expect(btn).toHaveFocus();

  act(() => useUi.getState().clearUndo(useUi.getState().undoStrip?.id ?? 0));
  const input = document.body.appendChild(document.createElement('input'));
  input.focus();
  act(() => useUi.getState().showUndo('x', { ...STRIP, thread: 'gone', focus: false }));
  await screen.findByRole('button', { name: '元に戻す' });
  expect(input).toHaveFocus();
});

test('帯の高さ：消したものの高さが、下限（min-height）。上下のカードが動かない', async () => {
  renderPanel([T('t1', [user('一つ目', { id: 'a', sent: false })])]);
  act(() => useUi.getState().showUndo('x', { ...STRIP, thread: 'gone', height: 187.5 }));
  const strip = await waitFor(() => document.querySelector<HTMLElement>('#threads [data-undo-strip]') as HTMLElement);
  expect(strip.style.minHeight).toBe('187.5px');
});

test('残り時間の線：アニメーションの長さは UNDO_WINDOW_MS（8 秒）。別の場所に描き直されても、削除してからの時間の続きから始まる', () => {
  expect(UNDO_WINDOW_MS).toBe(8000); // 利用者の決定（2026-11-29）：5 秒 → 8 秒
  const strip = { ...STRIP, id: 1, at: Date.now() - 3000, replaced: false };
  render(
    <QueryClientProvider client={queryClient}>
      <UndoStrip strip={strip} />
    </QueryClientProvider>,
  );
  const timer = document.querySelector<HTMLElement>('.us-timer');
  expect(timer?.style.animationDuration).toBe(`${UNDO_WINDOW_MS}ms`);
  expect(Number.parseInt(timer?.style.animationDelay ?? '0', 10)).toBeLessThanOrEqual(-3000);
  expect(Number.parseInt(timer?.style.animationDelay ?? '0', 10)).toBeGreaterThan(-3500);
});

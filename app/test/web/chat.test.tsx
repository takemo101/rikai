// @vitest-environment jsdom
// チャット「AI に聞く」（F93）：タブの出し分け・state ごとの表示・非信頼の文字・送る本体・下書き・タブの戻り。
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { AgentView } from '../../src/shared/agent';
import type { ChatAiMessage, ChatMessage, ChatView } from '../../src/shared/chat';
import { App } from '../../src/web/App';
import { queryClient } from '../../src/web/api/queryClient';
import { useUi } from '../../src/web/store/ui';
import {
  byId,
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  thread,
  topicState,
} from './helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  location.hash = '#/demo';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const agentView = (over: Partial<AgentView> = {}): AgentView => ({
  agents: [
    { id: 'claude', label: 'Claude Code', provider: 'Anthropic', silent: null, ready: true, why: null, install: null },
  ],
  selected: 'claude',
  settings: { model: { current: null, choices: [] }, effort: { current: null, choices: [] } },
  status: 'idle',
  since: null,
  until: null,
  job: null,
  created: null,
  handoff: 'none',
  log: [],
  request: null,
  error: null,
  ...over,
});

const ai = (over: Partial<ChatAiMessage>): ChatAiMessage => ({
  role: 'ai',
  id: 'a1',
  at: '2026-01-01T00:00:00Z',
  state: 'done',
  text: '',
  error: null,
  updated: [],
  reset: false,
  ...over,
});

function server(state: { agent: AgentView | null; chat?: ChatMessage[]; sendError?: string }) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (req.path === '/api/topic/demo') return { body: topicState({ meta: meta(), threads: [thread()] }) };
    if (req.path.startsWith('/api/page/')) return { body: { markdown: '本文の文です' } };
    if (req.path === '/api/agent') return state.agent ? { body: { ok: true, agent: state.agent } } : undefined;
    if (req.path === '/api/chat/send' && state.sendError)
      return { status: 409, body: { ok: false, error: state.sendError } };
    if (req.path.startsWith('/api/chat')) {
      const chat: ChatView = { messages: state.chat ?? [], restorable: false };
      return { body: { ok: true, chat } };
    }
    return undefined;
  });
}

const openChat = async (): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByRole('tab', { name: 'AI に聞く' }));
  return byId('threads');
};

test('画面の AI の機能がなければ、タブを出さない', async () => {
  server({ agent: null });
  renderWithClient(<App />);
  await waitFor(() => expect(byId('threads').querySelector('.thread')).not.toBeNull());
  expect(screen.queryByRole('tab', { name: 'AI に聞く' })).toBeNull();
});

test('state ごとの表示：待ち・作業中の途中の答え・止めた・中断・失敗', async () => {
  server({
    agent: agentView({
      status: 'working',
      job: { kind: 'chat', slug: 'demo', message: 'w', queued: 1 },
      log: [{ kind: 'text', id: '1', text: '途中の答え' }],
    }),
    chat: [
      ai({ id: 's', state: 'stopped' }),
      ai({ id: 'i', state: 'interrupted' }),
      ai({ id: 'f', state: 'failed', error: { text: 'ログインしていません', command: 'claude login' }, reset: true }),
      ai({ id: 'w', state: 'work' }),
      ai({ id: 'q', state: 'wait' }),
    ],
  });
  renderWithClient(<App />);
  const panel = await openChat();
  expect(await within(panel).findByText('止めました。')).toBeInTheDocument();
  for (const text of [
    '途中で終わりました。もう一度送ってください。',
    'ログインしていません',
    'claude login',
    'ここから新しい会話（AI は、前のやり取りを覚えていません）',
    '返答を書いています',
    '順番待ちです（いまの仕事が終わってから始めます）',
  ])
    expect(panel).toHaveTextContent(text);
  expect(await within(panel).findByText('途中の答え')).toBeInTheDocument();
  expect(within(panel).getByRole('button', { name: '止める' })).toBeInTheDocument();
});

test('AI の答えは無害化し、利用者の文と引用は文字のまま', async () => {
  server({
    agent: agentView(),
    chat: [
      { role: 'user', id: 'u', at: '', text: '<img src=x onerror=alert(1)>', quote: '<b>引用</b>' },
      ai({ text: '**太字** <img src=x onerror=alert(1)><script>alert(1)</script>' }),
    ],
  });
  renderWithClient(<App />);
  const panel = await openChat();
  expect(await within(panel).findByText('太字')).toHaveProperty('tagName', 'STRONG');
  expect(panel.querySelector('script, [onerror]')).toBeNull();
  const me = panel.querySelector('.chat-me') as HTMLElement;
  expect(me.querySelector('img, b')).toBeNull();
  expect(me).toHaveTextContent('<b>引用</b><img src=x onerror=alert(1)>');
});

test('引用して送る：本体。送れたら下書きと引用を消す', async () => {
  const { calls } = server({ agent: agentView() });
  renderWithClient(<App />);
  await openChat();
  await screen.findByRole('textbox', { name: 'この資料について聞く' });
  act(() => useUi.getState().askAbout('demo', '本文の文'));
  const box = await screen.findByRole('textbox', { name: 'この資料について聞く' });
  await waitFor(() => expect(box).toHaveFocus());
  fireEvent.change(box, { target: { value: 'これは何？' } });
  fireEvent.keyDown(box, { key: 'Enter', metaKey: true, isComposing: true });
  expect(calls.some((c) => c.path === '/api/chat/send')).toBe(false);
  fireEvent.keyDown(box, { key: 'Enter', metaKey: true });
  await waitFor(() => expect(box).toHaveValue(''));
  expect(calls.find((c) => c.path === '/api/chat/send')?.body).toEqual({
    topic: 'demo',
    page: 'root',
    text: 'これは何？',
    quote: '本文の文',
  });
  expect(byId('threads').querySelector('.chat-attached')).toBeNull();
});

test('全体へは topic を付けずに送る。送れなければ、下書きを残す', async () => {
  const { calls } = server({ agent: agentView(), sendError: '送れません' });
  renderWithClient(<App />);
  await openChat();
  fireEvent.click(screen.getByRole('button', { name: '全体' }));
  const box = screen.getByRole('textbox', { name: 'プロジェクト全体について聞く' });
  fireEvent.change(box, { target: { value: '次は？' } });
  fireEvent.click(screen.getByRole('button', { name: '送る' }));
  await waitFor(() => expect(useUi.getState().toast?.msg).toBe('送れません'));
  expect(box).toHaveValue('次は？');
  expect(calls.find((c) => c.path === '/api/chat/send')?.body).toEqual({ text: '次は？' });
});

test('版を進めた答えは「資料を vN に更新」。進めなかった答えにだけ「資料に反映して」', async () => {
  const { calls } = server({
    agent: agentView(),
    chat: [ai({ id: 'a', text: '直しました', updated: [{ page: 'root', version: 3 }] }), ai({ id: 'b', text: '答え' })],
  });
  renderWithClient(<App />);
  const panel = await openChat();
  expect(await within(panel).findByText('資料を v3 に更新')).toBeInTheDocument();
  const apply = within(panel).getAllByRole('button', { name: '資料に反映して' });
  expect(apply).toHaveLength(1);
  fireEvent.click(apply[0] as HTMLElement);
  await waitFor(() =>
    expect(calls.find((c) => c.path === '/api/chat/send')?.body).toEqual({
      topic: 'demo',
      page: 'root',
      text: 'いまの説明を資料に反映して',
    }),
  );
});

test('AI が確認前なら、入力の代わりに AI の欄を開くボタン', async () => {
  server({ agent: agentView({ status: 'unconfirmed' }) });
  renderWithClient(<App />);
  await openChat();
  expect(screen.queryByRole('textbox', { name: 'この資料について聞く' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'AI を選ぶ' }));
  expect(useUi.getState().agentPanel).toBe(true);
});

test('コメントを付ける・選ぶ操作は「コメント」タブに戻る', async () => {
  server({ agent: agentView() });
  renderWithClient(<App />);
  const comments = await screen.findByRole('tab', { name: 'コメント 1' });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  for (const op of [
    () => useUi.getState().focusThread(thread()),
    () => useUi.getState().openSolo('t1'),
    () =>
      useUi.getState().startComposer({
        blockId: 'b',
        blockHash: 'h',
        blockTag: 'p',
        blockText: '',
        quote: '',
        prefix: '',
        suffix: '',
        label: '',
      }),
  ]) {
    await openChat();
    expect(comments).toHaveAttribute('aria-selected', 'false');
    act(() => void op());
    expect(comments).toHaveAttribute('aria-selected', 'true');
  }
});

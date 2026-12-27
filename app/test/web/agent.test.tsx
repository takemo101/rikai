// @vitest-environment jsdom
// 画面のエージェント：新しい資料・選ぶ前の確認・許可の確認・非信頼の文字・機能のないサーバー（404）。
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { AgentView } from '../../src/shared/agent';
import { App } from '../../src/web/App';
import { agentKey, refetchAgent } from '../../src/web/api/agent';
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
  topicState,
} from './helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const view = (over: Partial<AgentView> = {}): AgentView => ({
  agents: [
    {
      id: 'claude',
      label: 'Claude Code',
      provider: 'Anthropic',
      silent: '読むだけのシェルコマンド。このプロジェクトには .codex/ があります',
      ready: true,
      why: null,
      install: null,
    },
    {
      id: 'codex',
      label: 'Codex',
      provider: 'OpenAI',
      silent: null,
      ready: false,
      why: 'codex-acp が見つかりません',
      install: 'npm install -g x',
    },
  ],
  selected: null,
  settings: { model: { current: null, choices: null }, effort: { current: null, choices: null } },
  status: 'off',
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

/** `/api/agent…` を答える。`state` は、操作で書き換わる */
function server(state: { agent: AgentView }, topics: string[] = []) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: topics.map((s) => summary(s)) };
    const t = /^\/api\/topic\/([^/]+)$/.exec(req.path);
    if (t) return { body: topicState({ meta: meta({ slug: t[1] as string }) }) };
    if (req.path.startsWith('/api/page/')) return { body: { markdown: '本文' } };
    if (!req.path.startsWith('/api/agent')) return undefined;
    if (req.path === '/api/agent/select')
      state.agent = { ...state.agent, selected: (req.body as { agent: 'claude' }).agent, status: 'idle' };
    if (req.path === '/api/agent/answer') state.agent = { ...state.agent, request: null, status: 'working' };
    return { body: { ok: true, agent: state.agent } };
  });
}
const posts = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.filter((c) => c.method === 'POST').map((c) => [c.path, c.body]);

test('新しい資料：確認を見て選び、依頼を送り、できたトピックへ移る', async () => {
  const state = { agent: view() };
  const { calls } = server(state);
  renderWithClient(<App />);

  fireEvent.click((await screen.findAllByRole('button', { name: '新しい資料' }))[0] as HTMLElement);
  const dlg = byId('newdlg');
  expect(dlg).toHaveAttribute('open');
  fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: '起動の流れ' } });
  expect(byId('newdlg-ok')).toBeDisabled(); // 選ぶまで送れない
  expect(within(dlg).getByRole('radio', { name: /Codex/ })).toBeDisabled();

  // 同意の確認：送り先と、確認なしのこと（ルートの警告も）
  fireEvent.click(within(dlg).getByRole('radio', { name: /Claude Code/ }));
  const consent = within(dlg).getByRole('region', { name: 'Claude Code を使う前の確認' });
  expect(consent).toHaveTextContent('Anthropic');
  expect(
    within(consent)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  ).toEqual(['読むだけのシェルコマンド', 'このプロジェクトには .codex/ があります']);
  expect(posts(calls)).toEqual([]); // 確認の前には何も起こさない

  fireEvent.click(byId('newdlg-ok'));
  await waitFor(() =>
    expect(posts(calls)).toEqual([
      ['/api/agent/select', { agent: 'claude' }],
      ['/api/agent/new', { request: '起動の流れ' }],
    ]),
  );
  await waitFor(() => expect(dlg).not.toHaveAttribute('open'));
  expect(location.hash).toBe('');

  state.agent = { ...state.agent, created: 'made' };
  await refetchAgent(queryClient);
  await waitFor(() => expect(location.hash).toBe('#/made/root'));
});

test('前の選びが残っていても、確認を見せて、選ぶまで何も起こさない', async () => {
  const state = { agent: view({ selected: 'claude', status: 'unconfirmed' }) };
  const { calls } = server(state, ['demo']);
  location.hash = '#/demo/root';
  renderWithClient(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'AI：Claude Code・確認が必要' }));
  const consent = screen.getByRole('region', { name: 'Claude Code を使う前の確認' });
  expect(consent).toHaveTextContent('このプロジェクトには .codex/ があります');
  expect(posts(calls)).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: 'このエージェントを使う' }));
  await waitFor(() => expect(posts(calls)[0]).toEqual(['/api/agent/select', { agent: 'claude' }]));
});

test('開いたときにすでにある created では、移らない', async () => {
  const state = { agent: view({ selected: 'claude', status: 'idle', created: 'old' }) };
  server(state, ['demo']);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await screen.findByRole('button', { name: /AI：Claude Code/ });
  expect(location.hash).toBe('#/demo/root');
});

test('許可の確認：全文を見せて答える。あとでは断らず、札と欄から開き直せる', async () => {
  const command = 'rm -rf /tmp/x && echo <b>ok</b>';
  const state = {
    agent: view({
      selected: 'claude',
      status: 'asking',
      request: { id: 7, text: 'コマンドを実行します', detail: command },
    }),
  };
  const { calls } = server(state);
  renderWithClient(<App />);
  await waitFor(() => expect(document.getElementById('permdlg')).toHaveAttribute('open'));
  const dlg = byId('permdlg');
  expect(dlg.querySelector('pre')?.textContent).toBe(command);
  expect(dlg.querySelector('b')).toBeNull();

  fireEvent.click(within(dlg).getByRole('button', { name: 'あとで' }));
  expect(dlg).not.toHaveAttribute('open');
  expect(posts(calls)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'AI：Claude Code・許可待ち' }));
  fireEvent.click(screen.getByRole('button', { name: '確認を開く' }));
  expect(dlg).toHaveAttribute('open');

  fireEvent.click(within(dlg).getByRole('button', { name: '今回だけ許可' }));
  await waitFor(() => expect(posts(calls)).toContainEqual(['/api/agent/answer', { request: 7, allow: true }]));
  await waitFor(() => expect(dlg).not.toHaveAttribute('open'));
});

test('欄と作業の記録では、エージェントの文は、HTML にも Markdown にもしない', async () => {
  const evil = '<img src=x onerror="alert(1)"><b>**太字**</b>';
  const state = {
    agent: view({
      selected: 'claude',
      status: 'failed',
      job: { kind: 'new', slug: null, message: null, queued: 0 },
      error: { text: evil, command: null },
      log: [
        { kind: 'text', id: '1', text: evil },
        { kind: 'tool', id: '2', title: evil, lines: [evil], input: evil, output: evil, state: 'done' },
      ],
    }),
  };
  server(state);
  useUi.getState().setAgentPanel(true);
  renderWithClient(<App />);
  const panel = await screen.findByRole('dialog', { name: '画面の AI' });
  expect(within(panel).getByRole('alert').textContent).toContain(evil);
  expect(panel.querySelector('img, b, strong + b')).toBeNull();

  fireEvent.click(within(panel).getByRole('button', { name: '作業の様子を見る' }));
  const log = await screen.findByRole('log');
  expect(log.querySelector('p')?.textContent).toBe(evil);
  expect(byId('resultdlg').querySelector('img, b, strong + b')).toBeNull();
});

test('返答を見る：最後の返答だけを、無害化した Markdown で見せ、記録は畳む', async () => {
  const state = {
    agent: view({
      selected: 'claude',
      status: 'idle',
      job: { kind: 'round', slug: 'demo', message: null, queued: 0 },
      log: [
        { kind: 'text', id: '1', text: 'これから調べます' },
        { kind: 'tool', id: '2', title: 'Read a.ts', lines: [], input: null, output: null, state: 'done' },
        { kind: 'text', id: '3', text: '**直しました**<img src=x onerror="alert(1)"><script>alert(2)</script>' },
      ],
    }),
  };
  server(state, ['demo']);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /AI：Claude Code/ }));
  fireEvent.click(await screen.findByRole('button', { name: '返答を見る' }));
  const dlg = byId('resultdlg');
  await waitFor(() => expect(dlg).toHaveAttribute('open'));
  const answer = within(dlg).getByRole('region', { name: 'AI の返答' });
  expect(answer.querySelector('strong')?.textContent).toBe('直しました');
  expect(answer.querySelector('script, [onerror]')).toBeNull();
  expect(answer).not.toHaveTextContent('これから調べます');
  expect(dlg.querySelector('details.ag-record')).not.toHaveAttribute('open');
});

test('引き渡し先がターミナルなら、「画面の AI で答える」', async () => {
  const state = { agent: view({ selected: 'claude', status: 'idle', handoff: 'terminal' }) };
  const { calls } = server(state, ['demo']);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /AI：Claude Code/ }));
  fireEvent.click(await screen.findByRole('button', { name: '画面の AI で答える' }));
  await waitFor(() => expect(posts(calls)).toContainEqual(['/api/agent/run', { topic: 'demo' }]));
});

test('機能のないサーバー（404）では、入口を出さない', async () => {
  const { calls } = mockFetch((req) => (req.path === '/api/topics' ? { body: [] } : undefined));
  renderWithClient(<App />);
  await screen.findByText('トピックがありません。/rikai で資料を作ってください。');
  await waitFor(() => expect(queryClient.getQueryData([...agentKey, null])).toBeNull());
  expect(screen.queryByRole('button', { name: '新しい資料' })).toBeNull();
  expect(document.getElementById('btn-agent')).toBeNull();
  expect(document.getElementById('newdlg')).toBeNull();
  expect(document.getElementById('permdlg')).toBeNull();
  await refetchAgent(queryClient);
  expect(calls.filter((c) => c.path === '/api/agent')).toHaveLength(1);
});

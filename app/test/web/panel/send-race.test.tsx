// @vitest-environment jsdom
// 送っている間・離れている間の競合（応答が遅い）：入力を失わない・移った先の画面を変えない・遅れて終わった画像が、戻ってきた画面に現れない。
// サーバーの応答を、テストが保留・解決する（`gate`）。
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type TopicState, topicKey } from '../../../src/web/api/queries';
import { queryClient } from '../../../src/web/api/queryClient';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';
import { anchor, renderPanel, stubScroll, thread, user } from './fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const q = (sel: string, root: ParentNode = document) => root.querySelector<HTMLElement>(sel);
const png = (name = 'a.png', body = 'x') => new File([body], name, { type: 'image/png' });

/** 開けると、保留していた応答が返る入れ物 */
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { closed: promise, open: () => resolve() };
}

const ui = () => useUi.getState();

// ---- (1) 送っている間に足した入力 ----

test('コメントを送っている間に、同じ欄へ足した文は、保存できたあとも残る（送った分だけを取り除く）。入力欄は、残りがあるので閉じない', async () => {
  const a = anchor('選んだ文');
  const g = gate();
  const view = renderPanel([], {
    onPost: async (path, _body, server) => {
      if (path !== '/api/comment') return undefined;
      await g.closed;
      server.threads = [thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  act(() => {
    ui().startComposer(a);
  });
  const ta = q('textarea[data-key="composer"]') as HTMLTextAreaElement;
  await userEvent.type(ta, 'A');
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1)); // 応答は、まだ
  await userEvent.type(ta, 'B'); // 送ったあとの、追加の入力
  expect(ui().drafts.composer).toBe('AB');
  g.open();
  await waitFor(() => expect(q('.thread[data-tid="t9"]')).not.toBeNull());
  expect(view.posts[0]?.body).toMatchObject({ text: 'A' });
  expect(ui().drafts.composer).toBe('B'); // 送った「A」は、取り除く。足した「B」は、残す
  expect(ui().composer).not.toBeNull();
  expect((q('textarea[data-key="composer"]') as HTMLTextAreaElement).value).toBe('B');
  expect(ui().active).toBe('t9'); // 追加したカードは、選ばれる
});

test('コメントを送っている間に、足していなければ：従来どおり、書きかけ・画像は空・世代が進み、入力欄は閉じる', async () => {
  const a = anchor('選んだ文');
  const g = gate();
  const view = renderPanel([], {
    onPost: async (path, _body, server) => {
      if (path !== '/api/comment') return undefined;
      await g.closed;
      server.threads = [thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  act(() => {
    ui().startComposer(a);
    ui().addDraftImg('composer', 'c-1.png');
  });
  await userEvent.type(q('textarea[data-key="composer"]') as HTMLElement, 'A');
  const gen = ui().imgGen.composer ?? 0;
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  g.open();
  await waitFor(() => expect(q('.thread.composer')).toBeNull());
  expect(ui().composer).toBeNull();
  expect(ui().drafts.composer).toBe('');
  expect(ui().drafts.imgs.composer).toEqual([]);
  expect(ui().imgGen.composer ?? 0).toBeGreaterThan(gen); // 保存できた・入力欄を閉じた：どちらも、世代を進める
});

test('コメントを送っている間に、付けた画像は、保存できたあとも残る（送った画像だけを外す）。世代は進めない（アップロード中のものを捨てない）', async () => {
  const a = anchor('選んだ文');
  const g = gate();
  const view = renderPanel([], {
    onPost: async (path, _body, server) => {
      if (path !== '/api/comment') return undefined;
      await g.closed;
      server.threads = [thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  act(() => {
    ui().startComposer(a);
    ui().addDraftImg('composer', 'sent.png');
  });
  await userEvent.type(q('textarea[data-key="composer"]') as HTMLElement, 'A');
  const gen = ui().imgGen.composer ?? 0;
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  expect(view.posts[0]?.body).toMatchObject({ images: ['sent.png'] });
  act(() => {
    ui().addDraftImg('composer', 'later.png');
  });
  g.open();
  await waitFor(() => expect(q('.thread[data-tid="t9"]')).not.toBeNull());
  expect(ui().drafts.imgs.composer).toEqual(['later.png']);
  expect(ui().drafts.composer).toBe('');
  expect(ui().imgGen.composer ?? 0).toBe(gen);
  expect(ui().composer).not.toBeNull();
});

test('送っている間に付け始めた画像（アップロード中）も、捨てない：保存できたあとも、アップロードは続き、付く', async () => {
  const a = anchor('選んだ文');
  const g = gate();
  const up = gate();
  const view = renderPanel([], {
    onPost: async (path, _body, server) => {
      if (path === '/api/attach') {
        await up.closed;
        return { name: 'c-late.png' };
      }
      if (path !== '/api/comment') return undefined;
      await g.closed;
      server.threads = [thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  act(() => {
    ui().startComposer(a);
  });
  const ta = q('textarea[data-key="composer"]') as HTMLTextAreaElement;
  await userEvent.type(ta, 'A');
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  fireEvent.paste(ta, { clipboardData: { files: [png('late.png', 'late')], types: ['Files'] } });
  await waitFor(() => expect(ui().uploadingBy.composer).toBe(1));
  g.open();
  await waitFor(() => expect(q('.thread[data-tid="t9"]')).not.toBeNull());
  expect(ui().composer).not.toBeNull(); // アップロード中なので、閉じない
  up.open();
  await waitFor(() => expect(ui().drafts.imgs.composer).toEqual(['c-late.png']));
});

test('返信を送っている間に、同じ欄へ足した文は、保存できたあとも残る', async () => {
  const g = gate();
  const view = renderPanel([thread({ id: 't1', anchor: anchor('x'), messages: [user('質問', { sent: true })] })], {
    onPost: async (path, body, server) => {
      if (path !== '/api/reply') return undefined;
      await g.closed;
      server.threads = server.threads.map((t) =>
        t.id === body.thread ? { ...t, messages: [...t.messages, user(String(body.text), { sent: false })] } : t,
      );
      return undefined;
    },
  });
  const ta = q('textarea[data-key="reply-t1"]') as HTMLTextAreaElement;
  await userEvent.type(ta, 'A');
  await userEvent.click(screen.getByRole('button', { name: '追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  await userEvent.type(ta, 'B');
  g.open();
  await waitFor(() => expect(document.querySelectorAll('.thread[data-tid="t1"] .msg.user')).toHaveLength(2));
  expect(view.posts[0]?.body).toMatchObject({ text: 'A' });
  expect(ui().drafts.reply.t1).toBe('B');
  expect((q('textarea[data-key="reply-t1"]') as HTMLTextAreaElement).value).toBe('B');
});

test('返信を送っている間に、足していなければ：従来どおり、欄は空・画像は空・世代が進む', async () => {
  const g = gate();
  const view = renderPanel([thread({ id: 't1', anchor: anchor('x'), messages: [user('質問', { sent: true })] })], {
    onPost: async (path) => {
      if (path === '/api/reply') await g.closed;
      return undefined;
    },
  });
  act(() => {
    ui().addDraftImg('reply-t1', 'r.png');
  });
  await userEvent.type(q('textarea[data-key="reply-t1"]') as HTMLElement, 'A');
  const gen = ui().imgGen['reply-t1'] ?? 0;
  await userEvent.click(screen.getByRole('button', { name: '追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  g.open();
  await waitFor(() => expect(ui().drafts.reply.t1).toBe(''));
  expect(ui().drafts.imgs['reply-t1']).toEqual([]);
  expect(ui().imgGen['reply-t1']).toBe(gen + 1);
});

// ---- (3) 別の画面へ移ったあとの、完了処理 ----

test('コメントの追加のあと、カードが届かないまま別の画面へ移っても（4 秒後の完了処理）：移った先の、選択・タブ・1 枚だけ見る状態を、変えない', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const a = anchor('選んだ文');
  const view = renderPanel([thread({ id: 't1', anchor: anchor('x'), messages: [user('質問')] })], {
    onPost: (path, _body, server) => {
      if (path !== '/api/comment') return undefined;
      server.threads = [...server.threads, thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  // 追加の取り直しが届かない（カードが、画面に来ない）
  const real = fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') throw new TypeError('Failed to fetch');
      return real(u, init);
    }),
  );
  act(() => {
    ui().startComposer(a);
  });
  const user_ = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user_.type(q('textarea[data-key="composer"]') as HTMLElement, 'A');
  await user_.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(view.posts).toHaveLength(1));
  await waitFor(() => expect(ui().drafts.composer).toBe(''));
  // 別のトピックへ移った（`App` の、ルートの整理と同じ）：入力欄は閉じ、移った先で、解決済みのタブ・1 枚だけ見る状態にした
  act(() => {
    ui().loseComposerDraft('別のトピックにあります');
    ui().setTab('done');
    ui().openSolo('t1');
    ui().setActive('t1');
  });
  const before = { tab: ui().tab, solo: ui().solo, active: ui().active, focusSeq: ui().focusSeq };
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4100);
  });
  expect({ tab: ui().tab, solo: ui().solo, active: ui().active, focusSeq: ui().focusSeq }).toEqual(before);
});

test('コメントの追加のあと、カードが届くまでに、別の対象で入力欄を開き直したら：入力欄は閉じず、選択・タブ・1 枚だけ見る状態も、変えない', async () => {
  const a = anchor('選んだ文');
  let failRefresh = true;
  renderPanel([thread({ id: 't1', anchor: anchor('x'), messages: [user('質問')] })], {
    onPost: (path, _body, server) => {
      if (path !== '/api/comment') return undefined;
      server.threads = [...server.threads, thread({ id: 't9', anchor: a, messages: [user('A', { sent: false })] })];
      return { thread: 't9' };
    },
  });
  const real = fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST' && failRefresh) throw new TypeError('Failed to fetch');
      return real(u, init);
    }),
  );
  act(() => {
    ui().startComposer(a);
  });
  await userEvent.type(q('textarea[data-key="composer"]') as HTMLElement, 'A');
  await userEvent.click(screen.getByRole('button', { name: 'コメントを追加' }));
  await waitFor(() => expect(ui().drafts.composer).toBe(''));
  act(() => {
    ui().startComposer(anchor('別の文')); // 別の対象で、開き直した
    ui().setTab('done');
    ui().openSolo('t1');
    ui().setActive('t1');
  });
  const second = ui().composer?.id;
  const before = { tab: ui().tab, solo: ui().solo, active: ui().active, focusSeq: ui().focusSeq };
  failRefresh = false;
  await act(async () => {
    await queryClient.refetchQueries({ queryKey: ['topic', 'demo'] });
  });
  await waitFor(() => expect(queryClient.getQueryData<TopicState>(topicKey('demo'))?.threads).toHaveLength(2)); // 追加したカードが、届いた
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50)); // 届いたときの完了処理（描き直しのあと）を、流す
  });
  expect(ui().composer?.id).toBe(second);
  expect({ tab: ui().tab, solo: ui().solo, active: ui().active, focusSeq: ui().focusSeq }).toEqual(before);
});

// ---- (4) 離れて、戻ってきたあとに、遅れて終わるアップロード ----

test('返信の画像をアップロード中に、別のトピックへ移り、終わる前に戻ってきても：離れたときに外した画像は、あとから現れない', async () => {
  const up = gate();
  const view = renderPanel([thread({ id: 't1', anchor: anchor('x'), messages: [user('質問')] })], {
    onPost: async (path) => {
      if (path !== '/api/attach') return undefined;
      await up.closed;
      return { name: 'c-late.png' };
    },
  });
  const ta = q('textarea[data-key="reply-t1"]') as HTMLTextAreaElement;
  fireEvent.paste(ta, { clipboardData: { files: [png('late.png', 'late')], types: ['Files'] } });
  await waitFor(() => expect(ui().uploadingBy['reply-t1']).toBe(1));
  // 別のトピックへ移る（`App` の、ルートの整理は、`leaveTopic`）→ 戻る
  location.hash = '#/other/root';
  act(() => {
    ui().leaveTopic();
  });
  location.hash = '#/demo/root';
  up.open();
  await waitFor(() => expect(ui().uploading).toBe(0));
  expect(ui().drafts.imgs['reply-t1'] ?? []).toEqual([]);
  expect(view.posts.filter((p) => p.path === '/api/attach')).toHaveLength(1);
});

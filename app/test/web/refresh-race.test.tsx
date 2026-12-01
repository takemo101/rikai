// @vitest-environment jsdom
// 操作のあとの取り直し（refreshTopic）が、続けて 2 回走り、応答の順が入れ替わっても：古い応答が、新しい表示を上書きしない（rev が後退しない）。
// サーバーの応答を、テストが保留・解決する。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { refreshTopic, type TopicState, topicKey } from '../../src/web/api/queries';
import { queryClient } from '../../src/web/api/queryClient';
import { meta, mockFetch, resetAll, thread, topicState } from './helpers';

beforeEach(resetAll);
afterEach(() => vi.unstubAllGlobals());

/** GET /api/topic/demo を、応答を保留して受ける。`reply(n, state)` で、n 番目の要求（0 から）に答える */
function heldTopic() {
  const waiting: ((s: TopicState) => void)[] = [];
  const { calls } = mockFetch((req) =>
    req.path === '/api/topic/demo'
      ? new Promise((resolve) => {
          waiting.push((state) => resolve({ body: state }));
        })
      : undefined,
  );
  return { calls, reply: (n: number, state: TopicState) => waiting[n]?.(state) };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

test('2 回続けた取り直しの、先の応答が、あとから届いても：新しい表示（rev）を、上書きしない', async () => {
  const older = topicState({ rev: 2, threads: [thread({ id: 'a' })] });
  const newer = topicState({ rev: 3, threads: [thread({ id: 'a' }), thread({ id: 'b' })] });
  queryClient.setQueryData(topicKey('demo'), topicState({ rev: 1 }));
  const held = heldTopic();
  const first = refreshTopic(queryClient, 'demo'); // 操作 1 のあと
  const second = refreshTopic(queryClient, 'demo'); // 操作 2 のあと
  await settle();
  expect(held.calls).toHaveLength(2);
  held.reply(1, newer); // 新しい応答が、先に届く
  await second;
  expect(queryClient.getQueryData<TopicState>(topicKey('demo'))?.rev).toBe(3);
  held.reply(0, older); // 古い応答が、あとから届く
  await first;
  const now = queryClient.getQueryData<TopicState>(topicKey('demo'));
  expect(now?.rev).toBe(3);
  expect(now?.threads.map((t) => t.id)).toEqual(['a', 'b']);
});

test('順に届くとき（先 → 後）は、従来どおり、後の応答が入る。1 回だけの取り直しも、入る', async () => {
  queryClient.setQueryData(topicKey('demo'), topicState({ rev: 1 }));
  const held = heldTopic();
  const first = refreshTopic(queryClient, 'demo');
  const second = refreshTopic(queryClient, 'demo');
  await settle();
  held.reply(0, topicState({ rev: 2 }));
  held.reply(1, topicState({ rev: 3 }));
  await Promise.all([first, second]);
  expect(queryClient.getQueryData<TopicState>(topicKey('demo'))?.rev).toBe(3);

  const third = refreshTopic(queryClient, 'demo');
  await settle();
  held.reply(2, topicState({ rev: 4 }));
  expect((await third).rev).toBe(4);
  expect(queryClient.getQueryData<TopicState>(topicKey('demo'))?.rev).toBe(4);
});

test('別のトピックの取り直しは、互いに捨てない', async () => {
  const { calls } = mockFetch((req) => {
    const slug = req.path.split('/').pop() ?? '';
    return { body: { ...topicState({ rev: slug === 'a' ? 5 : 7 }), meta: meta({ slug }) } };
  });
  const [a, b] = await Promise.all([refreshTopic(queryClient, 'a'), refreshTopic(queryClient, 'b')]);
  expect(calls).toHaveLength(2);
  expect(a.rev).toBe(5);
  expect(b.rev).toBe(7);
  expect(queryClient.getQueryData<TopicState>(topicKey('a'))?.rev).toBe(5);
  expect(queryClient.getQueryData<TopicState>(topicKey('b'))?.rev).toBe(7);
});

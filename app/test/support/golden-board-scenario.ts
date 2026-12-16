// 保存形・応答の golden の場面（ボードモード F78 の前後）：Markdown・HTML・フローのトピックを、決まった時刻・決まった操作で作り、保存したファイルの文字と、HTTP の読み取りの応答の文字を、そのまま返す。
// **ボードモードを足す前の実装が出した文字**を、`test/server/board-golden.test.ts` が、1 バイトも変わらないことの基準にする（基準 `golden-before-board.json` は、足す前の実装で、この関数を動かして得た）。
// 資料・コメントは、作り物。時刻は、呼ぶ側が固定する（`vi.setSystemTime`）。ボードの API は使わない（足す前の実装でも、動く）。
import { createActions } from '../../src/server/actions';
import { createAgent } from '../../src/server/agent';
import { createApp } from '../../src/server/app';
import { createStore } from '../../src/server/store';
import { goldenFiles, runGoldenScenario } from './golden-scenario';

const PORT = 4399;
const TOKEN = 'g'.repeat(48);
const PUBLIC = '/nonexistent-public';

const FLOW = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', summary: '要約' },
    { id: 'b', kind: 'end', title: '終わり', tone: 'good' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'つづく' }],
};

export interface BoardGoldenResult {
  md: Record<string, string>;
  html: Record<string, string>;
  flow: Record<string, string>;
  /** 読み取りの応答の本文（パス → 文字）：`/api/page/…`・`/api/topic/…` */
  api: Record<string, string>;
}

/** Markdown・HTML・フローのトピックを作って操作し、保存したファイルと、読み取りの応答を返す。`root` の下の `.rikai/` に書く */
export async function runBoardGoldenScenario(root: string): Promise<BoardGoldenResult> {
  const { md, html } = runGoldenScenario(root);
  const store = createStore(root);
  const actions = createActions(store, {});
  const agent = createAgent(store);

  store.newTopic('flowing', 'フロー', '試験', JSON.stringify(FLOW), 'flow');
  actions.comment({
    topic: 'flowing',
    page: 'root',
    version: 1,
    anchor: {
      blockId: '',
      blockHash: '',
      blockTag: '',
      blockText: '',
      quote: '',
      prefix: '',
      suffix: '',
      label: 'カード：始まり',
      flow: { kind: 'card', id: 'a', title: '始まり' },
    } as never,
    text: 'ここは何ですか',
  });
  actions.submit({ topic: 'flowing' });
  agent.cmdApply('flowing', {
    replies: [{ thread: 't1', body: '返信です' }],
    revisions: [{ page: 'root', flow: { ...FLOW, cards: [...FLOW.cards, { id: 'c', title: '追加' }] } }],
  });

  const app = createApp({ store, token: TOKEN, port: PORT, publicDir: PUBLIC, actions });
  const api: Record<string, string> = {};
  for (const url of [
    '/api/page/plain/root/1',
    '/api/page/plain/root/2',
    '/api/page/plain/sub/1',
    '/api/page/deck/root/1',
    '/api/page/deck/root/2',
    '/api/page/flowing/root/1',
    '/api/page/flowing/root/2',
    '/api/topic/plain',
    '/api/topic/deck',
    '/api/topic/flowing',
  ]) {
    const r = await app.request(`http://127.0.0.1:${PORT}${url}`, {
      headers: { Host: `127.0.0.1:${PORT}`, 'x-rikai-token': TOKEN },
    });
    api[url] = `${r.status} ${await r.text()}`;
  }
  return { md, html, flow: goldenFiles(root, 'flowing'), api };
}

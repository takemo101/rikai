// 動画ボード（F82〜F88）を足す前後で、**Markdown と、画像だけのボードが、1 バイトも変わらない**ことの golden の場面：
// 保存したファイル・`GET /api/topic`・`/api/page`・`apply` の出力・`poll` を、決まった時刻・決まった操作で作る。
// 基準（`golden-before-video.json`）は、動画ボードを足す前の実装で、この関数を動かして得た（足す前の実装でも動く API だけを使う）。
// 画像は、コミットしたバイト列（zlib の版で変わらないように）。資料・コメントは、作り物。時刻は、呼ぶ側が固定する（`vi.setSystemTime`）。
import fs from 'node:fs';
import path from 'node:path';
import { createActions } from '../../src/server/actions';
import { createAgent } from '../../src/server/agent';
import { createApp } from '../../src/server/app';
import { createStore } from '../../src/server/store';
import { REAL_GIF, REAL_JPEG_ODD, REAL_PNG, REAL_WEBP_LOSSLESS, REAL_WEBP_LOSSY } from './board';
import { goldenFiles } from './golden-scenario';

const PORT = 4399;
const TOKEN = 'v'.repeat(48);

export interface VideoGoldenResult {
  md: Record<string, string>;
  board: Record<string, string>;
  /** 読み取りの応答の本文・`apply`・`poll` の出力の文字 */
  out: Record<string, string>;
}

const BOARD = {
  aspect: '4:3',
  frames: [
    { id: 'splash', image: 's1.png', title: 'スプラッシュ', caption: '1.2 秒で次へ。' },
    { id: 'account', image: 'a1.jpg', title: 'アカウント作成', note: '音：なし' },
    { id: 'notify', image: 'n1.webp', title: '通知の許可' },
  ],
};
const BOARD_NEXT = {
  aspect: '4:3',
  frames: [
    { ...BOARD.frames[0], image: 's2.gif', change: '絵を直した' },
    BOARD.frames[2],
    BOARD.frames[1],
    { id: 'home', image: 'h1.webp', title: 'ホーム' },
  ],
};
const ASSETS: Record<string, Buffer> = {
  's1.png': REAL_PNG.data,
  'a1.jpg': REAL_JPEG_ODD.data,
  'n1.webp': REAL_WEBP_LOSSY.data,
  's2.gif': REAL_GIF.data,
  'h1.webp': REAL_WEBP_LOSSLESS.data,
};

const BLANK = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };

export async function runVideoGoldenScenario(root: string): Promise<VideoGoldenResult> {
  const store = createStore(root);
  const actions = createActions(store, {});
  const agent = createAgent(store);
  const out: Record<string, string> = {};

  store.newTopic('plain', '題', '試験', '# 題\n\n本文です。\n');
  actions.comment({
    topic: 'plain',
    page: 'root',
    version: 1,
    anchor: { ...BLANK, blockId: 'b1', blockHash: 'h1', blockTag: 'P', blockText: '本文です。', quote: '本文' },
    text: '質問です',
  });
  actions.submit({ topic: 'plain' });

  store.newTopic('pics', '画面の流れ', '試験', JSON.stringify(BOARD), 'board');
  const assets = path.join(root, '.rikai', 'pics', 'assets');
  for (const [name, data] of Object.entries(ASSETS)) fs.writeFileSync(path.join(assets, name), data);
  out.apply1 = JSON.stringify(agent.cmdApply('pics', { revisions: [{ page: 'root', board: BOARD }] }));
  const comment = (frame: string, image: string, text: string, marks?: unknown[], version = 2) =>
    actions.comment({
      topic: 'pics',
      page: 'root',
      version,
      anchor: { ...BLANK, board: { frame: { id: frame, image }, ...(marks ? { marks } : {}) } },
      text,
    });
  comment('splash', 's1.png', 'ここを直して', [
    {
      kind: 'rect',
      color: 'red',
      width: 2,
      points: [
        [0.1, 0.2],
        [0.4, 0.6],
      ],
    },
  ]);
  comment('account', 'a1.jpg', 'このフレームが、わかりません');
  const composite = actions.attach({ topic: 'pics', data: REAL_PNG.data.toString('base64') }).name;
  actions.submit({
    topic: 'pics',
    note: '全体の伝言',
    boards: [{ page: 'root', frame: 'splash', image: 's1.png', composite }],
  });
  out.poll1 = JSON.stringify(agent.peek('pics'));
  out.apply2 = JSON.stringify(
    agent.cmdApply('pics', {
      replies: [{ thread: 't1', body: '直しました' }],
      revisions: [{ page: 'root', board: BOARD_NEXT }],
      threads: [{ page: 'root', body: '確認です', anchor: { board: { frame: { id: 'home' } } } }],
    }),
  );
  comment('notify', 'n1.webp', '', [{ kind: 'pin', color: 'blue', width: 2, points: [[0.5, 0.5]], text: 'ここ' }], 3);
  actions.reply({ topic: 'pics', thread: 't1', text: 'まだ違います' });
  actions.submit({ topic: 'pics' });
  out.poll2 = JSON.stringify(agent.peek('pics'));

  const app = createApp({ store, token: TOKEN, port: PORT, publicDir: '/nonexistent-public', actions });
  for (const url of [
    '/api/topic/plain',
    '/api/topic/pics',
    '/api/page/plain/root/1',
    '/api/page/pics/root/1',
    '/api/page/pics/root/2',
    '/api/page/pics/root/3',
  ]) {
    const r = await app.request(`http://127.0.0.1:${PORT}${url}`, {
      headers: { Host: `127.0.0.1:${PORT}`, 'x-rikai-token': TOKEN },
    });
    out[url] = `${r.status} ${await r.text()}`;
  }
  for (const [k, v] of Object.entries(out)) out[k] = v.split(root).join('<ROOT>');
  return { md: goldenFiles(root, 'plain'), board: goldenFiles(root, 'pics'), out };
}

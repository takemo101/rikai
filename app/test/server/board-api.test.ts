// ボードのページ（F78・F79）の HTTP：`GET /api/page/<topic>/<page>/<版>` は `{ kind: 'board', board }`（保存した文字を `readBoard` で読み直した検査済みの形。asset つき）・Markdown は `{ markdown }`（変わらない）・
// `/appframe/…` は、ボードを断る（404）・`/asset/…` は画像を sandbox で配る（SVG は、そもそも置けない）・`POST /api/marks`・`POST /api/comment`（印つき）・`POST /api/submit`（boards）。資料・コメントは、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type AppType, createApp } from '../../src/server/app';
import { readBoard } from '../../src/shared/board';
import { BOARD3, putBoard3Images, REAL_PNG } from '../support/board';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';
import { PUBLIC_DIR } from './http-helpers';

const PORT = 4324;
const TOKEN = 'd'.repeat(48);
const HOST = `127.0.0.1:${PORT}`;

let p: Project;
let app: AppType;
beforeEach(() => {
  p = tempProject();
  app = createApp({ store: p.store, token: TOKEN, port: PORT, publicDir: PUBLIC_DIR, actions: p.actions });
  p.store.newTopic('bd', 'ボード', '試験', JSON.stringify(BOARD3), 'board');
  putBoard3Images(p, 'bd');
  p.agent.cmdApply('bd', { revisions: [{ page: 'root', board: BOARD3 }] });
  makeTopic(p, 'md');
});
afterEach(() => removeProject(p));

const call = (method: 'GET' | 'POST', pth: string, body?: unknown, authed = true): Promise<Response> =>
  Promise.resolve(
    app.request(`http://127.0.0.1:${PORT}${pth}`, {
      method,
      headers: {
        Host: HOST,
        ...(authed ? { 'x-rikai-token': TOKEN } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  );
const BLANK = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };
const rect = {
  kind: 'rect',
  points: [
    [0.1, 0.1],
    [0.5, 0.5],
  ],
};

test('/api/page：ボードのページは { kind: "board", board }（asset つき）。保存した文字と、同じ内容。Markdown のページは、変わらず { markdown }', async () => {
  const r = await call('GET', '/api/page/bd/root/2');
  expect(r.status).toBe(200);
  const body = (await r.json()) as { kind: string; board: unknown };
  expect(Object.keys(body)).toEqual(['kind', 'board']);
  expect(body.kind).toBe('board');
  const saved = fs.readFileSync(path.join(p.dir, '.rikai', 'bd', 'pages', 'root', 'v2.board.json'), 'utf8');
  expect(body.board).toEqual(readBoard(saved));
  expect(JSON.stringify(body.board)).toContain('"asset"');
  const v1 = (await (await call('GET', '/api/page/bd/root/1')).json()) as { board: { frames: { asset?: unknown }[] } };
  expect(v1.board.frames.every((f) => f.asset === undefined)).toBe(true); // v1：new（画像なし）
  expect(await (await call('GET', '/api/page/md/root/1')).json()).toEqual({
    markdown: expect.stringContaining('# 題'),
  });
});

test('/api/page：壊れたボードのファイルは 500（Markdown として返さない）。版がなければ 404。合言葉がなければ 403', async () => {
  fs.writeFileSync(path.join(p.dir, '.rikai', 'bd', 'pages', 'root', 'v2.board.json'), '{ broken');
  const r = await call('GET', '/api/page/bd/root/2');
  expect(r.status).toBe(500);
  expect(await r.json()).toEqual({ ok: false, error: 'ボードの版のファイルを読めません（壊れています）' });
  expect((await call('GET', '/api/page/bd/root/9')).status).toBe(404);
  expect((await call('GET', '/api/page/bd/root/1', undefined, false)).status).toBe(403);
});

test('/api/topic：ページの kind が board・データの版が 4。/appframe は、ボードのページを断る（html-app の枠も、ページの枠も 404）', async () => {
  const t = (await (await call('GET', '/api/topic/bd')).json()) as {
    meta: { schema: number; pages: Record<string, { kind?: string }> };
  };
  expect(t.meta.schema).toBe(4);
  expect(t.meta.pages.root?.kind).toBe('board');
  expect((await call('GET', '/appframe/bd/root/2/page')).status).toBe(404);
  expect((await call('GET', '/appframe/bd/root/2/0')).status).toBe(404);
});

test('/asset：ボードの画像を配る（Content-Type は拡張子から・CSP: sandbox・nosniff）。assets/ の外は 403', async () => {
  const r = await call('GET', '/asset/bd/s1.png');
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('image/png');
  expect(r.headers.get('content-security-policy')).toBe('sandbox');
  expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  expect(new Uint8Array(await r.arrayBuffer()).length).toBeGreaterThan(8);
  expect((await call('GET', '/asset/bd/..%2Fmeta.json')).status).toBe(403);
  expect((await call('GET', '/asset/bd/none.png')).status).toBe(404);
  fs.writeFileSync(path.join(p.dir, '.rikai', 'bd', 'assets', 'real.png'), REAL_PNG.data);
  expect((await call('GET', '/asset/bd/real.png')).status).toBe(200);
});

test('POST /api/comment：印つき（本文なし）・印の誤りは 400（JSON の error に、位置）・最新の画像だけ', async () => {
  const anchor = { ...BLANK, board: { frame: { id: 'splash', image: 's1.png' }, marks: [rect] } };
  const ok = await call('POST', '/api/comment', { topic: 'bd', page: 'root', version: 2, anchor });
  expect(ok.status).toBe(200);
  const { thread } = (await ok.json()) as { thread: string };
  expect(p.store.loadThreads('bd').threads.find((t) => t.id === thread)?.anchor?.board?.marks).toEqual([
    {
      kind: 'rect',
      color: 'red',
      width: 2,
      points: [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
    },
  ]);
  const bad = await call('POST', '/api/comment', {
    topic: 'bd',
    page: 'root',
    version: 2,
    anchor: {
      ...anchor,
      board: {
        ...anchor.board,
        marks: [
          {
            kind: 'rect',
            points: [
              ['a', 1],
              [2, 3],
            ],
          },
        ],
      },
    },
  });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { error: string }).error).toBe(
    'anchor.board.marks[0].points[0] は [x, y]（有限の数 2 つ。0〜1：画像の左上が (0,0)）',
  );
  const stale = await call('POST', '/api/comment', {
    topic: 'bd',
    page: 'root',
    version: 2,
    anchor: { ...anchor, board: { frame: { id: 'splash', image: 'old.png' }, marks: [rect] } },
  });
  expect(stale.status).toBe(400);
});

test('POST /api/marks：未送信のコメントの印を置き換える。認証が要る・本文の形が合わなくても、操作の検査が答える（400）・送信済みは 400', async () => {
  const t = p.actions.comment({
    topic: 'bd',
    page: 'root',
    version: 2,
    anchor: { ...BLANK, board: { frame: { id: 'splash', image: 's1.png' }, marks: [rect] } },
    text: '本文',
  } as never).thread;
  const marks = [rect, { kind: 'pin', points: [[0.5, 0.5]], text: 'ここ' }];
  expect((await call('POST', '/api/marks', { topic: 'bd', thread: t, marks }, false)).status).toBe(403);
  const r = await call('POST', '/api/marks', { topic: 'bd', thread: t, marks });
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ ok: true, thread: t });
  expect(p.store.loadThreads('bd').threads.find((x) => x.id === t)?.anchor?.board?.marks).toHaveLength(2);
  const bad = await call('POST', '/api/marks', { topic: 'bd', thread: t, marks: 'x' });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { error: string }).error).toBe(
    'marks は配列で指定してください（印を消すときは、空の配列）',
  );
  expect((await call('POST', '/api/marks', { topic: 'bd', thread: 't999', marks: [] })).status).toBe(404);
  expect((await call('POST', '/api/marks', { topic: 'bd', thread: 42, marks: [] })).status).toBe(404);
  expect((await call('POST', '/api/marks', { thread: t, marks: [] })).status).toBe(400); // topic がない
  p.actions.submit({ topic: 'bd' });
  expect((await call('POST', '/api/marks', { topic: 'bd', thread: t, marks: [] })).status).toBe(400);
});

test('POST /api/submit：boards（attach で保存した、送る画像の名前）を受ける。送るコメントと合わないものは 400', async () => {
  p.actions.comment({
    topic: 'bd',
    page: 'root',
    version: 2,
    anchor: { ...BLANK, board: { frame: { id: 'splash', image: 's1.png' }, marks: [rect] } },
    text: '本文',
  } as never);
  const png = Buffer.from(REAL_PNG.data).toString('base64');
  const att = (await (await call('POST', '/api/attach', { topic: 'bd', data: png })).json()) as { name: string };
  const entry = { page: 'root', frame: 'splash', image: 's1.png', composite: att.name };
  expect((await call('POST', '/api/submit', { topic: 'bd', boards: [{ ...entry, frame: 'notify' }] })).status).toBe(
    400,
  );
  const r = await call('POST', '/api/submit', { topic: 'bd', boards: [entry] });
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ ok: true, round: 1 });
  const round = JSON.parse(fs.readFileSync(path.join(p.dir, '.rikai', 'bd', 'rounds', '001.json'), 'utf8'));
  expect(round.items[0].anchor.board.composite).toBe(path.join(p.dir, '.rikai', 'bd', 'assets', att.name));
});

test('POST /api/marks：筆圧つきのペンは保存され、長さの違う pressures は 400（保存は変わらない）', async () => {
  const penMark = {
    kind: 'pen',
    points: [
      [0.1, 0.1],
      [0.2, 0.3],
      [0.4, 0.2],
    ],
    pressures: [0.2, 0.8, 0.5],
  };
  const t = p.actions.comment({
    topic: 'bd',
    page: 'root',
    version: 2,
    anchor: { ...BLANK, board: { frame: { id: 'splash', image: 's1.png' }, marks: [penMark] } },
    text: '本文',
  } as never).thread;
  const marksOf = () => p.store.loadThreads('bd').threads.find((x) => x.id === t)?.anchor?.board?.marks;
  expect(marksOf()?.[0]?.pressures).toEqual([0.2, 0.8, 0.5]);
  const r = await call('POST', '/api/marks', { topic: 'bd', thread: t, marks: marksOf() });
  expect(r.status).toBe(200);
  expect(marksOf()?.[0]?.pressures).toEqual([0.2, 0.8, 0.5]);
  const bad = await call('POST', '/api/marks', { topic: 'bd', thread: t, marks: [{ ...penMark, pressures: [0.2] }] });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { error: string }).error).toContain('pressures は points と同じ長さ');
  expect(marksOf()?.[0]?.pressures).toEqual([0.2, 0.8, 0.5]);
});

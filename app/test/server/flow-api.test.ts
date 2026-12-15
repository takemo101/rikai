// フローのページ（F77）の HTTP：`GET /api/page/<topic>/<page>/<版>` は `{ kind: 'flow', flow }`（保存した文字を `readFlow` で読み直した検査済みの形）・
// Markdown は `{ markdown }`・HTML は `{ kind: 'html', html }`（変わらない）。`/appframe/…` は、フローを断る（HTML の枠・html-app の枠の、どちらも 404）。フローのページを、Markdown として返さない。資料は、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type AppType, createApp } from '../../src/server/app';
import { readFlow, serializeFlow } from '../../src/shared/flow';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';
import { PUBLIC_DIR } from './http-helpers';

const PORT = 4323;
const TOKEN = 'c'.repeat(48);
const HOST = `127.0.0.1:${PORT}`;

const FLOW = {
  direction: 'TB',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', summary: '要約', tag: '担当', tone: 'info', page: 'sub' },
    { id: 'b', kind: 'end', title: '終わり' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'つづく' }],
};

let p: Project;
let app: AppType;
beforeEach(() => {
  p = tempProject();
  app = createApp({ store: p.store, token: TOKEN, port: PORT, publicDir: PUBLIC_DIR, actions: p.actions });
  // v1：子ページのない版（new は、ページが root だけ）。v2：子ページ（Markdown）を足して、カードから指す版
  p.store.newTopic(
    'fl',
    'フロー',
    '試験',
    JSON.stringify({ ...FLOW, cards: FLOW.cards.map(({ page: _page, ...c }) => c) }),
    'flow',
  );
  p.agent.cmdApply('fl', {
    pages: [{ id: 'sub', title: '子', markdown: '# 子\n\n```html-app\n<b>1</b>\n```\n' }],
    revisions: [{ page: 'root', flow: FLOW }],
  });
  makeTopic(p, 'md');
  p.store.newTopic('ht', '図解', '試験', '<!doctype html><p>図</p>', 'html');
});
afterEach(() => removeProject(p));

const call = (pth: string, authed = true): Promise<Response> =>
  Promise.resolve(
    app.request(`http://127.0.0.1:${PORT}${pth}`, {
      headers: { Host: HOST, ...(authed ? { 'x-rikai-token': TOKEN } : {}) },
    }),
  );

test('/api/page：フローのページは { kind: "flow", flow }（保存する形のフロー。座標は持たない）。保存した文字と、同じ内容', async () => {
  const r = await call('/api/page/fl/root/2');
  expect(r.status).toBe(200);
  const body = (await r.json()) as { kind: string; flow: unknown };
  expect(Object.keys(body)).toEqual(['kind', 'flow']);
  expect(body.kind).toBe('flow');
  const saved = fs.readFileSync(path.join(p.dir, '.rikai', 'fl', 'pages', 'root', 'v2.flow.json'), 'utf8');
  expect(body.flow).toEqual(readFlow(saved));
  expect(serializeFlow(body.flow as never)).toBe(saved); // 画面が、保存する文字を、そのまま作り直せる
  expect(JSON.stringify(body.flow)).not.toMatch(/"(x|y|pos|width|height)"/);
});

test('/api/page：Markdown・HTML のページは、いままでの形（キーが増えない）。子ページ（Markdown）も、フローの親と無関係に、Markdown', async () => {
  expect(await (await call('/api/page/md/root/1')).json()).toEqual({
    markdown: '# 題\n\n本文です。\n\n| 項目 | 値 |\n| --- | --- |\n| 有効期限 | 15分 |\n',
  });
  expect(await (await call('/api/page/ht/root/1')).json()).toEqual({ kind: 'html', html: '<!doctype html><p>図</p>' });
  const sub = (await (await call('/api/page/fl/sub/1')).json()) as Record<string, unknown>;
  expect(Object.keys(sub)).toEqual(['markdown']);
});

test('/api/page：合言葉がなければ 403。版が範囲外は 404。壊れた版のファイル（手で書き換えた）は、500（Markdown として返さない）', async () => {
  expect((await call('/api/page/fl/root/2', false)).status).toBe(403);
  expect((await call('/api/page/fl/root/3')).status).toBe(404);
  expect((await call('/api/page/fl/root/0')).status).toBe(404);
  fs.writeFileSync(path.join(p.dir, '.rikai', 'fl', 'pages', 'root', 'v2.flow.json'), '# Markdown のつもり\n');
  const r = await call('/api/page/fl/root/2');
  expect(r.status).toBe(500);
  expect(await r.text()).not.toContain('Markdown のつもり');
});

test('/api/page：手で書き換えた版でも、未知のキーは捨てて返す（読むときは、寛容に）', async () => {
  const file = path.join(p.dir, '.rikai', 'fl', 'pages', 'root', 'v2.flow.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.cards[0].x = 10;
  raw.zzz = '<script>alert(1)</script>';
  fs.writeFileSync(file, JSON.stringify(raw));
  const body = (await (await call('/api/page/fl/root/2')).json()) as { flow: unknown };
  expect(body.flow).toEqual(readFlow(serializeFlow(readFlow(JSON.stringify(FLOW)) as never)));
});

test('/appframe：フローのページは、HTML の枠（/page）も、html-app の枠（/<n>）も、404（フローのファイルを、HTML・Markdown として配らない）', async () => {
  expect((await call('/appframe/fl/root/2/page')).status).toBe(404);
  expect((await call('/appframe/fl/root/2/0')).status).toBe(404);
  // 手で書き換えた版（html-app のフェンスを含む）も、フローのページの枠としては配らない
  fs.writeFileSync(path.join(p.dir, '.rikai', 'fl', 'pages', 'root', 'v2.flow.json'), '```html-app\n<b>1</b>\n```\n');
  expect((await call('/appframe/fl/root/2/0')).status).toBe(404);
  // 子ページ（Markdown）の html-app の枠は、いままでどおり
  expect((await call('/appframe/fl/sub/1/0')).status).toBe(200);
  // HTML のページ：/page は 200・/0 は 404（変わらない）
  expect((await call('/appframe/ht/root/1/page')).status).toBe(200);
  expect((await call('/appframe/ht/root/1/0')).status).toBe(404);
});

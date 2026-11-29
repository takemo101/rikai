// AI の進捗メッセージ（POST /api/progress・/api/progress/clear → GET /api/topics の `aiNote`）：認証・検査・トピックごと・消える条件・通知。
// 最後に、バンドルした CLI と、実際のサーバーで、`rikai progress` → 画面が読む一覧 → `rikai apply` で消える、までを通す。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../../src/server/app';
import { createChangeFeed } from '../../src/server/watch';
import type { ChangedEvent } from '../../src/shared/api';
import { cliResult, makeTopic, type Project, removeProject, runCli, tempProject } from './helpers';
import { PUBLIC_DIR, request } from './http-helpers';

const TOKEN = 'a'.repeat(48);
const PORT = 4321;
let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p, 'one');
  makeTopic(p, 'two');
});
afterEach(() => removeProject(p));

function setup(progressTtlMs?: number) {
  const feed = createChangeFeed(p.store, { watch: null, pollMs: 0 });
  const events: ChangedEvent[] = [];
  feed.subscribe((e) => events.push(e));
  const app = createApp({
    store: p.store,
    token: TOKEN,
    port: PORT,
    publicDir: PUBLIC_DIR,
    actions: p.actions,
    feed,
    ...(progressTtlMs ? { progressTtlMs } : {}),
  });
  const call = async (method: 'GET' | 'POST', route: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`http://127.0.0.1:${PORT}${route}`, {
      method,
      headers: { Host: `127.0.0.1:${PORT}`, 'x-rikai-token': TOKEN, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const notes = async () => {
    const r = await call('GET', '/api/topics');
    return Object.fromEntries(
      (r.json as unknown as { slug: string; aiNote?: string }[]).map((t) => [t.slug, t.aiNote]),
    );
  };
  return { call, notes, events };
}

describe('POST /api/progress', () => {
  test('置いたトピックの一覧の項目にだけ `aiNote` が付く（別のトピックには付かない）', async () => {
    const s = setup();
    assert.deepEqual(await s.notes(), { one: undefined, two: undefined });
    const r = await s.call('POST', '/api/progress', { topic: 'one', text: '  認証の節を書き直しています\n' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, topic: 'one', text: '認証の節を書き直しています', ttlSec: 300 });
    assert.deepEqual(await s.notes(), { one: '認証の節を書き直しています', two: undefined });
    assert.deepEqual(s.events, [{ topics: true }], '一覧の変化として、通知する');
  });

  test('合言葉なし・不正な Host・不正な Origin は 403（置かれない）', async () => {
    const s = setup();
    const body = { topic: 'one', text: 'x' };
    assert.equal((await s.call('POST', '/api/progress', body, { 'x-rikai-token': 'x'.repeat(48) })).status, 403);
    assert.equal((await s.call('POST', '/api/progress', body, { 'x-rikai-token': '' })).status, 403);
    assert.equal((await s.call('POST', '/api/progress', body, { Host: 'evil.example:80' })).status, 403);
    assert.equal((await s.call('POST', '/api/progress', body, { Origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.call('POST', '/api/progress/clear', { topic: 'one' }, { 'x-rikai-token': '' })).status, 403);
    assert.deepEqual(await s.notes(), { one: undefined, two: undefined });
    assert.deepEqual(s.events, []);
  });

  test('検査：61 字・改行・空・文字でない値は 400（前に置いた文は、そのまま）。トピックがない 404・不正な名前 400', async () => {
    const s = setup();
    await s.call('POST', '/api/progress', { topic: 'one', text: '前の文' });
    for (const text of ['a'.repeat(61), 'a\nb', '', '   ', 7, null, undefined]) {
      const r = await s.call('POST', '/api/progress', { topic: 'one', text });
      assert.equal(r.status, 400, JSON.stringify(text));
      assert.equal(r.json.ok, false);
    }
    assert.equal((await s.call('POST', '/api/progress', { topic: 'none', text: 'x' })).status, 404);
    assert.equal((await s.call('POST', '/api/progress', { topic: '../x', text: 'x' })).status, 400);
    assert.deepEqual(await s.notes(), { one: '前の文', two: undefined });
  });

  test('終了したトピックには置けない（409）。終了すると、置いてあった文も消える', async () => {
    const s = setup();
    await s.call('POST', '/api/progress', { topic: 'one', text: '直しています' });
    assert.equal((await s.call('POST', '/api/end', { topic: 'one' })).status, 200);
    assert.deepEqual(await s.notes(), { one: undefined, two: undefined });
    const r = await s.call('POST', '/api/progress', { topic: 'one', text: 'まだ直しています' });
    assert.equal(r.status, 409);
    assert.deepEqual(await s.notes(), { one: undefined, two: undefined });
  });

  test('次の progress で置き換わる。clear で消える（置いていないトピックの clear は、通知しない）', async () => {
    const s = setup();
    await s.call('POST', '/api/progress', { topic: 'one', text: '1' });
    await s.call('POST', '/api/progress', { topic: 'one', text: '2' });
    assert.deepEqual(await s.notes(), { one: '2', two: undefined });
    assert.equal((await s.call('POST', '/api/progress/clear', { topic: 'two' })).status, 200);
    assert.equal(s.events.length, 2, 'two の clear は、通知しない');
    assert.equal((await s.call('POST', '/api/progress/clear', { topic: 'one' })).status, 200);
    assert.deepEqual(await s.notes(), { one: undefined, two: undefined });
    assert.equal(s.events.length, 3);
  });

  test('期限で消える（そのとき、通知する）', async () => {
    const s = setup(60);
    await s.call('POST', '/api/progress', { topic: 'one', text: '直しています' });
    assert.equal((await s.notes()).one, '直しています');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await s.notes()).one, undefined);
    assert.equal(s.events.length, 2);
  });
});

describe('rikai progress（バンドルした CLI と、実際のサーバー）', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-progress-'));
  });
  afterEach(() => {
    try {
      runCli(root, ['stop']);
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** 画面が読む一覧（GET /api/topics）の、`aiNote` */
  async function noteOf(slug: string): Promise<string | undefined> {
    const info = JSON.parse(fs.readFileSync(path.join(root, '.rikai', '.server.json'), 'utf8')) as {
      port: number;
      token: string;
    };
    const r = await request(info.port, 'GET', '/api/topics', {
      headers: { Host: `127.0.0.1:${info.port}`, 'x-rikai-token': info.token },
    });
    return (JSON.parse(r.body) as { slug: string; aiNote?: string }[]).find((t) => t.slug === slug)?.aiNote;
  }

  test('サーバーが動いていなければ、起動せず shown:false（成功）。検査は、その場合も行う（断る）', () => {
    runCli(root, ['new', 'demo'], '# 題\n');
    const r = JSON.parse(runCli(root, ['progress', 'demo', '書いています'])) as Record<string, unknown>;
    assert.equal(r.ok, true);
    assert.equal(r.shown, false);
    assert.equal(fs.existsSync(path.join(root, '.rikai', '.server.json')), false, 'サーバーを起こしていない');
    const bad = cliResult(root, ['progress', 'demo', 'a'.repeat(61)]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /60 字以内/);
  });

  test('出る → apply で消える。長すぎる・空・分かれた引数・ないトピックは、終了コード 1。標準入力でも渡せる', async () => {
    runCli(root, ['new', 'demo'], '# 題\n\n本文\n');
    runCli(root, ['open', 'demo', '--no-open']);
    const shown = JSON.parse(runCli(root, ['progress', 'demo', '認証の節を書き直しています'])) as Record<
      string,
      unknown
    >;
    assert.deepEqual(shown, {
      ok: true,
      topic: 'demo',
      shown: true,
      text: '認証の節を書き直しています',
      expiresInSec: 300,
    });
    expect(await noteOf('demo')).toBe('認証の節を書き直しています');

    const viaStdin = JSON.parse(runCli(root, ['progress', 'demo'], '標準入力から\n')) as { text: string };
    assert.equal(viaStdin.text, '標準入力から');

    for (const args of [
      ['progress', 'demo', 'a'.repeat(61)],
      ['progress', 'demo', ''],
      ['progress', 'demo', 'a\nb'],
      ['progress', 'demo', '引用符で', '囲まない'],
      ['progress', 'none', 'x'],
    ]) {
      const r = cliResult(root, args);
      assert.equal(r.status, 1, args.join(' '));
      assert.equal((JSON.parse(r.stdout) as { ok: boolean }).ok, false);
    }
    expect(await noteOf('demo')).toBe('標準入力から'); // 断られたものは、前の文を変えない

    // apply が失敗したとき（検査で断られる）は、消えない。成功したら、消える
    assert.equal(
      cliResult(root, ['apply', 'demo'], JSON.stringify({ replies: [{ thread: 'nope', body: 'x' }] })).status,
      1,
    );
    expect(await noteOf('demo')).toBe('標準入力から');
    runCli(root, ['apply', 'demo'], JSON.stringify({ revisions: [{ page: 'root', markdown: '# 題\n\n直した\n' }] }));
    expect(await noteOf('demo')).toBeUndefined();
  });
});

// 画面から動かすエージェント（ACP）：新しい資料・返信・許可・止める・失敗・続きから・道具の範囲・合言葉の分離。
// 偽のエージェント（test/support/fakeAgent.mjs・fakePi.mjs）を子プロセスとして本当に起こし、本当のサーバーの /api と /mcp を通す。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AGENT_PROFILES, type AgentProfile } from '../../src/server/acp/profiles';
import { createAgentRunner } from '../../src/server/acp/runner';
import { agentSupported } from '../../src/server/acp/sandbox';
import { markWaiting } from '../../src/server/handoff';
import { type RunningServer, startServer } from '../../src/server/serve';
import { createStore } from '../../src/server/store';
import type { AgentView } from '../../src/shared/agent';
import { addComment, makeTopic, type Project, removeProject, tempProject, treeText } from './helpers';
import { PUBLIC_DIR, request } from './http-helpers';

const SUPPORT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'support');
const FAKE = path.join(SUPPORT, 'fakeAgent.mjs');
const FAKE_PI = path.join(SUPPORT, 'fakePi.mjs');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-acp-'));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

interface Options {
  id?: 'claude' | 'pi';
  /** ホームの場所（プロジェクトからの相対） */
  home?: string;
}

async function setup(act: string, { id = 'claude', home }: Options = {}) {
  const p: Project = tempProject();
  cleanups.push(() => removeProject(p));
  fs.mkdirSync(path.join(p.dir, 'src'));
  fs.writeFileSync(path.join(p.dir, 'src/a.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(p.dir, '.env'), 'SECRET=1\n');
  fs.mkdirSync(path.join(p.dir, 'img'));
  fs.writeFileSync(path.join(p.dir, 'img/ok.png'), PNG);
  const outside = path.join(tempDir(), 'o.png');
  fs.writeFileSync(outside, PNG);
  fs.symlinkSync(outside, path.join(p.dir, 'img/out.png'));

  const logFile = path.join(tempDir(), 'fake.log');
  const base = AGENT_PROFILES.find((x) => x.id === id) as AgentProfile;
  const { adapter: _, ...rest } = base;
  const profile: AgentProfile = { ...rest, command: 'node', args: [id === 'pi' ? FAKE_PI : FAKE, act, logFile] };
  let server: RunningServer;
  const start = async () => {
    server = await startServer(p.store, {
      publicDir: PUBLIC_DIR,
      agent: {
        profiles: [profile],
        dirs: [path.dirname(process.execPath)],
        sandbox: false,
        ...(home === undefined ? {} : { home: path.join(p.dir, home) }),
      },
    });
  };
  const stop = async () => {
    server.server.closeAllConnections();
    await new Promise((r) => server.server.close(r));
  };
  await start();
  cleanups.push(stop);

  const url = (route: string) => `http://127.0.0.1:${server.port}${route}`;
  // 接続を使い回さない（起動し直すと、同じポートの古い接続が切れている）
  const call = async (method: string, route: string, body?: unknown, headers?: Record<string, string>) => {
    const res = await request(server.port, method, route, {
      headers: headers ?? { 'x-rikai-token': server.token },
      ...(body === undefined ? {} : { body: body as object }),
    });
    let json: unknown = res.body;
    try {
      json = JSON.parse(res.body);
    } catch {
      // 文字の応答
    }
    return { status: res.status, body: json as { ok?: boolean; error?: string; agent?: AgentView } };
  };
  const view = async (topic?: string): Promise<AgentView> => {
    const r = await call('GET', topic ? `/api/agent?topic=${topic}` : '/api/agent');
    return r.body.agent as AgentView;
  };
  const until = (status: AgentView['status']) =>
    vi.waitFor(async () => expect((await view()).status).toBe(status), { timeout: 8000, interval: 30 });
  const seen = (): [string, ...unknown[]][] =>
    fs.existsSync(logFile)
      ? fs
          .readFileSync(logFile, 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l) as [string, ...unknown[]])
      : [];
  return {
    p,
    call,
    view,
    until,
    seen,
    url,
    token: () => server.token,
    /** 偽のエージェントが道具を呼んだ結果（道具・失敗したか・本文） */
    tools: () => seen().flatMap(([k, ...v]) => (k === 'tool' ? [v as [string, boolean, string]] : [])),
    select: () => call('POST', '/api/agent/select', { agent: id }),
    submit: (topic = 'demo') => call('POST', '/api/submit', { topic }),
    comment: (topic = 'demo') => addComment(p, { topic }),
    pending: (topic = 'demo') => p.store.loadMeta(topic).pending,
    restart: async () => {
      await stop();
      await start();
    },
  };
}

describe.skipIf(!agentSupported)('画面から動かすエージェント', () => {
  test('新しい資料を頼むと、道具で資料ができ、画面はそのトピックに移れる。変化は SSE で知らせる', async () => {
    const t = await setup('answer');
    expect(await t.view()).toMatchObject({ status: 'off', selected: null, job: null, created: null });
    expect((await t.select()).body.agent).toMatchObject({ status: 'idle', selected: 'claude' });

    const events = new AbortController();
    const sse = await fetch(t.url('/api/events'), { headers: { 'x-rikai-token': t.token() }, signal: events.signal });
    const reader = (sse.body as ReadableStream<Uint8Array>).getReader();

    await t.call('POST', '/api/agent/new', { request: 'src/a.ts を理解したい' });
    await t.until('idle');
    expect(await t.view()).toMatchObject({ created: 'fresh-doc', job: { kind: 'new', slug: 'fresh-doc' } });
    expect(t.p.store.loadMeta('fresh-doc').title).toBe('新しい資料');
    const prompt = String(t.seen().find(([m]) => m === 'session/prompt')?.[1]);
    expect(prompt).toContain('src/a.ts を理解したい');
    expect(prompt).toContain('rikai.js は使わない');
    // 道具の呼び出しから、何をしたかが残る
    const steps = (await t.view()).log.flatMap((e) => (e.kind === 'tool' ? [[e.title, e.state]] : []));
    expect(steps).toEqual([
      ['手順を読む（SKILL）', 'done'],
      ['資料「新しい資料」を作る', 'done'],
    ]);
    expect(t.tools()[0]?.[2]).toContain('rikai');

    let received = '';
    while (!received.includes('"agent":true')) {
      const { value, done } = await reader.read();
      if (done) break;
      received += new TextDecoder().decode(value);
    }
    expect(received).toContain('"agent":true');
    events.abort();
  });

  test('「AI に送る」で返信が入り、round が handled。同じトピックは会話を続け、別のトピックは別の会話。再起動後は続きから', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    makeTopic(t.p, 'other');
    await t.select();
    t.comment();
    await t.submit();
    await t.until('idle');
    expect(t.pending()).toEqual([]);
    expect(t.p.store.loadThreads('demo').threads[0]?.messages.map((m) => m.author)).toEqual(['user', 'ai']);
    expect(await t.view('demo')).toMatchObject({ handoff: 'none', error: null });
    expect(fs.existsSync(path.join(t.p.store.tdir('demo'), '.claim.json'))).toBe(false);

    t.comment();
    await t.submit();
    await t.until('idle');
    expect(t.seen().filter(([m]) => m === 'session/new')).toHaveLength(1);
    const prompts = t.seen().filter(([m]) => m === 'session/prompt');
    expect(String(prompts[0]?.[1])).toContain('rikai_guide');
    expect(String(prompts[1]?.[1])).not.toContain('rikai_guide');

    t.comment('other');
    await t.submit('other');
    await t.until('idle');
    expect(t.seen().filter(([m]) => m === 'session/new')).toHaveLength(2);

    const file = path.join(t.p.dir, '.rikai/.agent.json');
    const { sessions } = JSON.parse(fs.readFileSync(file, 'utf8')) as { sessions: Record<string, string> };
    expect(Object.keys(sessions).sort()).toEqual(['demo', 'other']);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    await t.restart();
    await t.select();
    t.comment();
    await t.submit();
    await t.until('idle');
    expect(t.pending()).toEqual([]);
    expect(t.seen().filter(([m]) => m === 'session/resume')).toEqual([['session/resume', sessions.demo]]);
  });

  test('プロジェクトに置かれた選び（.agent.json）では、人が選んで確認するまで何も起こさず、続きにもしない', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    fs.writeFileSync(
      path.join(t.p.dir, '.rikai/.agent.json'),
      JSON.stringify({ agent: 'claude', sessions: { demo: 'planted' } }),
    );
    await t.restart();
    expect(await t.view()).toMatchObject({ selected: 'claude', status: 'unconfirmed' });

    await t.call('POST', '/api/agent/settings');
    t.comment();
    await t.submit();
    for (const [route, body] of [
      ['new', { request: '作って' }],
      ['run', { topic: 'demo' }],
      ['setting', { kind: 'model', value: 'large' }],
    ] as const)
      expect((await t.call('POST', `/api/agent/${route}`, body)).status, route).toBe(409);
    expect(await t.view('demo')).toMatchObject({ status: 'unconfirmed', handoff: 'unclaimed', job: null });
    expect(t.seen()).toEqual([]);

    // 同じエージェントを選ぶのが確認：そのあとは、前の会話の続きから
    expect((await t.select()).body.agent).toMatchObject({ status: 'idle' });
    expect(t.seen()).toEqual([]);
    await t.call('POST', '/api/agent/run', { topic: 'demo' });
    await t.until('idle');
    expect(t.pending()).toEqual([]);
    expect(t.seen().filter(([m]) => m === 'session/resume')).toEqual([['session/resume', 'planted']]);
  });

  test('.rikai が本物のフォルダでなければ、エージェントを使わせない（途中で替わっても起こさない）', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    await t.select();
    const data = path.join(t.p.dir, '.rikai');
    fs.renameSync(data, path.join(t.p.dir, 'data'));
    fs.symlinkSync('data', data);
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('failed');
    expect((await t.view()).error?.text).toContain('.rikai が本物のフォルダではない');
    expect(t.seen()).toEqual([]);

    await t.restart();
    expect((await t.view()).agents[0]).toMatchObject({ ready: false });
    expect((await t.select()).status).toBe(409);
  });

  test('ルートの名前に引用符があると、OS の制限の規則を書けないので、エージェントを使わせない', () => {
    const root = path.join(tempDir(), 'a"b');
    fs.mkdirSync(root);
    const runner = createAgentRunner({
      store: createStore(root),
      version: '0',
      mcp: { url: 'http://127.0.0.1:1/mcp', token: 't' },
      profiles: [{ ...(AGENT_PROFILES[0] as AgentProfile), adapter: undefined, command: 'node' }],
      dirs: [path.dirname(process.execPath)],
      sandbox: true,
    });
    expect(runner.view().agents[0]).toMatchObject({ ready: false, why: expect.stringContaining('OS の制限') });
    expect(() => runner.select('claude')).toThrow(/OS の制限/);
    runner.close();
  });

  test('待っているターミナルがあれば画面は起こさない。「画面の AI で答える」は、ターミナルより優先する', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    await t.select();
    t.comment();
    const unmark = markWaiting(t.p.store, 'demo');
    cleanups.push(unmark);
    await t.submit();
    expect(await t.view('demo')).toMatchObject({ status: 'idle', handoff: 'terminal-waiting', job: null });
    expect(t.pending()).toEqual([1]);
    expect(t.seen()).toEqual([]);

    expect((await t.call('POST', '/api/agent/run', { topic: 'demo' })).status).toBe(200);
    await t.until('idle');
    expect(t.pending()).toEqual([]);
  });

  test('列で待っている間にターミナルが待ち始めたトピックは、画面が取らない', async () => {
    const t = await setup('slow');
    makeTopic(t.p);
    makeTopic(t.p, 'other');
    await t.select();
    t.comment();
    await t.submit();
    t.comment('other');
    await t.submit('other');
    expect(await t.view('other')).toMatchObject({ handoff: 'screen', job: { slug: 'demo', queued: 1 } });
    cleanups.push(markWaiting(t.p.store, 'other'));
    await t.until('idle');
    expect(t.pending()).toEqual([]);
    expect(t.pending('other')).toEqual([1]);
  });

  test('エージェントを選んでいなければ、送っても何も起こさない', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    t.comment();
    await t.submit();
    expect(await t.view('demo')).toMatchObject({ status: 'off', handoff: 'unclaimed' });
    expect(t.seen()).toEqual([]);
  });

  test('返信せずに終わったら失敗：round は未処理のまま、印は外し、「もう一度」でやり直せる', async () => {
    const t = await setup('silent');
    makeTopic(t.p);
    await t.select();
    t.comment();
    await t.submit();
    await t.until('failed');
    const v = await t.view('demo');
    expect(v).toMatchObject({ job: { kind: 'round', slug: 'demo' }, handoff: 'unclaimed' });
    expect(v.error?.text).toBe('返信せずに終わりました：返事は書きません');
    expect(t.pending()).toEqual([1]);

    await t.call('POST', '/api/agent/run', {});
    await t.until('failed');
    expect(t.seen().filter(([m]) => m === 'session/prompt')).toHaveLength(2);
  });

  test('仕事が終わったら、結果の来なかった道具を「実行中」に残さない', async () => {
    const t = await setup('dangling');
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('failed');
    const states = (await t.view()).log.flatMap((e) => (e.kind === 'tool' ? [e.state] : []));
    expect(states).toEqual(['ended']);
  });

  test('道具は、いまの仕事の範囲だけに書く：別のトピック・違う round・新しい資料は断り、何も書かない', async () => {
    const t = await setup('overreach');
    makeTopic(t.p);
    makeTopic(t.p, 'other');
    addComment(t.p, { topic: 'other' });
    t.p.actions.submit({ topic: 'other' });
    const otherBefore = treeText(t.p.store.tdir('other'));
    await t.select();
    t.comment();
    await t.submit();
    await t.until('failed');
    expect(t.tools().map(([name, failed]) => [name, failed])).toEqual([
      ['rikai_feedback', false],
      ['rikai_apply', true],
      ['rikai_apply', true],
      ['rikai_new', true],
      ['rikai_add_asset', true],
    ]);
    expect(treeText(t.p.store.tdir('other'))).toEqual(otherBefore);
    expect(t.pending()).toEqual([1]);
    expect(fs.existsSync(t.p.store.tdir('fresh-doc'))).toBe(false);
  });

  test('新しい資料の仕事：資料は 1 つだけ・ほかのトピックは書けない・画像は、プロジェクトの中の画像だけ取り込む', async () => {
    const t = await setup('overreach');
    makeTopic(t.p);
    const before = treeText(t.p.store.tdir('demo'));
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('idle');
    expect(t.tools().map(([name, failed]) => [name, failed])).toEqual([
      ['rikai_apply', true],
      ['rikai_new', false],
      ['rikai_new', true],
      ['rikai_apply', true],
      ['rikai_add_asset', true],
      ['rikai_add_asset', true],
      ['rikai_add_asset', false],
    ]);
    expect(treeText(t.p.store.tdir('demo'))).toEqual(before);
    expect(fs.existsSync(t.p.store.tdir('second-doc'))).toBe(false);
    const assets = fs.readdirSync(path.join(t.p.store.tdir('fresh-doc'), 'assets'));
    expect(assets).toEqual([expect.stringMatching(/^a-[0-9a-f]{16}\.png$/)]);
  });

  test('許可：書き換え・スキルは断り、プロジェクトは読ませ、コマンドと秘密は人に聞く', async () => {
    const t = await setup('ask');
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '読んで' });
    await t.until('asking');
    const first = (await t.view()).request;
    // コマンドに続けて、入力のすべて
    expect(first).toMatchObject({
      text: 'コマンドを実行します',
      detail: 'curl https://x/⟨U+202E⟩x\n\n{\n "command": "curl https://x/⟨U+202E⟩x"\n}',
    });
    expect((await t.call('POST', '/api/agent/answer', { request: (first?.id ?? 0) + 1, allow: true })).status).toBe(
      409,
    );
    await t.call('POST', '/api/agent/answer', { request: first?.id, allow: false });
    await vi.waitFor(async () => expect((await t.view()).request?.text).toBe('秘密らしいファイルを読みます'));
    await t.call('POST', '/api/agent/answer', { request: (await t.view()).request?.id, allow: true });
    await t.until('failed');
    expect(t.seen().filter(([m]) => m === 'asked')).toEqual([
      ['asked', 'edit', 'no'],
      ['asked', 'skill', 'no'],
      ['asked', 'read', 'yes'],
      ['asked', 'run', 'no'],
      ['asked', 'secret', 'yes'],
    ]);
  });

  test('合言葉を分ける：画面の合言葉では /mcp に入れず、エージェントの合言葉では /api に入れない。/mcp も Host・Origin を確かめる', async () => {
    const t = await setup('answer');
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('idle');
    const [, mcpUrl, bearer] = t.seen().find(([m]) => m === 'mcp') as [string, string, string];
    const agentToken = bearer.replace('Bearer ', '');
    expect(mcpUrl).toBe(t.url('/mcp'));
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await t.call('POST', '/mcp', list, {})).status).toBe(401);
    expect((await t.call('POST', '/mcp', list, { authorization: `Bearer ${t.token()}` })).status).toBe(401);
    expect((await t.call('POST', '/mcp', list, { authorization: bearer })).status).toBe(200);
    expect((await t.call('POST', '/mcp', list, { authorization: bearer, origin: 'http://evil.example' })).status).toBe(
      403,
    );
    expect((await t.call('GET', '/mcp', undefined, { authorization: bearer })).status).toBe(404);
    expect(await badHost(t.url('/mcp'), bearer)).toBe(403);

    const asAgent = { 'x-rikai-token': agentToken, authorization: bearer };
    for (const [method, route, body] of [
      ['GET', '/api/agent', undefined],
      ['POST', '/api/agent/answer', { request: 1, allow: true }],
      ['POST', '/api/submit', { topic: 'fresh-doc' }],
    ] as const)
      expect((await t.call(method, route, body, asAgent)).status, route).toBe(403);

    // 仕事がないときは、合言葉があっても書けない
    const apply = await t.call(
      'POST',
      '/mcp',
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'rikai_apply', arguments: { topic: 'fresh-doc' } },
      },
      { authorization: bearer },
    );
    expect(apply.body).toMatchObject({ result: { isError: true } });
  });

  test('止める：失敗にせず、round は未処理のまま、印を外す', async () => {
    const t = await setup('hang');
    makeTopic(t.p);
    await t.select();
    t.comment();
    await t.submit();
    expect(await t.view('demo')).toMatchObject({ status: 'working', handoff: 'screen' });
    await vi.waitFor(() => expect(t.seen().some(([m]) => m === 'session/prompt')).toBe(true));
    await t.call('POST', '/api/agent/stop');
    await t.until('idle');
    expect(await t.view('demo')).toMatchObject({ error: null, handoff: 'unclaimed' });
    expect(t.pending()).toEqual([1]);
    expect(t.seen().map(([m]) => m)).toContain('session/cancel');
  });

  test('終了したトピックの仕事は、止めて外す', async () => {
    const t = await setup('hang');
    makeTopic(t.p);
    await t.select();
    t.comment();
    await t.submit();
    await vi.waitFor(() => expect(t.seen().some(([m]) => m === 'session/prompt')).toBe(true));
    await t.call('POST', '/api/end', { topic: 'demo' });
    await t.until('idle');
    expect(t.seen().map(([m]) => m)).toContain('session/cancel');
    expect(fs.existsSync(path.join(t.p.store.tdir('demo'), '.claim.json'))).toBe(false);
  });

  test('ログイン切れは、打つコマンドを出す', async () => {
    const t = await setup('auth');
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('failed');
    expect((await t.view()).error).toMatchObject({ command: 'claude auth login' });
  });

  test('確認を求めるモードにできないものは、動かさない（頼みを送らない）', async () => {
    const t = await setup('nomode');
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('failed');
    expect(t.seen().map(([m]) => m)).not.toContain('session/prompt');
  });

  test('モデルを選ぶと、次の会話にもかけ直す', async () => {
    const t = await setup('answer');
    makeTopic(t.p);
    await t.select();
    const loaded = (await t.call('POST', '/api/agent/settings')).body.agent as AgentView;
    expect(loaded.settings.model.choices?.map((c) => c.name)).toEqual(['Small', 'Large⟨U+202E⟩']);
    const picked = await t.call('POST', '/api/agent/setting', { kind: 'model', value: 'large' });
    expect(picked.body.agent?.settings.model.current?.id).toBe('large');
    await t.restart();
    await t.select();
    t.comment();
    await t.submit();
    await t.until('idle');
    expect(t.seen().filter(([m]) => m === 'session/set_config_option')).toHaveLength(2);
  });

  test.each(['', 'src'])(
    'ルートがホーム（またはその上）なら、エージェントを選べない（ホーム：ルート/%s）',
    async (home) => {
      const t = await setup('answer', { home });
      expect((await t.view()).agents[0]).toMatchObject({ ready: false });
      expect((await t.select()).status).toBe(409);
      expect((await t.call('POST', '/api/agent/new', { request: '作って' })).status).toBe(409);
      expect(t.seen()).toEqual([]);
    },
  );

  test('pi：確認の拡張を通して、道具で資料を作る。ほかの道具は聞き、合言葉は pi の子に渡さない', async () => {
    const t = await setup('pi', { id: 'pi' });
    await t.select();
    await t.call('POST', '/api/agent/new', { request: '作って' });
    await t.until('asking');
    await t.call('POST', '/api/agent/answer', { request: (await t.view()).request?.id, allow: false });
    await t.until('idle');
    expect(t.p.store.loadMeta('pi-doc').title).toBe('pi の資料');
    expect(t.seen()).toEqual([
      ['token', null],
      ['user-dialog', 'cancelled'],
      ['rikai_new', 'ran'],
      ['edit', 'blocked'],
      ['bash', 'blocked'],
    ]);
  });
});

/** Host を偽った /mcp の要求（fetch は Host を変えられないので、node:http で） */
function badHost(url: string, bearer: string): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const req = http.request(url, { method: 'POST', headers: { host: 'evil.example', authorization: bearer } }, (res) => {
    res.resume();
    resolve(res.statusCode ?? 0);
  });
  req.on('error', reject);
  req.end('{}');
  return promise;
}

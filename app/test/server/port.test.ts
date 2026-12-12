// プロジェクトごとの、決まったポート：同じ（realpath した）ルートは、同じ候補・範囲の内・使われていれば次の番号・すべて使われていれば空きポート・
// EADDRINUSE 以外のエラーは握り潰さない。使われている（塞がれた）ポートへは、合言葉を送らない（rikai open）。127.0.0.1 の、実際のソケットで試す。
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'vitest';
import { PORT_MAX, PORT_MIN, PORT_TRIES, portCandidates } from '../../src/server/port';
import { listenFirstFree, startServer } from '../../src/server/serve';
import { createStore } from '../../src/server/store';
import { runCli } from './helpers';
import { PUBLIC_DIR, request } from './http-helpers';

// ---------------------------------------------------------------- 後片付けと道具

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function tempDir(prefix = 'rikai-port-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** ポートを塞ぐ（127.0.0.1）。0 なら、OS が選ぶ。すでに、ほかが使っていれば（EADDRINUSE）、塞がれているので、null */
function squat(port: number): Promise<net.Server | null> {
  const { promise, resolve, reject } = Promise.withResolvers<net.Server | null>();
  const s = net.createServer();
  s.once('error', (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? resolve(null) : reject(e)));
  s.listen(port, '127.0.0.1', () => resolve(s));
  cleanups.push(() => s.close());
  return promise;
}
const portOf = (s: net.Server | http.Server): number => (s.address() as AddressInfo).port;

/** いま使われていない（127.0.0.1 で待ち受けられる）ポートか */
async function isFree(port: number): Promise<boolean> {
  const s = await squat(port);
  s?.close();
  return s !== null;
}

/** サーバーを閉じて、ポートが手放されるまで待つ */
function closed(s: net.Server): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  s.close(() => resolve());
  return promise;
}

/** 空いているポートを 1 つ（取って、すぐ閉じる。試験のための、ごく短い隙間） */
async function freePort(): Promise<number> {
  const s = (await squat(0)) as net.Server;
  const port = portOf(s);
  await closed(s);
  return port;
}

/** 候補の 8 つが、すべて空いている、一時のルート（ほかのプロセスが、たまたま使っている番号に当たらないように、選び直す） */
async function freeRoot(): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const dir = tempDir();
    const ports = portCandidates(fs.realpathSync.native(dir));
    if ((await Promise.all(ports.map(isFree))).every(Boolean)) return dir;
  }
  throw new Error('候補のポートが、すべて空いているルートが見つからない');
}

interface Started {
  port: number;
  token: string;
  /** 接続を切って閉じ、ポートが手放されるまで待つ */
  close(): Promise<void>;
}
async function start(dir: string): Promise<Started> {
  const store = createStore(dir);
  const s = await startServer(store, { publicDir: PUBLIC_DIR });
  const started: Started = {
    port: s.port,
    token: s.token,
    close() {
      s.server.closeAllConnections();
      return closed(s.server);
    },
  };
  cleanups.push(() => void started.close());
  return started;
}

const ping = (s: Started, token = s.token) =>
  request(s.port, 'GET', '/api/ping', { headers: { 'x-rikai-token': token } });

// ---------------------------------------------------------------- 候補の計算（純粋）

test('portCandidates：決まった値（変えると、利用者のブラウザの設定が、すべて引き継がれなくなる）。範囲の端で巡る', () => {
  // sha256 の先頭 4 バイト（上位が先）を数にして、12768（20000〜32767）で割った余り。値は、別の実装（Python の hashlib）で求めた
  assert.deepEqual(portCandidates('/tmp/rikai-demo'), [21021, 21022, 21023, 21024, 21025, 21026, 21027, 21028]);
  assert.equal(portCandidates('/Users/someone/project')[0], 21498);
  assert.equal(portCandidates('/tmp/a')[0], 29162);
  assert.deepEqual(portCandidates('/wrap/21469'), [32765, 32766, 32767, 20000, 20001, 20002, 20003, 20004]);
});

test('portCandidates：どのパスでも、8 個・すべて 20000〜32767・重ならない。同じパスは同じ。違うパスは、ほぼ違う', () => {
  const firsts = new Set<number>();
  for (let i = 0; i < 500; i++) {
    const root = `/tmp/rikai-sample/project-${i}`;
    const ports = portCandidates(root);
    assert.equal(ports.length, PORT_TRIES);
    assert.equal(new Set(ports).size, PORT_TRIES);
    for (const p of ports) assert.ok(Number.isInteger(p) && p >= PORT_MIN && p <= PORT_MAX, `${root}: ${p}`);
    assert.deepEqual(portCandidates(root), ports);
    firsts.add(ports[0] as number);
  }
  // 500 個を 12768 に散らすと、重なりは 10 件ほど（誕生日の計算）。決まった入力なので、結果も決まっている
  assert.ok(firsts.size >= 480, `500 個のパスの、最初のポートの種類：${firsts.size}`);
});

// ---------------------------------------------------------------- 待ち受け（使われていれば、次・最後は空きポート）

test('listenFirstFree：使われていれば、次の番号。最初が空いていれば、それ', async () => {
  const held = (await squat(0)) as net.Server;
  const [a, b] = [portOf(held), await freePort()];
  const server = http.createServer();
  cleanups.push(() => server.close());
  assert.equal(await listenFirstFree(server, [a, b]), b, '使われている a を飛ばして、b');
  assert.equal(portOf(server), b);
  assert.equal((server.address() as AddressInfo).address, '127.0.0.1');

  const free = await freePort();
  const first = http.createServer();
  cleanups.push(() => first.close());
  assert.equal(await listenFirstFree(first, [free, b]), free, '最初が空いていれば、最初');
});

test('listenFirstFree：すべて使われていれば、OS が選ぶ空きポートで、起動する（失敗しない）', async () => {
  const held = await Promise.all([squat(0), squat(0), squat(0)]);
  const ports = held.map((s) => portOf(s as net.Server));
  const server = http.createServer((_, res) => res.end('ok'));
  cleanups.push(() => server.close());
  const port = await listenFirstFree(server, ports);
  assert.ok(port > 0 && !ports.includes(port));
  assert.equal(portOf(server), port);
  const r = await request(port, 'GET', '/', {});
  assert.equal(r.status, 200);
});

test('listenFirstFree：EADDRINUSE 以外のエラーは、握り潰さない（次の番号も、空きポートも、試さない）', async () => {
  // 権限の不足（EACCES）を、待ち受けの失敗として出す偽のサーバー
  const calls: number[] = [];
  const fake = new EventEmitter() as EventEmitter & { listen(port: number): void };
  fake.listen = (port) => {
    calls.push(port);
    queueMicrotask(() => fake.emit('error', Object.assign(new Error('listen EACCES'), { code: 'EACCES' })));
  };
  await assert.rejects(
    listenFirstFree(fake as unknown as http.Server, [21000, 21001]),
    (e: NodeJS.ErrnoException) => e.code === 'EACCES',
  );
  assert.deepEqual(calls, [21000], '最初の失敗で止まる');
  assert.equal(fake.listenerCount('error'), 0, '失敗したあとに、リスナーを残さない');
  assert.equal(fake.listenerCount('listening'), 0);

  // 実物でも：範囲外のポートは、投げられる（0 にも、次の番号にも、回さない）
  const server = http.createServer();
  await assert.rejects(
    listenFirstFree(server, [70000, await freePort()]),
    (e: NodeJS.ErrnoException) => e.code === 'ERR_SOCKET_BAD_PORT',
  );
  assert.equal(server.listening, false);
});

// ---------------------------------------------------------------- startServer（実際のストア・ルート）

test('startServer：同じプロジェクトは、起こし直しても同じポート（20000〜32767）。合言葉は、起動ごとに変わり、古い合言葉は通らない', async () => {
  const dir = await freeRoot();
  const first = await start(dir);
  assert.equal(first.port, portCandidates(fs.realpathSync.native(dir))[0], '決まったポートで起動する');
  assert.ok(first.port >= PORT_MIN && first.port <= PORT_MAX);
  assert.equal((await ping(first)).status, 200);
  await first.close();

  const second = await start(dir);
  assert.equal(second.port, first.port, '同じポート（同じオリジン）');
  assert.notEqual(second.token, first.token, '合言葉は、ポートが同じでも、起動ごとに作る');
  assert.equal((await ping(second)).status, 200);
  assert.equal((await ping(second, first.token)).status, 403, '前の起動の合言葉は、通らない');
});

test('startServer：ルートの経路が違っても（シンボリックリンク）、実体が同じなら同じポート。違うプロジェクトは、同時に違うポート', async () => {
  const dir = await freeRoot();
  const link = path.join(tempDir(), 'via-link');
  fs.symlinkSync(dir, link);
  const viaLink = await start(link);
  assert.equal(viaLink.port, portCandidates(fs.realpathSync.native(dir))[0], 'realpath で決める');
  await viaLink.close();
  const direct = await start(dir);
  assert.equal(direct.port, viaLink.port);

  const other = await start(await freeRoot());
  assert.notEqual(other.port, direct.port);
  assert.equal((await ping(other)).status, 200);
  assert.equal((await ping(direct)).status, 200);
});

test('startServer：決まったポートが使われていれば、次の番号。8 個すべてが使われていれば、空きポートで起動する', async () => {
  const dir = await freeRoot();
  const ports = portCandidates(fs.realpathSync.native(dir));
  await squat(ports[0] as number);
  const next = await start(dir);
  assert.equal(next.port, ports[1], '次の番号');
  assert.equal((await ping(next)).status, 200);

  await Promise.all(ports.slice(2).map(squat)); // 残りも塞ぐ（ports[1] は、next が持っている）
  const random = await start(dir);
  assert.ok(!ports.includes(random.port), `候補の外の空きポート：${random.port}`);
  assert.equal((await ping(random)).status, 200, '起動は、失敗しない');
});

test('startServer：同じプロジェクトを、同時に 10 個起こしても、すべて起動する（ポートは重ならない。決まったポートの取り合いで、失敗しない）', async () => {
  const dir = await freeRoot();
  const all = await Promise.all(Array.from({ length: PORT_TRIES + 2 }, () => start(dir)));
  assert.equal(new Set(all.map((s) => s.port)).size, all.length, 'ポートは、すべて違う');
  assert.equal(new Set(all.map((s) => s.token)).size, all.length);
  const ports = portCandidates(fs.realpathSync.native(dir));
  assert.equal(
    all.filter((s) => ports.includes(s.port)).length,
    PORT_TRIES,
    '候補の 8 個は、使い切る。残りは、空きポート',
  );
  for (const s of all) assert.equal((await ping(s)).status, 200);
});

// ---------------------------------------------------------------- 塞がれたポートに、合言葉を送らない（rikai open）

/** 127.0.0.1 の、決まったポートを塞ぐ、偽のサーバー。来た要求（パスと合言葉）を、すべて記録する。/api/ping には、200 で答える（本物に見せる） */
async function fakeServerAt(port: number): Promise<{ requests: Array<{ url?: string; token?: string }> }> {
  const requests: Array<{ url?: string; token?: string }> = [];
  const s = http.createServer((req, res) => {
    requests.push({ url: req.url, token: req.headers['x-rikai-token'] as string | undefined });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  s.once('error', reject);
  s.listen(port, '127.0.0.1', () => resolve());
  cleanups.push(() => s.close());
  await promise;
  return { requests };
}

interface ServerFile {
  pid: number;
  port: number;
  token: string;
}

/**
 * CLI を、非同期の子プロセスで動かす。同期（`runCli`）だと、この試験のプロセスが止まり、同じプロセスの偽のサーバーが答えられない
 * （疎通の確認が、答えのないまま時間切れになって、「合言葉が、塞いでいる側に届いたか」を、確かめられない）
 */
function cliAsync(root: string, args: string[], input = ''): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = cp.execFile(
    process.execPath,
    [process.env.RIKAI_CLI as string, ...args, '--root', root],
    { encoding: 'utf8', env: { ...process.env, NO_OPEN: '1' } },
    (err, stdout) => (err ? reject(err) : resolve(stdout)),
  );
  child.stdin?.end(input);
  return promise;
}

async function openProject(root: string): Promise<{ url: string }> {
  await cliAsync(root, ['new', 'sq', '--title', '塞がれたポート'], '# 題\n\n作り物の本文です。\n');
  return JSON.parse(await cliAsync(root, ['open', 'sq', '--no-open'])) as { url: string };
}

test('rikai open：決まったポートが、ほかのプロセスに塞がれていても、そこへは、合言葉も何も送らない（.server.json は、自分が待ち受けに成功したポートだけ）', async () => {
  const root = await freeRoot();
  cleanups.push(() => {
    try {
      runCli(root, ['stop']);
    } catch {
      /* 起動に失敗していても、片付けを続ける */
    }
  });
  const squatted = portCandidates(fs.realpathSync.native(root))[0] as number;
  const fake = await fakeServerAt(squatted);

  const opened = await openProject(root);
  const info = JSON.parse(fs.readFileSync(path.join(root, '.rikai', '.server.json'), 'utf8')) as ServerFile;
  assert.notEqual(info.port, squatted, '塞がれたポートは、使わない（次の番号）');
  assert.equal(new URL(opened.url).port, String(info.port), '画面の URL は、自分が待ち受けているポート');
  assert.equal(new URL(opened.url).searchParams.get('t'), info.token);
  assert.deepEqual(fake.requests, [], '塞いでいるプロセスには、疎通の確認も、合言葉も、届かない');
  assert.equal(
    (await request(info.port, 'GET', '/api/ping', { headers: { 'x-rikai-token': info.token } })).status,
    200,
  );
});

test('rikai open：終わったサーバーの .server.json（強制終了で残った）が、いま別のプロセスに塞がれたポートを指していても、そこへ合言葉を送らない。作り直して起動する', async () => {
  const root = await freeRoot();
  cleanups.push(() => {
    try {
      runCli(root, ['stop']);
    } catch {
      /* 片付けを続ける */
    }
  });
  const squatted = portCandidates(fs.realpathSync.native(root))[0] as number;
  const fake = await fakeServerAt(squatted);
  // もう動いていないプロセスの pid（すぐ終わる子プロセスの pid）
  const dead = cp.spawnSync(process.execPath, ['-e', '0']).pid as number;
  fs.mkdirSync(path.join(root, '.rikai'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.rikai', '.server.json'),
    JSON.stringify({ pid: dead, port: squatted, token: 'stale-token-of-a-dead-server' }),
  );

  const opened = await openProject(root);
  const info = JSON.parse(fs.readFileSync(path.join(root, '.rikai', '.server.json'), 'utf8')) as ServerFile;
  assert.notEqual(info.pid, dead, '古い .server.json は、作り直された');
  assert.notEqual(info.port, squatted);
  assert.notEqual(info.token, 'stale-token-of-a-dead-server');
  assert.equal(new URL(opened.url).port, String(info.port), '塞いでいるプロセスの画面を、開かない');
  assert.deepEqual(fake.requests, [], '古い合言葉も、塞いでいるプロセスに、渡さない');
});

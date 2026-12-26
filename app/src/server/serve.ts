// サーバーの起動と終了：127.0.0.1 で待ち受ける（Hono の app.ts を、Node の HTTP サーバーに載せる）。ポートは、プロジェクトごとに決まった番号から（使われていれば、次の番号・最後は空きポート）。
// 合言葉は、起動のたびに作る。ストア・フックは、引数で渡す（モジュールの状態を持たない）。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { VERSION } from '../shared/version';
import type { AgentEnvironment } from './acp/profiles';
import { type AgentRunner, createAgentRunner } from './acp/runner';
import { agentSupported } from './acp/sandbox';
import { type ActionHooks, createActions } from './actions';
import { createApp } from './app';
import { portCandidates } from './port';
import { readServerInfo, removeServerInfo } from './serveInfo';
import type { Store } from './store';
import { type ChangeFeed, createChangeFeed } from './watch';

export interface RunningServer {
  server: http.Server;
  port: number;
  token: string;
  /** 画面のエージェント（使えない OS では null）。サーバーを閉じると、一緒に閉じる */
  agent: AgentRunner | null;
}

/** すべてのトピックが閉じていて、リクエストが来なくなってから、サーバーが終わるまでの時間（ミリ秒）：10 分。終了したトピックは、閲覧できる（F54）ので、すぐには終わらない */
export const IDLE_EXIT_MS = 10 * 60 * 1000;

export interface IdleWatch {
  /** リクエストがあった（待ちを始める・延ばす） */
  touch(): void;
  /** 待ちを解く（以後、終わらない） */
  stop(): void;
}

export interface IdleWatchOptions {
  /** 待つ時間（ミリ秒） */
  ms: number;
  /** すべての（読める）トピックが閉じているか。待ちが終わったときに、そのつど読む */
  allClosed: () => boolean;
  /** 開いているタブがあるか（変更の通知〔SSE〕の購読が 1 つ以上）。あれば、終わらない */
  busy: () => boolean;
  onIdle: () => void;
}

/**
 * 「すべて閉じて、かつ ms の間、リクエストがない」とき、onIdle を呼ぶ。待ちは 1 つのタイマー（`unref`：これだけでは、プロセスを生かさない）。
 * 開いているトピックがあれば、待ちが終わったとき、何もせず、解く（次のリクエストで、また始まる）：`rikai new`・`rikai open` は、サーバーへ疎通の確認（リクエスト）を送るので、開いているトピックができれば、終わらない。
 * タブが開いている間（busy）は、待ちを延ばす。
 */
export function createIdleWatch({ ms, allClosed, busy, onIdle }: IdleWatchOptions): IdleWatch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = Date.now();
  const arm = (wait: number): void => {
    timer = setTimeout(fire, wait);
    timer.unref();
  };
  function fire(): void {
    timer = null;
    const left = last + ms - Date.now();
    if (left > 0) {
      arm(left); // 待っている間に、リクエストがあった
      return;
    }
    // 開いているトピックがある：終わらない（待ちは解く。次のリクエストで、また始まる）
    if (!allClosed()) return;
    // 開いているタブがある間は、待ちを延ばす
    if (busy()) arm(ms);
    else onIdle();
  }
  return {
    touch() {
      last = Date.now();
      if (!timer) arm(ms);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * `server` を、127.0.0.1 の `ports` の、最初に使えるポートで待ち受けさせて、そのポートを返す。
 * 使われていれば（`EADDRINUSE`）、次の番号を試す。すべて使われていれば、最後に 0（OS が選ぶ空きポート）で待ち受ける：起動を、ポートの衝突で失敗させない。
 * `EADDRINUSE` 以外のエラー（権限・アドレスなど）は、握り潰さず、そのまま投げる（次の番号を試さない）。
 */
export async function listenFirstFree(server: http.Server, ports: readonly number[]): Promise<number> {
  for (const port of ports) {
    try {
      await listenOn(server, port);
      return (server.address() as AddressInfo).port;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
    }
  }
  await listenOn(server, 0);
  return (server.address() as AddressInfo).port;
}

/** 1 つのポートで、待ち受けを始める（始まったら解決・失敗したら、そのエラーで拒否）。失敗した `server` に、続けて `listen` できる */
function listenOn(server: http.Server, port: number): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const onListening = (): void => {
    server.off('error', onError);
    resolve();
  };
  const onError = (e: Error): void => {
    server.off('listening', onListening);
    reject(e);
  };
  server.once('listening', onListening);
  server.once('error', onError);
  server.listen(port, '127.0.0.1');
  return promise;
}

export interface StartServerOptions {
  /** 操作のフック（既定は何もしない） */
  hooks?: ActionHooks;
  /** 画面の置き場。省略すると、バンドル（rikai.js）の横の public/ */
  publicDir?: string;
  /** 変更の通知（SSE）の元。省略すると、ここで作る（テストは、`fs.watch` の差し替えなどのために渡す） */
  feed?: ChangeFeed;
  /** リクエストが来るたびに呼ぶ（`rikai serve` が、終わるまでの待ちを延ばす） */
  onRequest?: () => void;
  /** 画面のエージェントの差し替え（テスト：偽のエージェントを、制限なしで） */
  agent?: AgentEnvironment & { readonly idleMs?: number; readonly home?: string };
}

/**
 * サーバーを起こして、待ち受けを始める。テストも使う。
 * ポートは、プロジェクトのルートの realpath から決まる候補（`portCandidates`）を、順に試す。使われていれば、次の番号・最後は OS の空きポート（`listenFirstFree`）。
 * 合言葉は、ポートが同じでも、起動のたびに作る。
 * ポートは、待ち受けが始まってから分かる（Host・Origin の検査と Cookie の名前に使うので、そのあとで、アプリを作る）。
 * 先にポートだけ取って閉じる方法は、閉じてから開くまでの間に、ほかのプロセスに取られうるので、使わない。
 */
export async function startServer(store: Store, options: StartServerOptions = {}): Promise<RunningServer> {
  const { hooks = {}, publicDir = path.join(__dirname, 'public'), feed = createChangeFeed(store), onRequest } = options;
  store.ensureBase();
  const token = crypto.randomBytes(24).toString('hex');
  const server = http.createServer();
  const port = await listenFirstFree(server, portCandidates(fs.realpathSync.native(store.root)));
  // エージェントが `/mcp` に入る合言葉（画面の合言葉とは別。ログ・ファイルに書かない）
  const agentToken = crypto.randomBytes(24).toString('hex');
  const agent = agentSupported
    ? createAgentRunner({
        ...options.agent,
        store,
        version: VERSION,
        mcp: { url: `http://127.0.0.1:${port}/mcp`, token: agentToken },
      })
    : null;
  if (agent) server.on('close', () => agent.close());
  const actions = createActions(store, {
    ...hooks,
    submitted: (slug) => {
      hooks.submitted?.(slug);
      try {
        agent?.submitted(slug);
      } catch (e) {
        // 送った round は残っている。画面の「AI に答えてもらう」で、頼み直せる
        console.error('rikai agent:', e);
      }
    },
  });
  const app = createApp({
    store,
    token,
    port,
    publicDir,
    actions,
    feed,
    // 手順（SKILL.md・references/）は、画面（public/）の隣
    ...(agent
      ? { agent: { runner: agent, token: agentToken, skillDir: path.dirname(publicDir), version: VERSION } }
      : {}),
  });
  // 待ち受けが始まった、同じ回（await の続き：マイクロタスク。I/O の前）のうちに取りつける（要求は、このあとにしか来ない）
  const listener = getRequestListener((req, env) => app.fetch(req, env));
  server.on('request', (incoming, outgoing) => {
    onRequest?.();
    // 要求の URL は、`new URL(req.url, 'http://localhost')` のパスと問い合わせで、自分の待ち受け先の URL にする。
    // node-server は、Host から URL を組み、おかしな Host を 400 で断るが、Host の検査は、app が行う（403）
    try {
      const u = new URL(incoming.url ?? '/', 'http://localhost');
      incoming.url = `http://127.0.0.1:${port}${u.pathname}${u.search}`;
    } catch {
      outgoing.writeHead(400).end();
      return;
    }
    void listener(incoming, outgoing);
  });
  return { server, port, token, agent };
}

/** .server.json が自分のものなら消して、プロセスを終える */
export function shutdown(store: Store): never {
  try {
    const info = readServerInfo(store);
    if (info && info.pid === process.pid) removeServerInfo(store);
  } catch {
    // 読めない（壊れた JSON など）：消さずに、終わる
  }
  process.exit(0);
}

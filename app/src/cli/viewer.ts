// ビューア（画面のサーバー）のプロセス管理：動いているかの確認・起動・止める・合言葉つきの POST・ブラウザを開く。
// コマンドの振り分け（`main.ts`）とは、変わる理由が違う（`.server.json` の形・起動の待ち方）ので、ここに置く。形と読み書きは `server/serveInfo.ts`。
import cp from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { readServerInfo, removeServerInfo, type ServerInfo } from '../server/serveInfo';
import type { Store } from '../server/store';
import { sleep } from '../server/util';

// 自分自身（バンドルした 1 ファイル）。サーバーは、これを子プロセスで起こす
const SELF = process.argv[1] as string;

function pingServer(info: ServerInfo): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port: info.port,
        path: '/api/ping',
        headers: { 'x-rikai-token': info.token },
        timeout: 1000,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

/** そのプロセスが動いているか（シグナル 0 は、送らず、確かめるだけ。EPERM は、別のユーザーのプロセスが動いている） */
function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** 動いているサーバーの情報（なければ null）。疎通の確認は、合言葉を送る。サーバーが終わったあとに残った .server.json（強制終了など）のポートへは、送らない：ポートは、プロジェクトごとに決まっているので、
 * ほかのプロセスが、そのポートで待ち受けていても、合言葉（終わったサーバーのもの）を渡さず、そのプロセスの画面を開かない */
export async function runningServer(store: Store): Promise<ServerInfo | null> {
  const cur = readServerInfo(store);
  return cur && isAlive(cur.pid) && (await pingServer(cur)) ? cur : null;
}

/** サーバーへ JSON を POST する（合言葉つき）。応答の状態コードと、読めた JSON（読めなければ null） */
export function postServer(info: ServerInfo, route: string, body: unknown): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request(
      {
        host: '127.0.0.1',
        port: info.port,
        path: route,
        method: 'POST',
        headers: { 'x-rikai-token': info.token, 'content-type': 'application/json', 'content-length': data.length },
        timeout: 3000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            // JSON でない本文：json は null（状態コードだけで、呼ぶ側が判断する）
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('サーバーが応答しません')));
    req.end(data);
  });
}

/** 動いているサーバーを返す。なければ、起こして、疎通するまで待つ（最大 5 秒） */
export async function ensureServer(store: Store): Promise<ServerInfo> {
  store.ensureBase();
  const cur = await runningServer(store);
  if (cur) return cur;
  removeServerInfo(store);
  const log = fs.openSync(path.join(store.base, '.server.log'), 'a');
  const child = cp.spawn(process.execPath, [SELF, 'serve', '--root', store.root], {
    detached: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    const info = readServerInfo(store);
    if (info && (await pingServer(info))) return info;
  }
  throw new Error(`サーバーを起動できませんでした。${path.join(store.base, '.server.log')} を確認してください`);
}

/**
 * サーバーを止める。止めたか（動いていなかったら false）。動いているかは、`runningServer` と同じ（pid が生きていて、合言葉で疎通する）：
 * 強制終了のあとに残った `.server.json` の pid は、別のプロセスに使い回されうるので、疎通しないものには、何も送らない（残りは、消す）。
 */
export async function stopServer(store: Store): Promise<boolean> {
  const info = await runningServer(store);
  if (info) {
    try {
      process.kill(info.pid, 'SIGTERM');
    } catch {
      // 疎通のあと、送る前に終わった：下で、.server.json を消す
    }
  }
  removeServerInfo(store);
  return info !== null;
}

export function openBrowser(url: string): void {
  if (process.env.NO_OPEN) return;
  const cmd =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  try {
    cp.spawn(cmd[0] as string, cmd.slice(1), { detached: true, stdio: 'ignore' })
      .on('error', () => {
        // 起動に失敗した（コマンドがない）：非同期に来る失敗も、下の `catch` と同じ。URL は出力に出すので、手で開ける
      })
      .unref();
  } catch {
    // 起動できない（コマンドがない・権限）：URL は、出力に出すので、手で開ける
  }
}

// rikai: 資料にコメントして Submit し、AI の返信と資料の修正で理解を深めるループ。
// ここは CLI の入口：引数を読み、各コマンドを server/ のモジュールへ振り分ける。
// 配布するときは、依存を含めて 1 つの CJS にバンドルする（`node rikai.js`。利用者の環境に、npm install は要らない）。
// server/ … util（共通）・store（.rikai の読み書き）・ask（質問の検証）・actions（画面からの操作）・agent（AI 向け：poll/apply）・serve（HTTP）
import cp from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { ActionHooks } from '../server/actions';
import { createAgent } from '../server/agent';
import { PROGRESS_TTL_MS } from '../server/progressBoard';
import { createIdleWatch, IDLE_EXIT_MS, shutdown, startServer } from '../server/serve';
import { allTopicsClosed, createStore, type Store } from '../server/store';
import { HttpError, now, readJSON, sleep, writeJSON } from '../server/util';
import { createChangeFeed } from '../server/watch';
import { normProgress } from '../shared/progressMsg';
import { type Flags, parseArgs, pollTimeoutSec, projectRoot } from './args';
import { infoReply } from './help';
import { readStdin } from './stdin';
import { cmdWatch } from './watch';

// 起動したサーバーの情報（.rikai/.server.json）
interface ServerInfo {
  pid: number;
  port: number;
  token: string;
}

// 自分自身（バンドルした 1 ファイル）。サーバーは、これを子プロセスで起こす
const SELF = process.argv[1] as string;

/** 結果を、1 つの JSON 文書（2 字下げ）で標準出力へ出す（`server/` は値を返すだけで、出さない） */
function out(obj: unknown): void {
  console.log(JSON.stringify(obj, null, 2));
}

// ---------------------------------------------------------------- 起動まわり

/** サーバーが終わるまでの待ち（ミリ秒）。環境変数 RIKAI_IDLE_MS で、試験のために短くできる（正の整数だけ。それ以外は、既定の 10 分） */
function idleExitMs(): number {
  const n = Number(process.env.RIKAI_IDLE_MS);
  return Number.isInteger(n) && n > 0 ? n : IDLE_EXIT_MS;
}

function cmdServe(store: Store): void {
  // 終了したトピックも、閲覧できる（F54）：すべて閉じても、すぐには終わらない。すべて閉じて、かつ待ちの間、リクエストがないとき（開いているタブがない）に、終わる
  const feed = createChangeFeed(store);
  const idle = createIdleWatch({
    ms: idleExitMs(),
    allClosed: () => allTopicsClosed(store),
    busy: () => feed.size > 0,
    onIdle: () => shutdown(store),
  });
  const hooks: ActionHooks = { allClosed: () => idle.touch() };
  idle.touch(); // 起動した直後から数える（閉じたトピックを見るために起動した〔open --view〕まま、誰も来ないとき）
  // 合言葉を含むので、自分だけが読める権限（0600）で置く
  startServer(store, hooks, undefined, feed, () => idle.touch()).then(({ port, token }) => {
    writeJSON(store.serverFile(), { pid: process.pid, port, token, root: store.root, startedAt: now() }, 0o600);
  });
  process.on('SIGTERM', () => shutdown(store));
  process.on('SIGINT', () => shutdown(store));
}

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
async function runningServer(store: Store): Promise<ServerInfo | null> {
  const cur = readJSON<ServerInfo | null>(store.serverFile(), null);
  return cur && isAlive(cur.pid) && (await pingServer(cur)) ? cur : null;
}

/** サーバーへ JSON を POST する（合言葉つき）。応答の状態コードと、読めた JSON（読めなければ null） */
function postServer(info: ServerInfo, route: string, body: unknown): Promise<{ status: number; json: unknown }> {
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
          } catch {}
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('サーバーが応答しません')));
    req.end(data);
  });
}

async function ensureServer(store: Store): Promise<ServerInfo> {
  store.ensureBase();
  const cur = await runningServer(store);
  if (cur) return cur;
  try {
    fs.unlinkSync(store.serverFile());
  } catch {}
  const log = fs.openSync(path.join(store.base, '.server.log'), 'a');
  const child = cp.spawn(process.execPath, [SELF, 'serve', '--root', store.root], {
    detached: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    const info = readJSON<ServerInfo | null>(store.serverFile(), null);
    if (info && (await pingServer(info))) return info;
  }
  throw new Error(`サーバーを起動できませんでした。${path.join(store.base, '.server.log')} を確認してください`);
}

function openBrowser(url: string): void {
  if (process.env.NO_OPEN) return;
  const cmd =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  try {
    cp.spawn(cmd[0] as string, cmd.slice(1), { detached: true, stdio: 'ignore' })
      .on('error', () => {})
      .unref();
  } catch {}
}

async function cmdOpen(store: Store, slug: string, flags: Flags): Promise<void> {
  const meta = store.loadMeta(slug); // 存在しない・読めない形のトピックは、サーバーを起動する前に断る（失敗した open が、サーバーも .rikai/ も残さない）
  const view = !!flags.view && meta.closed; // --view：終了したトピックを、開き直さず（`closed` を変えず）、閲覧専用で見る
  const info = await ensureServer(store);
  if (!view)
    store.mutate(slug, (m) => {
      m.closed = false;
      return {};
    });
  const url = `http://127.0.0.1:${info.port}/?t=${info.token}#/${slug}/root`;
  if (!flags['no-open']) openBrowser(url);
  out({ ok: true, url, root: store.root, dir: store.tdir(slug) });
}

/**
 * AI の進捗メッセージを、画面の上のバーに出す（`rikai progress`）。一時の表示：保存しない（サーバーのメモリだけ。`apply` が済むか、5 分で消える）。
 * 書式の検査（1 行・60 字以内）は、ここでも行う（サーバーが動いていなくても、断る）。サーバーは、起動しない（画面がなければ、見る人がいない）：動いていなければ、`shown: false` で知らせる。
 */
async function cmdProgress(store: Store, slug: string, words: string[]): Promise<void> {
  store.loadMeta(slug); // 存在しないトピック・読めない形式は、ここで断る
  // 文は、1 つの引数（引用符で囲む）か、標準入力：分かれた引数を、黙って捨てない
  if (words.length > 1) throw new HttpError(400, '進捗メッセージは、引用符で囲んだ 1 つの引数で渡してください');
  const n = normProgress(words[0] ?? (await readStdin()));
  if (!n.ok) throw new HttpError(400, n.error);
  const info = await runningServer(store);
  if (!info) {
    out({
      ok: true,
      topic: slug,
      shown: false,
      message:
        '画面のサーバーが動いていないので、表示していません（`rikai open <topic>` で開くと、これ以後は表示されます）',
    });
    return;
  }
  const r = await postServer(info, '/api/progress', { topic: slug, text: n.text });
  const j = (r.json ?? {}) as { ok?: boolean; error?: string; ttlSec?: number };
  if (r.status !== 200 || !j.ok) throw new HttpError(r.status || 500, j.error ?? `サーバーが断りました（${r.status}）`);
  out({ ok: true, topic: slug, shown: true, text: n.text, expiresInSec: j.ttlSec });
}

/** `apply` が済んだら、そのトピックの進捗メッセージを消す。消せなくても、`apply` は成功している：標準エラーに知らせて、続ける（期限で、消える） */
async function clearProgress(store: Store, slug: string): Promise<void> {
  try {
    const info = await runningServer(store);
    if (!info) return;
    const r = await postServer(info, '/api/progress/clear', { topic: slug });
    if (r.status !== 200) throw new Error(`状態コード ${r.status}`);
  } catch (e) {
    process.stderr.write(
      `注意: 進捗メッセージを消せませんでした（${(e as Error).message}）。${PROGRESS_TTL_MS / 60000} 分で消えます\n`,
    );
  }
}

function cmdStop(store: Store): void {
  const info = readJSON<ServerInfo | null>(store.serverFile(), null);
  if (!info) {
    out({ ok: true, stopped: false });
    return;
  }
  try {
    process.kill(info.pid, 'SIGTERM');
  } catch {}
  try {
    fs.unlinkSync(store.serverFile());
  } catch {}
  out({ ok: true, stopped: true });
}

/** 色（ANSI）は、端末への出力で、かつ NO_COLOR（空でない）がないときだけ。パイプ・リダイレクトは、プレーンテキスト */
function wantsColor(stream: { isTTY?: boolean }): boolean {
  return !!stream.isTTY && !process.env.NO_COLOR;
}

async function main(): Promise<void> {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  // ヘルプ・バージョン・未知のコマンドは、ストアを作る前に答えて終わる（プロジェクトに、何も書かない）
  const info = infoReply(pos, flags, { stdout: wantsColor(process.stdout), stderr: wantsColor(process.stderr) });
  if (info) {
    if (info.stdout) process.stdout.write(info.stdout);
    if (info.stderr) process.stderr.write(info.stderr);
    process.exitCode = info.code;
    return;
  }
  const cmd = pos[0];
  const store = createStore(projectRoot(flags));
  const agent = createAgent(store);
  const slug = pos[1] as string;
  try {
    switch (cmd) {
      case 'serve':
        return cmdServe(store);
      case 'new': {
        // `--html`：標準入力は、完全な HTML のページ（`pages/root/v1.html`・データの版 2）。なければ、従来どおり Markdown
        const meta = store.newTopic(
          slug,
          flags.title as string,
          flags.source as string,
          await readStdin(),
          flags.html ? 'html' : 'md',
        );
        return out({
          ok: true,
          topic: meta.slug,
          dir: store.tdir(meta.slug),
          rootPage: store.pageFileOf(meta, 'root', 1),
          assets: path.join(store.tdir(meta.slug), 'assets'),
          ...(flags.html ? { kind: 'html' } : {}),
        });
      }
      case 'open':
        return await cmdOpen(store, slug, flags);
      case 'poll':
        return out(await agent.poll(slug, pollTimeoutSec(flags)));
      case 'watch':
        return await cmdWatch(agent, slug, flags);
      case 'pull':
        return out(agent.peek(slug)); // 待たない版。poll を使えないエージェントが、ユーザーに「送った」と言われたあとに読みに行く
      case 'apply': {
        let payload: unknown;
        try {
          payload = JSON.parse(await readStdin());
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(400, `JSON が不正です: ${(e as Error).message}`);
        }
        const result = agent.cmdApply(slug, payload);
        await clearProgress(store, slug); // 反映は済んだ（失敗したら、ここへは来ない）：進捗メッセージは、もう要らない
        return out(result);
      }
      case 'progress':
        return await cmdProgress(store, slug, pos.slice(2));
      case 'status':
        return out(agent.status(slug));
      case 'stop':
        return cmdStop(store);
    }
  } catch (e) {
    out({ ok: false, errors: String((e as Error).message).split('\n') });
    process.exit(1);
  }
}

main();

// rikai: 資料にコメントして Submit し、AI の返信と資料の修正で理解を深めるループ。
// ここは CLI の入口：引数を読み、各コマンドを server/ のモジュールへ振り分ける。
// 配布するときは、依存を含めて 1 つの CJS にバンドルする（`node rikai.js`。利用者の環境に、npm install は要らない）。
// 層の順（shared → server → cli）と、各ファイルの責務は docs/architecture.md
import path from 'node:path';
import type { AgentRunner } from '../server/acp/runner';
import type { ActionHooks } from '../server/actions';
import { createAgent } from '../server/agent';
import { PROGRESS_TTL_MS } from '../server/progressBoard';
import { createIdleWatch, IDLE_EXIT_MS, shutdown, startServer } from '../server/serve';
import { writeServerInfo } from '../server/serveInfo';
import { allTopicsClosed, createStore, type Store } from '../server/store';
import { HttpError, now } from '../server/util';
import { createChangeFeed } from '../server/watch';
import { normProgress } from '../shared/progressMsg';
import type { PageKind } from '../shared/types';
import { type Flags, parseArgs, pollTimeoutSec, projectRoot, requireTopic, TOPIC_COMMANDS } from './args';
import { infoReply } from './help';
import { readStdin } from './stdin';
import { ensureServer, openBrowser, postServer, runningServer, stopServer } from './viewer';
import { cmdWatch } from './watch';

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
  let agent: AgentRunner | null = null;
  const idle = createIdleWatch({
    ms: idleExitMs(),
    allClosed: () => allTopicsClosed(store),
    // 画面のエージェントが動いている間も、終わらない（新しい資料の途中は、トピックがまだ無い）
    busy: () => feed.size > 0 || agent?.busy === true,
    onIdle: () => shutdown(store),
  });
  const hooks: ActionHooks = { allClosed: () => idle.touch() };
  idle.touch(); // 起動した直後から数える（閉じたトピックを見るために起動した〔open --view〕まま、誰も来ないとき）
  startServer(store, { hooks, feed, onRequest: () => idle.touch() })
    .then(({ port, token, agent: started }) => {
      agent = started;
      writeServerInfo(store, { pid: process.pid, port, token, root: store.root, startedAt: now() });
    })
    .catch((e: Error) => {
      // 起動できなかった（ポート・権限など）：親（ensureServer）は、疎通しないまま待ち切って、`.server.log`（この出力）を案内する
      process.stderr.write(`rikai serve: 起動できませんでした: ${e.message}\n`);
      process.exit(1);
    });
  process.on('SIGTERM', () => shutdown(store));
  process.on('SIGINT', () => shutdown(store));
}

/** トピックを省くと、画面だけを開く（AI の会話がなくても、画面から新しい資料を作れる） */
async function cmdOpen(store: Store, slug: string | undefined, flags: Flags): Promise<void> {
  // 存在しない・読めない形のトピックは、サーバーを起動する前に断る（失敗した open が、サーバーも .rikai/ も残さない）
  const meta = slug === undefined ? null : store.loadMeta(slug);
  const view = !!flags.view && meta?.closed; // --view：終了したトピックを、開き直さず（`closed` を変えず）、閲覧専用で見る
  const info = await ensureServer(store);
  // 閉じていないトピックは、書かない（`mutate` は、`rev` を進め、画面に「変わった」を送る）。サーバーを起こしている間に閉じられたかもしれないので、読み直す
  if (slug !== undefined && !view && store.loadMeta(slug).closed)
    store.mutate(slug, (m) => {
      m.closed = false;
      return {};
    });
  const url = `http://127.0.0.1:${info.port}/?t=${info.token}${slug === undefined ? '' : `#/${slug}/root`}`;
  if (!flags['no-open']) openBrowser(url);
  out({ ok: true, url, root: store.root, dir: slug === undefined ? store.base : store.tdir(slug) });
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
    // トピック名が要るコマンドは、省略を、ここで断る（`checkSlug` は、省略を想定しない）。`watch` は、自分の形（1 行の error）で断る（`cmdWatch`）
    if (cmd && TOPIC_COMMANDS.has(cmd)) requireTopic(cmd, pos[1]);
    switch (cmd) {
      case 'serve':
        return cmdServe(store);
      case 'new': {
        // `--html`：標準入力は、完全な HTML のページ（`pages/root/v1.html`・データの版 2）。`--flow`：標準入力は、Flow JSON（`pages/root/v1.flow.json`・データの版 3）。`--board`：標準入力は、Board JSON（`pages/root/v1.board.json`・データの版 4）。なければ、従来どおり Markdown
        const picked = (['html', 'flow', 'board'] as const).filter((k) => flags[k]);
        const [first, second] = picked;
        if (second)
          throw new HttpError(
            400,
            second === 'board'
              ? `--board は、--${first} と同時に指定できません`
              : `--${first} と --${second} は、同時に指定できません`,
          );
        const kind = (picked[0] ?? 'md') as PageKind;
        const meta = store.newTopic(slug, flags.title as string, flags.source as string, await readStdin(), kind);
        return out({
          ok: true,
          topic: meta.slug,
          dir: store.tdir(meta.slug),
          rootPage: store.pageFileOf(meta, 'root', 1),
          assets: path.join(store.tdir(meta.slug), 'assets'),
          ...(kind === 'md' ? {} : { kind }),
        });
      }
      case 'open':
        return await cmdOpen(store, pos[1], flags);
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
        return out({ ok: true, stopped: await stopServer(store) });
    }
  } catch (e) {
    out({ ok: false, errors: String((e as Error).message).split('\n') });
    process.exit(1);
  }
}

main();

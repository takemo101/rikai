// 書き込みの規律（N4）：`.rikai/` に書くのは、書く操作（`mutate()`・トピックの作成・サーバーの起動情報・引き渡しの印）だけ。閲覧（HTTP の GET・status）は、何も書かない。
// pull・poll・watch は、コメントを受け取るときに、引き渡しの印（ロックの下）を、待つ間は、待っている印（ロックの外）を置く（`server/handoff.ts`）。
// (1) 許可表（レビューを促す補助）：サーバー・CLI のソースの文字から、書き込みの呼び出しの関数名と回数を数え、表と比べる。書き込みの安全を保証するものではない（別名・間接の呼び出しは数えない）：
//     新しい書き込みが足されて表が合わなくなったとき、足した人に「その書き込みが `mutate()` の中か（または、書いてよい理由）」を確かめさせるための、立ち止まる場所。確かめたら、表に足す。
// (2) 実行して確かめる（こちらが、規律の検査）：fs の書き込みの関数を見張って、(a) 閲覧では 0 回・(b) 書く操作は、すべて、ロックを持っている間にだけ書く（ロックのフォルダがある間）。
//     （成功か何も書かないか、の全体の不変は、失敗を起こして確かめる別の試験の役目。ここでは、書く場所と、ロックの下か、だけを見る）
// 資料・コメントは、作り物。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { claimScreen, handoffState, releaseScreen } from '../../src/server/handoff';
import { addComment, makeTopic, type Project, removeProject, singleAsk, submit, tempProject } from './helpers';
import { request, startTestServer, type TestServer } from './http-helpers';

const SRC = path.resolve(import.meta.dirname, '..', '..', 'src');

/** ファイルを書き換える・作る・消す呼び出し（node:fs。`writeJSON` は、util.ts の、一時ファイル + rename の書き込み） */
const WRITE_CALLS = [
  'writeFileSync',
  'writeFile',
  'appendFileSync',
  'appendFile',
  'mkdirSync',
  'mkdir',
  'renameSync',
  'rename',
  'rmSync',
  'rm',
  'rmdirSync',
  'rmdir',
  'unlinkSync',
  'unlink',
  'copyFileSync',
  'copyFile',
  'cpSync',
  'cp',
  'createWriteStream',
  'symlinkSync',
  'symlink',
  'linkSync',
  'link',
  'utimesSync',
  'utimes',
  'truncateSync',
  'truncate',
  'ftruncateSync',
  'chmodSync',
  'chmod',
  'chownSync',
  'writeSync',
  'openSync',
  'mkdtempSync',
  'writeJSON',
] as const;

/**
 * 書き込みの呼び出しの数：ファイル → 呼び出し → 回数。理由（どれも、`mutate()` の外へ書き込みを広げない）：
 * - store.ts：書き込みの部品。`saveMeta`・`saveThreads`（mutate が呼ぶ）・`withLock`（ロックのフォルダ）・`ensureBase`（.rikai と .gitignore。起動・作成のとき）・`newTopic`（`rikai new`：ロックの下）
 * - util.ts：`writeJSON`（一時ファイル + rename）
 * - written.ts：`mutate()` が操作に渡す書き込みの記録（送った記録 `rounds/`・apply の版と記録。失敗したら、mutate が戻す）。下の (2) が、ロックを持っているか確かめる
 * - actions.ts：添付の画像（`mutate()` の中）
 * - handoff.ts：引き渡しの印 `.claim.json`（ロックの下。`rev` は進めない）と、待っている印 `.waiting-<pid>`（ロックの外：自分の名前の空のファイルを置いて消すだけ・死んだプロセスの印を掃く）
 * - acp/tools.ts：画面のエージェントの `rikai_add_asset`（プロジェクトの画像を `assets/` に複製。ロックの下。名前は中身から）
 * - acp/choice.ts：画面で選んだエージェントと会話の番号（`.rikai/.agent.json`。トピックの中身ではない）
 * - acp/chat.ts：チャットの履歴（`.rikai/<slug>/.chat.json` はトピックのロックの下。全体の `.rikai/.chat.json` は choice と同じで、トピックの中身ではない。`rev` は進めない）
 * - boardImages.ts：素材の検査で、読み取り（`'r'`）だけの `openSync`（MP4 のボックスを、丸ごと読み込まずに読む）。何も書かない
 * - serveInfo.ts・cli/viewer.ts：サーバーの起動情報（`.server.json`・`.server.log`）。トピックの中身ではない
 * - app.ts・appframe.ts・watch.ts など、ここにないファイル：0（HTTP の入口は、`actions` を呼ぶだけ。読み取りは、何も書かない）
 */
const ALLOWED: Record<string, Partial<Record<(typeof WRITE_CALLS)[number], number>>> = {
  'server/store.ts': { mkdirSync: 4, writeFileSync: 2, rmdirSync: 2, writeJSON: 2 },
  'server/util.ts': { writeFileSync: 1, renameSync: 1, rmSync: 2 },
  'server/written.ts': { mkdirSync: 1, writeFileSync: 2, rmSync: 3, writeJSON: 1 },
  'server/actions.ts': { mkdirSync: 1, writeFileSync: 1, renameSync: 1, rmSync: 1 },
  // pi の確認の拡張を、一時フォルダ（os.tmpdir）に置いて、起動が済んだら消す。`.rikai/` には書かない
  'server/acp/pi.ts': { mkdtempSync: 1, writeFileSync: 1, rmSync: 1 },
  'server/acp/tools.ts': { mkdirSync: 1, writeFileSync: 1 },
  'server/acp/chat.ts': { rmSync: 1, writeJSON: 1 },
  'server/acp/choice.ts': { rmSync: 1, writeJSON: 1 },
  'server/handoff.ts': { writeFileSync: 1, rmSync: 4, writeJSON: 2 },
  'server/boardImages.ts': { openSync: 1 },
  'server/serveInfo.ts': { writeJSON: 1, unlinkSync: 1 },
  'cli/viewer.ts': { openSync: 1 },
};

function sources(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : [],
    );
}

/** コメントを除いた、ソースの文字 */
const code = (file: string): string =>
  fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

function countWrites(file: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of code(file).matchAll(/(?<!function\s)\b(\w+)\(/g)) {
    const name = m[1] as string;
    if ((WRITE_CALLS as readonly string[]).includes(name)) counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

test('(1) 許可表（レビューを促す補助）：サーバー・CLI のソースの書き込みの呼び出し（関数名と回数）は、表のとおり。足したら、表に足す。足す前に、mutate() の中か確かめる', () => {
  const actual: Record<string, Record<string, number>> = {};
  // 画面（web/）は、ブラウザのコード：ファイルに書かない。共有（shared/）は、純粋な関数だけ
  for (const dir of ['server', 'cli', 'shared']) {
    for (const file of sources(path.join(SRC, dir))) {
      const counts = countWrites(file);
      if (Object.keys(counts).length) actual[path.relative(SRC, file)] = counts;
    }
  }
  expect(actual).toEqual(ALLOWED);
});

// ---------------------------------------------------------------------------------------------------------------- (2)

interface Write {
  fn: string;
  file: string;
  /** そのトピックの `.lock`（ロックのフォルダ）が、書く瞬間に、あるか */
  locked: boolean;
}

const real = { exists: fs.existsSync.bind(fs) };
const FS_WRITES = WRITE_CALLS.filter(
  (n) => n !== 'writeJSON' && typeof (fs as unknown as Record<string, unknown>)[n] === 'function',
);

/** fs の書き込みの関数を見張る（呼ぶだけ：中身は、そのまま動く）。トピックのフォルダの中だけを記録する */
function watchWrites(): { writes: Write[]; stop: () => void } {
  const writes: Write[] = [];
  const spies = FS_WRITES.map((fn) => {
    const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
    const orig = target[fn] as (...a: unknown[]) => unknown;
    return vi.spyOn(target, fn).mockImplementation(function (this: unknown, ...args: unknown[]) {
      const file = typeof args[0] === 'string' ? args[0] : '';
      const m = /[\\/]\.rikai[\\/]([^\\/]+)[\\/]/.exec(file);
      if (m) {
        const topic = file.slice(0, (m.index ?? 0) + m[0].length - 1); // …/.rikai/<topic>
        writes.push({ fn, file: path.relative(topic, file), locked: real.exists(path.join(topic, '.lock')) });
      } else if (/[\\/]\.rikai[\\/]/.test(file)) writes.push({ fn, file: path.basename(file), locked: false }); // .rikai の直下
      return orig.apply(this, args);
    });
  });
  return {
    writes,
    stop: () => {
      for (const s of spies) s.mockRestore();
    },
  };
}

let p: Project;
let server: TestServer | null = null;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => {
  server?.close();
  server = null;
  vi.restoreAllMocks();
  removeProject(p);
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);

test('(2a) 閲覧は、何も書かない：HTTP の GET（トピック一覧・トピック・版・画像・画面・変更の通知）と、pull（未処理がないとき）・status・引き渡しの状態の読み取り', async () => {
  makeTopic(p);
  const id = addComment(p);
  const img = p.actions.attach({ topic: 'demo', data: PNG.toString('base64') }).name;
  submit(p);
  p.agent.cmdApply('demo', {
    revisions: [{ page: 'root', markdown: '# 題\n\n本文です（直した）。\n' }],
    replies: [{ thread: id, body: '返信', ask: singleAsk }],
  });
  makeTopic(p, 'done');
  p.actions.end({ topic: 'done' });
  server = await startTestServer(p);
  const auth = { 'x-rikai-token': server.token };
  const before = snapshotTree(p.dir);

  const watch = watchWrites();
  const gets = [
    '/api/ping',
    '/api/topics',
    '/api/topic/demo',
    '/api/topic/demo?since=1',
    '/api/topic/done',
    '/api/page/demo/root/1',
    '/api/page/demo/root/2',
    '/api/page/done/root/1',
    `/asset/demo/${img}`,
    '/appframe/demo/root/2/0',
    '/api/page/demo/root/9', // 404
    '/api/topic/nope', // 404
  ];
  for (const g of gets) await request(server.port, 'GET', g, { headers: auth });
  const index = await request(server.port, 'GET', `/?t=${server.token}`); // 画面の入口（合言葉の確認 → Cookie）
  expect(index.status).toBeLessThan(400);
  await request(server.port, 'GET', '/assets/index.js', { headers: auth });
  await sse(server.port, server.token); // 変更の通知（つないで、すぐ切る）
  // 読み取りの、エージェント側（poll・pull・status の元）
  p.agent.peek('demo');
  p.agent.peek('done');
  handoffState(p.store, 'demo');
  p.agent.listRounds('demo');
  p.store.topicState('demo');
  p.store.listTopics();
  p.store.summaryOrNull(p.store.loadMeta('demo'));
  watch.stop();

  expect(watch.writes, '閲覧で、書き込みの関数が呼ばれた').toEqual([]);
  expect(snapshotTree(p.dir)).toEqual(before); // ファイルの中身・更新時刻・フォルダの更新時刻も、同じ
});

test('(2b) 書く操作は、すべて、ロックを持っている間にだけ書く（ロックの外で、トピックのフォルダへ書くのは、待っている印だけ）', async () => {
  const watch = watchWrites();
  makeTopic(p); // トピックの作成：ロックの下で書く（同じ名前の同時の作成が、重ならない：store.test.ts）。ここでは、数えない
  const created = watch.writes.length;
  const topic = 'demo';
  const id = addComment(p);
  const m1 = p.store.loadThreads(topic).threads[0]?.messages[0]?.id as string;
  p.actions.attach({ topic, data: PNG.toString('base64') });
  p.actions.edit({ topic, thread: id, msg: m1, text: '直した' });
  const second = addComment(p, { text: '二つ目' });
  const m2 = p.store.loadThreads(topic).threads[1]?.messages[0]?.id as string;
  const del = p.actions.delete({ topic, thread: second, msg: m2 });
  if ('undo' in del && typeof del.undo === 'string') p.actions.restore({ topic, undo: del.undo });
  p.actions.resolve({ topic, thread: id, resolved: true });
  p.actions.resolve({ topic, thread: id, resolved: false });
  submit(p);
  expect(claimScreen(p.store, topic)).toEqual({ ok: true, round: 1 });
  releaseScreen(p.store, topic);
  await p.agent.poll(topic, 5); // 待っている印と、ターミナルへの引き渡しの印
  p.agent.cmdApply(topic, {
    revisions: [{ page: 'root', markdown: '# 題\n\n本文です（直した）。\n' }],
    pages: [{ id: 'sub', title: '子', parent: 'root', markdown: '# 子\n\n本文。\n' }],
    replies: [{ thread: id, body: '返信', ask: singleAsk }],
    threads: [{ page: 'root', anchor: { quote: '本文' }, body: '確認です' }],
  });
  const ask = p.store.loadThreads(topic).threads[0]?.messages.find((m) => m.ask)?.id as string;
  p.actions.answer({ topic, thread: id, msg: ask, answer: { choice: 'a' } });
  p.actions.reply({ topic, thread: id, text: '追加の質問です' });
  p.actions.end({ topic });
  watch.stop();

  const inTopic = watch.writes.slice(created);
  expect(inTopic.length, '書く操作で、書き込みがあった（空振りでない）').toBeGreaterThan(20);
  const lockOps = inTopic.filter((w) => w.file === '.lock' && (w.fn === 'mkdirSync' || w.fn === 'rmdirSync'));
  expect(lockOps.length, 'ロックの取得と解放').toBeGreaterThan(10);
  const waiting = `.waiting-${process.pid}`;
  const unlocked = inTopic.filter((w) => !w.locked && !lockOps.includes(w) && w.file !== waiting);
  expect(unlocked, 'ロックの外で、トピックのフォルダへ書いた').toEqual([]);
  // 書いた先は、トピックの決まった場所だけ
  const places = new Set(inTopic.map((w) => w.file.split(path.sep)[0]?.replace(/\.json(\..*)?$/, '') ?? ''));
  for (const place of places)
    expect(['.lock', '.claim', waiting, 'meta', 'threads', 'pages', 'assets', 'rounds']).toContain(place);
});

// ---------------------------------------------------------------------------------------------------------------- 道具

/** `.rikai/` の全体：パス → 種類・中身・更新時刻 */
function snapshotTree(root: string): Record<string, string> {
  const base = path.join(root, '.rikai');
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      const rel = path.relative(base, file);
      const st = fs.statSync(file);
      if (e.isDirectory()) {
        out[`${rel}/`] = `dir ${st.mtimeMs}`;
        walk(file);
      } else out[rel] = `${fs.readFileSync(file).toString('base64')} ${st.size} ${st.mtimeMs}`;
    }
  };
  walk(base);
  return out;
}

/** 変更の通知（SSE）：つないで、最初の出力（ready）を受けたら、切る */
function sse(port: number, token: string): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const req = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { 'x-rikai-token': token } }, (res) => {
    res.once('data', () => {
      req.destroy();
      resolve();
    });
  });
  req.on('error', () => resolve());
  return promise;
}

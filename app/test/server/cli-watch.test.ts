// `rikai watch` を、子プロセス（配布と同じ 1 つの CJS）として動かして確かめる：1 行 1 JSON・「AI に送る」のたびの出力・二重に出さない・closed・timeout・
// 標準出力が閉じたとき（EPIPE）・親が死んだとき・失敗の形・標準エラーの診断・合言葉が出ないこと。サーバーは、起こさない（watch は、`.rikai/` のファイルだけを見る）。
// 待つのは、出力・終了の出来事（待ち時間の推測でなく）。作り物の資料・コメントだけ。
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { addComment, cliResult, makeTopic, type Project, removeProject, submit, tempProject } from './helpers';

const cli = (): string => process.env.RIKAI_CLI as string;
const TOKEN = 'tok-0123456789abcdef-SECRET';

let p: Project;
const cleanups: (() => void)[] = [];
beforeEach(() => {
  p = tempProject();
  makeTopic(p);
  // 合言葉つきの .server.json（サーバーは、いない）。watch は、これを読まない・出さない
  fs.writeFileSync(
    path.join(p.dir, '.rikai', '.server.json'),
    JSON.stringify({ pid: 999999, port: 1, token: TOKEN, root: p.dir }),
    { mode: 0o600 },
  );
});
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  removeProject(p);
});

interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
}
interface Watch {
  child: ChildProcess;
  /** 標準出力の行（改行で区切った）。最後が改行で終わっていなければ、`rest()` に残る */
  lines: string[];
  rest(): string;
  stderr(): string;
  /** n 行そろうまで待つ（そろう前に終わったら、失敗） */
  waitLines(n: number): Promise<string[]>;
  exited: Promise<Exit>;
}

function startWatch(args: string[]): Watch {
  const child = spawn(process.execPath, [cli(), ...args, '--root', p.dir], {
    env: { ...process.env, NO_OPEN: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  cleanups.push(() => child.kill('SIGKILL'));
  const lines: string[] = [];
  let buf = '';
  let err = '';
  let ended = false;
  const waiters: (() => void)[] = [];
  const wake = () => {
    for (const w of waiters.splice(0)) w();
  };
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (d: string) => {
    buf += d;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    wake();
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (d: string) => {
    err += d;
  });
  const exited = new Promise<Exit>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => {
      ended = true;
      wake();
      resolve({ code, signal });
    });
  });
  return {
    child,
    lines,
    rest: () => buf,
    stderr: () => err,
    async waitLines(n) {
      while (lines.length < n) {
        if (ended) throw new Error(`${n} 行そろう前に終わりました（${lines.length} 行）。標準エラー: ${err}`);
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      return lines.slice(0, n);
    },
    exited,
  };
}

type Line = { event: string; round?: number; ok?: boolean; errors?: string[]; items?: { new: { text: string }[] }[] };
const parse = (line: string | undefined): Line => JSON.parse(line ?? '');
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('起動の直後に未処理の round を出す。「AI に送る」のたびに 1 行ずつ。同じ round は出さない。状態は変えない（poll・status は、apply まで同じ）。closed で、終了コード 0', {
  timeout: 60_000,
}, async () => {
  // コメントの文字に、行を割りうる文字（改行・U+2028）を入れる
  const nasty = '1 行め\n2 行め\u20283 行め';
  const t1 = addComment(p, { text: nasty });
  submit(p);

  const w = startWatch(['watch', 'demo']);
  const first = parse((await w.waitLines(1))[0]);
  expect(first.event).toBe('feedback');
  expect(first.round).toBe(1);
  expect(first).not.toHaveProperty('status');
  expect(first.items?.[0]?.new[0]?.text).toBe(nasty);
  expect(w.lines[0]).not.toMatch(/[\u2028\u2029\u0085]/);

  // 出しても、round は、pending のまま（poll・status は、apply まで同じものを出す。watch は、何も書かない）
  const [status] = JSON.parse(cliResult(p.dir, ['status', 'demo']).stdout) as { pendingRounds: number[] }[];
  expect(status?.pendingRounds).toEqual([1]);
  expect(JSON.parse(cliResult(p.dir, ['poll', 'demo', '--timeout', '5']).stdout)).toMatchObject({
    status: 'feedback',
    round: 1,
  });

  // 2 回め・3 回め：1 回ずつ、新しい round だけが出る（round 1 は、もう出ない）
  const t2 = addComment(p, { text: '2 つめ' });
  submit(p);
  expect((await w.waitLines(2)).map((l) => parse(l).round)).toEqual([1, 2]);
  p.agent.cmdApply('demo', { round: 1, replies: [{ thread: t1, body: '返信' }] });
  const t3 = addComment(p, { text: '3 つめ' });
  submit(p);
  expect((await w.waitLines(3)).map((l) => parse(l).round)).toEqual([1, 2, 3]);

  // 終了：未処理の round（2・3）の返信が済んでから、closed を出して、終わる
  p.hooks.allClosed = () => {};
  p.actions.end({ topic: 'demo' });
  p.agent.cmdApply('demo', { round: 2, replies: [{ thread: t2, body: '返信' }] });
  p.agent.cmdApply('demo', { round: 3, replies: [{ thread: t3, body: '返信' }] });
  expect(await w.exited).toEqual({ code: 0, signal: null });
  expect(w.lines.map((l) => parse(l).event)).toEqual(['feedback', 'feedback', 'feedback', 'closed']);
  expect(parse(w.lines[3])).toEqual({ event: 'closed', unsent: 0 });
  expect(w.rest()).toBe(''); // 最後の行も、改行で終わる

  // 診断は、標準エラー（人が読む）。標準出力は、JSON の行だけ。合言葉は、どちらにも出ない
  expect(w.stderr()).toMatch(/^rikai watch: demo を待っています/);
  expect(w.stderr()).toMatch(/closed を出したので、終了します/);
  expect(w.lines.join('\n')).not.toContain(TOKEN);
  expect(w.stderr()).not.toContain(TOKEN);
});

test('届いている round がなければ、何も出さずに待つ。--timeout を過ぎると、1 行 {"event":"timeout"} を出して、終了コード 0', {
  timeout: 30_000,
}, async () => {
  const w = startWatch(['watch', 'demo', '--timeout', '1']);
  expect(await w.exited).toEqual({ code: 0, signal: null });
  expect(w.lines).toEqual(['{"event":"timeout"}']);
  expect(w.stderr()).toMatch(/timeout を出したので、終了します/);
});

test('失敗：トピックがない・名前がない・--timeout が不正 → 標準出力に 1 行の {"event":"error","ok":false,"errors"}・標準エラーに診断・終了コード 1（待たない）', async () => {
  for (const [args, message] of [
    [['watch', 'nothing'], /トピックがありません: nothing/],
    [['watch'], /トピック名を指定してください（例：rikai watch <topic>）/],
    [['watch', 'demo', '--timeout', 'abc'], /--timeout は、0 より大きい秒数/],
    [['watch', 'demo', '--timeout', '0'], /--timeout は、0 より大きい秒数/],
    [['watch', 'demo', '--timeout'], /--timeout は、0 より大きい秒数/],
  ] as const) {
    const w = startWatch([...args]);
    expect((await w.exited).code, args.join(' ')).toBe(1);
    expect(w.lines, args.join(' ')).toHaveLength(1);
    const ev = parse(w.lines[0]);
    expect(ev.event).toBe('error');
    expect(ev.ok).toBe(false);
    expect(ev.errors?.join('\n')).toMatch(message);
    expect(w.stderr()).toMatch(/^rikai watch: /);
    expect(w.stderr() + w.lines.join('')).not.toContain(TOKEN);
  }
});

test('待っている間に、トピックが消えたら、握りつぶさず、1 行の error を出して、終了コード 1', {
  timeout: 30_000,
}, async () => {
  const w = startWatch(['watch', 'demo']);
  await vi.waitFor(() => expect(w.stderr()).toMatch(/を待っています/), { timeout: 10_000, interval: 50 });
  fs.rmSync(p.store.tdir('demo'), { recursive: true });
  expect((await w.exited).code).toBe(1);
  expect(parse(w.lines[0])).toMatchObject({ event: 'error', ok: false });
});

test('標準出力が閉じられたら、次に出すときに、EPIPE で気づいて、終了コード 0 で終わる（診断は標準エラー）', {
  timeout: 30_000,
}, async () => {
  addComment(p);
  submit(p);
  const w = startWatch(['watch', 'demo']);
  await w.waitLines(1);
  w.child.stdout?.destroy(); // 読む側が、いなくなった
  addComment(p, { text: '2 つめ' });
  submit(p); // watch が、この round を出そうとして、書けない
  expect(await w.exited).toEqual({ code: 0, signal: null });
  expect(w.stderr()).toMatch(/標準出力が閉じられたので、終了します/);
});

/**
 * 親の役は、別のプロセス：watch を起こし、最初の診断（待ち始めた）を見たら、pid を書いて、すぐ終わる。
 * 出力がパイプのとき、読む側（親）が死んでも、何も出す機会がなければ、EPIPE に気づけない：親が変わったことで知る
 */
async function orphan(stdout: 'pipe' | 'file'): Promise<{ pid: number; outFile: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-orphan-'));
  const pidFile = path.join(dir, 'pid');
  const outFile = path.join(dir, 'out');
  const script = `
    const { spawn } = require('node:child_process');
    const fs = require('node:fs');
    const [cli, root, pidFile, mode, outFile] = process.argv.slice(1);
    const out = mode === 'file' ? fs.openSync(outFile, 'w') : 'pipe';
    const c = spawn(process.execPath, [cli, 'watch', 'demo', '--root', root], { stdio: ['ignore', out, 'pipe'] });
    c.stderr.once('data', () => { fs.writeFileSync(pidFile, String(c.pid)); process.exit(0); });
  `;
  const parent = spawn(process.execPath, ['-e', script, cli(), p.dir, pidFile, stdout, outFile], {
    env: { ...process.env, NO_OPEN: '1' },
    stdio: 'ignore',
  });
  cleanups.push(() => parent.kill('SIGKILL'));
  await new Promise<void>((resolve, reject) => {
    parent.on('error', reject);
    parent.on('close', () => resolve());
  });
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  cleanups.push(() => {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* すでに終わっている */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { pid, outFile };
}

test('出力がパイプで、親（読む側）が死んだら、何も出さないままでも、watch も終わる', { timeout: 30_000 }, async () => {
  const { pid } = await orphan('pipe');
  await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 15_000, interval: 100 });
});

test('出力がファイル（パイプでない）のときは、親が死んでも、終わらない（nohup rikai watch … > log & のように、残して使える）', {
  timeout: 30_000,
}, async () => {
  const { pid, outFile } = await orphan('file');
  // 親が死んだ。確認の間隔（1 秒）の倍より長く待っても、生きている（待ち時間そのものが、確かめたいこと）
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(alive(pid)).toBe(true);
  // 残っている間も、働いている：round が届けば、ファイルに 1 行出る
  addComment(p);
  submit(p);
  await vi.waitFor(() => expect(fs.readFileSync(outFile, 'utf8')).toMatch(/^\{"event":"feedback","round":1,/), {
    timeout: 10_000,
    interval: 100,
  });
});

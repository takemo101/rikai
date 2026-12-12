// `rikai watch <topic>`：「AI に送る」が押されるたびに、1 行 1 JSON を標準出力に出し続ける（poll の、連続して待つ版。F7・F19）。
// 何を出すか（round の重複・取りこぼし・closed の条件）は、server/agent.ts の `watch`。ここは、プロセスの側：引数の検査・出力の書き込み・
// 標準出力が閉じたとき（EPIPE）と、親が死んだときの終了・診断（標準エラー）。合言葉・サーバーには触れない（poll と同じく、`.rikai/` のファイルだけを見る）。
import fs from 'node:fs';
import type { Agent } from '../server/agent';
import { HttpError } from '../server/util';
import { type Flags, requireTopic, WAIT_TIMEOUT_SEC } from './args';

/** `--timeout <秒>`：0 より大きい数だけ（poll〔`cli/args.ts` の `pollTimeoutSec`〕と違い、0・数でない値・値なしを、黙って既定に戻さず、400 で拒む）。指定がなければ、既定（12 時間） */
export function timeoutSec(flags: Flags): number {
  if (!Object.hasOwn(flags, 'timeout')) return WAIT_TIMEOUT_SEC;
  const v = flags.timeout;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  if (!Number.isFinite(n) || n <= 0)
    throw new HttpError(
      400,
      `--timeout は、0 より大きい秒数で指定してください（例: --timeout 600）: ${typeof v === 'string' ? v : '（値がありません）'}`,
    );
  return n;
}

/**
 * 1 行の JSON（改行を含まない）。`JSON.stringify` は、U+0085・U+2028・U+2029 を、そのまま出す。
 * 行で分ける読み手（Python の `splitlines()` など）が、コメントの文字で、行を割らないよう、`\uXXXX` に置く（JSON としては同じ値）
 */
export function eventLine(ev: object): string {
  return JSON.stringify(ev).replace(
    /[\u0085\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** 標準出力へ 1 行書く。書けなかった理由（閉じられた：EPIPE など）を返す。書けたら null。書き終わるのを待つ（出力が詰まれば、そこで待つ） */
function writeLine(line: string): Promise<NodeJS.ErrnoException | null> {
  const { promise, resolve } = Promise.withResolvers<NodeJS.ErrnoException | null>();
  process.stdout.write(`${line}\n`, (err) => resolve(err ?? null));
  return promise;
}

/** 診断（人が読む）は、標準エラーへ。出せなくても（閉じられていても）、標準出力の出力は続ける */
function diag(msg: string): void {
  process.stderr.write(`rikai watch: ${msg}\n`);
}

/** 標準出力が、パイプ（ソケット）か。ファイル・端末へ向けて起動した（そのまま残したい）ときは、親が変わっても、終わらない */
function stdoutIsPipe(): boolean {
  try {
    const s = fs.fstatSync(1);
    return s.isFIFO() || s.isSocket();
  } catch {
    return false; // 標準出力が閉じている：最初の書き込みの失敗で、終わる
  }
}

/**
 * 親（出力を読む側）が死んだら、終わる。出力が空いている間は、書き込みの失敗（EPIPE）に気づけないので、親が変わったこと（init に引き取られる）で知る。
 * タイマーは unref（これだけでは、プロセスを生かさない）
 */
function exitWhenParentDies(): void {
  if (!stdoutIsPipe()) return;
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid === parent) return;
    diag('親のプロセスが終了したので、終了します');
    process.exit(0);
  }, 1000).unref();
}

/**
 * `rikai watch`。終了コード：closed・timeout・標準出力が閉じた（EPIPE）・親が死んだ → 0。失敗（トピックがない・引数が不正・読み書きの失敗）→ 1。
 * 失敗は、標準出力に、1 行の `{"event":"error","ok":false,"errors":[…]}`（poll の `{ok:false, errors}` と同じ流儀。1 行にして、行ごとに読む側が、事故として受け取れるように）
 */
export async function cmdWatch(agent: Agent, slug: string, flags: Flags): Promise<void> {
  process.stdout.on('error', () => {}); // 書けなかったことは、write の結果で知る。拾わないと、EPIPE で、プロセスが落ちる
  process.stderr.on('error', () => {});
  try {
    requireTopic('watch', slug);
    const events = agent.watch(slug, { timeoutSec: timeoutSec(flags) });
    diag(`${slug} を待っています（「AI に送る」が押されるたびに、標準出力へ 1 行出します）`);
    exitWhenParentDies();
    for await (const ev of events) {
      const err = await writeLine(eventLine(ev));
      if (err) {
        if (err.code === 'EPIPE' || err.code === 'ECONNRESET') {
          diag('標準出力が閉じられたので、終了します');
        } else {
          diag(`標準出力へ書けませんでした: ${err.message}`);
          process.exitCode = 1;
        }
        return;
      }
      if (ev.event !== 'feedback') diag(`${ev.event} を出したので、終了します`);
    }
  } catch (e) {
    const errors = String((e as Error).message).split('\n');
    diag(errors.join(' '));
    await writeLine(eventLine({ event: 'error', ok: false, errors }));
    process.exitCode = 1;
  }
}

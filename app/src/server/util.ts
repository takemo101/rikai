// 共通の小さな道具（エラー・時刻・JSON の読み書き・待つ）。ほかのモジュールに依存しない。
import fs from 'node:fs';
import path from 'node:path';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
export const now = (): string => new Date().toISOString();

/** そのプロセスが動いているか（シグナル 0 は、送らず、確かめるだけ。EPERM は、別のユーザーのプロセスが動いている） */
export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function readJSON<T>(p: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw e;
  }
}
export function writeJSON(p: string, v: unknown, mode?: number): void {
  const tmp = `${p}.${process.pid}.tmp`;
  try {
    // 置かれていたもの（リンクを含む）は消してから、新しく作る（`wx`：リンクの先に書かない）
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { flag: 'wx', ...(mode ? { mode } : {}) });
    fs.renameSync(tmp, p);
  } catch (e) {
    fs.rmSync(tmp, { force: true }); // 失敗した一時ファイルを残さない（元のファイルは、そのまま）
    throw e;
  }
}

export const str = (v: unknown, max = 20000): string => String(v == null ? '' : v).slice(0, max);

/**
 * `base`（`.rikai/`）から `file` までの途中か行き先が、シンボリックリンクか（`base` の外も true）。`base` 自身は見ない（利用者が置いたもの）。
 * 開いたリポジトリは、`.rikai/` の中のファイルもコミットできる：リンクを辿ると、外のファイル・合言葉を読み書きさせられる
 */
export function hasLink(base: string, file: string): boolean {
  const rel = path.relative(base, file);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return true;
  let at = base;
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    let st: fs.Stats | undefined;
    try {
      st = fs.lstatSync(at, { throwIfNoEntry: false });
    } catch {
      // 調べられない名前（NUL・長すぎる・権限）は、開くこともできない：呼ぶ側の読み書きが、同じ理由で失敗する
      return false;
    }
    // ここから先は、まだ無い（フォルダでないものの下にも、何も無い）
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
    if (!st.isDirectory()) return false;
  }
  return false;
}

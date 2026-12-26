// ターミナルのエージェント（poll・pull・watch）と、画面から起こすエージェントの、共存。同じ round を、両方が処理しないための印（どれも `.rikai/<topic>/` の中。`rev` は進めない）：
// - `.waiting-<pid>`：poll・watch が、待っている間だけ置く。pid が死んでいれば、無視する。
// - `.claim.json`：round の引き渡し先。トピックのロックの下で置く。`terminal` は、番号が `round` 以下の未処理の round を持つ（apply で処理済みになれば、効かなくなる）。
//   `screen` は、その round が未処理で、持ち主（サーバー）の pid が生きている間だけ有効。
import fs from 'node:fs';
import path from 'node:path';
import type { Store } from './store';
import { isAlive, readJSON, writeJSON } from './util';

type Claim = { round: number; by: 'terminal' } | { round: number; by: 'screen'; pid: number };

/**
 * いちばん古い未処理の round を、誰が持つか。`screen`・`terminal`：引き渡し済み。`terminal-waiting`：ターミナルが待っている（未処理がなくても）。
 * `unclaimed`：未処理があり、持ち主がいない。`none`：未処理も、待っているターミナルもない
 */
export type Handoff = 'none' | 'terminal-waiting' | 'terminal' | 'screen' | 'unclaimed';

/** 画面の引き渡しの結果。`round` は、処理する（いちばん古い未処理の）番号。断る理由の `none` は、未処理の round がない */
export type ScreenClaim = { ok: true; round: number } | { ok: false; reason: Exclude<Handoff, 'unclaimed'> };

const claimFile = (store: Store, slug: string): string => store.tfile(slug, '.claim.json');
const pendingOf = (store: Store, slug: string): number[] => store.loadMeta(slug).pending ?? [];

/** 有効な引き渡しの印（なければ null）。持ち主が死んだ画面の印は、ないものとする */
function readClaim(store: Store, slug: string): Claim | null {
  const c = readJSON<Claim | null>(claimFile(store, slug), null);
  return c?.by === 'screen' && !isAlive(c.pid) ? null : c;
}

function waitingMarks(dir: string): { file: string; pid: number }[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const m = /^\.waiting-(\d+)$/.exec(name);
    return m ? [{ file: path.join(dir, name), pid: Number(m[1]) }] : [];
  });
}

/** ターミナル側の印は、置けなくても（書けないサンドボックスなど）、コメントは渡す：知らせて、続ける。ほかの失敗は、投げる */
function unwritable(e: unknown): void {
  const code = (e as NodeJS.ErrnoException).code;
  if (code !== 'EACCES' && code !== 'EPERM' && code !== 'EROFS') throw e;
  process.stderr.write(
    `注意: 引き渡しの印を置けません（${code}）。画面のエージェントが、同じコメントに答えることがあります\n`,
  );
}

/** このプロセスが待っている印を置く。返すのは、消す関数。死んだプロセスの印は、ついでに掃く */
export function markWaiting(store: Store, slug: string): () => void {
  const dir = store.tfile(slug);
  const own = path.join(dir, `.waiting-${process.pid}`);
  try {
    for (const w of waitingMarks(dir)) if (!isAlive(w.pid)) fs.rmSync(w.file, { force: true });
    fs.rmSync(own, { force: true }); // 置かれていたリンクの先には書かない
    fs.writeFileSync(own, '', { flag: 'wx' });
  } catch (e) {
    unwritable(e);
    return () => {};
  }
  return () => fs.rmSync(own, { force: true });
}

/** 未処理の `round` を、ターミナルに渡す（印を置く）。画面が持っていれば、何も書かずに false */
export function claimTerminal(store: Store, slug: string, round: number): boolean {
  // 書かずに決まるなら、その答え（待つ側は、何度も呼ぶので、ロックを取らない）
  const settled = (): boolean | null => {
    const c = readClaim(store, slug);
    if (c?.by === 'screen') return pendingOf(store, slug).includes(c.round) ? false : null;
    return c && c.round >= round ? true : null;
  };
  const known = settled();
  if (known !== null) return known;
  try {
    return store.withLock(slug, () => {
      const now = settled();
      if (now !== null) return now;
      // 読んだあとに処理済みになった round には、印を置かない
      if (pendingOf(store, slug).includes(round)) writeJSON(claimFile(store, slug), { round, by: 'terminal' });
      return true;
    });
  } catch (e) {
    unwritable(e);
    return true;
  }
}

/** いまの引き渡しの状態（読むだけ） */
export function handoffState(store: Store, slug: string): Handoff {
  const pending = pendingOf(store, slug);
  const oldest = pending.length ? Math.min(...pending) : null;
  if (oldest !== null) {
    const c = readClaim(store, slug);
    if (c?.by === 'screen' && pending.includes(c.round)) return 'screen';
    if (c?.by === 'terminal' && c.round >= oldest) return 'terminal';
  }
  if (waitingMarks(store.tfile(slug)).some((w) => isAlive(w.pid))) return 'terminal-waiting';
  return oldest === null ? 'none' : 'unclaimed';
}

/**
 * 画面のエージェント（このプロセス）が、いちばん古い未処理の round を受け持つ。待っている・渡し済みのターミナルがあれば、断る。
 * `force`（人が「画面の AI で答える」を押した）は、ターミナルより優先する。画面がすでに受け持っている round は、`force` でも断る。
 */
export function claimScreen(store: Store, slug: string, opts: { force?: boolean } = {}): ScreenClaim {
  store.loadMeta(slug); // 存在しないトピックは、ロックのフォルダを作る前に 404
  return store.withLock(slug, (): ScreenClaim => {
    const state = handoffState(store, slug);
    const pending = pendingOf(store, slug);
    if (!pending.length) return { ok: false, reason: 'none' };
    if (state !== 'unclaimed' && (state === 'screen' || !opts.force)) return { ok: false, reason: state };
    const round = Math.min(...pending);
    writeJSON(claimFile(store, slug), { round, by: 'screen', pid: process.pid } satisfies Claim);
    return { ok: true, round };
  });
}

/** このプロセスの、画面の引き渡しの印を消す（失敗・停止・完了のとき）。ターミナルや、ほかのプロセスの印は、残す */
export function releaseScreen(store: Store, slug: string): void {
  store.withLock(slug, () => {
    const c = readClaim(store, slug);
    if (c?.by === 'screen' && c.pid === process.pid) fs.rmSync(claimFile(store, slug), { force: true });
  });
}

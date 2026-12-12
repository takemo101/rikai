// 起動したサーバーの情報（`.rikai/.server.json`）：型・読み・書き・消し。書くのはサーバー自身（`cli/main.ts` の `serve`）、読むのは CLI（`cli/viewer.ts`）とサーバーの終了（`serve.ts` の `shutdown`）。
// `server/` が `cli/` を読まない向きにするため、形と読み書きは、ここに置く。
import fs from 'node:fs';
import type { Store } from './store';
import { readJSON, writeJSON } from './util';

export interface ServerInfo {
  pid: number;
  port: number;
  /** 合言葉（起動のたびに作る）。この URL（`?t=`）と `x-rikai-token` で受ける */
  token: string;
  root: string;
  /** 起動した時刻（ISO 8601） */
  startedAt: string;
}

/** 置かれている情報（なければ null）。動いているかは、見ていない（`cli/viewer.ts` の `runningServer`） */
export const readServerInfo = (store: Pick<Store, 'serverFile'>): ServerInfo | null =>
  readJSON<ServerInfo | null>(store.serverFile(), null);

/** 合言葉を含むので、自分だけが読める権限（0600）で置く */
export const writeServerInfo = (store: Pick<Store, 'serverFile'>, info: ServerInfo): void =>
  writeJSON(store.serverFile(), info, 0o600);

/** 消す。なくても・消せなくても、続ける（残っても、次の起動が作り直す） */
export function removeServerInfo(store: Pick<Store, 'serverFile'>): void {
  try {
    fs.unlinkSync(store.serverFile());
  } catch {
    // ない・消せない：残っても、runningServer が、動いていないものとして扱う
  }
}

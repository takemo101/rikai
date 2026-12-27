// チャット（F93）の履歴：資料は `.rikai/<slug>/.chat.json`、全体は `.rikai/.chat.json`（0600）。
// この PC の会話の記録で、資料のデータではない（`rev` を進めない・書き出し・status・pull に出ない）。書くのは runner.ts だけ。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CHAT_PROJECT, type ChatUserMessage } from '../../shared/chat';
import type { Store } from '../store';
import { writeJSON } from '../util';

const KEEP = 200;
const ANSWER_MAX = 20_000;

const base = { id: z.string(), at: z.string(), text: z.string() };
const userSchema = z.object({ ...base, role: z.literal('user'), quote: z.string().nullable() });
const aiSchema = z.object({
  ...base,
  role: z.literal('ai'),
  /** null は、答えが出ていない（待ち・作業中・途中でサーバーが終わった。いまの列と仕事から決める） */
  state: z.enum(['done', 'stopped', 'failed']).nullable(),
  error: z.object({ text: z.string(), command: z.string().nullable() }).nullable(),
  updated: z.array(z.object({ page: z.string(), version: z.number() })),
  /** 答えた会話の番号（画面には出さない） */
  session: z.string().nullable(),
});
const fileSchema = z.object({ messages: z.array(z.discriminatedUnion('role', [userSchema, aiSchema])) });

export type StoredReply = z.infer<typeof aiSchema>;
export type StoredMessage = ChatUserMessage | StoredReply;

/** `key` はトピック名か `CHAT_PROJECT` */
function fileOf(store: Store, key: string): string {
  return path.join(key === CHAT_PROJECT ? store.base : store.tfile(key), '.chat.json');
}

/** 無い・壊れている・リンク（辿らない） → 空 */
export function readHistory(store: Store, key: string): StoredMessage[] {
  const file = fileOf(store, key);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return [];
  }
  return fileSchema.safeParse(raw).data?.messages ?? [];
}

/** 読んで、直して、書く（資料の会話は、トピックのロックの下） */
export function updateHistory(store: Store, key: string, change: (messages: StoredMessage[]) => StoredMessage[]): void {
  const run = (): void => {
    const messages = change(readHistory(store, key))
      .slice(-KEEP)
      .map((m) => (m.role === 'ai' && m.text.length > ANSWER_MAX ? { ...m, text: m.text.slice(0, ANSWER_MAX) } : m));
    const file = fileOf(store, key);
    if (!messages.length) fs.rmSync(file, { force: true });
    else writeJSON(file, { messages }, 0o600);
  };
  if (key === CHAT_PROJECT) {
    store.ensureBase();
    run();
  } else store.withLock(key, run);
}

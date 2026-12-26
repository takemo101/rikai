// 画面のエージェント・モデル・考える深さの選びと、トピックごとの会話の番号（`.rikai/.agent.json`。0600）。この PC だけのもので、資料のデータではない。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AGENT_IDS } from '../../shared/agent';
import type { Store } from '../store';
import { writeJSON } from '../util';

const optionSchema = z.object({ id: z.string(), name: z.string(), group: z.string().nullable() });
const choiceSchema = z.object({
  agent: z.enum(AGENT_IDS),
  model: optionSchema.nullable().default(null),
  effort: optionSchema.nullable().default(null),
  /** トピック → エージェントが覚えている会話の番号 */
  sessions: z.record(z.string(), z.string()).default({}),
});
export type AgentChoiceFile = z.infer<typeof choiceSchema>;

const fileOf = (store: Store): string => path.join(store.base, '.agent.json');

/** 選んだもの。無い・壊れている → null（選び直せば書き直される） */
export function readChoice(store: Store): AgentChoiceFile | null {
  // 無い・リンク（辿らない）
  if (!fs.lstatSync(fileOf(store), { throwIfNoEntry: false })?.isFile()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(fileOf(store), 'utf8'));
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return null;
  }
  return choiceSchema.safeParse(raw).data ?? null;
}

export function writeChoice(store: Store, choice: AgentChoiceFile | null): void {
  if (choice === null) {
    fs.rmSync(fileOf(store), { force: true });
    return;
  }
  store.ensureBase();
  writeJSON(fileOf(store), choice, 0o600);
}

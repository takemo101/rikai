// rikai の道具の呼び出しを、画面の「していること」の言い方に：見出し（「返信 2・版 1 を書く」）と、1 つずつの行。
// 中身はエージェントの文字（データ）。長い文は初めだけ。
import type { ToolSaid } from './activity';

const GIST_KEEP = 160;

function gist(text: unknown): string {
  // 1 行にするので、Markdown の記号（見出し・箇条書き・太字）は外す
  const line = String(text ?? '')
    .replace(/^\s*(?:[-*>]|#+|\d+\.)\s+|\*\*|`/gmu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return line.length > GIST_KEEP ? `${line.slice(0, GIST_KEEP)}…` : line;
}

const items = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : [];

/** `rikai_apply` の入力：返信・版・子ページ・質問（新しいコメント） */
export function sayApply(args: Readonly<Record<string, unknown>>): ToolSaid {
  const groups = [
    ['返信', items(args.replies).map((r) => gist(r.body))],
    ['版', items(args.revisions).map((r) => gist(r.page))],
    ['子ページ', items(args.pages).map((r) => gist(r.title ?? r.id))],
    ['質問', items(args.threads).map((r) => gist(r.body))],
  ] as const;
  const counts = groups.filter(([, list]) => list.length).map(([label, list]) => `${label} ${list.length}`);
  return {
    title: counts.length ? `${counts.join('・')} を書く` : '返信・資料の直しを書く',
    lines: groups.flatMap(([label, list]) => list.map((t) => `${label}：${t}`)),
  };
}

export const sayNew = (topic: string, title: string): ToolSaid => ({
  title: `資料「${gist(title) || topic}」を作る`,
  lines: [`トピック：${topic}`],
});

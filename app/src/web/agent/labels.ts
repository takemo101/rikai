// 画面のエージェントの、状態と仕事の呼び方
import type { AgentActivity, AgentStatus, AgentView } from '../../shared/agent';

export const STATUS_LABEL: Record<AgentStatus, string> = {
  off: '未選択',
  unconfirmed: '確認が必要',
  idle: '待機中',
  working: '作業中',
  asking: '許可待ち',
  failed: '失敗',
};

export const selectedChoice = (agent: AgentView) => agent.agents.find((a) => a.id === agent.selected) ?? null;
/** 使える（このサーバーで確認した）エージェント。前の選びを確認する前は null */
export const confirmedChoice = (agent: AgentView) => (agent.status === 'unconfirmed' ? null : selectedChoice(agent));

/** いまの（終わっていれば最後の）仕事の呼び方。仕事がなければ null。題が分かれば題、まだなら slug */
export function jobName(agent: AgentView, title?: string): string | null {
  const { job } = agent;
  if (!job) return null;
  if (job.kind === 'new') return '新しい資料';
  if (job.kind === 'round') return `「${title ?? job.slug}」への返信`;
  return job.slug === null ? '全体の質問' : `「${title ?? job.slug}」の質問`;
}

/** いまの仕事の 1 行 */
export function jobText(agent: AgentView, title?: string): string | null {
  const { job, status } = agent;
  const what = jobName(agent, title);
  if (!job || !what) return null;
  const state =
    status === 'working' || status === 'asking'
      ? '進めています'
      : status === 'failed'
        ? '失敗しました'
        : '終わりました';
  return `${what}：${state}${job.queued ? `（ほか ${job.queued} 件が待っています）` : ''}`;
}

/** 最後の道具のあとの文（返答になりうるもの。道具の前の文は「これから調べます」など。サーバーの `lastText` と同じ） */
export function finalText(log: readonly AgentActivity[]): string {
  const last = log.findLastIndex((e) => e.kind === 'tool');
  return log
    .slice(last + 1)
    .flatMap((e) => (e.kind === 'text' ? [e.text.trim()] : []))
    .join('\n\n');
}

/** いましていることの 1 行 */
export function nowText(log: readonly AgentActivity[]): string {
  const last = log.at(-1);
  if (!last) return '準備しています';
  return last.kind === 'tool' ? last.title : last.kind === 'thought' ? '考えています' : '返答を書いています';
}

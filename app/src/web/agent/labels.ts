// 画面のエージェントの、状態と仕事の呼び方
import type { AgentStatus, AgentView } from '../../shared/agent';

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

/** いまの（終わっていれば最後の）仕事の 1 行。仕事がなければ null */
export function jobText(agent: AgentView): string | null {
  const { job, status } = agent;
  if (!job) return null;
  const what = job.kind === 'new' ? '新しい資料' : `「${job.slug}」への返信`;
  const state =
    status === 'working' || status === 'asking'
      ? '進めています'
      : status === 'failed'
        ? '失敗しました'
        : '終わりました';
  return `${what}：${state}${job.queued ? `（ほか ${job.queued} 件が待っています）` : ''}`;
}

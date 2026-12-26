// 画面のエージェント（`/api/agent…`）の読み取りと操作。今の状態は、ここ（TanStack Query）だけが持つ。
// - 機能がないサーバー（Windows・古い版）は、`GET /api/agent` が 404：値は null（画面は、入口を出さない）。null になったら、取り直さない
// - 取り直し：通知（SSE の `changed {agent:true}`：events.ts）。切れている間だけ、1.5 秒ごと
// - 操作の応答は使わず、終わったら取り直す（応答は、どのトピックの引き渡し先かを持たない）
import { keepPreviousData, type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { AgentId, AgentSettingKind, AgentView } from '../../shared/agent';
import { toast, useUi } from '../store/ui';
import { api, read } from './client';
import { POLL_MS } from './queryClient';

export const agentKey = ['agent'] as const;

/** 持っている今を取り直す（機能がない〔null〕ものは、取りにいかない） */
export const refetchAgent = (client: QueryClient): Promise<void> =>
  client.invalidateQueries({ queryKey: agentKey, predicate: (q) => q.state.data !== null });

async function fetchAgent(topic: string | null): Promise<AgentView | null> {
  const res: Response = await api.api.agent.$get({ query: topic === null ? {} : { topic } });
  if (res.status === 404) return null;
  return (await read<{ agent?: AgentView }>(res)).agent ?? null;
}

/**
 * いまのエージェント。`topic`：引き渡し先（`handoff`）を聞くトピック。undefined はまだ届いていない・null は機能がない。
 * 前のトピックの値を見せている間は、引き渡し先を出さない
 */
export function useAgent(topic: string | null): { agent: AgentView | null | undefined; pending: boolean } {
  const live = useUi((s) => s.live);
  const q = useQuery({
    queryKey: [...agentKey, topic],
    queryFn: () => fetchAgent(topic),
    gcTime: 0, // 前のトピックの古い値（古い `created`）を、後で使わない
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data === null || (live && query.state.error == null) ? false : POLL_MS),
  });
  const agent = q.data && q.isPlaceholderData ? { ...q.data, handoff: 'none' as const } : q.data;
  return { agent, pending: q.isPending };
}

/** 操作。成功なら true（失敗は、サーバーの文言をトーストに出して false） */
export function useAgentActions() {
  const client = useQueryClient();
  const send = useCallback(
    async (call: () => Promise<Response>): Promise<boolean> => {
      try {
        await read(await call());
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), true);
        return false;
      } finally {
        await refetchAgent(client);
      }
    },
    [client],
  );
  return useMemo(
    () => ({
      select: (agent: AgentId | null) => send(() => api.api.agent.select.$post({ json: { agent } })),
      loadSettings: () => send(() => api.api.agent.settings.$post()),
      setSetting: (kind: AgentSettingKind, value: string) =>
        send(() => api.api.agent.setting.$post({ json: { kind, value } })),
      newDoc: (request: string) => send(() => api.api.agent.new.$post({ json: { request } })),
      /** topic あり：そのトピックの round に答える。なし：失敗した仕事をもう一度 */
      run: (topic?: string) => send(() => api.api.agent.run.$post({ json: topic === undefined ? {} : { topic } })),
      stop: () => send(() => api.api.agent.stop.$post()),
      answer: (request: number, allow: boolean) => send(() => api.api.agent.answer.$post({ json: { request, allow } })),
    }),
    [send],
  );
}

// 画面の AI とのチャット（`/api/chat…`・F93）の読み取りと操作。会話は、ここ（TanStack Query）だけが持つ。
// - 取り直し：通知（SSE の `changed {agent:true}`：events.ts）。切れている間だけ、1.5 秒ごと
// - 操作の応答は使わず、終わったら、会話とエージェントの今を取り直す
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { ChatSendBody } from '../../shared/api';
import type { ChatView } from '../../shared/chat';
import { toast, useUi } from '../store/ui';
import { refetchAgent } from './agent';
import { api, read } from './client';
import { POLL_MS } from './queryClient';

const chatKey = ['chat'] as const;

export const refetchChat = (client: QueryClient): Promise<void> => client.invalidateQueries({ queryKey: chatKey });

/** `topic`：null は全体の会話 */
export function useChat(topic: string | null) {
  const live = useUi((s) => s.live);
  return useQuery({
    queryKey: [...chatKey, topic],
    queryFn: async () => {
      const res = await api.api.chat.$get({ query: topic === null ? {} : { topic } });
      return (await read<{ chat: ChatView }>(res)).chat;
    },
    refetchInterval: (query) => (live && query.state.error == null ? false : POLL_MS),
  });
}

/** 操作。成功なら true（失敗は、サーバーの文言をトーストに出して false） */
export function useChatActions() {
  const client = useQueryClient();
  const run = useCallback(
    async (call: () => Promise<Response>): Promise<boolean> => {
      try {
        await read(await call());
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), true);
        return false;
      } finally {
        await Promise.all([refetchChat(client), refetchAgent(client)]);
      }
    },
    [client],
  );
  return useMemo(() => {
    const scope = (topic: string | null) => (topic === null ? {} : { topic });
    return {
      send: (body: ChatSendBody) => run(() => api.api.chat.send.$post({ json: body })),
      stop: (id: string) => run(() => api.api.chat.stop.$post({ json: { id } })),
      clear: (topic: string | null) => run(() => api.api.chat.clear.$post({ json: scope(topic) })),
      restore: (topic: string | null) => run(() => api.api.chat.restore.$post({ json: scope(topic) })),
    };
  }, [run]);
}

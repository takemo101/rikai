// 画面の「新しい資料」でトピックができたら（`created` が変わったら）、そのトピックへ移る。開いたときにすでにある値では、移らない。
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { AgentView } from '../../shared/agent';
import { topicsKey } from '../api/queries';
import { navigate } from '../lib/route';

export function useFollowCreated(agent: AgentView | null | undefined): void {
  const client = useQueryClient();
  const seen = useRef<string | null | undefined>(undefined);
  const known = !!agent;
  const created = agent?.created ?? null;
  useEffect(() => {
    if (!known) return;
    const before = seen.current;
    seen.current = created;
    if (before === undefined || created === null || created === before) return;
    void client.invalidateQueries({ queryKey: topicsKey });
    navigate(created);
  }, [known, created, client]);
}

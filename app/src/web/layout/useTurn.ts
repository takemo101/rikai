import { useMemo } from 'react';
import { type Turn, turnOfTopic } from '../lib/turn';
import type { View } from '../lib/view';
import { useUi } from '../store/ui';

/** 開いているトピックの、いまの状態（見たものの一覧が変わっても、取り直す）。`withoutUnsent`：未送信を数えない（上のバーの札：未送信は「AI に送る」の数で言う） */
export function useTurn(view: View | null, withoutUnsent = false): Turn | null {
  const seen = useUi((s) => s.seen);
  const topic = view?.topic;
  return useMemo(
    () =>
      topic
        ? turnOfTopic({
            threads: topic.threads,
            unsent: withoutUnsent ? 0 : topic.unsent,
            pending: topic.meta.pending?.length ?? 0,
            closed: topic.meta.closed,
            seen,
          })
        : null,
    [topic, seen, withoutUnsent],
  );
}

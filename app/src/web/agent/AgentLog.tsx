// していること。エージェントの文・道具の入出力は非信頼：すべてテキストとして描く（HTML にも Markdown にもしない）。
import { Check, LoaderCircle, Minus, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { AgentActivity } from '../../shared/agent';

const STATE = {
  running: { Icon: LoaderCircle, label: '実行中' },
  done: { Icon: Check, label: '完了' },
  failed: { Icon: X, label: '失敗' },
  ended: { Icon: Minus, label: '終了（結果なし）' },
} as const;

export function AgentLog({ entries }: { entries: readonly AgentActivity[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // 下端にいる間は、新しい行を追う
  // biome-ignore lint/correctness/useExhaustiveDependencies: 行が変わったときに、下端へ
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [entries]);

  return (
    <div
      className="ag-log"
      ref={ref}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: 長い記録を、キーボードでスクロールする
      tabIndex={0}
      role="log"
      aria-label="していること"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {entries.map((e) => {
        if (e.kind !== 'tool')
          return (
            <p key={e.id} className={e.kind === 'thought' ? 'ag-say ag-thought' : 'ag-say'}>
              {e.text}
            </p>
          );
        const { Icon, label } = STATE[e.state];
        return (
          <div key={e.id} className="ag-tool" data-state={e.state}>
            <div className="ag-tool-h">
              <Icon aria-hidden="true" focusable="false" />
              <span className="turn-sr">{label}</span>
              <span className="ag-tool-t">{e.title}</span>
            </div>
            {e.lines.length ? (
              <ul>
                {e.lines.map((line, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同じ行が重なりうる。並びは変わらない
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
            {e.input ? <pre>{e.input}</pre> : null}
            {e.output ? (
              <details>
                <summary>結果</summary>
                <pre>{e.output}</pre>
              </details>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

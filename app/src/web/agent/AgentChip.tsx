// 上のバーの札「AI：<エージェント>・状態」と、その下の欄（非モーダル：本文は触れるまま）。閉じる：Esc（焦点は札へ）・外を押す・もう一度札を押す。
// ダイアログ（許可の確認・新しい資料）の中を押しても、閉じない。
import { Bot } from 'lucide-react';
import { type KeyboardEvent, useId, useRef } from 'react';
import type { AgentView } from '../../shared/agent';
import { isImeKey } from '../lib/keys';
import { useOutsideClose } from '../lib/outside';
import { useUi } from '../store/ui';
import { AgentPanel } from './AgentPanel';
import { STATUS_LABEL, selectedChoice } from './labels';

export function AgentChip({ agent, slug }: { agent: AgentView; slug: string | null }) {
  const open = useUi((s) => s.agentPanel);
  const setOpen = useUi((s) => s.setAgentPanel);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = selectedChoice(agent);
  const state = STATUS_LABEL[agent.status];
  const label = `AI：${current?.label ?? '未選択'}${current ? `・${state}` : ''}`;

  useOutsideClose(
    open,
    () => setOpen(false),
    (t) => !!wrap.current?.contains(t) || !!t.closest('dialog, #toast'),
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc で閉じる、欄全体の受け皿（操作の部品は、中のボタン）
    <span
      id="agent-menu"
      ref={wrap}
      onKeyDown={(e: KeyboardEvent) => {
        if (!open || e.key !== 'Escape' || isImeKey(e.nativeEvent)) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button
        id="btn-agent"
        ref={button}
        type="button"
        className={`ghost small ag-chip ag-${agent.status}`}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        onClick={() => setOpen(!open)}
      >
        <Bot aria-hidden="true" focusable="false" />
        <span className="ag-chip-t">
          <span className="ag-chip-name">AI{current ? `：${current.label}` : ''}</span>
          {current ? <span className="ag-chip-st">{state}</span> : null}
        </span>
      </button>
      {open ? (
        <div id={`${id}-pop`} className="agpop" role="dialog" aria-label="画面の AI">
          <AgentPanel agent={agent} slug={slug} />
        </div>
      ) : null}
    </span>
  );
}

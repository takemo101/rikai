// 「新しい資料」のダイアログ（`#newdlg`）：何を理解したいかを 1 欄に書く。エージェントを選んでいなければ、同じダイアログで選ぶ（同意の確認つき）。
// 閉じても、書いた文は残る。作れたら、欄を開いて、していることを見せる（できたトピックへは `useFollowCreated` が移る）。
import { FilePlus2 } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import type { AgentId, AgentView } from '../../shared/agent';
import { useAgentActions } from '../api/agent';
import { useModal } from '../layout/useModal';
import { useUi } from '../store/ui';
import { AgentList, Consent } from './AgentOptions';
import { confirmedChoice } from './labels';

export function NewDocDialog({ agent }: { agent: AgentView }) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = useUi((s) => s.dialog === 'new');
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<AgentId | null>(null);
  const [sending, setSending] = useState(false);
  const actions = useAgentActions();
  useModal(ref, open);

  const current = confirmedChoice(agent);
  // 確認の前は、前の選びを選んだ状態で、確認を見せる
  const marked = picked ?? agent.selected;
  const choice = current ?? agent.agents.find((a) => a.id === marked && a.ready) ?? null;
  const busy = agent.status === 'working' || agent.status === 'asking';
  const ready = !!choice && text.trim() !== '' && !sending;

  const send = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault();
    if (!ready) return;
    setSending(true);
    try {
      if (!current && !(await actions.select(choice.id))) return;
      if (!(await actions.newDoc(text))) return;
      setText('');
      setPicked(null);
      ref.current?.close();
      useUi.getState().setAgentPanel(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <dialog id="newdlg" className="ag-dlg" ref={ref} onClose={() => useUi.getState().closeDialog()}>
      <form onSubmit={(e) => void send(e)}>
        <h3>
          <FilePlus2 aria-hidden="true" focusable="false" />
          新しい資料
        </h3>
        <label className="note-label">
          何を理解したいですか
          <textarea
            id="newdlg-text"
            rows={4}
            placeholder="例：src/server の起動の流れ / PR 123 の変更の意図"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
            }}
          />
        </label>
        {current ? (
          <p className="ag-note">
            {current.label} が作ります。内容は {current.provider} に送られます。
          </p>
        ) : (
          <>
            <AgentList agents={agent.agents} value={marked} onChange={setPicked} />
            {choice ? <Consent choice={choice} /> : null}
          </>
        )}
        {busy ? <p className="ag-note">いまの仕事が終わってから、始めます。</p> : null}
        <div className="dlg-actions">
          <button type="button" className="ghost" onClick={() => ref.current?.close()}>
            キャンセル
          </button>
          <button type="submit" id="newdlg-ok" className="primary" disabled={!ready}>
            <FilePlus2 aria-hidden="true" focusable="false" />
            {current ? '作る' : 'このエージェントで作る'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

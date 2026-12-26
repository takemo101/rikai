// エージェントが求める許可の確認（`#permdlg`）。「今回だけ許可」か「許可しない」。閉じる（あとで・Esc）のは断ることではない：サーバーでは待ったままで、上のバーの札に「許可待ち」が残る。
// 文はエージェントの文字（非信頼）：全文を、テキストとして見せる。
import { ShieldQuestion } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { AgentView } from '../../shared/agent';
import { useAgentActions } from '../api/agent';
import { useModal } from '../layout/useModal';
import { isImeKey } from '../lib/keys';
import { useUi } from '../store/ui';
import { selectedChoice } from './labels';

export function PermissionDialog({ agent }: { agent: AgentView }) {
  const ref = useRef<HTMLDialogElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  const request = agent.request;
  const hidden = useUi((s) => s.permHidden);
  const open = !!request && hidden !== request.id;
  const [sending, setSending] = useState(false);
  const actions = useAgentActions();
  useModal(ref, open);

  // 開いたとき・別の確認に替わったときは、安全な「あとで」に焦点（打っている途中の Enter で許可しない）
  const id = request?.id;
  useEffect(() => {
    if (open && id !== undefined) later.current?.focus();
  }, [open, id]);

  const hide = (): void => {
    if (request) useUi.getState().hidePermission(request.id);
  };
  const answer = async (allow: boolean): Promise<void> => {
    if (!request || sending) return;
    setSending(true);
    await actions.answer(request.id, allow);
    setSending(false);
  };

  return (
    <dialog
      id="permdlg"
      className="ag-dlg"
      ref={ref}
      // ブラウザが閉じた（Esc）：あとで。自分で閉じた（答えた・隠した）あとは、何もしない
      onClose={() => {
        if (open && !ref.current?.open) hide();
      }}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Escape' && !isImeKey(e.nativeEvent)) e.stopPropagation(); // 画面の Esc（拡大表示などを閉じる）へ渡さない
      }}
    >
      {request ? (
        <>
          <h3>
            <ShieldQuestion aria-hidden="true" focusable="false" />
            許可の確認
          </h3>
          <p>{selectedChoice(agent)?.label ?? 'AI'} が、次の操作の許可を求めています。</p>
          <p className="ag-req-text">{request.text}</p>
          {request.detail ? (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: 長い内容を、キーボードでスクロールする
            <pre className="ag-req-detail" tabIndex={0}>
              {request.detail}
            </pre>
          ) : null}
          <p className="ag-note">
            許可は今回だけです。閉じても断ったことにはならず、上のバーの「許可待ち」から開き直せます。
          </p>
          <div className="dlg-actions">
            <button type="button" className="ghost ag-later" ref={later} onClick={hide}>
              あとで
            </button>
            <button type="button" className="ghost" disabled={sending} onClick={() => void answer(false)}>
              許可しない
            </button>
            <button type="button" className="primary" disabled={sending} onClick={() => void answer(true)}>
              今回だけ許可
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

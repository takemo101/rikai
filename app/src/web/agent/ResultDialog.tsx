// AI の返答（`#resultdlg`）：最後の返答を、返信と同じ無害化した Markdown で大きく見せる。作業の記録は、畳んでおく（返答がまだ無い間は、開いて見せる）。
// 返答・記録はエージェントの文字（非信頼）：返答は `ReplyBody`（PURIFY）だけを通し、記録は文字のまま。
import { Bot } from 'lucide-react';
import { type KeyboardEvent, useRef } from 'react';
import type { AgentView } from '../../shared/agent';
import { useTopics } from '../api/queries';
import { useModal } from '../layout/useModal';
import { isImeKey } from '../lib/keys';
import { ReplyBody } from '../panel/ReplyBody';
import { useUi } from '../store/ui';
import { AgentLog } from './AgentLog';
import { finalText, jobName, STATUS_LABEL, selectedChoice } from './labels';

export function ResultDialog({ agent }: { agent: AgentView }) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = useUi((s) => s.dialog === 'result');
  const { data: topics } = useTopics();
  useModal(ref, open);

  const busy = agent.status === 'working' || agent.status === 'asking';
  const answer = busy || agent.job?.kind === 'chat' ? '' : finalText(agent.log);
  // 返答として大きく出した文は、記録に重ねて出さない
  const after = agent.log.findLastIndex((e) => e.kind === 'tool');
  const record = answer ? agent.log.filter((e, i) => i <= after || e.kind !== 'text') : agent.log;
  const title = topics?.find((t) => t.slug === agent.job?.slug)?.title;

  return (
    <dialog
      id="resultdlg"
      className="ag-dlg"
      aria-labelledby="resultdlg-h"
      ref={ref}
      onClose={() => useUi.getState().closeDialog()}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Escape' && !isImeKey(e.nativeEvent)) e.stopPropagation(); // 画面の Esc へ渡さない
      }}
    >
      {/* 閉じている間は描かない（図は、見えない場所では大きさが測れない） */}
      {open ? (
        <>
          <h3 id="resultdlg-h">
            <Bot aria-hidden="true" focusable="false" />
            {jobName(agent, title) ?? 'AI の返答'}
          </h3>
          <p className="ag-note">
            {selectedChoice(agent)?.label ?? 'AI'}・{STATUS_LABEL[agent.status]}
          </p>
          {answer ? (
            <section className="ag-answer" aria-label="AI の返答">
              <ReplyBody text={answer} slug={agent.job?.slug ?? ''} />
            </section>
          ) : null}
          {!record.length ? null : answer ? (
            <details className="ag-record">
              <summary>作業の記録（{record.length} 件）</summary>
              <AgentLog entries={record} />
            </details>
          ) : (
            <AgentLog entries={record} />
          )}
          <div className="dlg-actions">
            <button type="button" className="ghost" onClick={() => ref.current?.close()}>
              閉じる
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

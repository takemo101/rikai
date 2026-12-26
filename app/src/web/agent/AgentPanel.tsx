// 上のバーの札の下の欄：いまの状態・止める・もう一度／画面の AI で答える・エージェントの選び・モデルと考える深さ・していること。

import { useQueryClient } from '@tanstack/react-query';
import { CircleStop, RotateCcw, ShieldQuestion, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AGENT_SETTING_KINDS, type AgentId, type AgentSettingKind, type AgentView } from '../../shared/agent';
import { refetchAgent, useAgentActions } from '../api/agent';
import { useUi } from '../store/ui';
import { AgentLog } from './AgentLog';
import { AgentList, Consent } from './AgentOptions';
import { confirmedChoice, jobText, STATUS_LABEL, selectedChoice } from './labels';

const SETTING_LABEL: Record<AgentSettingKind, string> = { model: 'モデル', effort: '考える深さ' };

export function AgentPanel({ agent, slug }: { agent: AgentView; slug: string | null }) {
  const actions = useAgentActions();
  const client = useQueryClient();
  const saved = selectedChoice(agent);
  const current = confirmedChoice(agent);
  const busy = agent.status === 'working' || agent.status === 'asking';
  const [changing, setChanging] = useState(false);
  const [picked, setPicked] = useState<AgentId | null>(null);
  const [loading, setLoading] = useState(false);
  const loadedFor = useRef<AgentId | null>(null);
  const picking = !current || changing;
  // 確認の前は、前の選びを選んだ状態で、確認を見せる
  const marked = picked ?? agent.selected;
  const next = agent.agents.find((a) => a.id === marked && a.ready && a.id !== current?.id) ?? null;
  const job = jobText(agent);

  // 開いたときは、今を取り直す（引き渡し先は、通知なしで変わりうる）
  useEffect(() => void refetchAgent(client), [client]);

  // モデルの一覧は、欄を開いたときだけ読む（失敗した仕事の表示を消さないよう、待機中だけ）
  const { selected, status } = agent;
  const unread = agent.settings.model.choices === null;
  useEffect(() => {
    if (!selected || status !== 'idle' || !unread || loadedFor.current === selected) return;
    loadedFor.current = selected;
    setLoading(true);
    void actions.loadSettings().finally(() => setLoading(false));
  }, [selected, status, unread, actions]);

  const choose = async (id: AgentId | null): Promise<void> => {
    if (await actions.select(id)) {
      setChanging(false);
      setPicked(null);
    }
  };

  return (
    <>
      <div className="ag-head">
        <div className="ag-head-t">
          <strong>{saved?.label ?? '画面の AI は未選択'}</strong>
          {saved ? <span className={`ag-state ag-${agent.status}`}>{STATUS_LABEL[agent.status]}</span> : null}
        </div>
        {busy ? (
          <button type="button" className="ghost small" onClick={() => void actions.stop()}>
            <CircleStop aria-hidden="true" focusable="false" />
            止める
          </button>
        ) : null}
      </div>
      {job ? <p className="ag-note">{job}</p> : null}
      {saved && !current ? (
        <p className="ag-note">
          このプロジェクトに、前の選びが残っています。下の内容を確認するまで、何も起こしません。
        </p>
      ) : null}

      {agent.request ? (
        <div className="ag-box warn">
          <p>許可を待っています：{agent.request.text}</p>
          <button type="button" className="primary small" onClick={() => useUi.getState().hidePermission(null)}>
            <ShieldQuestion aria-hidden="true" focusable="false" />
            確認を開く
          </button>
        </div>
      ) : null}

      {agent.error ? (
        <div className="ag-box err" role="alert">
          <p>
            <TriangleAlert aria-hidden="true" focusable="false" />
            {agent.error.text}
          </p>
          {agent.error.command ? (
            <p>
              ターミナルで実行：<code>{agent.error.command}</code>
            </p>
          ) : null}
          {agent.job ? (
            <button type="button" className="ghost small" onClick={() => void actions.run()}>
              <RotateCcw aria-hidden="true" focusable="false" />
              もう一度
            </button>
          ) : null}
        </div>
      ) : null}

      {/* この round の失敗は、上の「もう一度」が受ける（ボタンを 2 つ並べない） */}
      {current && slug && agent.handoff !== 'none' && !(agent.error && agent.job?.slug === slug) ? (
        <div className="ag-box">
          {agent.handoff === 'terminal-waiting' ? (
            <p>このトピックは、ターミナルのエージェントが待っています。返信はターミナルから届きます。</p>
          ) : agent.handoff === 'screen' ? (
            <p>このトピックのコメントは、画面の AI が受け持っています。</p>
          ) : (
            <>
              <p>
                {agent.handoff === 'terminal'
                  ? 'このトピックのコメントは、ターミナルのエージェントに渡しました。'
                  : 'このトピックには、まだ返信のないコメントがあります。'}
              </p>
              <button type="button" className="ghost small" onClick={() => void actions.run(slug)}>
                {agent.handoff === 'terminal' ? '画面の AI で答える' : 'AI に答えてもらう'}
              </button>
            </>
          )}
        </div>
      ) : null}

      {picking ? (
        <div className="ag-pick">
          <AgentList agents={agent.agents} value={marked} disabled={busy} onChange={setPicked} />
          {next ? <Consent choice={next} /> : null}
          <div className="ag-row">
            {next ? (
              <button type="button" className="primary small" disabled={busy} onClick={() => void choose(next.id)}>
                このエージェントを使う
              </button>
            ) : null}
            {current ? (
              <button
                type="button"
                className="ghost small"
                onClick={() => {
                  setChanging(false);
                  setPicked(null);
                }}
              >
                戻る
              </button>
            ) : null}
            {saved ? (
              <button type="button" className="ghost small" disabled={busy} onClick={() => void choose(null)}>
                画面の AI を使わない
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="ag-current">
          <p className="ag-note">送り先：{current.provider}</p>
          <button
            type="button"
            className="ghost small"
            disabled={busy}
            title={busy ? '動いている間は替えられません。止めてから替えてください' : undefined}
            onClick={() => setChanging(true)}
          >
            AI を替える
          </button>
        </div>
      )}

      {current && !changing ? (
        <div className="ag-settings">
          {loading ? <p className="ag-note">モデルの一覧を読んでいます…</p> : null}
          {AGENT_SETTING_KINDS.map((kind) => {
            const { current: value, choices } = agent.settings[kind];
            if (!choices?.length) return null;
            const groups = [...new Set(choices.map((o) => o.group))];
            return (
              <label key={kind} className="ag-setting">
                <span>{SETTING_LABEL[kind]}</span>
                <select
                  value={value?.id ?? ''}
                  disabled={busy}
                  onChange={(e) => void actions.setSetting(kind, e.target.value)}
                >
                  {value ? null : <option value="">エージェントの設定のまま</option>}
                  {groups.map((group) => {
                    const options = choices
                      .filter((o) => o.group === group)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ));
                    return group === null ? (
                      options
                    ) : (
                      <optgroup key={group} label={group}>
                        {options}
                      </optgroup>
                    );
                  })}
                </select>
              </label>
            );
          })}
        </div>
      ) : null}

      {agent.log.length ? <AgentLog entries={agent.log} /> : null}
    </>
  );
}

// エージェントを選ぶ一覧と、選ぶ前の同意の確認（送り先・できること・確認を出さずにすること）。名前・理由はサーバーの文字：テキストとして描く。
import { useId } from 'react';
import type { AgentChoice, AgentId } from '../../shared/agent';

export function AgentList({
  agents,
  value,
  disabled,
  onChange,
}: {
  agents: readonly AgentChoice[];
  value: AgentId | null;
  disabled?: boolean;
  onChange: (id: AgentId) => void;
}) {
  const name = useId();
  const ready = agents.filter((a) => a.ready);
  const unready = agents.filter((a) => !a.ready);
  const item = (a: AgentChoice) => (
    <div key={a.id} className="ag-item">
      <label>
        <input
          type="radio"
          name={name}
          value={a.id}
          checked={value === a.id}
          disabled={!a.ready}
          onChange={() => onChange(a.id)}
        />
        <span className="ag-item-name">{a.label}</span>
        <span className="ag-item-provider">{a.provider}</span>
      </label>
      {a.ready ? null : (
        <div className="ag-item-why">
          {a.why}
          {a.install ? <code>{a.install}</code> : null}
        </div>
      )}
    </div>
  );
  return (
    <fieldset className="ag-list" disabled={disabled}>
      <legend>使う AI</legend>
      {ready.map(item)}
      {unready.length ? (
        // 使えるものがなければ、理由と入れ方を開いて見せる
        <details className="ag-unready" open={ready.length === 0}>
          <summary>この PC で使えない AI（{unready.length}）</summary>
          {unready.map(item)}
        </details>
      ) : null}
    </fieldset>
  );
}

export function Consent({ choice }: { choice: AgentChoice }) {
  const silent = choice.silent?.split('。').filter(Boolean) ?? [];
  return (
    <section className="ag-consent" aria-label={`${choice.label} を使う前の確認`}>
      <p>
        依頼・コメント・資料と、読んだプロジェクトのファイルは、<strong>{choice.provider}</strong> に送られます。
      </p>
      <p>
        プロジェクトのファイルは確認なしで読み、書き換えはしません（資料の作成と返信は rikai
        の道具だけ）。コマンド・Web・プロジェクトの外の読み取りは、そのつど確認します。
      </p>
      {silent.length ? (
        <>
          <p className="ag-consent-h">ただし、次のことは確認なしで起こりえます・守れません</p>
          <ul>
            {silent.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

// 左の一覧の、節の見出し（「理解の対象」「ページ」「見出し」）：押すと、その節を畳む・開く（状態は、`rikai-ui` の `sideFold` に保つ）。押す場所は 28px 以上・`aria-expanded`。
// 畳んでいる間は、数を出す（中身が見えなくても、何件あるか分かる）。
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SideFoldKey } from '../lib/storage';
import { useUi } from '../store/ui';

export function SectionHead({
  foldKey,
  label,
  count,
  action,
}: {
  foldKey: SideFoldKey;
  label: string;
  count: number;
  /** 見出しの右に置く、小さな操作（畳むボタンとは別） */
  action?: ReactNode;
}) {
  const folded = useUi((s) => s.ui.sideFold[foldKey]);
  const Chevron = folded ? ChevronRight : ChevronDown;
  return (
    <div className={action ? 'side-h has-act' : 'side-h'}>
      <button
        type="button"
        className="side-hb"
        aria-expanded={!folded}
        title={folded ? `「${label}」を開く` : `「${label}」を畳む`}
        onClick={() => useUi.getState().toggleFold(foldKey)}
      >
        <Chevron aria-hidden="true" focusable="false" />
        <span>{label}</span>
        {folded ? <span className="side-hn">{count}</span> : null}
      </button>
      {action}
    </div>
  );
}

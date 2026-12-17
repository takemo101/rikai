// コメントの範囲のタブ：3 種類のページ（スライド・フロー・ボード）で共通。クラス名 `slfilter` は、スライド専用だった頃の名残（試験・e2e が選ぶので改名しない）。
// （スライドの「このスライド／すべて」・フローの「選んだもの／すべて」・ボードの「このフレーム／すべて」）。`dataAttr`：e2e が選ぶ印（`data-slfilter`・`data-flfilter`・`data-bdfilter`）。
import type { ReactNode } from 'react';

export interface ScopeTab<K extends string> {
  key: K;
  label: string;
  count: number;
  title?: string;
}

export function ScopeTabs<K extends string>({
  label,
  tabs,
  current,
  onPick,
  dataAttr,
}: {
  label: string;
  tabs: readonly ScopeTab<K>[];
  current: K;
  onPick: (key: K) => void;
  dataAttr: 'data-slfilter' | 'data-flfilter' | 'data-bdfilter';
}): ReactNode {
  return (
    <div className="tabs slfilter" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          type="button"
          role="tab"
          className={`tab${current === t.key ? ' on' : ''}`}
          aria-selected={current === t.key}
          {...{ [dataAttr]: t.key }}
          key={t.key}
          title={t.title}
          onClick={() => onPick(t.key)}
        >
          {t.label}
          <span className="n">{t.count}</span>
        </button>
      ))}
    </div>
  );
}

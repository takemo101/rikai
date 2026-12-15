// フローの上のバー（F77）：拡大・縮小・全体に合わせる（倍率の表示つき）・向き（表示だけ：向きは、AI が JSON で決める）・カードと線の数。ボタンは、24px 以上・`aria-label` つき。
// 狭い窓（760px 以下）では、カードの一覧（☰）から選べることを、1 行で案内する（スライドの狭い窓の案内と同じ流儀）。コメントの印を隠す・最大表示は、既存の入口（右のパネル・最大表示の帯）。
import { Maximize, Minus, Plus } from 'lucide-react';
import { DIRECTION_LABEL } from '../lib/flowNames';
import type { FlowLayout } from './laid';

export interface FlowBarProps {
  layout: FlowLayout;
  pct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

export function FlowBar({ layout, pct, onZoomIn, onZoomOut, onFit }: FlowBarProps) {
  return (
    <div className="flowbar" role="toolbar" aria-label="フローの表示">
      <button type="button" className="iconbtn" title="縮小" aria-label="縮小" onClick={onZoomOut}>
        <Minus aria-hidden="true" focusable="false" />
      </button>
      <span className="fb-pct" aria-live="off" title="拡大率">
        {pct}%
      </span>
      <button type="button" className="iconbtn" title="拡大" aria-label="拡大" onClick={onZoomIn}>
        <Plus aria-hidden="true" focusable="false" />
      </button>
      <button type="button" className="fb-fit" title="全体が見えるように合わせます" onClick={onFit}>
        <Maximize aria-hidden="true" focusable="false" />
        全体に合わせる
      </button>
      <span className="fb-info" title="向きは、AI が、フローの JSON で決めます">
        向き：{DIRECTION_LABEL[layout.direction]}
      </span>
      <span className="fb-info">
        カード {layout.cards.length}・線 {layout.edges.length}
      </span>
      <span className="fb-hint">一覧（☰）から、カードを選べます</span>
    </div>
  );
}

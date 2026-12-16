// フローの上のバー（F77）：拡大・縮小・全体に合わせる（倍率の表示つき）・向き（表示だけ：向きは、AI が JSON で決める）・カードと線の数。ボタンは、24px 以上・`aria-label` つき。
// 右端に、変更の見出し（`extra`：「変更を重ねる」の `FlowChanges`）。広げた一覧は、このバーの下に、図へ重ねて出る（バーの外：`role="toolbar"` に、一覧を入れない。位置は、`.flowtop` が持つ）。
// 狭い窓（760px 以下）では、カードの一覧（☰）から選べることを、1 行で案内する（スライドの狭い窓の案内と同じ流儀）。コメントの印を隠す・最大表示は、既存の入口（右のパネル・最大表示の帯）。
import { Maximize, Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { countText, directionText, FLOW_TEXT } from '../lib/flowNames';
import type { FlowLayout } from './laid';

interface FlowBarProps {
  layout: FlowLayout;
  pct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  /** バーの右端（変更の見出し）。なければ、出さない */
  extra?: ReactNode;
}

export function FlowBar({ layout, pct, onZoomIn, onZoomOut, onFit, extra }: FlowBarProps) {
  return (
    <div className="flowtop">
      <div className="flowbar" role="toolbar" aria-label={FLOW_TEXT.toolbar}>
        <button
          type="button"
          className="iconbtn"
          title={FLOW_TEXT.zoomOut}
          aria-label={FLOW_TEXT.zoomOut}
          onClick={onZoomOut}
        >
          <Minus aria-hidden="true" focusable="false" />
        </button>
        <span className="fb-pct" aria-live="off" title={FLOW_TEXT.zoomLevel}>
          {pct}%
        </span>
        <button
          type="button"
          className="iconbtn"
          title={FLOW_TEXT.zoomIn}
          aria-label={FLOW_TEXT.zoomIn}
          onClick={onZoomIn}
        >
          <Plus aria-hidden="true" focusable="false" />
        </button>
        <button type="button" className="fb-fit" title={FLOW_TEXT.fitTitle} onClick={onFit}>
          <Maximize aria-hidden="true" focusable="false" />
          {FLOW_TEXT.fit}
        </button>
        <span className="fb-info" title={FLOW_TEXT.directionTitle}>
          {directionText(layout.direction)}
        </span>
        <span className="fb-info">{countText(layout.cards.length, layout.edges.length)}</span>
        <span className="fb-hint">{FLOW_TEXT.sideHint}</span>
      </div>
      {extra ? <div className="fb-extra">{extra}</div> : null}
    </div>
  );
}

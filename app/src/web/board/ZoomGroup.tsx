// 拡大縮小の組（画像ボードの操作帯と、動画の再生の操作帯で同じもの）：縮小・倍率（％）・拡大・「全体」（窓に全体が入る大きさに戻す）。
// 「全体」は文字（⛶ の絵は、全画面の意味だけにする）。
import { Minus, Plus } from 'lucide-react';
import { BOARD_TEXT } from '../lib/boardText';

export interface ZoomProps {
  pct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

export function ZoomGroup({ pct, onZoomIn, onZoomOut, onFit }: ZoomProps) {
  return (
    <span className="bd-zoom">
      <button
        type="button"
        className="iconbtn"
        title={BOARD_TEXT.zoomOut}
        aria-label={BOARD_TEXT.zoomOut}
        onClick={onZoomOut}
      >
        <Minus aria-hidden="true" focusable="false" />
      </button>
      <span className="bd-pct" title={BOARD_TEXT.zoomLevel} aria-live="off">
        {pct}%
      </span>
      <button
        type="button"
        className="iconbtn"
        title={BOARD_TEXT.zoomIn}
        aria-label={BOARD_TEXT.zoomIn}
        onClick={onZoomIn}
      >
        <Plus aria-hidden="true" focusable="false" />
      </button>
      <button
        type="button"
        className="ghost small bd-fit"
        title={BOARD_TEXT.fitTitle}
        aria-label={BOARD_TEXT.fit}
        onClick={onFit}
      >
        {BOARD_TEXT.fitShort}
      </button>
    </span>
  );
}

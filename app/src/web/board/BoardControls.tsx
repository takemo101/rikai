// 舞台の下の操作帯（F78）：◀ 「3 / 8」 ▶・進み具合の線（押すと、そのあたりのフレームへ）・（真ん中：画像の版・比べ方など：`children`）・縮小・倍率（％）・拡大・全体に合わせる。ボタンは 28px・`aria-label` つき（アイコンだけ）。
// 進み具合の線は、**押せるバー**（`button`・Tab の止まりにしない：キーボードは、◀ ▶ と ← → で足りる。読み上げは「3 / 8」）。
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { BOARD_TEXT, posText } from '../lib/boardText';

interface BoardControlsProps {
  /** いまのフレームの位置（0 から）・フレームの数 */
  i: number;
  n: number;
  pct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onPrev: () => void;
  onNext: () => void;
  /** 進み具合の線を押した：0〜1 の位置 */
  onJump: (frac: number) => void;
  /** 真ん中の部品（画像の版・比べ方・仕切り…）。なければ、出さない */
  children?: ReactNode;
}

export function BoardControls({
  i,
  n,
  pct,
  onZoomIn,
  onZoomOut,
  onFit,
  onPrev,
  onNext,
  onJump,
  children,
}: BoardControlsProps) {
  const jump = (e: MouseEvent<HTMLButtonElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width > 0) onJump((e.clientX - r.left) / r.width);
  };
  return (
    <div className="bd-controls" role="toolbar" aria-label={BOARD_TEXT.controlsLabel}>
      <button
        type="button"
        className="iconbtn"
        title={BOARD_TEXT.prev}
        aria-label={BOARD_TEXT.prev}
        disabled={i <= 0}
        onClick={onPrev}
      >
        <ChevronLeft aria-hidden="true" focusable="false" />
      </button>
      <span className="bd-pos" data-pos="">
        {posText(i, n)}
      </span>
      <button
        type="button"
        className="iconbtn"
        title={BOARD_TEXT.next}
        aria-label={BOARD_TEXT.next}
        disabled={i >= n - 1}
        onClick={onNext}
      >
        <ChevronRight aria-hidden="true" focusable="false" />
      </button>
      <button
        type="button"
        className="bd-bar"
        tabIndex={-1}
        title={BOARD_TEXT.progress}
        aria-label={BOARD_TEXT.progress}
        onClick={jump}
      >
        <i style={{ width: `${((i + 1) / n) * 100}%` }} />
      </button>
      {children}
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
          className="iconbtn bd-fit"
          title={BOARD_TEXT.fitTitle}
          aria-label={BOARD_TEXT.fit}
          onClick={onFit}
        >
          <Maximize aria-hidden="true" focusable="false" />
        </button>
      </span>
    </div>
  );
}

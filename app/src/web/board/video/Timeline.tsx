// タイムライン（F82）：押す・ドラッグで、その位置のコマへ（止めて移る）。区間の指定・コメントの点と帯（F83）は、この部品に足す（`ctx` が相手）。
// 1 コマ戻し・送りのキーは `,` `.`（`videoKeys.ts`）。← → は前後のシーンのまま。
import { type PointerEvent as ReactPointerEvent, useRef } from 'react';
import type { Thread } from '../../../shared/types';
import { useVideoSel } from '../../store/videoSel';
import { PLAYER_TEXT } from './playerText';

/** この帯が出している素材：コメントの点・区間（F83）が使う */
export interface TimelineCtx {
  frameId: string;
  /** 表示中の素材の名前 */
  media: string;
  /** ページの名前（`view.page`） */
  pageName: string;
  threads: readonly Thread[];
  /** コメントを開く */
  onPickThread: (tid: string) => void;
}

export function Timeline({ frames }: { frames: number; fps: number; ctx: TimelineCtx }) {
  const frame = useVideoSel((s) => s.frame);
  const drag = useRef<number | null>(null);
  const seek = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
    useVideoSel.getState().deck?.seek(at * (frames - 1));
  };
  const up = (): void => {
    drag.current = null;
  };
  const pos = `${(Math.min(frame, frames - 1) / Math.max(1, frames - 1)) * 100}%`;
  return (
    <div className="vd-seekrow">
      <div
        className="vd-tl"
        title={PLAYER_TEXT.timeline}
        data-timeline=""
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          drag.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(e);
        }}
        onPointerMove={(e) => {
          if (drag.current === e.pointerId) seek(e);
        }}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="vd-track" />
        <div className="vd-fill" style={{ width: pos }} />
        <div className="vd-head" data-head="" style={{ left: pos }} />
      </div>
    </div>
  );
}

// 窓（フローのキャンバス・ボードの舞台）の中身を、ポインターのドラッグで動かす 4 つのハンドラ：左ボタンで押す → 4px（`isClickGesture`）を超えて動かしたら、ポインターを捕まえて、移動の範囲（`clampPan`）の中で姿勢を動かす → 離す・取り消すで放す。
// **姿勢は、呼び手が ref に持つ**（`pose`）：動かすたびに、描き直さない。`dragged` は、**ドラッグを始めたあと、次の押す（pointerdown）まで真**：ドラッグのあとの `click` を、選び・外しにしないために、呼び手が読む。
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { useRef } from 'react';
import type { Size } from './geom';
import { clampPan, isClickGesture, type Pose } from './zoom';

export interface PanDrag {
  /** ドラッグを始めたか（次の押す〔pointerdown〕で偽に戻る） */
  dragged: RefObject<boolean>;
  onPointerDown: (e: ReactPointerEvent) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
  onPointerUp: (e: ReactPointerEvent) => void;
  onPointerCancel: (e: ReactPointerEvent) => void;
}

export function usePanDrag({
  vp,
  pose,
  commit,
  bounds,
  enabled,
}: {
  /** 窓（ポインターを捕まえる要素） */
  vp: RefObject<HTMLElement | null>;
  /** いまの姿勢 */
  pose: RefObject<Pose>;
  /** 姿勢を決める */
  commit: (next: Pose) => void;
  /** 動かした先の姿勢を収める、中身の大きさ・窓の大きさ（動かす時点の値） */
  bounds: () => { nat: Size; view: Size };
  /** 偽のあいだは、押しても、ドラッグを始めない（書き込みの道具が選ばれているとき）。省くと、いつも受ける */
  enabled?: RefObject<boolean>;
}): PanDrag {
  const drag = useRef<{ x: number; y: number; pose: Pose; id: number } | null>(null);
  const dragged = useRef(false);

  const release = (e: ReactPointerEvent): void => {
    if (drag.current && vp.current?.hasPointerCapture(e.pointerId)) vp.current.releasePointerCapture(e.pointerId);
    drag.current = null;
  };

  return {
    dragged,
    onPointerDown: (e) => {
      if (e.button !== 0 || enabled?.current === false) return;
      dragged.current = false;
      drag.current = { x: e.clientX, y: e.clientY, pose: pose.current, id: e.pointerId };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      if (!dragged.current) {
        if (isClickGesture(d, { x: e.clientX, y: e.clientY })) return;
        dragged.current = true;
        vp.current?.setPointerCapture(d.id);
      }
      const b = bounds();
      commit(clampPan({ ...d.pose, x: d.pose.x + e.clientX - d.x, y: d.pose.y + e.clientY - d.y }, b.nat, b.view));
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
}

// スライド表示（F73）の解説欄の高さを変える仕切り（欄の上端：舞台・操作帯との境）。左右の取っ手（`SideResizer.tsx`・`Resizer.tsx`）と同じ作法：ドラッグ（Pointer Events：取り込み）・キー・ダブルクリック（既定の高さ）。
// 高さは、**本文の領域に対する割合**で覚える（`ui.notesH`：`lib/notesHeight.ts`）。ここは px で扱い、ストアへ渡すとき割合にする。範囲（`min`〜`max`）は、`SlideNotes.tsx` が測って渡す。
// ドラッグ：ポインターの y の動きの分だけ、欄の高さを変える（上へ動かすと高くなる）。**1 フレームに 1 回**（`requestAnimationFrame`）、舞台が、リアルタイムに縮む／広がる。途中は保存せず、離したとき（取り込みを失ったとき）に保存する。
// キー（仕切りにフォーカスがあるときだけ。標準のウィジェットの動作）：↑ ↓ で 16px・PageUp／PageDown で 64px・Home／End で最小／最大。変換中（IME）・修飾キーつきは無視。
// 押せる高さは 12px（見える線は細い）・タッチでは 24px。`role="separator"` は、スライドの ← →（`slideKeys.ts`）の対象外（`SLIDE_KEY_ROLES`）。
import { useEffect, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
import { NOTES_KEY_STEP, NOTES_PAGE_STEP, notesRatio } from '../lib/notesHeight';
import { useUi } from '../store/ui';

interface Props {
  /** いまの高さ（px）・範囲（px）・本文の領域の高さ（割合に直すための） */
  px: number;
  min: number;
  max: number;
  total: number;
}

const KEY_DELTA: Record<string, number> = {
  ArrowUp: NOTES_KEY_STEP,
  ArrowDown: -NOTES_KEY_STEP,
  PageUp: NOTES_PAGE_STEP,
  PageDown: -NOTES_PAGE_STEP,
};

export function NotesResizer({ px, min, max, total }: Props) {
  const [drag, setDrag] = useState(false);
  const live = useRef({ px, min, max, total });
  live.current = { px, min, max, total };
  const start = useRef({ y: 0, px: 0 });
  const pendingY = useRef<number | null>(null);
  const frame = useRef(0);

  const apply = (): void => {
    frame.current = 0;
    const y = pendingY.current;
    if (y === null) return;
    pendingY.current = null;
    const l = live.current;
    const next = Math.min(Math.max(Math.round(start.current.px + (start.current.y - y)), l.min), l.max);
    useUi.getState().setNotesH(notesRatio(next, l.total), { save: false });
  };
  const set = (next: number): void => {
    const l = live.current;
    useUi.getState().setNotesH(notesRatio(Math.min(Math.max(next, l.min), l.max), l.total));
  };

  // ドラッグの間、全体を、選択できない・上下リサイズのカーソルにする（body.resizing-row）
  useEffect(() => {
    document.body.classList.toggle('resizing-row', drag);
    return () => document.body.classList.remove('resizing-row');
  }, [drag]);
  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: 横の分割線（ARIA の separator）。<hr> は、フォーカスを受けられない
    <div
      className={drag ? 'sn-resizer drag' : 'sn-resizer'}
      role="separator"
      aria-orientation="horizontal"
      aria-label="解説の高さ"
      title="ドラッグで、解説の高さを変える（ダブルクリックで、もとの高さ。仕切りにフォーカスして、↑ ↓ キーでも変えられます）"
      tabIndex={0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={px}
      onPointerDown={(e) => {
        if (e.button !== 0) return; // 左ボタン（またはタッチ・ペン）だけ
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, px: live.current.px };
        pendingY.current = null;
        setDrag(true);
        e.currentTarget.focus({ preventScroll: true }); // キーで、続けて調整できるように
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        pendingY.current = e.clientY;
        if (!frame.current) frame.current = requestAnimationFrame(apply);
      }}
      // ドラッグの終わり（離す・取り消し・取り込みを失う、のどれでも）。最後の位置を反映して、必ず、保存する
      onLostPointerCapture={() => {
        if (frame.current) cancelAnimationFrame(frame.current);
        apply();
        setDrag(false);
        useUi.getState().persistUi();
      }}
      onDoubleClick={() => useUi.getState().setNotesH()}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isImeKey(e.nativeEvent)) return;
        const l = live.current;
        const delta = KEY_DELTA[e.key];
        if (delta !== undefined) set(l.px + delta);
        else if (e.key === 'Home') set(l.min);
        else if (e.key === 'End') set(l.max);
        else return;
        e.preventDefault();
      }}
    />
  );
}

// 欄の上端の、高さを変える仕切り（スライドの解説欄：`NotesResizer.tsx`・ボードの説明欄：`board/CapResizer.tsx` が、これを使う）。左右の取っ手（`SideResizer.tsx`・`Resizer.tsx`）と同じ作法：ドラッグ（Pointer Events：取り込み）・キー・ダブルクリック（もとの高さ）。
// 値は px で扱う（`px`・`min`・`max`）。何に保存するか（割合か px か・どの項目か）は、呼ぶ側が、`onChange`・`onReset` で決める。範囲（`min`〜`max`）は、呼ぶ側が測って渡す。
// ドラッグ：ポインターの y の動きの分だけ、欄の高さを変える（上へ動かすと高くなる）。**1 フレームに 1 回**（`requestAnimationFrame`）反映する。途中は保存せず（`save: false`）、離したとき（取り込みを失ったとき）に保存する（`persistUi`）。
// キー（仕切りにフォーカスがあるときだけ。標準のウィジェットの動作）：↑ ↓ で 16px・PageUp／PageDown で 64px・Home／End で最小／最大。変換中（IME）・修飾キーつきは無視。
// 押せる高さは 12px（見える線は細い）・タッチでは 24px（`styles` は `layout/slide.css` の `.row-resizer`・置き場所は、呼ぶ側の `className`）。`role="separator"` は、スライド・ボードの ← →（`SLIDE_KEY_ROLES`）の対象外。
import { useEffect, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
import { NOTES_KEY_STEP, NOTES_PAGE_STEP } from '../lib/notesHeight';
import { useUi } from '../store/ui';
import { useBodyClass } from './useBodyClass';

export interface HeightResizerProps {
  /** いまの高さ（px）・範囲（px） */
  px: number;
  min: number;
  max: number;
  /** 仕切りの置き場所の class（`sn-resizer`：解説欄の上端に重ねる・`bd-cap-resizer`：舞台の中で、説明欄の上端に重ねる） */
  className: string;
  /** 仕切りの名前（`aria-label`）・ホバーの説明 */
  label: string;
  title: string;
  /** 高さを変えた（範囲に収めた整数の px）。`save: false` は、ドラッグの途中 */
  onChange: (px: number, opts?: { save: false }) => void;
  /** ダブルクリック：もとの高さへ */
  onReset: () => void;
}

const KEY_DELTA: Record<string, number> = {
  ArrowUp: NOTES_KEY_STEP,
  ArrowDown: -NOTES_KEY_STEP,
  PageUp: NOTES_PAGE_STEP,
  PageDown: -NOTES_PAGE_STEP,
};

export function HeightResizer({ px, min, max, className, label, title, onChange, onReset }: HeightResizerProps) {
  const [drag, setDrag] = useState(false);
  const live = useRef({ px, min, max, onChange });
  live.current = { px, min, max, onChange };
  const start = useRef({ y: 0, px: 0 });
  const pendingY = useRef<number | null>(null);
  const frame = useRef(0);

  const apply = (): void => {
    frame.current = 0;
    const y = pendingY.current;
    if (y === null) return;
    pendingY.current = null;
    const l = live.current;
    l.onChange(Math.min(Math.max(Math.round(start.current.px + (start.current.y - y)), l.min), l.max), { save: false });
  };
  const set = (next: number): void => {
    const l = live.current;
    l.onChange(Math.min(Math.max(next, l.min), l.max));
  };

  useBodyClass('resizing-row', drag); // ドラッグの間、全体を、選択できない・上下リサイズのカーソルにする
  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: 横の分割線（ARIA の separator）。<hr> は、フォーカスを受けられない
    <div
      className={drag ? `row-resizer ${className} drag` : `row-resizer ${className}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      title={title}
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
      onDoubleClick={onReset}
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

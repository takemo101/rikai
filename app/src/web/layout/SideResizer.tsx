// 左の一覧の幅を変える取っ手（左の一覧の右端の線の上）。F23(7)：ドラッグ・左右の矢印キー・ダブルクリック（もとの幅）。幅は localStorage に覚える。右の取っ手（`Resizer.tsx`）と同じ作法。
// **狭めすぎると畳まれる**：ドラッグで 140px 未満まで狭めて離すと、一覧を閉じる（☰ と同じ `sideOpen`）。ドラッグ中は、取っ手が琥珀色になり、「離すと畳まれます」と出る（色だけにしない）。
// 畳んだあと、開き直すと、ドラッグを始めたときの幅に戻る（畳む直前の幅を、保つ）。矢印キーでは、畳まない（下限で止まる：畳むのは、☰）。
// 出すのは、一覧を、本文の列の横に並べているときだけ（1100px 以下の自動で隠れる窓・ドロワーでは出さない：ドロワーの幅は、固定）。
import { useEffect, useRef, useState } from 'react';
import { SIDE_COLLAPSE_BELOW, SIDE_DEFAULT } from '../lib/storage';
import { useUi } from '../store/ui';
import { KEY_STEP, usePanelGeometry } from './geometry';

const COLLAPSE_NOTE = '離すと畳まれます';

export function SideResizer() {
  const { side, sideMin, sideMax } = usePanelGeometry();
  const [drag, setDrag] = useState(false);
  const [collapse, setCollapse] = useState(false); // ドラッグ中：離すと畳む
  const start = useRef(SIDE_DEFAULT); // ドラッグを始めたときの幅（畳んだあと、開き直すと、この幅）
  const willCollapse = useRef(false);

  // ドラッグの間、全体を、選択できない・左右リサイズのカーソルにする（body.resizing）
  useEffect(() => {
    document.body.classList.toggle('resizing', drag);
    return () => document.body.classList.remove('resizing');
  }, [drag]);

  const classes = [drag ? 'drag' : '', collapse ? 'willfold' : ''].filter(Boolean).join(' ');
  return (
    // biome-ignore lint/a11y/useSemanticElements: 縦の分割線（ARIA の separator）。<hr> は、フォーカスを受けられない
    <div
      id="side-resizer"
      className={classes || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label="左の一覧の幅（ドラッグ、または左右の矢印キーで変える。ダブルクリックでもとの幅。狭めすぎて離すと、畳む）"
      title="ドラッグで、左の一覧の幅を変える（ダブルクリックで、もとの幅。狭めすぎて離すと、畳む）"
      tabIndex={0}
      aria-valuemin={sideMin}
      aria-valuemax={sideMax}
      aria-valuenow={side}
      aria-valuetext={collapse ? `${side}px。${COLLAPSE_NOTE}` : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return; // 左ボタン（またはタッチ・ペン）だけ。右ボタンの、メニューの途中で、離しを失わないように
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = useUi.getState().ui.sideW;
        willCollapse.current = false;
        setDrag(true);
        e.currentTarget.focus({ preventScroll: true }); // 矢印キーで、続けて調整できるように
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const x = e.clientX; // 左の一覧は、窓の左端から始まる：ポインターの x が、幅
        const below = x < SIDE_COLLAPSE_BELOW;
        willCollapse.current = below;
        setCollapse(below);
        useUi.getState().setSideW(below ? sideMin : Math.min(Math.max(x, sideMin), sideMax), { save: false });
      }}
      // ドラッグの終わり（離す・取り消し・取り込みを失う、のどれでも）。ここで、必ず、元に戻して、保存する
      onLostPointerCapture={() => {
        setDrag(false);
        setCollapse(false);
        const ui = useUi.getState();
        if (willCollapse.current) {
          willCollapse.current = false;
          ui.setSideW(start.current, { save: false }); // 畳む直前の幅を残す（狭めている途中の幅ではなく）
          ui.toggleSide(); // 保存する。取っ手は消える：焦点を、☰ へ
          document.getElementById('btn-side')?.focus({ preventScroll: true });
          return;
        }
        ui.persistUi();
      }}
      onDoubleClick={() => useUi.getState().setSideW(SIDE_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        useUi
          .getState()
          .setSideW(Math.min(Math.max(side + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP), sideMin), sideMax));
      }}
    />
  );
}

// ボードの説明欄（`FrameCaption.tsx`）の上端の、高さを変える仕切り。操作は `layout/HeightResizer.tsx`（スライドの解説欄の仕切り〔`layout/NotesResizer.tsx`〕と共通：ドラッグ・↑ ↓ PageUp PageDown Home End・ダブルクリックでもとの高さ）。
// 高さは px で、`ui.boardCapH` へ（`lib/boardCapHeight.ts`）。範囲（`min`〜`max`）は、`useCapHeight.ts` が測って渡す。
import { HeightResizer } from '../layout/HeightResizer';
import { useUi } from '../store/ui';

const LABEL = '説明欄の高さ';
const TITLE =
  'ドラッグで、説明欄の高さを変える（ダブルクリックで、もとの高さ。仕切りにフォーカスして、↑ ↓ キーでも変えられます）';

export function CapResizer({ px, min, max }: { px: number; min: number; max: number }) {
  return (
    <HeightResizer
      px={px}
      min={min}
      max={max}
      className="bd-cap-resizer"
      label={LABEL}
      title={TITLE}
      onChange={(next, opts) => useUi.getState().setBoardCapH(next, opts)}
      onReset={() => useUi.getState().setBoardCapH()}
    />
  );
}

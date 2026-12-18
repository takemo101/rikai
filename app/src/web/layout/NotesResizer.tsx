// スライド表示（F73）の解説欄の高さを変える仕切り（欄の上端：舞台・操作帯との境）。操作は `HeightResizer.tsx`（ボードの説明欄と共通）：ドラッグ・キー・ダブルクリック（既定の高さ）。
// 高さは、**本文の領域に対する割合**で覚える（`ui.notesH`：`lib/notesHeight.ts`）。`HeightResizer` は px で扱うので、ストアへ渡すとき割合にする。範囲（`min`〜`max`）は、`SlideNotes.tsx` が測って渡す。
import { notesRatio } from '../lib/notesHeight';
import { useUi } from '../store/ui';
import { HeightResizer } from './HeightResizer';

interface Props {
  /** いまの高さ（px）・範囲（px）・本文の領域の高さ（割合に直すための） */
  px: number;
  min: number;
  max: number;
  total: number;
}

export function NotesResizer({ px, min, max, total }: Props) {
  return (
    <HeightResizer
      px={px}
      min={min}
      max={max}
      className="sn-resizer"
      label="解説の高さ"
      title="ドラッグで、解説の高さを変える（ダブルクリックで、もとの高さ。仕切りにフォーカスして、↑ ↓ キーでも変えられます）"
      onChange={(next, opts) => useUi.getState().setNotesH(notesRatio(next, total), opts)}
      onReset={() => useUi.getState().setNotesH()}
    />
  );
}

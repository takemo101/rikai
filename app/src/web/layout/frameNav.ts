// 左のフレーム一覧（`FrameList.tsx`）の、キーボードの移動（F78）：**部品の中の矢印キー**（`CardList`・`Outline` と同じ流儀：グローバルなショートカットではない）。純粋関数（DOM に触れない）。
// 一覧は、Tab の止まりが 1 つ（`cardNav.stopIndex`）。**↑↓・Home・End で、フレームの間を動く**（行の中に、ほかの押せるものはない：← → は、ここでは使わない）。修飾キー（Alt・Ctrl・⌘・Shift）つきと、変換中（IME）は、処理しない。
import { isNavKey, type NavKey, nextRow } from './cardNav';

/** いまの行（`i`）から、次の行（範囲の外へは出ない）。対象のキー（↑ ↓ Home End）でなければ、処理しない（null：ブラウザの動きに任せる） */
export function nextFrameIndex(e: NavKey, i: number, count: number): number | null {
  return isNavKey(e) === 'column' ? nextRow(e.key, i, count) : null;
}

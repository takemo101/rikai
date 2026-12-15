// 左のカード一覧（`CardList.tsx`）の、キーボードの移動（F77・Q8）：**部品の中の矢印キー**（`Outline`・進み具合の線と同じ。グローバルなショートカットではない）。純粋関数（DOM に触れない）。
// 一覧は、Tab の止まりが 1 つ（`stopIndex`）。↑↓・Home・End で、カードの間を動く。行の中（カードの項目 → 子ページを開くリンク）は、←→。**修飾キー（Alt・Ctrl・⌘・Shift）つきと、変換中（IME）は、処理しない**。
import { stepIndex } from '../overlay/strip';

export interface NavKey {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}

/** 縦の移動のキー（行から行へ） */
const COLUMN: readonly string[] = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
/** 行の中の移動のキー */
const ROW: readonly string[] = ['ArrowLeft', 'ArrowRight'];

/** このキーを、一覧が処理するか（処理しないなら、ブラウザの動き〔スクロール・文字の移動〕に任せる） */
export function isNavKey(e: NavKey): 'column' | 'row' | null {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.keyCode === 229) return null;
  if (COLUMN.includes(e.key)) return 'column';
  return ROW.includes(e.key) ? 'row' : null;
}

/** 縦の移動：いまの行（`i`）から、次の行（範囲の外へは出ない）。対象のキーでなければ null */
export function nextRow(key: string, i: number, count: number): number | null {
  return COLUMN.includes(key) && count > 0 ? stepIndex(key, i, count) : null;
}

/** 行の中の移動：いまの位置（`at`）から、次の位置。行の端では、動かない（null：呼ぶ側が、何もしない） */
export function nextInRow(key: string, at: number, count: number): number | null {
  if (!ROW.includes(key) || at < 0 || count <= 0) return null;
  const to = stepIndex(key, at, count);
  return to === null || to === at ? null : to;
}

/** Tab の止まり：一覧の中に焦点があるときは、そこ・ないときは、選んでいるカード（なければ先頭）。範囲に収める */
export function stopIndex(focused: number | null, selected: number, count: number): number {
  return Math.max(0, Math.min(focused ?? Math.max(selected, 0), count - 1));
}

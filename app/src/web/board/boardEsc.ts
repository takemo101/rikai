// ボードの Esc（F78）：**ボードの Esc の処理は、すべてここに置く**（`lib/escape.ts` は、呼び出しだけ：持ち主を重ねない）。BD3 が、書き込みの段（線を描いている最中・浮かぶ入力欄・印の選び・道具）を、`boardEscStep` の先頭に足す。
// 段（`lib/escape.ts` の順の 3.8）：ストリップ・フォーカス・比較で、**ひとつ前の view へ戻る**（グリッド・ストリップ。モックの `setView(S.prevView)`）。グリッドでは、何もしない（最大表示の解除などは、`lib/escape.ts` の既存の段）。
import type { BoardView } from '../lib/boardNames';
import { type BackView, useBoardSel } from '../store/boardSel';

/** Esc で戻る先：ストリップ → グリッド・フォーカス／比較 → 入る前の view（グリッドかストリップ）・グリッド → なし */
export function backView(view: BoardView, prevView: BackView): BackView | null {
  if (view === 'grid') return null;
  if (view === 'strip') return 'grid';
  return prevView;
}

/** Esc を処理する。view を戻したときは true（呼ぶ側は、ほかの段へ進まない）。ボードを描いていない・グリッドなら false */
export function boardEscStep(): boolean {
  const s = useBoardSel.getState();
  if (!s.board) return false;
  const to = backView(s.view, s.prevView);
  if (!to) return false;
  s.setView(to);
  return true;
}

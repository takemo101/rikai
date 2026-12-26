// ボードの Esc（F78・F79）：**ボードの Esc の処理は、すべてここに置く**（`lib/escape.ts` は、呼び出しだけ：持ち主を重ねない）。
// 書き込みの段（`boardDrawEscStep`：`lib/escape.ts` の 2.6。拡大表示の前）：⓪動画の区間をドラッグしている → 元に戻す ①線を描いている最中 → 捨てる ②印のある入力カード → 空なら、組の印ごと捨てる・書きかけがあれば、カードだけを閉じる（書きかけ・印は残る） ③入力欄の区間 → 外す ④印・コメントを選んでいる → 外す ⑤道具が選択以外 → 選択に戻す。1 回の Esc で、1 段。
// 段（`lib/escape.ts` の順の 3.8）：ストリップ・フォーカス・比較で、**ひとつ前の view へ戻る**（グリッド・ストリップ。モックの `setView(S.prevView)`）。グリッドでは、何もしない（最大表示の解除などは、`lib/escape.ts` の既存の段）。
import { hasMarks } from '../../shared/boardMarks';
import type { BoardView } from '../lib/boardNames';
import { cancelDragging, useBoardDraw } from '../store/boardDraw';
import { type BackView, useBoardSel } from '../store/boardSel';
import { composerPopoverOn } from '../store/slices/stage';
import { useUi } from '../store/ui';
import { cancelTimelineDrag, clearRange } from './video/composerOps';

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

/** 印のある入力欄を離れる：空なら、組の印ごと捨てる・書きかけ（文・画像）があれば、カードだけを閉じる（書きかけ・印は、右のパネルに残る）。印つきの入力欄は画像を持たない（`MarkComposer` は `images: []` を送る）ので、アップロード中かは見ない */
export function leaveMarkComposer(ui: ReturnType<typeof useUi.getState>): void {
  const empty = !ui.drafts.composer.trim() && !(ui.drafts.imgs.composer ?? []).length;
  if (empty) ui.closeComposer();
  else ui.hideComposerPopover();
}

/** 書き込みの view の Esc（区間のドラッグ → 描いている線 → 印の入力カード → 区間 → 選び → 道具）。何かをしたら true。書き込みの view でなければ false */
export function boardDrawEscStep(): boolean {
  const b = useBoardSel.getState();
  if (!b.board || b.view !== 'draw') return false;
  if (cancelTimelineDrag() || cancelDragging()) return true;
  const ui = useUi.getState();
  const c = ui.composer;
  if (c && hasMarks(c.anchor) && composerPopoverOn(ui)) {
    leaveMarkComposer(ui);
    return true;
  }
  if (clearRange()) return true;
  if (ui.active !== null) {
    ui.setActive(null);
    return true;
  }
  const d = useBoardDraw.getState();
  if (d.tool !== 'select') {
    d.setTool('select');
    return true;
  }
  return false;
}

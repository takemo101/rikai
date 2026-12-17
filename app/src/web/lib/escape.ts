// Esc の順序（1 か所）。受け口は、`App.tsx` の `useEscapeKey()`（`document` の keydown）と、枠の中の Esc の転送（`escapeStep()`：`htmlapp/`・`htmlpage/`・`compare/`）。どちらも、この順で、1 回の押下につき 1 段だけ処理する。
//   0. スライドの概観（F73：窓いっぱいのレイヤー `z-index` 80。ほかのどれの上にも出ている） → 閉じる
//   1. 本文の範囲を選んでいる → やめる
//   1.5 付け直す先を、本文で選んでいる（F70） → やめる
//   2. 範囲の枠（入力中の対象）をドラッグしている → 何もしない（元に戻すのは、枠を持つ overlay：Overlays.tsx）
//   2.5 フローの詳細（モーダル：`flow/FlowModal.tsx`）が開いている → 閉じる（コメントの入力欄・最大表示は、残す。背景は `inert` なので、これより下の段は、動かない）
//   2.6 ボードの書き込み（F79）：線を描いている最中 → 捨てる・印のある入力カード → 隠す（空なら、印も捨てる）・印・コメントの選び → 外す・道具が選択以外 → 選択へ（`board/boardEsc.ts`。1 回で 1 段）
//   3. 拡大表示が開いている：道具（ステージの範囲選択・html-app の要素選択）が動いていれば、**その中止だけ**（入力欄の下書きは、触らない）→ もう一度で、閉じる（ドックの中の添付の画像を重ねて開いているときは、その 1 段だけ閉じて、ドックつきの拡大表示へ戻る）
//   3.5 最大表示（F74）：浮かぶ入力カード（入力欄・下書きは残す）→ 浮かぶスレッド → 解説のシート → 重ねて開いた欄 → 最大表示を解く（通常へ）。拡大表示（3）は、最大表示の上に開くので、先。ダイアログが開いているときは、ダイアログの Esc（ブラウザ）が先：ここでは、閉じない
//   3.8 ボード（F78）：ストリップ・フォーカス・比較 → ひとつ前の view（グリッド・ストリップ）へ戻る（`board/boardEsc.ts`。ボードの Esc は、すべてそこ：BD3 が、書き込みの段を足す）。最大表示では、重ねた欄を閉じたあと・最大表示を解く前（ボードの view を戻したあと、もう一度の Esc で、最大表示を解く）。最大表示でなければ、4 の前
//   4. 版を並べて比べる画面（F44）が開いている → 閉じる（拡大表示は、比較の画面からは開けない。左の一覧のドロワー・ダイアログが開いているときは、それらが先に閉じる：ここでは、閉じない）
// 変換中（`isComposing`・`keyCode 229`）の Esc は、処理しない（橋の `esc` の転送・要素選択の中止も、同じ）。
// 入力欄の書きかけ（`drafts.composer`）は、閉じても、消えない：右のパネルに残り、パネルの Submit で送る（F43）。
import { useEffect } from 'react';
import { boardDrawEscStep, boardEscStep } from '../board/boardEsc';
import { cancelAllPicks } from '../htmlapp/framePick';
import { useFlowSel } from '../store/flowSel';
import { composerPopoverOn } from '../store/slices/stage';
import { useUi } from '../store/ui';
import { isImeKey } from './keys';

/** Esc を処理する。何かを閉じた・止めた（または、ドラッグ中で、任せた）ときは true */
export function escapeStep(): boolean {
  const s = useUi.getState();
  if (s.overview) {
    s.closeOverview();
    return true;
  }
  if (s.regMode === 'selecting') {
    s.setRegMode('idle');
    return true;
  }
  if (s.reanchor !== null) {
    s.cancelReanchor();
    return true;
  }
  if (s.regDrag) return true;
  if (useFlowSel.getState().detail) {
    useFlowSel.getState().closeDetail();
    return true;
  }
  if (!s.dialog && boardDrawEscStep()) return true;
  if (s.lightbox) {
    if (s.focusTool !== 'idle') {
      s.setFocusTool('idle');
      return true;
    }
    if (cancelAllPicks()) return true;
    s.closeLightbox();
    return true;
  }
  if (s.max && !s.dialog) {
    if (cancelAllPicks()) return true; // 枠の「要素を選ぶ」の途中：その中止だけ（最大表示は、残す）
    if (composerPopoverOn(s)) s.hideComposerPopover();
    else if (s.pop !== null) s.closePop();
    else if (s.notes) s.setNotes(false);
    else if (s.drawer !== null) s.closeDrawer();
    else if (!boardEscStep()) s.exitMax();
    return true;
  }
  if (!s.narrowSideOpen && !s.dialog && boardEscStep()) return true;
  if (s.compare && !s.narrowSideOpen && !s.dialog) {
    s.closeCompare();
    return true;
  }
  return false;
}

/** `document` の Esc（keydown）を、`escapeStep` へ渡す。アプリに 1 つだけ（`App.tsx`）。日本語などの変換中（IME）の Esc は、変換の取り消し：閉じない・道具を止めない（`keyCode 229` は、変換中の印） */
export function useEscapeKey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isImeKey(e)) escapeStep();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

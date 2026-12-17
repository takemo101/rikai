// 入力欄（新しいコメント）を開く：対象を入れ、入力欄にフォーカスを移し、本文の選択を外す。
import type { Anchor, FrameMeta } from '../../shared/types';
import { stampSlide } from '../htmlpage/slideRef';
import { type ComposerState, useUi } from '../store/ui';

/** 要素が現れるまで（右のパネルが、描き直すまで）、数フレーム待って、見つけたら渡す */
function whenFound(selector: string, then: (el: HTMLElement) => void, frames = 20): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) then(el);
  else if (frames > 0) requestAnimationFrame(() => whenFound(selector, then, frames - 1));
}

/**
 * 入力欄を、この対象で開く。最新版でなければ、トーストを出して（ストアが）、null。
 * 開いたら、入力欄の textarea にフォーカスを移し、入力欄のカードを見える所へ動かし、文の選択を外す。
 * 個別表示（F43）が開いている間は、入力欄は、右のドックのもの（本文のパネルの入力欄は、窓の後ろで、フォーカスを受けられない）。下書きは、どちらも同じ
 */
export function openComposer(anchor: Anchor, frameMeta?: FrameMeta): ComposerState | null {
  if (!useUi.getState().startComposer(stampSlide(anchor), frameMeta)) return null; // スライド表示：作った時点のスライドを付ける（F73）
  const scope = useUi.getState().lightbox?.focus ? '#lightbox ' : '';
  whenFound(`${scope}textarea[data-key="composer"]`, (ta) => ta.focus());
  whenFound(`${scope}.thread.composer`, (card) => card.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  getSelection()?.removeAllRanges();
  return useUi.getState().composer;
}

/**
 * 入力欄の対象を、新しい版で確かめる（`moveComposer` が付けた `verify`）：見つかれば、確かめ済みに・見つからなければ、入力欄を閉じて、書きかけを「対象を失った下書き」へ（別の対象に付けない）。
 * `verify` がなければ、何もしない
 */
export function verifyComposer(found: boolean, lostReason = '新しい版でなくなりました'): void {
  const ui = useUi.getState();
  const c = ui.composer;
  if (!c?.verify) return;
  if (found) ui.confirmComposer(c.id);
  else ui.loseComposerDraft(lostReason);
}

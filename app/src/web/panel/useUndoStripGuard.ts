import { useEffect } from 'react';
import { UNDO_WINDOW_MS } from '../../shared/undo';
import type { View } from '../lib/view';
import { useUi } from '../store/ui';

/**
 * 削除の「元に戻す」の帯（F60）は、次のときに消す（押しても、サーバーが断る・もう、削除した場所にいない帯を、残さない）：
 * 時間切れ（`UNDO_WINDOW_MS`。削除の応答のあとから数える：サーバーは、猶予を足して待つ）・AI に送った（round が進んだ。ほかのタブで送った場合も）・トピックが終了した・別のページ／トピックへ移った。
 * 帯は、削除した場所に出る部品：その場所を離れたら、消える
 */
export function useUndoStripGuard(view: View | null): void {
  const strip = useUi((s) => s.undoStrip);
  const id = strip?.id;
  const at = strip?.at;
  useEffect(() => {
    if (id === undefined || at === undefined) return;
    const timer = setTimeout(() => useUi.getState().clearUndo(id), Math.max(0, at + UNDO_WINDOW_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [id, at]);

  const away =
    !!strip &&
    !!view &&
    (view.slug !== strip.topic || view.page !== strip.page || view.topic.meta.round !== strip.round || view.readOnly);
  useEffect(() => {
    if (away && id !== undefined) useUi.getState().clearUndo(id);
  }, [away, id]);
}

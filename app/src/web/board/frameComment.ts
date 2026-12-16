// 「このフレーム全体にコメント」（F78・BD2）：フレームを選んで、そのフレーム全体を指す入力欄（`openComposer`：印なし・既存の入力欄。クイックラベル・画像の添付も、そのまま）を開く。
// グリッドのカードの「コメント」・右のパネルの「このフレーム全体にコメント」が使う。最新版でなければ、トーストを出して、何もしない（`startComposer`）。印のあるコメントは、書き込みの view（BD3）から。
import type { Board } from '../../shared/board';
import { openComposer } from '../interact/compose';
import { useBoardSel } from '../store/boardSel';
import { frameAnchor } from './boardThreads';

/** `id` のフレームの、全体への入力欄を開く。ボードにないフレームなら、何もしない */
export function commentOnFrame(board: Board, id: string): void {
  const i = board.frames.findIndex((f) => f.id === id);
  const f = board.frames[i];
  if (!f) return;
  useBoardSel.getState().select(id);
  openComposer(frameAnchor(f, i + 1));
}

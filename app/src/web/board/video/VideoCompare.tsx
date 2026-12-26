// テイク・版の 2 つ並べ比較（F86）：動画を見せているフレームの比較。**差し込み口**（まだ何も描かない）。
import type { Board, BoardFrame } from '../../../shared/board';
import type { FrameState } from '../../../shared/types';
import type { View } from '../../lib/view';
import type { MarkEntry } from '../boardThreads';

export interface VideoCompareProps {
  view: View;
  board: Board;
  frame: BoardFrame;
  /** 位置（0 から）・フレームの数 */
  i: number;
  n: number;
  state: FrameState | undefined;
  /** フレームごとの、画像の上に描くコメントの印 */
  entries: ReadonlyMap<string, MarkEntry[]>;
  onPickThread: (tid: string) => void;
}

export function VideoCompare(_: VideoCompareProps) {
  return null;
}

// 詳細の上の帯（F85）：シーンの状態（確認中・作り直し・採用）・固定中の帯・テイクの切り替え。**差し込み口**（まだ何も描かない）。
import type { BoardFrame } from '../../../shared/board';
import type { FrameState } from '../../../shared/types';
import type { View } from '../../lib/view';

export interface StatusBarProps {
  view: View;
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  /** このフレームの、人の状態（なければ「確認中・1 つ目のテイク」） */
  state: FrameState | undefined;
}

export function StatusBar(_: StatusBarProps) {
  return null;
}

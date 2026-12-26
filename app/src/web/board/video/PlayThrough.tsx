// 全シーンの通し再生（F87）。**差し込み口**（まだ何も描かない）。
import type { Board } from '../../../shared/board';
import type { View } from '../../lib/view';
import type { PageStates } from './frameStates';

export interface PlayThroughProps {
  view: View;
  board: Board;
  /** ページの、人の状態：出す素材は `shownSlot(frame, stateOf(states, frame.id))` */
  states: PageStates;
}

export function PlayThrough(_: PlayThroughProps) {
  return null;
}

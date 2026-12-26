// 動画ボードの表示・再生（F82）の、画面の言葉。

import type { Board, BoardFrame } from '../../../shared/board';
import { STILL_SEC_DEFAULT, shownSlot } from '../../../shared/boardMedia';
import type { FrameState } from '../../../shared/types';
import { type PageStates, stateOf } from './frameStates';

export const PLAYER_TEXT = {
  detail: { label: '詳細', title: '詳細（1 シーンを大きく見て、再生・コメント）' },
  back: '1 コマ戻し（,）',
  play: '再生（Space）',
  pause: '停止（Space）',
  forward: '1 コマ送り（.）',
  speed: '速度',
  loop: 'ループ（区間があるときは、区間を繰り返します）',
  mute: 'ミュート',
  noSound: '比較は音なし',
  full: '全画面',
  timeline: '再生の位置（押す・ドラッグで移動）',
  controls: '再生の操作',
  stage: 'フレームの動画',
  mismatch: '動画が、記録と違います',
  playFailed: '再生できません',
} as const;

export const noVideoText = (name: string): string => `動画がありません（assets/${name}）`;
export const unreadableText = (name: string): string => `動画を読めません（assets/${name}）`;
export const takeText = (take: string): string => `テイク ${take}`;
export const frameNoText = (f: number, frames: number): string => `コマ ${f} / ${frames - 1}`;

/** `m:ss` */
export const durText = (sec: number): string => {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** そのフレームの、通し再生の秒数：動画は見せる素材の尺（素材の情報がなければ `sec` の既定）・静止画は `sec` */
export function frameSeconds(frame: BoardFrame, state?: FrameState): number {
  const { asset, kind } = shownSlot(frame, state);
  if (kind === 'video' && asset?.fps && asset.frames) return asset.frames / asset.fps;
  return frame.sec ?? STILL_SEC_DEFAULT;
}

/** カードの右下の札：「0:04」・「静止画・3 秒」 */
export const durBadge = (frame: BoardFrame, state?: FrameState): string =>
  shownSlot(frame, state).kind === 'video'
    ? durText(frameSeconds(frame, state))
    : `静止画・${frameSeconds(frame, state)} 秒`;

/** 上のバー：「全体 0:23」 */
export const totalText = (board: Board, states: PageStates): string =>
  `全体 ${durText(board.frames.reduce((n, f) => n + frameSeconds(f, stateOf(states, f.id)), 0))}`;

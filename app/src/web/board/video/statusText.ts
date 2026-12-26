// 動画ボードのシーンの状態（F85）の、画面の言葉と、「AI に送る」のダイアログに出す変更の一覧（純粋）。
import type { Board } from '../../../shared/board';
import { stateChanged } from '../../../shared/boardMedia';
import type { FrameState, FrameStatus } from '../../../shared/types';
import { frameName } from '../../lib/boardText';
import { type PageStates, stateOf } from './frameStates';
import { takeText } from './playerText';

export const FRAME_STATUS_TEXT: Record<FrameStatus, string> = {
  review: '確認中',
  redo: '作り直し',
  adopted: '採用（固定）',
};

export const STATUS_TEXT = {
  group: 'シーンの状態',
  takes: 'テイク',
  locked: '固定中：AI は変更できません',
  lockedNoSwitch: '固定中：AI は変更できません（テイク・版の切り替えもできません）',
  listLabel: '状態・テイクの変更',
} as const;

export const lockedCountText = (n: number): string => `固定中 ${n} シーン（AI は変更できません）`;

/** 送っていない状態の変更 1 件ごとの文（フレームの順）：状態・テイク・採用した版のうち、変わったものだけ */
export function stateChangeLines(board: Board, states: PageStates): { id: string; text: string }[] {
  return board.frames.flatMap((frame, i) => {
    const state: FrameState | undefined = stateOf(states, frame.id);
    if (!state || !stateChanged(state, frame)) return [];
    const sent = state.sent ?? { status: 'review' };
    const first = frame.takes?.[0]?.id;
    const from = sent.take ?? first;
    const to = state.take ?? first;
    const parts: string[] = [];
    if (state.status !== sent.status)
      parts.push(`状態 ${FRAME_STATUS_TEXT[sent.status]} → ${FRAME_STATUS_TEXT[state.status]}`);
    if (from !== undefined && to !== undefined && from !== to) parts.push(`${takeText(from)} → ${takeText(to)}`);
    if (!parts.length) parts.push('採用する版を変更');
    return [{ id: frame.id, text: `${frameName(i + 1, frame.title)}：${parts.join('・')}` }];
  });
}

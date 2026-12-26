// 時刻と区間（F83）の、純粋な計算：素材の fps・付けられる素材か・対象（`Anchor.board.at`）・区間の付け外し。DOM・ストアに触れない。
import type { BoardFrame } from '../../../shared/board';
import { refMedia, slotsOf } from '../../../shared/boardMedia';
import type { Anchor, BoardAt, FrameState } from '../../../shared/types';
import { frameAnchor } from '../boardThreads';

/** 素材 `media`（そのフレームの、現在か前の版の動画）の fps。わからなければ undefined */
export function fpsOf(frame: BoardFrame | undefined, media: string): number | undefined {
  if (!frame) return undefined;
  for (const s of slotsOf(frame)) {
    if (s.name === media) return s.asset?.fps;
    const old = s.asset?.hist.find((h) => refMedia(h) === media);
    if (old) return old.fps;
  }
  return undefined;
}

/** コメントを付けられる素材か（サーバーは、いまの枠の素材だけを受ける：前の版・固定した前の素材は、付けられない） */
export const canAttach = (frame: BoardFrame, media: string): boolean => slotsOf(frame).some((s) => s.name === media);

/** いま見せている素材（`state` のテイク）を指す対象。`at`：動画の時刻・区間 */
export function timeAnchor(frame: BoardFrame, n: number, state: FrameState | undefined, at?: BoardAt): Anchor {
  const a = frameAnchor(frame, n, state);
  return at && a.board ? { ...a, board: { ...a.board, at } } : a;
}

/** 区間を置く。印があるときは、印のコマ（`mark ?? from`）を保つ（`from` と違えば `mark`） */
export function withRange(at: BoardAt | undefined, from: number, to: number, marked: boolean): BoardAt {
  const mark = at ? (at.mark ?? at.from) : from;
  return { from, to, ...(marked && mark !== from ? { mark } : {}) };
}

/** 区間を外す。印があるときは、印のコマが時刻になる */
export const withoutRange = (at: BoardAt, marked: boolean): BoardAt => ({
  from: marked ? (at.mark ?? at.from) : at.from,
});

// 動画ボードの再生の状態（F82。保存しない）：再生中か・表示中のコマ・速度・ループ・ミュート。`frame` は毎コマ変わる：読むのは、時刻の表示と再生位置だけ（ボード全体を描き直さない）。
// 再生そのものは `board/video/useDeck.ts`（`<video>` を持つ部品が使う）。ここには、いま生きている操作（`deck`）を登録する：ほかの部品（コメントのカード・入力欄・キー）は、ここから動かす。
// `speed`・`loop`・`muted` は、フレームを移っても保つ。`frame` は `scope`（`slug/page|フレームの id`）のもの：同じ素材の版の差し替え・view の切り替えでは保つ。
import { create } from 'zustand';
import { useBoardSel } from './boardSel';

export const SPEEDS = [0.25, 0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/** いま生きている再生（`useDeck`）の操作。コマ番号は 0 始まり（1 本目の動画の fps） */
export interface Deck {
  scope: string;
  seek: (frame: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  step: (delta: number) => void;
}

interface VideoStore {
  scope: string | null;
  frame: number;
  playing: boolean;
  speed: Speed;
  loop: boolean;
  muted: boolean;
  deck: Deck | null;
  setSpeed: (speed: Speed) => void;
  toggleLoop: () => void;
  toggleMuted: () => void;
  /** いまのページの、そのフレームの `frame` のコマへ（止めて移る）。再生の部品がまだなければ、描いたときに、そのコマから */
  jump: (frameId: string, frame: number) => void;
  pause: () => void;
}

/** 再生の位置を持つ単位（ページとフレーム） */
export const videoScope = (page: string | null, frameId: string): string => `${page}|${frameId}`;

const EMPTY = { scope: null, frame: 0, playing: false, speed: 1 as Speed, loop: true, muted: false, deck: null };

export const useVideoSel = create<VideoStore>()((set, get) => ({
  ...EMPTY,
  setSpeed: (speed) => set({ speed }),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  toggleMuted: () => set((s) => ({ muted: !s.muted })),
  jump: (frameId, frame) => {
    const scope = videoScope(useBoardSel.getState().page, frameId);
    const { deck } = get();
    if (deck?.scope === scope) deck.seek(frame);
    else set({ scope, frame, playing: false });
  },
  pause: () => get().deck?.pause(),
}));

/** 試験用 */
export const resetVideoSel = (): void => useVideoSel.setState(EMPTY);

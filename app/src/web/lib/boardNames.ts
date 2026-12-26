// ボード（F78）の、クラス名と大きさの表。**枠の縦横比（`aspect`）は、検査済みの列挙**（`shared/board.ts`）：画面は、**表から引く**（AI の文字から、クラス名・属性・CSS を作らない。`lib/flowNames.ts` と同じ流儀）。
// 画面（`board/`・`layout/FrameList`）と、書き出しが、同じ表を使う。
import type { BoardAspect } from '../../shared/board';

/**
 * ボードの view：`grid`＝グリッド・`strip`＝ストリップ・`draw`＝フォーカス（書き込み：道具の帯と描く層がある）・`compare`＝比較（画像の版の見比べ）。メモリだけ（再読み込みで、グリッドに戻る）。
 * 画面（`board/`・`store/boardSel.ts`）と書き出し（グリッド・ストリップ・フォーカスだけ）が、同じ名前を使う。
 * 動画ボードは `VIDEO_BOARD_VIEWS`：`draw` は「詳細」・`play`＝通し再生（F87）。`strip` はない
 */
export const BOARD_VIEWS = ['grid', 'strip', 'draw', 'compare'] as const;
export const VIDEO_BOARD_VIEWS = ['grid', 'draw', 'compare', 'play'] as const;
export type BoardView = (typeof BOARD_VIEWS)[number] | (typeof VIDEO_BOARD_VIEWS)[number];

/** そのボードの種類にない view を、近いものに直す（版が進んで、画像ボード ↔ 動画ボードになったとき） */
export const viewFor = (video: boolean, view: BoardView): BoardView => {
  if (video) return view === 'strip' ? 'draw' : view;
  return view === 'play' ? 'grid' : view;
};

/** 枠の縦横比（幅 ÷ 高さ）。画像がまだない（`asset` がない）フレームの、舞台の大きさにも使う */
export const ASPECT_RATIO: Record<BoardAspect, number> = {
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  '3:4': 3 / 4,
  '9:16': 9 / 16,
  '1:1': 1,
};

/** 枠の縦横比 → クラス名（`board.css` の `.a-4-3` など：`aspect-ratio`） */
export const ASPECT_CLASS: Record<BoardAspect, string> = {
  '4:3': 'a-4-3',
  '16:9': 'a-16-9',
  '3:4': 'a-3-4',
  '9:16': 'a-9-16',
  '1:1': 'a-1-1',
};

/** 画像がまだないフレームの、舞台の長い辺（px：`asset` がないときの、仮の大きさ） */
export const PLACEHOLDER_LONG_SIDE = 1200;

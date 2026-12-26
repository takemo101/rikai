// ボードの上のバー（F78）：view の切り替え（グリッド・ストリップ・フォーカス・比較：**アイコンのボタン**。名前は `aria-label`・`title`・押している view は `aria-pressed`：タブの文字は使わない）・フレームの数。
// ボタンの見た目は、アプリ共通の `iconbtn`。狭い窓（760px 以下）では、左の一覧（☰）から選べることを、1 行で案内する（フローの狭い窓の案内と同じ流儀）。コメントの印を隠す・最大表示は、既存の入口（右のパネル・上のバー・最大表示の帯）。
// 最大表示（F74）では、アプリの上のバー（`#top`）が畳まれる：この帯は、本文の中なので、view の切り替えが、そのまま使える。
import { Columns2, Diff, Film, LayoutGrid, ListVideo, type LucideIcon, Pencil, SquarePlay } from 'lucide-react';
import { BOARD_VIEWS, type BoardView, VIDEO_BOARD_VIEWS } from '../lib/boardNames';
import { BOARD_TEXT, countText, VIEW_LABEL } from '../lib/boardText';
import { useBoardSel } from '../store/boardSel';
import { PLAYER_TEXT } from './video/playerText';

const VIEW_ICON: Record<BoardView, LucideIcon> = {
  grid: LayoutGrid,
  strip: Film,
  draw: Pencil,
  compare: Diff,
  play: ListVideo,
};
/** 動画ボードのアイコン（`draw` は「詳細」） */
const VIDEO_ICON: Record<BoardView, LucideIcon> = { ...VIEW_ICON, draw: SquarePlay, compare: Columns2 };

export function BoardBar({
  count,
  total = null,
}: {
  count: number;
  /** 動画ボードの全体の尺の文（画像ボードは null） */
  total?: string | null;
}) {
  const view = useBoardSel((s) => s.view);
  return (
    <div className="bd-top">
      {/* biome-ignore lint/a11y/useSemanticElements: ボタンを連ねた切り替え（fieldset は、枠線・余白の、既定の見た目を持つ） */}
      <div className="bd-seg" role="group" aria-label={BOARD_TEXT.viewsLabel}>
        {(total === null ? BOARD_VIEWS : VIDEO_BOARD_VIEWS).map((v) => {
          const Icon = (total === null ? VIEW_ICON : VIDEO_ICON)[v];
          const text = total !== null && v === 'draw' ? PLAYER_TEXT.detail : VIEW_LABEL[v];
          return (
            <button
              type="button"
              key={v}
              className="iconbtn"
              data-view={v}
              aria-pressed={view === v}
              aria-label={text.label}
              title={text.title}
              onClick={() => useBoardSel.getState().setView(v)}
            >
              <Icon aria-hidden="true" focusable="false" />
            </button>
          );
        })}
      </div>
      <span className="bd-info">
        {countText(count)}
        {total === null ? null : `・${total}`}
      </span>
      <span className="bd-hint">{BOARD_TEXT.sideHint}</span>
    </div>
  );
}

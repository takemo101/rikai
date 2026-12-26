// ボードのページの保存（上のバー `#top`。F80）：「ボード（JSON）を保存」と「HTML を保存」の 2 つ。**ボードでは、Markdown・HTML のソース・PowerPoint・PDF・zip は、出さない**（ボードは、Markdown でもスライドでもない：`TopBar.tsx` が、ボタンを出し分ける）。
// - **ボード（JSON）を保存**（`btn-save-board`）：保存してある原本（`vN.board.json`）と**同じ文字**を、ファイルにする（`usePage` が返す文字は、`serializeBoard`＝原本の形：画像の参照は、名前のまま。画像のファイルは含まない）。`<トピック>-<ページ>-v<版>.board.json`。コメント・印は含まない。
// - **HTML を保存**（`btn-save-html`）：いま見ている版を、**動く 1 枚の HTML**として保存する（`doc/export/exportBoard.ts`）：画面と同じ見え方・同じ操作で、グリッド・ストリップ・フォーカスを見られる（画像は、HTML の中に入る）。ライト・ダークも選べる。`<トピック>-<ページ>-v<版>.html`。
//   コメント・印・書き込み・比較は含まない。画像が大きすぎれば、保存しない（エラーのトースト）。読み込めなかった画像は、「画像がありません」の札にして保存し、トーストで知らせる。
// ボタンの組は `SaveDataPage.tsx`（フローと共通）。ここは、ボードの定数だけ。
import { readBoard } from '../../shared/board';
import { isVideoBoard } from '../../shared/boardMedia';
import {
  BOARD_EXPORT_BYTES_MAX,
  BOARD_HTML_LABEL,
  BOARD_HTML_SAVE_FAILED,
  BOARD_JSON_LABEL,
  boardHtmlSaved,
} from '../doc/export/boardExportText';
import { exportBoardHtml } from '../doc/export/exportBoard';
import { formatSize } from '../doc/export/exportCommon';
import { boardFileName } from '../lib/download';
import type { View } from '../lib/view';
import type { SaveSource } from './exportButton';
import { SaveDataPage, type SaveDataSpec } from './SaveDataPage';

const SPEC: SaveDataSpec = {
  jsonId: 'btn-save-board',
  jsonLabel: BOARD_JSON_LABEL,
  jsonTitle: (version, name) =>
    `${BOARD_JSON_LABEL}：このボードの、いま見ている版（v${version}）を、${name} として保存します（保存してある原本と同じ中身。画像のファイルは含みません〔画像は名前のまま〕。コメント・印は含みません）`,
  jsonFileName: boardFileName,
  htmlLabel: BOARD_HTML_LABEL,
  htmlTitle: (version, name) =>
    `${BOARD_HTML_LABEL}：このボードの、いま見ている版（v${version}）を、${name} として保存します（1 つで完結する HTML：画像も入ります〔${BOARD_EXPORT_BYTES_MAX / 1024 / 1024} MB まで〕。グリッド・ストリップ・フォーカスを、画面と同じ操作で見られます。ライト・ダークも選べます。コメント・印・比較は含みません）`,
  htmlFailed: BOARD_HTML_SAVE_FAILED,
  exportHtml: async (src, meta, view) => {
    const { blob, failed: lost } = await exportBoardHtml(src, meta, view);
    return { blob, saved: boardHtmlSaved(formatSize(blob.size), lost) };
  },
};

/** 動画ボード：HTML に、動画は入らない */
const VIDEO_SPEC: SaveDataSpec = {
  ...SPEC,
  htmlTitle: (version, name) =>
    `${BOARD_HTML_LABEL}：このボードの、いま見ている版（v${version}）を、${name} として保存します（1 つで完結する HTML〔${BOARD_EXPORT_BYTES_MAX / 1024 / 1024} MB まで〕。動画は静止画になります〔動画と音楽は入りません〕。ライト・ダークも選べます。コメント・印・比較は含みません）`,
};

export function SaveBoard({ view, source }: { view: View; source: SaveSource }) {
  const board = source.text === undefined ? null : readBoard(source.text);
  return <SaveDataPage spec={board && isVideoBoard(board) ? VIDEO_SPEC : SPEC} view={view} source={source} />;
}

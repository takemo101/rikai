// ボード（F78）の、画面の言葉（表示）。1 回きりの文は、それぞれの部品に書く。**画面と、書き出しが、両方出す文は、ここに 1 つだけ置く**（書き出しは、画面と同じ言葉：手で同じにしない）。
// 用語：ここの「フレーム」は、ボードのフレーム（画像 1 枚のコマ）。html-app の枠ではない。画面の言葉は「フレーム n」。画像の版は「v2」（ページの版は「版」）。
import type { BoardView } from './boardNames';

export const BOARD_TEXT = {
  // 画面全体
  brokenFile: 'ボードの版のファイルを読めません（壊れています）。',
  // 上のバー
  viewsLabel: '表示の切り替え',
  sideHint: '一覧（☰）から、フレームを選べます',
  // グリッド
  gridLabel: 'フレームの一覧（グリッド）',
  drawOpen: '書き込み',
  drawOpenTitle: 'このフレームに、書き込みます（ペン・矢印などの印。ダブルクリック・Enter でも開けます）',
  noNote: '（メモなし）',
  // 画像
  noImage: '画像がありません',
  sizeMismatch: '画像が、記録と違います',
  // 操作帯
  controlsLabel: 'フレームの操作',
  prev: '前のフレーム',
  next: '次のフレーム',
  progress: '進み具合（押すと、そのあたりのフレームへ）',
  zoomOut: '縮小',
  zoomIn: '拡大',
  zoomLevel: '拡大率',
  fit: '全体に合わせる',
  fitShort: '全体',
  region: '範囲を選ぶ',
  regionTitle: 'コマの一部をドラッグで囲んで切り抜き、コメントに添付します',
  regionHint: 'ドラッグして、切り抜く範囲を選びます（Esc でやめます）',
  fitTitle: '全体が見えるように合わせます',
  versions: '画像の版',
  // ストリップ・フォーカス
  stageLabel: 'フレームの画像',
  stripLabel: 'フレームの帯',
  change: 'AI の変更の説明',
  noCaption: '（説明はありません）',
  // 比較
  compareLabel: '画像の版の比較',
  cmpMode: '比べ方',
  cmpSlider: '重ねる（仕切りを動かす）',
  cmpSide: '並べる',
  cmpDivider: '仕切りの位置',
  cmpLeft: '左（前）の版',
  cmpRight: '右（後）の版',
  cmpNone: 'このフレームには、前の画像がありません',
  cmpNoneHint: '画像が新しくなったフレームだけ、版を比べられます。',
  cmpGoto: '前の画像のあるフレームを見る',
  cmpNoChange: 'このフレームには、まだ新しい画像がありません。',
  // 左の一覧
  listLabel: 'フレームの一覧',
  listHead: 'フレーム',
} as const;

/** view の切り替えボタン：名前（`aria-label`・`title`）。**タブの文字は使わない**（アイコンだけ） */
export const VIEW_LABEL: Record<BoardView, { label: string; title: string }> = {
  grid: { label: 'グリッド', title: 'グリッド（フレームの一覧）' },
  strip: { label: 'ストリップ', title: 'ストリップ（大きな 1 枚と、フィルムの帯）' },
  draw: { label: '書き込み', title: '書き込み（1 枚を大きく見て、ペン・矢印などで印を付ける）' },
  compare: { label: '比較', title: '比較（画像の版の見比べ）' },
  play: { label: '通し再生', title: '通し再生（全シーンを順に）' },
};

/** 「3 / 8」 */
export const posText = (i: number, n: number): string => `${i + 1} / ${n}`;
/** フレームの名前（`aria-label`・読み上げ）：「フレーム 3：通知の許可」 */
export const frameName = (n: number, title: string): string => `フレーム ${n}：${title}`;
/** 上のバーの件数 */
export const countText = (n: number): string => `フレーム ${n}`;
/** 画像の版の札：「v2」 */
export const revText = (rev: number): string => `v${rev}`;
/** 画像の版の札の `title`：「画像の版：v2」（画面の札・一覧・書き出しが、同じ文を出す） */
export const revTitle = (rev: number): string => `画像の版：${revText(rev)}`;
/** 読み込めない画像の札：名前を添える（AI が置いた名前。React の文字として出す） */
export const missingText = (name: string): string => `${BOARD_TEXT.noImage}（assets/${name}）`;

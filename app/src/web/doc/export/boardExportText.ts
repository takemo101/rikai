// ボードの「HTML を保存」「ボード（JSON）を保存」（F80）の、書き出しだけの言葉・上限・トーストの文。**画面と書き出しが、両方出す文は、`lib/boardText.ts`（`BOARD_TEXT`・`VIEW_LABEL`）に 1 つだけ置いてある**（書き出しは、それを、そのまま読む：手で同じにしない）。ここに足すのは、書き出しだけの文・上限。
// 用語：ここの「フレーム」は、ボードのフレーム（画像 1 枚のコマ）。html-app の枠ではない。
import { BOARD_VIEWS, type BoardView } from '../../lib/boardNames';
import { BOARD_TEXT, VIEW_LABEL } from '../../lib/boardText';

/** 書き出す view：グリッド・ストリップ・フォーカス（読むだけ）。**比較・書き込みは、書き出さない**（比較は、前の画像を入れると、大きさが、ほぼ 2 倍になる：設計書 §5.2・Q2。印・コメントは、標準の書き出しと同じく、含めない） */
export const BOARD_EXPORT_VIEWS: readonly BoardView[] = BOARD_VIEWS.filter((v) => v !== 'compare');

/** 書き出す HTML の大きさの上限（バイト）。画像は、`data:`（base64）で、HTML に入る（元の 4/3 倍）。超えたら、保存しない（黙って、一部を落とさない） */
export const BOARD_EXPORT_BYTES_MAX = 60 * 1024 * 1024;

/**
 * 書き出し専用の文（上のバー・左の一覧）。画面の言葉（`BOARD_TEXT`）に足す。
 * **名前だけは、画面と、意図して違う**：画面の「書き込み」（ペン・矢印などの印）は、書き出しにない（読むだけ）。書き出しは、「大きく見る」にする（誤解を招かない。アイコンも、鉛筆でなく、拡大：`exportBoardDom.ts`）。
 */
export const BOARD_EXPORT_TEXT = {
  ...BOARD_TEXT,
  /** カードの「開く」ボタン（画面：「書き込み」） */
  focusOpen: '大きく見る',
  focusOpenTitle: 'このフレームを、大きく見ます（ダブルクリック・Enter でも開けます）',
  /** 左の一覧の開閉（☰） */
  sideToggle: '左の一覧を、しまう／出す',
  /** 見出し「フレーム」の畳む・開く */
  listFold: `「${BOARD_TEXT.listHead}」を畳む`,
  listOpen: `「${BOARD_TEXT.listHead}」を開く`,
} as const;

/** 上のバーの view の切り替えの名前（`aria-label`・`title`）。3 つ目（フォーカス）だけ、書き出しの名前（画面：「書き込み」） */
export const BOARD_EXPORT_VIEW_LABEL: typeof VIEW_LABEL = {
  ...VIEW_LABEL,
  draw: { label: '大きく見る', title: '大きく見る（1 枚を、大きく見る）' },
};

/**
 * 動画ボード（F88）：動画と音楽は、HTML に入れない。動画のフレームは、中央のコマの静止画と、この注記。`take`：テイクのフレームの、見せているテイク。`dur`：尺（`m:ss`。素材の情報がなければ省く）
 */
export const videoStillNote = (take: string | undefined, dur: string | null): string =>
  `${take === undefined ? '' : `テイク ${take} の静止画・`}動画${dur === null ? '' : ` ${dur}`}（この HTML は静止画だけ。再生は rikai の画面で）`;
/** 動画ボードに音楽があるとき、先頭の 1 行 */
export const MUSIC_NOT_INCLUDED = '音楽：入っていません';

/** ボタンの名前（`aria-label`・押せない理由の `title` の先頭） */
export const BOARD_JSON_LABEL = 'ボード（JSON）を保存';
export const BOARD_HTML_LABEL = 'HTML を保存';

/** HTML を、ファイルとして保存できない（作る途中の失敗・ブラウザがファイルを作れなかった） */
export const BOARD_HTML_SAVE_FAILED = 'ボードの HTML を保存できませんでした。もう一度、「HTML を保存」を押してください';
/** 保存した原本（`vN.board.json`）が、壊れていて、読めない */
export const BOARD_BROKEN =
  'ボードの版のファイルを読めないため（壊れています）、HTML を保存できません。「ボード（JSON）を保存」で、原本を保存できます';
/** 画像が大きすぎて、HTML にできない（`ExportError`：そのまま、エラーのトーストになる） */
export const boardTooLarge = (): string =>
  `画像が大きすぎるため、HTML を保存できません（${BOARD_EXPORT_BYTES_MAX / 1024 / 1024} MB まで）。画像を小さくするか、「${BOARD_JSON_LABEL}」を使ってください`;
/** 画像を入れられなかったフレームの名前（トーストの末尾に付ける：フレームの位置。題は、資料の中身なので、入れない） */
export const lostFrame = (n: number): string => `フレーム ${n}`;

/**
 * HTML を保存した（`size`：大きさの表示）。`lost`：画像を、書き出せなかったフレーム（読み込めない・まだ置かれていない）。その代わりに、画面と同じ「画像がありません」の札を入れた
 * ことを、同じトーストで知らせる（注意のトースト：黙って、落とさない）
 */
export function boardHtmlSaved(size: string, lost: readonly string[]): { text: string; warn: boolean } {
  const base = `HTML を保存しました（${size}）`;
  if (!lost.length) return { text: base, warn: false };
  const shown = lost.slice(0, 5).join('・') + (lost.length > 5 ? ` ほか ${lost.length - 5} 件` : '');
  return {
    text: `${base}。画像を入れられなかったフレームは、「画像がありません」の札にしました：${shown}`,
    warn: true,
  };
}

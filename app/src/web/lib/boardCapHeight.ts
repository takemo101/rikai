// ボード（F78）のストリップ・フォーカス・比較の、舞台の下の説明欄（`board/FrameCaption.tsx`）の高さ：スライドの解説欄（`lib/notesHeight.ts`）と同じ作り（固定の高さ・仕切りで変える・`rikai-ui` に保存）で、**値は別**（`boardCapH`）。ここは、その純粋な計算（DOM も画面の状態も知らない）。
// スライドと違い、**px で覚える**：保存がなければ（`null`）、CSS の高さ（`board.css` の `.bd-cap`：168px・≤560px では 124px）のまま。値は、割合ではない（割合にすると、既定の高さが、窓によって動く）。スライドの割合（既定 0.26）と共有しない：同じ値にすると、片方を変えたとき、もう片方の見た目が変わる。
// 範囲（px）は、スライドの解説欄と同じ式（`notesBounds`：最大は領域の 60% と、舞台〔画像の窓〕を 280px 残す高さの小さいほう）で、最小だけ違う（`BOARD_CAP_MIN_H` 64px：番号・題の行と 1 行）。範囲は、使うときに当てる（保存した値は、書き換えない）。
import { clampNotesPx, notesBounds } from './notesHeight';

/** 説明欄の高さ（px）の下限。狭い窓の既定（124px）より小さい */
export const BOARD_CAP_MIN_H = 64;
/** 保存してよい高さ（px）の上限（これを超える値は、壊れた値として捨てる）。実際の上限は、使うときの範囲（`boardCapBounds`）で決まる */
export const BOARD_CAP_STORE_MAX = 1000;

/** 保存した高さ。数で、`BOARD_CAP_MIN_H`〜`BOARD_CAP_STORE_MAX` の中のときだけ（整数に丸める）。それ以外（文字・範囲外・NaN・無限大・null）は、null（既定の高さ） */
export function parseBoardCapH(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const px = Math.round(v);
  return px >= BOARD_CAP_MIN_H && px <= BOARD_CAP_STORE_MAX ? px : null;
}

/** 高さを、保存してよい範囲に収める（整数）。数でなければ、null（既定の高さ） */
export function clampBoardCapH(px: number): number | null {
  if (!Number.isFinite(px)) return null;
  return Math.min(Math.max(Math.round(px), BOARD_CAP_MIN_H), BOARD_CAP_STORE_MAX);
}

/** 説明欄の高さの範囲（px）。`total`：舞台（`.bd-stage`）の高さ・`other`：画像の窓と説明欄を除いた高さ（操作帯・フィルムの帯・道具の帯） */
export function boardCapBounds(total: number, other: number): { min: number; max: number } {
  return notesBounds(total, other, BOARD_CAP_MIN_H);
}

/** 保存した高さを、いまの範囲に収めた高さ（px：整数）。保存がなければ null（CSS の高さのまま） */
export function boardCapPx(stored: number | null, total: number, other: number): number | null {
  return stored === null ? null : clampNotesPx(stored, total, other, BOARD_CAP_MIN_H);
}

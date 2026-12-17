// スライド表示（F73）の解説欄の高さ：**割合**で覚え（`rikai-ui` の `notesH`：本文の領域〔`#article.deck`〕の高さに対する割合）、窓の大きさが変わっても、割合を保つ。ここは、その純粋な計算（DOM も画面の状態も知らない）。
// 欄の高さ（px）は、割合 × 本文の領域の高さ を、範囲に収めたもの：
//   ・最小 `NOTES_MIN_H`（96px：見出し行と 2 行ほど）
//   ・最大 本文の領域の `NOTES_MAX_RATIO`（60%）。ただし、舞台（上のバー・操作帯などを除いた残り）が `NOTES_STAGE_MIN_H`（280px）を下回らない高さまで。窓が低くて、最大が最小を下回るときは、最小（舞台が、280px を割ることがある）
// 範囲は、窓の高さと「舞台以外の高さ」（`other`：上のバー・操作帯・ラベル：`lib/deckLayout.ts` が測る）で決まる。覚える割合は、書き換えない（範囲は、使うときに当てる）。

/** 既定の割合（本文の領域の約 26%） */
export const NOTES_RATIO_DEFAULT = 0.26;
/** 解説欄の高さ（px）の下限 */
export const NOTES_MIN_H = 96;
/** 解説欄の最大の割合（本文の領域に対する） */
export const NOTES_MAX_RATIO = 0.6;
/** 舞台の高さの下限（px：1920×1080 を 498×280 まで縮めた大きさ）。解説欄を広げても、舞台がこれを下回らない（窓が低すぎるときを除く） */
export const NOTES_STAGE_MIN_H = 280;
/** 保存した割合として認める下限（これ未満は、壊れた値として、既定に戻す）：高い窓で、最小 96px を選んだときの割合より小さい */
export const NOTES_RATIO_FLOOR = 0.03;
/** 仕切りのキー操作の 1 回の変化量（px）：矢印キー・PageUp／PageDown */
export const NOTES_KEY_STEP = 16;
export const NOTES_PAGE_STEP = 64;

/** 保存した割合。数で、`NOTES_RATIO_FLOOR`〜`NOTES_MAX_RATIO` の中のときだけ。それ以外（文字・範囲外・NaN・無限大）は、既定 */
export function parseNotesH(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return NOTES_RATIO_DEFAULT;
  return v >= NOTES_RATIO_FLOOR && v <= NOTES_MAX_RATIO ? v : NOTES_RATIO_DEFAULT;
}

/** 割合を、保存してよい範囲（`NOTES_RATIO_FLOOR`〜`NOTES_MAX_RATIO`）に収める */
export const clampNotesRatio = (ratio: number): number => Math.min(Math.max(ratio, NOTES_RATIO_FLOOR), NOTES_MAX_RATIO);

/** 解説欄の高さの範囲（px）。`total`：本文の領域の高さ・`other`：舞台と解説欄を除いた高さ。最大は、最小を下回らない。`min`：最小（既定は `NOTES_MIN_H`。ボードの説明欄〔`lib/boardCapHeight.ts`〕は、自分の最小で、同じ式を使う） */
export function notesBounds(total: number, other: number, min = NOTES_MIN_H): { min: number; max: number } {
  const max = Math.floor(Math.min(total * NOTES_MAX_RATIO, total - other - NOTES_STAGE_MIN_H));
  return { min, max: Math.max(min, max) };
}

/** 範囲に収める（`min`：`notesBounds` と同じ） */
export function clampNotesPx(px: number, total: number, other: number, min = NOTES_MIN_H): number {
  const b = notesBounds(total, other, min);
  return Math.min(Math.max(Math.round(px), b.min), b.max);
}

/** 割合 → 高さ（px：整数。範囲に収める） */
export function notesPx(ratio: number, total: number, other: number): number {
  return clampNotesPx(ratio * total, total, other);
}

/** 高さ（px）→ 割合（保存する値）。`total` が 0 以下なら、既定 */
export function notesRatio(px: number, total: number): number {
  if (!(total > 0)) return NOTES_RATIO_DEFAULT;
  return Math.round((px / total) * 100_000) / 100_000;
}

// スライド表示の解説欄の高さ（`lib/notesHeight.ts`）の純粋な計算：割合 → 高さ（px）・範囲（最小 96px・最大は本文の領域の 60%、かつ、舞台が 280px を割らない）・保存した値の検査。
import { describe, expect, test } from 'vitest';
import {
  clampNotesPx,
  clampNotesRatio,
  NOTES_MAX_RATIO,
  NOTES_MIN_H,
  NOTES_RATIO_DEFAULT,
  NOTES_STAGE_MIN_H,
  notesBounds,
  notesPx,
  notesRatio,
  parseNotesH,
} from '../../../src/web/lib/notesHeight';

describe('定数', () => {
  test('既定 26%・最小 96px・最大 60%・舞台の下限 280px', () => {
    expect(NOTES_RATIO_DEFAULT).toBe(0.26);
    expect(NOTES_MIN_H).toBe(96);
    expect(NOTES_MAX_RATIO).toBe(0.6);
    expect(NOTES_STAGE_MIN_H).toBe(280);
  });
});

describe('notesBounds：高さの範囲（px）', () => {
  test('広い領域：最大は 60%（舞台が十分残る）', () => {
    // total 1000・other 100：60% = 600・舞台は 1000 − 100 − 600 = 300 ≥ 280
    expect(notesBounds(1000, 100)).toEqual({ min: 96, max: 600 });
  });
  test('舞台が 280px を割る分は、削る', () => {
    // total 700・other 90：60% = 420・舞台 280 を残すと 700 − 90 − 280 = 330
    expect(notesBounds(700, 90)).toEqual({ min: 96, max: 330 });
    expect(notesBounds(500, 90)).toEqual({ min: 96, max: 130 });
  });
  test('窓が低すぎて、最大が最小を下回るときは、最小（舞台が、280px を割ることがある）', () => {
    expect(notesBounds(400, 90)).toEqual({ min: 96, max: 96 });
    expect(notesBounds(200, 150)).toEqual({ min: 96, max: 96 });
  });
  test('最大は整数', () => {
    expect(Number.isInteger(notesBounds(777, 91).max)).toBe(true);
  });
  test('最小を渡せる（ボードの説明欄：64px）。最大の式は同じ・最大は、渡した最小を下回らない', () => {
    expect(notesBounds(1000, 100, 64)).toEqual({ min: 64, max: 600 });
    expect(notesBounds(700, 90, 64)).toEqual({ min: 64, max: 330 });
    expect(notesBounds(300, 150, 64)).toEqual({ min: 64, max: 64 });
    expect(clampNotesPx(10, 1000, 100, 64)).toBe(64);
    expect(clampNotesPx(10, 1000, 100)).toBe(96);
  });
});

describe('notesPx・clampNotesPx：割合 → 高さ', () => {
  test('割合 × 領域の高さを、範囲に収める（整数）', () => {
    expect(notesPx(0.26, 1000, 100)).toBe(260);
    expect(notesPx(0.26, 777, 90)).toBe(202);
    expect(notesPx(0.05, 1000, 100)).toBe(96); // 最小
    expect(notesPx(0.6, 700, 90)).toBe(330); // 舞台の下限で止まる
    expect(notesPx(0.6, 1000, 100)).toBe(600);
  });
  test('窓の大きさが変わっても、割合を保つ（範囲に当たらない間）', () => {
    expect(notesPx(0.3, 800, 100) / 800).toBeCloseTo(0.3, 2);
    expect(notesPx(0.3, 1200, 100) / 1200).toBeCloseTo(0.3, 2);
  });
  test('clampNotesPx：範囲外は、範囲に収める・小数は丸める', () => {
    expect(clampNotesPx(10, 1000, 100)).toBe(96);
    expect(clampNotesPx(9999, 1000, 100)).toBe(600);
    expect(clampNotesPx(200.6, 1000, 100)).toBe(201);
  });
});

describe('notesRatio：高さ → 割合（保存する値）', () => {
  test('px / total（5 桁に丸める）。total が 0 以下なら既定', () => {
    expect(notesRatio(260, 1000)).toBe(0.26);
    expect(notesRatio(100, 333)).toBe(0.3003);
    expect(notesRatio(100, 0)).toBe(0.26);
    expect(notesRatio(100, -5)).toBe(0.26);
  });
  test('割合 → 高さ → 割合 で、高さ（整数）が変わらない（ドラッグ・キーで、1px ずれない）', () => {
    for (const total of [333, 500, 777, 1000, 1357]) {
      for (const px of [96, 97, 150, 211, 260, 299]) {
        expect(notesPx(notesRatio(px, total), total, 50), `${px}/${total}`).toBe(
          Math.min(px, notesBounds(total, 50).max),
        );
      }
    }
  });
});

describe('parseNotesH・clampNotesRatio：保存した値', () => {
  test('0.03〜0.6 の数だけ読む。それ以外（範囲外・文字・NaN・無限大・null）は、既定', () => {
    expect(parseNotesH(0.4)).toBe(0.4);
    expect(parseNotesH(0.03)).toBe(0.03);
    expect(parseNotesH(0.6)).toBe(0.6);
    for (const bad of [
      0.029,
      0,
      -0.2,
      0.601,
      1,
      50,
      '0.4',
      null,
      undefined,
      true,
      {},
      [],
      Number.NaN,
      Infinity,
      -Infinity,
    ])
      expect(parseNotesH(bad), String(bad)).toBe(0.26);
  });
  test('clampNotesRatio：範囲に収める', () => {
    expect(clampNotesRatio(0.01)).toBe(0.03);
    expect(clampNotesRatio(0.9)).toBe(0.6);
    expect(clampNotesRatio(0.3)).toBe(0.3);
  });
});

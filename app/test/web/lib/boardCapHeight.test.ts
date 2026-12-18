// ボードの説明欄の高さ（`lib/boardCapHeight.ts`）の純粋な計算：保存した値の検査・保存してよい範囲・使うときの範囲（スライドの解説欄と同じ式で、最小だけ 64px）・保存した値 → 高さ。
import { describe, expect, test } from 'vitest';
import {
  BOARD_CAP_MIN_H,
  BOARD_CAP_STORE_MAX,
  boardCapBounds,
  boardCapPx,
  clampBoardCapH,
  parseBoardCapH,
} from '../../../src/web/lib/boardCapHeight';
import { NOTES_MIN_H, notesBounds } from '../../../src/web/lib/notesHeight';

test('定数：最小 64px（狭い窓の既定 70px より小さい）・保存してよい上限 1000px', () => {
  expect(BOARD_CAP_MIN_H).toBe(64);
  expect(BOARD_CAP_MIN_H).toBeLessThan(70);
  expect(BOARD_CAP_STORE_MAX).toBe(1000);
});

describe('parseBoardCapH：保存した値', () => {
  test('64〜1000 の数だけ読む（整数に丸める）', () => {
    expect(parseBoardCapH(64)).toBe(64);
    expect(parseBoardCapH(104)).toBe(104);
    expect(parseBoardCapH(1000)).toBe(1000);
    expect(parseBoardCapH(150.4)).toBe(150);
    expect(parseBoardCapH(150.6)).toBe(151);
  });
  test('それ以外（範囲外・文字・NaN・無限大・null・キーなし）は、null（CSS の高さのまま）', () => {
    for (const bad of [
      63,
      63.4,
      0,
      -100,
      1001,
      5000,
      '120',
      null,
      undefined,
      true,
      {},
      [],
      Number.NaN,
      Infinity,
      -Infinity,
    ])
      expect(parseBoardCapH(bad), String(bad)).toBeNull();
  });
});

describe('clampBoardCapH：保存してよい範囲に収める', () => {
  test('範囲外は収める・小数は丸める・数でなければ null', () => {
    expect(clampBoardCapH(10)).toBe(64);
    expect(clampBoardCapH(5000)).toBe(1000);
    expect(clampBoardCapH(120.4)).toBe(120);
    expect(clampBoardCapH(Number.NaN)).toBeNull();
    expect(clampBoardCapH(Infinity)).toBeNull();
  });
});

describe('boardCapBounds・boardCapPx：使うときの範囲', () => {
  test('最大は、スライドの解説欄と同じ式（領域の 60% と、画像の窓を 280px 残す高さの小さいほう）。最小だけ 64px', () => {
    expect(boardCapBounds(800, 100)).toEqual({ min: 64, max: 420 }); // 60% = 480・窓を残すと 800 − 100 − 280 = 420
    expect(boardCapBounds(1000, 100)).toEqual({ min: 64, max: 600 });
    for (const [total, other] of [
      [500, 90],
      [700, 90],
      [777, 91],
      [1200, 130],
    ] as const)
      expect(boardCapBounds(total, other).max, `${total}/${other}`).toBe(
        notesBounds(total, other, BOARD_CAP_MIN_H).max,
      );
    expect(boardCapBounds(800, 100).min).not.toBe(NOTES_MIN_H);
  });
  test('窓が低すぎて、最大が最小を下回るときは、最小', () => {
    expect(boardCapBounds(300, 150)).toEqual({ min: 64, max: 64 });
  });
  test('boardCapPx：保存がなければ null（CSS の高さのまま）。あれば、いまの範囲に収めた整数', () => {
    expect(boardCapPx(null, 800, 100)).toBeNull();
    expect(boardCapPx(150, 800, 100)).toBe(150);
    expect(boardCapPx(900, 800, 100)).toBe(420); // 窓が小さい：範囲の最大
    expect(boardCapPx(900, 1600, 100)).toBe(900); // 窓が大きければ、そのまま
    expect(boardCapPx(64, 800, 100)).toBe(64);
    expect(boardCapPx(100.6, 800, 100)).toBe(101);
  });
});

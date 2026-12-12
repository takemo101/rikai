// 進み具合の線（シークバー）の、純粋な計算（`layout/scrubMath.ts`）：位置 → スライド（端の clamp・n 枚で等分）・目盛りの間引き・キー → 行き先・プレビューの置き方（窓の端で切れない・上が無ければ下）。
import { describe, expect, test } from 'vitest';
import {
  keyTarget,
  previewPosition,
  SCRUB_PAGE,
  SCRUB_TICK_GAP,
  slideAt,
  tickStride,
} from '../../../src/web/layout/scrubMath';

describe('slideAt：ポインターの位置 → スライド（線を n 等分）', () => {
  const track = { left: 100, width: 400 };
  test('n 等分の、どの区間に入るか。区間の境は、次のスライド', () => {
    expect(slideAt(100, track, 4)).toBe(0);
    expect(slideAt(199, track, 4)).toBe(0);
    expect(slideAt(200, track, 4)).toBe(1);
    expect(slideAt(350, track, 4)).toBe(2);
    expect(slideAt(499, track, 4)).toBe(3);
  });
  test('端の clamp：線の外（左・右）は、最初・最後。右端ちょうどは、最後（n 番目ではない）', () => {
    expect(slideAt(-50, track, 4)).toBe(0);
    expect(slideAt(99, track, 4)).toBe(0);
    expect(slideAt(500, track, 4)).toBe(3);
    expect(slideAt(9999, track, 4)).toBe(3);
  });
  test('敵意のある入力：幅 0・NaN・無限・n が 0 以下／整数でない', () => {
    expect(slideAt(10, { left: 0, width: 0 }, 4)).toBe(0);
    expect(slideAt(Number.NaN, track, 4)).toBe(0);
    expect(slideAt(Number.POSITIVE_INFINITY, track, 4)).toBe(3);
    expect(slideAt(Number.NEGATIVE_INFINITY, track, 4)).toBe(0);
    expect(slideAt(300, track, 0)).toBe(-1);
    expect(slideAt(300, track, -3)).toBe(-1);
    expect(slideAt(300, track, 1)).toBe(0);
  });
});

describe('tickStride：目盛り（スライドの境）の間引き', () => {
  test('幅が分かるとき：隣の区切りの間隔が SCRUB_TICK_GAP 以上になる最小の間引き', () => {
    expect(tickStride(10, 400)).toBe(1);
    expect(tickStride(200, 400)).toBe(Math.ceil((200 * SCRUB_TICK_GAP) / 400));
    for (const n of [41, 80, 200]) {
      for (const w of [60, 120, 400, 900]) {
        const s = tickStride(n, w);
        expect(s).toBeGreaterThanOrEqual(1);
        expect((w / n) * s).toBeGreaterThanOrEqual(SCRUB_TICK_GAP - 1e-9);
        if (s > 1) expect((w / n) * (s - 1)).toBeLessThan(SCRUB_TICK_GAP);
      }
    }
  });
  test('幅が分からない（0・NaN）：40 枚までは全部・それより多ければ、40 個ほどに間引く', () => {
    expect(tickStride(40, 0)).toBe(1);
    expect(tickStride(41, 0)).toBe(2);
    expect(tickStride(200, Number.NaN)).toBe(5);
  });
});

describe('keyTarget：スライダーの標準のキー', () => {
  test('← → は 1 枚・Home End は端・PageUp PageDown は 5 枚（PageUp が進む向き：ARIA のスライダーの標準）', () => {
    expect(SCRUB_PAGE).toBe(5);
    expect(keyTarget('ArrowRight', 3, 10)).toBe(4);
    expect(keyTarget('ArrowLeft', 3, 10)).toBe(2);
    expect(keyTarget('Home', 3, 10)).toBe(0);
    expect(keyTarget('End', 3, 10)).toBe(9);
    expect(keyTarget('PageUp', 3, 10)).toBe(8);
    expect(keyTarget('PageDown', 8, 10)).toBe(3);
  });
  test('端で止まる（clamp）・知らないキーは null・0 枚は null', () => {
    expect(keyTarget('ArrowLeft', 0, 10)).toBe(0);
    expect(keyTarget('ArrowRight', 9, 10)).toBe(9);
    expect(keyTarget('PageUp', 7, 10)).toBe(9);
    expect(keyTarget('PageDown', 2, 10)).toBe(0);
    for (const k of ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'a', 'Escape', 'Tab'])
      expect(keyTarget(k, 3, 10)).toBeNull();
    expect(keyTarget('ArrowRight', 0, 0)).toBeNull();
  });
});

describe('previewPosition：プレビューの置き方', () => {
  const win = { width: 1000, height: 700 };
  const card = { width: 200, height: 150 };
  const bar = { top: 500, bottom: 530 };
  test('ポインターの上に、中央そろえで置く（線の上：上向き）', () => {
    const p = previewPosition(400, bar, card, win);
    expect(p.placement).toBe('above');
    expect(p.left).toBe(300);
    expect(p.top).toBe(500 - 10 - 150);
  });
  test('窓の端で切れない：左端・右端に寄せても、余白 8px の中に収まる', () => {
    expect(previewPosition(0, bar, card, win).left).toBe(8);
    expect(previewPosition(5, bar, card, win).left).toBe(8);
    expect(previewPosition(1000, bar, card, win).left).toBe(1000 - 200 - 8);
    expect(previewPosition(-300, bar, card, win).left).toBe(8);
  });
  test('上に収まらないときは、線の下（下向き）。下にも収まらなければ、窓の中に収める', () => {
    const p = previewPosition(400, { top: 100, bottom: 130 }, card, win);
    expect(p.placement).toBe('below');
    expect(p.top).toBe(140);
    const q = previewPosition(
      400,
      { top: 100, bottom: 130 },
      { width: 200, height: 600 },
      { width: 1000, height: 700 },
    );
    expect(q.top).toBeGreaterThanOrEqual(8);
    expect(q.top + 600).toBeLessThanOrEqual(700 - 8 + 1e-9);
  });
  test('カードが窓より広いとき：左は余白に合わせる', () => {
    expect(previewPosition(100, bar, { width: 400, height: 100 }, { width: 300, height: 700 }).left).toBe(8);
  });
});

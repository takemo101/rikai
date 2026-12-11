// スライドの進み具合の線（シークバー：`DeckScrub.tsx`）の、純粋な計算：ポインターの位置 → スライド・目盛りの間引き・キー → 行き先・プレビューの置き方。DOM を読まない・状態を持たない（試験は `test/web/layout/deck-scrub-logic.test.ts`）。
// 線は、スライドの枚数 n で**等分**する：左から i 番目の区間（`i/n`〜`(i+1)/n`）が、i 番目のスライド。区間の境が目盛り・つまみは、現在のスライドの区間の真ん中に置く（ポインターが、いつも、つまみのある区間にいる）。
import { POPOVER_GAP, POPOVER_MARGIN } from '../interact/geometry';

/** PageUp・PageDown で動かす枚数 */
export const SCRUB_PAGE = 5;
/** 隣り合う目盛りの間隔の下限（px）。これより詰まるときは、間引く */
export const SCRUB_TICK_GAP = 6;
/** 線の幅が分からないとき（まだ測れていない）：これより多い枚数は、間引く（目盛りを、この数ほどにする） */
export const SCRUB_TICKS_MAX = 40;

/** 線の上の、画面の x 座標 → スライド（0 始まり）。線の外は、最初・最後に収める。`n` が 0 以下は −1。幅が 0・非数は、最初（右へ無限は最後） */
export function slideAt(clientX: number, track: { left: number; width: number }, n: number): number {
  if (!(n >= 1)) return -1;
  const count = Math.floor(n);
  if (count < 1) return -1;
  if (clientX === Number.POSITIVE_INFINITY) return count - 1;
  if (!(track.width > 0) || !Number.isFinite(clientX)) return 0;
  const ratio = Math.min(1, Math.max(0, (clientX - track.left) / track.width));
  return Math.min(count - 1, Math.floor(ratio * count));
}

/**
 * 目盛りの間引き：何個おきに描くか（1：すべて）。隣の目盛りの間隔（`width / n × 間引き`）が `SCRUB_TICK_GAP` 以上になる、最小の整数。
 * 幅が分からない（0・非数）ときは、`SCRUB_TICKS_MAX` 個ほどに（枚数が、それ以下なら、すべて）
 */
export function tickStride(n: number, width: number): number {
  if (!(n > 1)) return 1;
  if (width > 0 && Number.isFinite(width)) return Math.max(1, Math.ceil((n * SCRUB_TICK_GAP) / width - 1e-9));
  return Math.max(1, Math.ceil(n / SCRUB_TICKS_MAX));
}

/** スライダーの標準のキー → 行き先のスライド（0 始まり・端で止まる）。扱わないキー・0 枚は null。**PageUp が進む向き**（ARIA のスライダーの標準：値を大きくする） */
export function keyTarget(key: string, base: number, n: number): number | null {
  if (!(n >= 1)) return null;
  const last = Math.floor(n) - 1;
  const clamp = (i: number): number => Math.min(last, Math.max(0, i));
  switch (key) {
    case 'ArrowRight':
      return clamp(base + 1);
    case 'ArrowLeft':
      return clamp(base - 1);
    case 'PageUp':
      return clamp(base + SCRUB_PAGE);
    case 'PageDown':
      return clamp(base - SCRUB_PAGE);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

/**
 * プレビュー（浮かぶカード）の置き方：ポインターの x を中心に、線（`bar`：画面の座標）の**上**へ。上に収まらなければ線の下。窓の中（余白 `POPOVER_MARGIN`）に収める。
 * 窓より広いカードは、左を余白に合わせる。`card`：出してから測った大きさ・`win`：窓の大きさ
 */
export function previewPosition(
  x: number,
  bar: { top: number; bottom: number },
  card: { width: number; height: number },
  win: { width: number; height: number },
): { left: number; top: number; placement: 'above' | 'below' } {
  const m = POPOVER_MARGIN;
  const left = Math.max(m, Math.min(win.width - card.width - m, x - card.width / 2));
  const above = bar.top - POPOVER_GAP - card.height;
  const placement = above >= m ? 'above' : 'below';
  const top = placement === 'above' ? above : bar.bottom + POPOVER_GAP;
  const maxTop = Math.max(m, win.height - card.height - m);
  return { left, top: Math.max(m, Math.min(maxTop, top)), placement };
}

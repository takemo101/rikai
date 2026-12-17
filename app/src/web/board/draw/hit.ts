// 当たり判定（消しゴム）の、純粋な部分：点 `p`（画像の 0〜1）から印の線までの距離・当たるか・当たった印の添字。DOM・React・ストアに触れない。`simplify.ts`（ペンの間引き）も、同じ「点と線分の距離」を使う。
import { MARK_WIDTH_RATIO } from '../../../shared/boardMarks';
import type { BoardMark } from '../../../shared/types';

type Pt = readonly [number, number];

/** 点 `p` から線分 `a`-`b` へ下ろした足の位置 `t`（0〜1：端に丸める）と、そこまでの距離 `d`（y は `aspect` で、幅の単位にそろえる） */
export function segProject(p: Pt, a: Pt, b: Pt, aspect: number): { d: number; t: number } {
  const px = p[0] - a[0];
  const py = (p[1] - a[1]) * aspect;
  const dx = b[0] - a[0];
  const dy = (b[1] - a[1]) * aspect;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
  return { d: Math.hypot(px - t * dx, py - t * dy), t };
}

/** 点 `p` から、線分 `a`-`b` までの距離（y は `aspect` で、幅の単位にそろえる）。ペンの間引き（`simplify`）と共通 */
export const segDist = (p: Pt, a: Pt, b: Pt, aspect: number): number => segProject(p, a, b, aspect).d;

const polyDist = (p: Pt, pts: readonly Pt[], aspect: number): number => {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, segDist(p, pts[i] as Pt, pts[i + 1] as Pt, aspect));
  return best;
};

const ELLIPSE_STEPS = 48;
/** 付箋ピンの、押せる半径（画像の幅に対する比率） */
const PIN_HIT = 0.014;

/** 点 `p`（正規化）から、印の線までの距離（画像の幅の単位）。付箋ピンは、点までの距離 */
export function markDistance(mark: BoardMark, p: Pt, aspect: number): number {
  const a = mark.points[0];
  const b = mark.points[1];
  if (!a) return Number.POSITIVE_INFINITY;
  switch (mark.kind) {
    case 'pen':
      return mark.points.length === 1 ? segDist(p, a, a, aspect) : polyDist(p, mark.points, aspect);
    case 'arrow':
      return b ? segDist(p, a, b, aspect) : Number.POSITIVE_INFINITY;
    case 'rect': {
      if (!b) return Number.POSITIVE_INFINITY;
      const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      const ring: Pt[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ];
      return polyDist(p, ring, aspect);
    }
    case 'ellipse': {
      if (!b) return Number.POSITIVE_INFINITY;
      const cx = (a[0] + b[0]) / 2;
      const cy = (a[1] + b[1]) / 2;
      const rx = Math.abs(b[0] - a[0]) / 2;
      const ry = Math.abs(b[1] - a[1]) / 2;
      const ring: Pt[] = Array.from({ length: ELLIPSE_STEPS + 1 }, (_, i): Pt => {
        const t = (i / ELLIPSE_STEPS) * Math.PI * 2;
        return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
      });
      return polyDist(p, ring, aspect);
    }
    case 'pin':
      return Math.max(0, Math.hypot(p[0] - a[0], (p[1] - a[1]) * aspect) - PIN_HIT);
  }
}

/** 点 `p` が、印に当たるか：線までの距離が、`tol`（画像の幅の単位：画面の約 10px）と、線の太さの半分を足した範囲に入る */
export const hitMark = (mark: BoardMark, p: Pt, tol: number, aspect: number): boolean =>
  markDistance(mark, p, aspect) <= tol + MARK_WIDTH_RATIO[mark.width] / 2;

/** 印の配列のうち、点 `p` に当たるものの添字 */
export function hitIndexes(marks: readonly BoardMark[], p: Pt, tol: number, aspect: number): number[] {
  const out: number[] = [];
  marks.forEach((m, i) => {
    if (hitMark(m, p, tol, aspect)) out.push(i);
  });
  return out;
}

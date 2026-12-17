// ペンの線の間引き（F79：Douglas–Peucker）。**純粋**（DOM に触れない）。保存の前に、画面が 1 回だけ行う（離したとき）：描いている間は、生の点を、そのまま見せる。
// 許容（画像の幅に対する比率）を 0.002 から始め、**64 点以下になるまで 2 倍にする**（上限 0.05）。それでも超えたら、等間隔に 64 点を取る（始点・終点は必ず残す）。サーバーは間引かない：超えたら 400（画面を信用しない）。
// y は、画像の幅（`W`）で測るため、`aspect`（`H / W`）を掛ける（点は、画像の左上 (0,0)・右下 (1,1) の正規化の座標：縦と横で、長さの単位が違う）。
import { PEN_POINTS_MAX } from '../../../shared/boardMarks';

type Pt = readonly [number, number];

/** 許容の始まりと上限（画像の幅に対する比率） */
export const SIMPLIFY_START = 0.002;
export const SIMPLIFY_LIMIT = 0.05;

/** 点 `p` から、線分 `a`-`b` までの距離（`aspect` で y を、幅の単位にそろえる） */
function distToSegment(p: Pt, a: Pt, b: Pt, aspect: number): number {
  const px = p[0] - a[0];
  const py = (p[1] - a[1]) * aspect;
  const dx = b[0] - a[0];
  const dy = (b[1] - a[1]) * aspect;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
  return Math.hypot(px - t * dx, py - t * dy);
}

/** 続けて同じ点を、1 つにする */
function dedupe(points: readonly Pt[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, y] of points) {
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  }
  return out;
}

/** Douglas–Peucker（反復：長い線でも、呼び出しの深さが増えない）。始点・終点は、必ず残す */
export function douglasPeucker(points: readonly Pt[], eps: number, aspect: number): [number, number][] {
  const pts = dedupe(points);
  const n = pts.length;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [lo, hi] = top;
    const a = pts[lo] as Pt;
    const b = pts[hi] as Pt;
    let far = -1;
    let farD = eps;
    for (let i = lo + 1; i < hi; i++) {
      const d = distToSegment(pts[i] as Pt, a, b, aspect);
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([lo, far], [far, hi]);
  }
  return pts.filter((_, i) => keep[i] === 1);
}

/** 等間隔に `max` 点を取る（始点・終点を含む） */
function evenly(pts: readonly [number, number][], max: number): [number, number][] {
  if (pts.length <= max) return pts.map(([x, y]) => [x, y]);
  return Array.from({ length: max }, (_, i) => {
    const p = pts[Math.round((i * (pts.length - 1)) / (max - 1))] as [number, number];
    return [p[0], p[1]];
  });
}

/**
 * ペンの点を、`max` 点（既定：64）以下に間引く。許容を `SIMPLIFY_START` から 2 倍ずつ、`SIMPLIFY_LIMIT` まで上げる。それでも超えるときは、等間隔に取る。
 * 最初に、必ず 1 回、`SIMPLIFY_START` で間引く（手の震えの点を落とす）。**もう一度かけても、同じ**（べき等）
 */
export function simplifyPen(points: readonly Pt[], aspect: number, max: number = PEN_POINTS_MAX): [number, number][] {
  let pts = douglasPeucker(points, SIMPLIFY_START, aspect);
  for (let eps = SIMPLIFY_START * 2; pts.length > max && eps / 2 < SIMPLIFY_LIMIT; eps *= 2)
    pts = douglasPeucker(pts, Math.min(eps, SIMPLIFY_LIMIT), aspect);
  return evenly(pts, max);
}

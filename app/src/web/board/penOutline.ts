// 筆圧つきのペンの線（F81）の輪郭：各点の円と、隣り合う点の外接線の台形を、同じ向き（画面で反時計回り）の閉じた部分パスとして 1 つの `d` に並べる（nonzero の塗り＝和集合：向きが混ざると、重なりに穴が開く）。純粋関数（DOM・React に触れない）。
// 画面の SVG・送る画像の `Path2D`・描き中が、この同じ `d` を使う。
const num = (n: number): string => String(Math.round(n * 100) / 100);

/** 点 `pts`（世界の px）と、点ごとの半径 `r`（同じ長さ）から、塗りの輪郭の `d` */
export function penOutline(pts: readonly (readonly [number, number])[], r: readonly number[]): string {
  let d = '';
  pts.forEach(([x, y], i) => {
    const R = r[i] as number;
    d += `M${num(x - R)} ${num(y)}A${num(R)} ${num(R)} 0 1 0 ${num(x + R)} ${num(y)}A${num(R)} ${num(R)} 0 1 0 ${num(x - R)} ${num(y)}Z`;
  });
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i] as readonly [number, number];
    const [bx, by] = pts[i + 1] as readonly [number, number];
    const r1 = r[i] as number;
    const r2 = r[i + 1] as number;
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy);
    if (L <= Math.abs(r1 - r2)) continue; // 一方が他方を含む（重複点を含む）：円だけで足りる
    const ux = dx / L;
    const uy = dy / L;
    const vx = -uy;
    const vy = ux;
    const s = (r1 - r2) / L;
    const c = Math.sqrt(1 - s * s);
    const n1x = s * ux + c * vx;
    const n1y = s * uy + c * vy;
    const n2x = s * ux - c * vx;
    const n2y = s * uy - c * vy;
    d += `M${num(ax + r1 * n1x)} ${num(ay + r1 * n1y)}L${num(bx + r2 * n1x)} ${num(by + r2 * n1y)}L${num(bx + r2 * n2x)} ${num(by + r2 * n2y)}L${num(ax + r1 * n2x)} ${num(ay + r1 * n2y)}Z`;
  }
  return d;
}

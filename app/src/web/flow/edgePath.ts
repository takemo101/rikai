// フローの線の経路（F77）：配置が返した点列を、なめらかな曲線（SVG の `d`）にする。**数値だけから作る**（AI の文字は、入らない）。純粋関数。
// 2 点：直線。3 点以上：点を通る Catmull-Rom 曲線を、3 次ベジェに直す（端の点は、隣の点を、そのまま使う）。

export interface Pt {
  x: number;
  y: number;
}

const n = (v: number): string => String(Math.round(v * 10) / 10);

/** 点列 → `d`。点が 2 つ未満なら空（描かない） */
export function edgePath(points: readonly Pt[]): string {
  const first = points[0];
  if (!first || points.length < 2) return '';
  let d = `M${n(first.x)} ${n(first.y)}`;
  if (points.length === 2) {
    const last = points[1] as Pt;
    return `${d}L${n(last.x)} ${n(last.y)}`;
  }
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)] as Pt;
    const p1 = points[i] as Pt;
    const p2 = points[i + 1] as Pt;
    const p3 = points[Math.min(points.length - 1, i + 2)] as Pt;
    // Catmull-Rom（張力 0.5）：制御点 = 隣の点の差の 1/6
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += `C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(p2.x)} ${n(p2.y)}`;
  }
  return d;
}

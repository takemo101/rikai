// フローの線の経路（F77）：配置が返した点列を、なめらかな曲線（SVG の `d`）にする。**数値だけから作る**（AI の文字は、入らない）。純粋関数。
//  ・向き（`dir`）を渡したとき：**段の方向（LR は横・TB は縦）に接線をそろえた**なめらかな曲線（各点で、段の方向へ向かう。行き過ぎ〔オーバーシュート〕がなく、矢じりは、カードの辺に垂直に入る）。
//  ・向きを渡さないとき：点を通る Catmull-Rom 曲線を、3 次ベジェに直す（端の点は、隣の点を、そのまま使う）。
import type { FlowDirection } from '../../shared/flow';

export interface Pt {
  x: number;
  y: number;
}

const n = (v: number): string => String(Math.round(v * 10) / 10);

/** 点列 → `d`。点が 2 つ未満なら空（描かない） */
export function edgePath(points: readonly Pt[], dir?: FlowDirection): string {
  const first = points[0];
  if (!first || points.length < 2) return '';
  let d = `M${n(first.x)} ${n(first.y)}`;
  if (dir) return d + railCurve(points, dir);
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

/** 各点で、段の方向に接線をそろえる：隣の点との間は、段の方向に半分ずつ進む 3 次ベジェ（S 字）。戻り線（段の方向と逆）も、同じ式（`along` が負） */
function railCurve(points: readonly Pt[], dir: FlowDirection): string {
  let d = '';
  for (let i = 0; i < points.length - 1; i++) {
    const p = points[i] as Pt;
    const q = points[i + 1] as Pt;
    const along = dir === 'LR' ? q.x - p.x : q.y - p.y;
    const h = along / 2;
    const c1 = dir === 'LR' ? { x: p.x + h, y: p.y } : { x: p.x, y: p.y + h };
    const c2 = dir === 'LR' ? { x: q.x - h, y: q.y } : { x: q.x, y: q.y - h };
    d += `C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(q.x)} ${n(q.y)}`;
  }
  return d;
}

/** 戻り線（段の方向と逆に進む線：ループ・差し戻し）。破線で描き、順方向の線と、見分ける */
export function isBackEdge(points: readonly Pt[], direction: FlowDirection): boolean {
  const a = points[0];
  const b = points[points.length - 1];
  if (!a || !b) return false;
  return direction === 'LR' ? b.x < a.x : b.y < a.y;
}

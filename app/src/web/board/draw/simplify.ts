// ペンの線の間引き（F79：Douglas–Peucker）。**純粋**（DOM に触れない）。保存の前に、画面が 1 回だけ行う（離したとき）：描いている間は、生の点を、そのまま見せる。
// 許容（画像の幅に対する比率）を 0.002 から始め、**64 点以下になるまで 2 倍にする**（上限 0.05）。それでも超えたら、等間隔に 64 点を取る（始点・終点は必ず残す）。サーバーは間引かない：超えたら 400（画面を信用しない）。
// y は、画像の幅（`W`）で測るため、`aspect`（`H / W`）を掛ける（点は、画像の左上 (0,0)・右下 (1,1) の正規化の座標：縦と横で、長さの単位が違う）。
import { MARK_WIDTH_RATIO, PEN_POINTS_MAX, PRESSURE_SCALE_MAX, PRESSURE_SCALE_MIN } from '../../../shared/boardMarks';
import type { BoardMarkWidth } from '../../../shared/types';
import { segDist, segProject } from './hit';

type Pt = readonly [number, number];

/** 許容の始まりと上限（画像の幅に対する比率） */
const SIMPLIFY_START = 0.002;
const SIMPLIFY_LIMIT = 0.05;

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
      const d = segDist(pts[i] as Pt, a, b, aspect);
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

// ---- 筆圧つき（F81） ----

/** 筆圧を小数 2 桁に整える（`normMark` と同じ） */
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** 続けて同じ位置の点を 1 つにする（筆圧は、大きい方を残す） */
function dedupeP(points: readonly Pt[], prs: readonly number[]): { pts: [number, number][]; prs: number[] } {
  const pts: [number, number][] = [];
  const out: number[] = [];
  points.forEach(([x, y], i) => {
    const p = prs[i] ?? 0;
    const last = pts[pts.length - 1];
    if (last && last[0] === x && last[1] === y) out[out.length - 1] = Math.max(out[out.length - 1] as number, p);
    else {
      pts.push([x, y]);
      out.push(p);
    }
  });
  return { pts, prs: out };
}

/** 筆圧つきの Douglas–Peucker：誤差は、線分からの距離と、筆圧の誤差（太さに直した半径の差：`k` 倍）の大きい方。残す添字の印を返す */
function dpKeep(pts: readonly Pt[], prs: readonly number[], eps: number, aspect: number, k: number): Uint8Array {
  const n = pts.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [lo, hi] = top;
    const a = pts[lo] as Pt;
    const b = pts[hi] as Pt;
    const pa = prs[lo] as number;
    const pb = prs[hi] as number;
    let far = -1;
    let farD = eps;
    for (let i = lo + 1; i < hi; i++) {
      const { d, t } = segProject(pts[i] as Pt, a, b, aspect);
      const e = Math.max(d, Math.abs((prs[i] as number) - (pa + (pb - pa) * t)) * k);
      if (e > farD) {
        farD = e;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([lo, far], [far, hi]);
  }
  return keep;
}

/**
 * 筆圧つきのペンの点を、`max` 点以下に間引く（`simplifyPen` と同じ許容の上げ方）。**`points` と `pressures` は、同じ添字**で残る。
 * 筆圧の誤差は、`k = MARK_WIDTH_RATIO[width] × (PRESSURE_SCALE_MAX − PRESSURE_SCALE_MIN) / 2`（筆圧 1 の差が、半径で何比率か）を掛けて、距離と同じ単位にする。筆圧が一定の線は、`simplifyPen` と同じ点を残す。
 * 出す筆圧は、小数 2 桁
 */
export function simplifyPenPressure(
  points: readonly Pt[],
  pressures: readonly number[],
  aspect: number,
  width: BoardMarkWidth,
  max: number = PEN_POINTS_MAX,
): { points: [number, number][]; pressures: number[] } {
  const k = (MARK_WIDTH_RATIO[width] * (PRESSURE_SCALE_MAX - PRESSURE_SCALE_MIN)) / 2;
  let { pts, prs } = dedupeP(points, pressures);
  const thin = (eps: number): void => {
    if (pts.length <= 2) return;
    const keep = dpKeep(pts, prs, eps, aspect, k);
    pts = pts.filter((_, i) => keep[i] === 1);
    prs = prs.filter((_, i) => keep[i] === 1);
  };
  thin(SIMPLIFY_START);
  for (let eps = SIMPLIFY_START * 2; pts.length > max && eps / 2 < SIMPLIFY_LIMIT; eps *= 2)
    thin(Math.min(eps, SIMPLIFY_LIMIT));
  const idx = evenlyIndexes(pts.length, max);
  return {
    points: idx.map((i) => [...(pts[i] as Pt)] as [number, number]),
    pressures: idx.map((i) => r2(prs[i] as number)),
  };
}

/** `n` 個のうち、等間隔に `max` 個を取る添字（始点・終点を含む。`n ≤ max` なら、すべて） */
export function evenlyIndexes(n: number, max: number): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: max }, (_, i) => Math.round((i * (n - 1)) / (max - 1)));
}

// 書き込みの印（F79）の、画面の形（読むだけの印の層と、書き込みの層が共通）：印 1 つを、SVG の `<path>` の値（`d`・色・太さ・白い縁取り）にする、**純粋関数**。座標は、画像の左上 (0,0)・右下 (1,1) の正規化の座標（`shared/boardMarks.ts`）：
// 画像の大きさ `W`×`H`（世界の px）を掛けて、描く。**色・太さは、固定の表から引く**（`MARK_COLOR_VALUE`・`MARK_WIDTH_RATIO`：AI の文字から、CSS・属性を作らない）。線の太さは、画像の幅に対する比率。
// 画面の SVG は `<path d>`・送る画像の合成は `new Path2D(d)`：**同じ文字から描く**（画面と、送る画像が、ずれない）。付箋ピンの文字・番号の丸は、`d` ではない（別の描き方）。
import { MARK_COLOR_VALUE, MARK_WIDTH_RATIO, pressureScale } from '../../shared/boardMarks';
import type { BoardMark } from '../../shared/types';
import { penOutline } from './penOutline';

interface MarkShape {
  /** SVG の `d`（世界の px） */
  d: string;
  /** 線の色（`MARK_COLOR_VALUE`） */
  stroke: string;
  /** 線の太さ（世界の px） */
  width: number;
  /** 白い縁取りの太さ（世界の px。`width` より太い：暗い画像の上でも、読める） */
  halo: number;
  /** 塗り（付箋ピンの点だけ。ほかは null） */
  fill: string | null;
  /** 白い縁取りを塗りでも描く（筆圧つきのペンの輪郭：F81。ほかは false） */
  haloFill: boolean;
}

/** 正規化の座標（0〜1）を、CSS の百分率の文字に（小数 2 桁） */
export const pct = (v: number): string => `${Math.round(v * 10000) / 100}%`;

const num = (n: number): string => String(Math.round(n * 100) / 100);
/** 矢じりの長さ（線の太さの倍率・画像の幅に対する下限）と開き（ラジアン） */
const HEAD_LEN = 5;
const HEAD_MIN = 0.022;
const HEAD_ANGLE = (28 * Math.PI) / 180;
/** 付箋ピンの点の半径（画像の幅に対する比率） */
const PIN_RADIUS = 0.01;

/** 印 1 つの形。点は、画像の大きさ `W`×`H` を掛ける。**範囲外の点・足りない点でも、落ちない**（検査済みの印が前提：`normMarks`。念のため、点がなければ空の `d`） */
export function markShape(mark: BoardMark, W: number, H: number): MarkShape {
  const pts = mark.points.map(([x, y]): [number, number] => [x * W, y * H]);
  const width = MARK_WIDTH_RATIO[mark.width] * W;
  const halo = width + Math.max(2, W * 0.004);
  const base = { stroke: MARK_COLOR_VALUE[mark.color], width, halo, fill: null, haloFill: false };
  const [a, b] = pts;
  if (!a) return { ...base, d: '' };
  switch (mark.kind) {
    case 'pen': {
      const ps = mark.pressures;
      if (ps && ps.length === pts.length) {
        // 筆圧つき（F81）：塗りの輪郭。縁取りは、塗り＋線（外への広がりは、今と同じ max(2, 0.004W) / 2）
        const r = ps.map((p) => (width * pressureScale(p)) / 2);
        return {
          ...base,
          d: penOutline(pts, r),
          width: 0,
          fill: base.stroke,
          halo: Math.max(2, W * 0.004),
          haloFill: true,
        };
      }
      return { ...base, d: pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${num(x)} ${num(y)}`).join(' ') };
    }
    case 'arrow': {
      if (!b) return { ...base, d: '' };
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const len = Math.max(width * HEAD_LEN, W * HEAD_MIN);
      const h1: [number, number] = [b[0] - len * Math.cos(ang - HEAD_ANGLE), b[1] - len * Math.sin(ang - HEAD_ANGLE)];
      const h2: [number, number] = [b[0] - len * Math.cos(ang + HEAD_ANGLE), b[1] - len * Math.sin(ang + HEAD_ANGLE)];
      return {
        ...base,
        d: `M${num(a[0])} ${num(a[1])} L${num(b[0])} ${num(b[1])} M${num(h1[0])} ${num(h1[1])} L${num(b[0])} ${num(b[1])} L${num(h2[0])} ${num(h2[1])}`,
      };
    }
    case 'rect': {
      if (!b) return { ...base, d: '' };
      const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      return { ...base, d: `M${num(x0)} ${num(y0)} H${num(x1)} V${num(y1)} H${num(x0)} Z` };
    }
    case 'ellipse': {
      if (!b) return { ...base, d: '' };
      const cx = (a[0] + b[0]) / 2;
      const cy = (a[1] + b[1]) / 2;
      const rx = Math.abs(b[0] - a[0]) / 2;
      const ry = Math.abs(b[1] - a[1]) / 2;
      return {
        ...base,
        d: `M${num(cx - rx)} ${num(cy)} A${num(rx)} ${num(ry)} 0 1 0 ${num(cx + rx)} ${num(cy)} A${num(rx)} ${num(ry)} 0 1 0 ${num(cx - rx)} ${num(cy)} Z`,
      };
    }
    case 'pin': {
      const r = Math.max(width, W * PIN_RADIUS);
      return {
        ...base,
        fill: MARK_COLOR_VALUE[mark.color],
        d: `M${num(a[0] - r)} ${num(a[1])} A${num(r)} ${num(r)} 0 1 0 ${num(a[0] + r)} ${num(a[1])} A${num(r)} ${num(r)} 0 1 0 ${num(a[0] - r)} ${num(a[1])} Z`,
      };
    }
  }
}

/** コメント 1 件の、番号の丸を置く点（正規化の座標）：最初の印の近く。付箋ピン＝点・矢印＝始点・ほかは外接の左上。印がなければ null */
export function markAnchor(marks: readonly BoardMark[]): [number, number] | null {
  const m = marks[0];
  const first = m?.points[0];
  if (!m || !first) return null;
  if (m.kind === 'pin' || m.kind === 'arrow') return [first[0], first[1]];
  return [Math.min(...m.points.map((p) => p[0])), Math.min(...m.points.map((p) => p[1]))];
}

/** コメント 1 件の、印の外接（正規化の座標）：選んでいるコメントの破線の枠。印がなければ null */
export function marksBox(marks: readonly BoardMark[]): [number, number, number, number] | null {
  const pts = marks.flatMap((m) => m.points);
  if (pts.length === 0) return null;
  return [
    Math.min(...pts.map((p) => p[0])),
    Math.min(...pts.map((p) => p[1])),
    Math.max(...pts.map((p) => p[0])),
    Math.max(...pts.map((p) => p[1])),
  ];
}

/**
 * 画像（`picW`×`picH`）を、枠（`boxW`×`boxH`）に、全体が入るように置いた（`object-fit: contain`）ときの、画像の場所（枠に対する比率）。
 * 並べる比較で、左右の画像の大きさが違うとき、印の層を、画像に合わせる。大きさが分からない（`null`）・枠が 0 なら、枠いっぱい
 */
export function containBox(
  boxW: number,
  boxH: number,
  picW: number | null,
  picH: number | null,
): { left: number; top: number; width: number; height: number } {
  const full = { left: 0, top: 0, width: 1, height: 1 };
  if (!picW || !picH || !(boxW > 0) || !(boxH > 0)) return full;
  const s = Math.min(boxW / picW, boxH / picH);
  const width = (picW * s) / boxW;
  const height = (picH * s) / boxH;
  return { left: (1 - width) / 2, top: (1 - height) / 2, width, height };
}

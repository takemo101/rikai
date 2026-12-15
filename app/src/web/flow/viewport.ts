// フローのキャンバスの、拡大縮小・移動の計算（F77）：**純粋関数**。`focus/zoom.ts`（拡大表示と同じ計算：`Pose`・`zoomAt`・`clampPan`・`fitScale`）を、そのまま使う。
// 座標：「世界」＝配置の座標（`FlowLayout`）。`q`＝世界の点から、外接の左上を引いたもの（キャンバスの中身の、左上が原点）。`Pose` の x・y は、**外接の中心**が、窓の中心から、どれだけ離れているか（px）。
// 外接には、余白（`PAD`）を足した大きさ（`nat`）で、移動の範囲を決める。

import { clampPan, clampScale, fitPose, fitScale, type Pose } from '../focus/zoom';
import type { Size } from '../lib/geom';
import type { Rect } from './laid';

/** 全体の外に取る余白（px。世界の座標） */
export const PAD = 56;
/** カードを 1 枚、中央に寄せるとき、最低でも、この倍率まで寄せる（縮小しすぎて読めない所では、寄せる） */
export const FOCUS_MIN_SCALE = 0.75;
/** 全体表示の上限（等倍）：小さなフローを、窓いっぱいに引き伸ばさない */
export const FIT_CAP = 1;

/** 密度（LOD）：縮小が進むと、文字を出さない（200 枚でも、読めるまで寄れば、読める）。`full`＝題・あらすじ・札・`title`＝題だけ・`box`＝色の箱だけ */
export type Lod = 'full' | 'title' | 'box';
export const LOD_SUMMARY = 0.55;
export const LOD_TITLE = 0.35;
export const lodOf = (scale: number): Lod => (scale < LOD_TITLE ? 'box' : scale < LOD_SUMMARY ? 'title' : 'full');

/** 移動の範囲を決める、中身の大きさ（外接＋余白） */
export const natOf = (bounds: Rect): Size => ({ w: bounds.w + PAD * 2, h: bounds.h + PAD * 2 });

/** 全体表示の倍率（窓に収まる最大。等倍まで） */
export const fitOf = (nat: Size, view: Size): number => Math.min(fitScale(nat, view, 'svg'), FIT_CAP);

/** `q`（外接の左上が原点の、世界の点）の、窓の中での位置（窓の左上から） */
export function screenOf(pose: Pose, bounds: Rect, view: Size, q: { x: number; y: number }): { x: number; y: number } {
  return {
    x: view.w / 2 + pose.x + (q.x - bounds.w / 2) * pose.scale,
    y: view.h / 2 + pose.y + (q.y - bounds.h / 2) * pose.scale,
  };
}

/** キャンバスの中身（`.flowworld`）に付ける `transform`（`transform-origin: 0 0`） */
export function transformOf(pose: Pose, bounds: Rect, view: Size): string {
  const t = screenOf(pose, bounds, view, { x: 0, y: 0 });
  return `translate(${Math.round(t.x * 100) / 100}px, ${Math.round(t.y * 100) / 100}px) scale(${pose.scale})`;
}

/** 点 `q` が、窓の真ん中に来る姿勢（倍率は、いまのものを、`minScale` まで上げる）。移動の範囲は、守る */
export function centerOn(
  pose: Pose,
  bounds: Rect,
  view: Size,
  fit: number,
  q: { x: number; y: number },
  minScale = FOCUS_MIN_SCALE,
): Pose {
  const scale = clampScale(Math.max(pose.scale, minScale), fit);
  const next = { scale, x: -(q.x - bounds.w / 2) * scale, y: -(q.y - bounds.h / 2) * scale };
  return clampPan(next, natOf(bounds), view);
}

/** 矩形（`q` の座標）が、窓に、すっかり見えているか */
export function isShown(pose: Pose, bounds: Rect, view: Size, r: Rect): boolean {
  const a = screenOf(pose, bounds, view, { x: r.x, y: r.y });
  const b = screenOf(pose, bounds, view, { x: r.x + r.w, y: r.y + r.h });
  return a.x >= 0 && a.y >= 0 && b.x <= view.w && b.y <= view.h;
}

/**
 * 外接が動いた（版が変わって、配置の外接が変わった）とき、**世界の同じ所を、同じ画面の位置に見せる**姿勢：中心の移動（`shift`＝新しい中心 − 古い中心。世界の座標）の分を、倍率をかけて足す。
 * 全体表示のままだった（`fitted`）なら、全体表示に戻す（中身の大きさが変わるので）
 */
export function carryPose(
  pose: Pose,
  shift: { x: number; y: number },
  nat: Size,
  view: Size,
  fit: number,
  fitted: boolean,
): Pose {
  if (fitted) return fitPose(fit);
  const moved = {
    scale: clampScale(pose.scale, fit),
    x: pose.x + shift.x * pose.scale,
    y: pose.y + shift.y * pose.scale,
  };
  return clampPan(moved, nat, view);
}

/** 全体表示か（倍率が、全体表示と、ほぼ同じ） */
export const isFitted = (pose: Pose, fit: number): boolean => pose.scale <= fit + 1e-6;

// ボードの舞台（ストリップ・フォーカス・比較）の、拡大縮小・移動の計算（F78）：**純粋関数**。`lib/zoom.ts`（拡大表示・フローと同じ計算：`Pose`・`zoomAt`・`clampPan`・`fitScale`）を、そのまま使う。ホイールの式は、フローと同じもの（`flow/viewport.ts`）。
// 座標：中身（`nat`）＝画像（`asset` の大きさ。ないときは、枠の縦横比の仮の大きさ）。`Pose` の x・y は、**中身の中心**が、窓の中心から、どれだけ離れているか（px）・`scale` は、中身の大きさ（等倍 1）に対する倍率。
// 倍率の規則：下限＝**全体に合わせる**（`fitOf`：窓の 92%・90% に収まる最大。ラスタ画像は、2 倍まで）・上限＝800%（`ZOOM_MAX`）。
// ホイール：**ふつうのホイール＝移動**（拡大していなければ、**何もしない**：祖先も、スクロールしない）・**Ctrl／⌘ ＋ ホイール（つまむ動きも）＝カーソルを中心に拡大縮小**。
import type { BoardAspect, BoardFrame } from '../../shared/board';
import { isFitted, isZoomWheel, panByWheel, wheelPx, zoomWheelFactor } from '../flow/viewport';
import { ASPECT_RATIO, PLACEHOLDER_LONG_SIDE } from '../lib/boardNames';
import type { Size } from '../lib/geom';
import { clampPan, fitPose, fitScale, type Pose, RASTER_FIT_CAP, zoomAt } from '../lib/zoom';

/** 中身の大きさ：`asset` の画像の大きさ。ないとき（`new --board` で、画像がまだない）は、枠の縦横比で、長い辺が `PLACEHOLDER_LONG_SIDE` の仮の大きさ */
export function natOfFrame(frame: Pick<BoardFrame, 'asset'>, aspect: BoardAspect): Size {
  if (frame.asset) return { w: frame.asset.w, h: frame.asset.h };
  const r = ASPECT_RATIO[aspect];
  return r >= 1
    ? { w: PLACEHOLDER_LONG_SIDE, h: Math.round(PLACEHOLDER_LONG_SIDE / r) }
    : { w: Math.round(PLACEHOLDER_LONG_SIDE * r), h: PLACEHOLDER_LONG_SIDE };
}

/** 全体表示の倍率（窓に収まる最大。ラスタ画像は、2 倍まで：小さい画像を、窓いっぱいに引き伸ばさない） */
export const fitOf = (nat: Size, view: Size): number => Math.min(fitScale(nat, view), RASTER_FIT_CAP);

/** 倍率の表示（％） */
export const pctOf = (scale: number): number => Math.round(scale * 100);

/** 中身（`.bd-world`：`transform-origin: 0 0`）に付ける `transform`：中心が、窓の中心から `pose.x`・`pose.y` の位置に来る */
export function transformOf(pose: Pose, nat: Size, view: Size): string {
  const x = view.w / 2 + pose.x - (nat.w * pose.scale) / 2;
  const y = view.h / 2 + pose.y - (nat.h * pose.scale) / 2;
  return `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) scale(${pose.scale})`;
}

/**
 * 窓の大きさが変わった（`prev` → `view`）ときの姿勢：全体表示のままだった（`prev` の全体表示と同じ倍率）なら、新しい窓の全体表示に合わせ直す。そうでなければ、倍率・位置を保ち、移動の範囲に収める。
 * **0 の窓（隠れている）は、数えない**：新しい大きさが 0 なら、姿勢を動かさない。前の大きさが 0 なら、全体表示だったとは見ない（窓が一時的に 0 になって戻ったとき、動かした位置を戻さない）
 */
export function resizedPose(pose: Pose, nat: Size, prev: Size, view: Size): Pose {
  if (view.w <= 0 || view.h <= 0) return pose;
  const fit = fitOf(nat, view);
  const known = prev.w > 0 && prev.h > 0;
  if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
  return clampPan({ ...pose, scale: Math.max(pose.scale, fit) }, nat, view);
}

/** 中身の大きさが変わった（画像の版を替えた・比べ方を替えた）ときの姿勢：全体表示に戻す */
export const refitted = (nat: Size, view: Size): Pose => fitPose(fitOf(nat, view));

/** ホイールのイベントの、使う項目 */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  clientX: number;
  clientY: number;
}

/**
 * ホイールで動かした姿勢。Ctrl／⌘ つき（つまむ動きを含む）＝カーソルを中心に拡大縮小（上限・下限に着いても、ブラウザのページ拡大にはしない：姿勢は返す）。
 * ふつうのホイール＝移動。**拡大していない（全体表示）ときは null**（何もしない：呼ぶ側は `preventDefault` しない）
 */
export function wheelPose(
  pose: Pose,
  e: WheelLike,
  rect: { left: number; top: number; width: number; height: number },
  nat: Size,
  view: Size,
  fit: number,
): Pose | null {
  if (isZoomWheel(e)) {
    const cursor = { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
    return zoomAt(pose, nat, view, fit, pose.scale * zoomWheelFactor(e.deltaY, e.deltaMode), cursor);
  }
  if (isFitted(pose, fit)) return null;
  return panByWheel(pose, wheelPx(e.deltaX, e.deltaMode, view.w), wheelPx(e.deltaY, e.deltaMode, view.h), nat, view);
}

// ボードの舞台（ストリップ・フォーカス・比較）の、拡大縮小・移動の計算（F78）：**純粋関数**。`lib/zoom.ts`（拡大表示・フローと同じ計算：`Pose`・`zoomAt`・`clampPan`・`fitScale`）を、そのまま使う。ホイール・窓の大きさの変化の式は、フローと同じもの（`lib/zoom.ts`）。
// 座標：中身（`nat`）＝画像（`asset` の大きさ。ないときは、枠の縦横比の仮の大きさ）。`Pose` の x・y は、**中身の中心**が、窓の中心から、どれだけ離れているか（px）・`scale` は、中身の大きさ（等倍 1）に対する倍率。
// 倍率の規則：下限＝**全体に合わせる**（`fitOf`：窓の 92%・90% に収まる最大。ラスタ画像は、2 倍まで）・上限＝800%（`ZOOM_MAX`）。
// ホイール：**ふつうのホイール＝移動**（拡大していなければ、**何もしない**：祖先も、スクロールしない）・**Ctrl／⌘ ＋ ホイール（つまむ動きも）＝カーソルを中心に拡大縮小**。
import type { BoardAspect, BoardFrame } from '../../shared/board';
import { ASPECT_RATIO, PLACEHOLDER_LONG_SIDE } from '../lib/boardNames';
import type { Size } from '../lib/geom';
import {
  fitPose,
  fitScale,
  type Pose,
  RASTER_FIT_CAP,
  resizedPose as resizedPoseWith,
  type WheelLike,
  wheelPose as wheelPoseWith,
} from '../lib/zoom';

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

/** 窓の大きさが変わった（`prev` → `view`）ときの姿勢（`lib/zoom.ts` の `resizedPose`：全体表示の倍率は、このボードの `fitOf`） */
export const resizedPose = (pose: Pose, nat: Size, prev: Size, view: Size): Pose =>
  resizedPoseWith(pose, nat, prev, view, fitOf);

/** 中身の大きさが変わった（画像の版を替えた・比べ方を替えた）ときの姿勢：全体表示に戻す */
export const refitted = (nat: Size, view: Size): Pose => fitPose(fitOf(nat, view));

/** ホイールで動かした姿勢（`lib/zoom.ts` の `wheelPose`）。**拡大していない（全体表示）ときは null**（何もしない：呼ぶ側は `preventDefault` しない） */
export const wheelPose = (
  pose: Pose,
  e: WheelLike,
  rect: { left: number; top: number; width: number; height: number },
  nat: Size,
  view: Size,
  fit: number,
): Pose | null => wheelPoseWith(pose, e, rect, nat, view, fit, false);

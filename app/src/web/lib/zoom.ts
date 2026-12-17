// 拡大表示（ライトボックス）の計算：全体表示の大きさ・ズームの範囲・カーソルを中心にしたズーム・移動の範囲・ドラッグと押すの区別。DOM に触れない（純粋関数）。
// 座標：`Pose` の x・y は、中身の中心が、窓の中心から、どれだけ離れているか（px）。scale は、中身の大きさ（自然な大きさ＝等倍 1）に対する倍率。
import { clamp, type Size } from './geom';

export interface Pose {
  scale: number;
  x: number;
  y: number;
}

/** 全体表示で、窓に残す余白：窓の 92%・90% に収める */
export const FIT_W = 0.92;
export const FIT_H = 0.9;
/** ラスタ画像を、全体表示で、拡大してよい上限（小さい画像でも、2 倍まで）。SVG は、窓いっぱいまで */
export const RASTER_FIT_CAP = 2;
/** ズームの上限（等倍に対する倍率：800%）。全体表示が、これより大きいときは、全体表示が上限 */
export const ZOOM_MAX = 8;
/** ＋／−・キーの、1 回の倍率 */
export const ZOOM_STEP = 1.25;
/** 押す・ドラッグの境（px）：押した位置と離した位置の差が、これ以下なら「押す」 */
export const CLICK_SLOP = 4;

/** 全体表示の倍率：窓（view）に収まる最大（窓いっぱいまで）。ラスタ画像は、呼び手が `RASTER_FIT_CAP` で抑える */
export function fitScale(nat: Size, view: Size): number {
  if (nat.w <= 0 || nat.h <= 0 || view.w <= 0 || view.h <= 0) return 1;
  return Math.min((view.w * FIT_W) / nat.w, (view.h * FIT_H) / nat.h);
}

/** ズームの範囲：全体表示（fit）〜 800%（fit が、それより大きければ fit） */
export function clampScale(scale: number, fit: number): number {
  return clamp(scale, fit, Math.max(ZOOM_MAX, fit));
}

/** 移動の範囲：中身が窓より大きい方向だけ動かせて、縁が窓の縁を越えない。窓に収まる方向は、中央 */
export function clampPan(pose: Pose, nat: Size, view: Size): Pose {
  const lim = (content: number, port: number): number => Math.max(0, (content * pose.scale - port) / 2);
  const mx = lim(nat.w, view.w);
  const my = lim(nat.h, view.h);
  return { scale: pose.scale, x: clamp(pose.x, -mx, mx) + 0, y: clamp(pose.y, -my, my) + 0 }; // + 0 は、-0 を 0 にする
}

/** 全体表示の姿勢（中央・fit） */
export const fitPose = (fit: number): Pose => ({ scale: fit, x: 0, y: 0 });

/** カーソル（窓の中心からの位置）の下の点が動かないように、倍率を変える。範囲を超えない */
export function zoomAt(
  pose: Pose,
  nat: Size,
  view: Size,
  fit: number,
  next: number,
  cursor: { x: number; y: number },
): Pose {
  const scale = clampScale(next, fit);
  const k = scale / pose.scale;
  // 中身の中心 t は、カーソルの下の点 c = (p − t) / s が、動かないように：t' = p − (p − t) × (s' / s)
  const moved = { scale, x: cursor.x - (cursor.x - pose.x) * k, y: cursor.y - (cursor.y - pose.y) * k };
  return scale <= fit ? fitPose(fit) : clampPan(moved, nat, view);
}

/** ダブルクリック：全体表示 ↔ 等倍。全体表示が等倍以上（小さい図を、窓いっぱいに出している）なら、2 倍の拡大 ↔ 全体表示 */
export function toggleScale(current: number, fit: number): number {
  const atFit = Math.abs(current - fit) < 1e-6;
  if (!atFit) return fit;
  return fit < 1 ? 1 : fit * 2;
}

/** ホイールの 1 回分の倍率（上へ回すと拡大）。deltaMode：0 = px・1 = 行・2 = ページ */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-Math.max(-300, Math.min(300, px)) * 0.0015);
}

/** 押した位置（down）と離した位置（up）の差が小さいとき、「押す」（ドラッグ・文字を選ぶ動きは、含めない）。down が分からなければ、押すとみなす */
export function isClickGesture(
  down: { x: number; y: number } | null,
  up: { x: number; y: number },
  slop = CLICK_SLOP,
): boolean {
  if (!down) return true;
  return Math.hypot(up.x - down.x, up.y - down.y) <= slop;
}

/** ホイールの 1 回分の移動量（px）。`mode`：0 = px・1 = 行・2 = ページ（窓の大きさ `page`） */
export const wheelPx = (delta: number, mode: number, page: number): number =>
  mode === 1 ? delta * 16 : mode === 2 ? delta * page : delta;

/** 拡大縮小のホイールか（Ctrl・⌘ つき：つまむ動きは、ブラウザが Ctrl つきのホイールとして渡す） */
export const isZoomWheel = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => e.ctrlKey || e.metaKey;

/**
 * 拡大縮小の 1 回分の倍率：つまむ動きは、1 回の `deltaY` が小さい（数 px）ので、強めにかける。マウスのホイール（20px 以上・行・ページ）は、拡大表示と同じ（`wheelFactor`）
 */
export function zoomWheelFactor(deltaY: number, mode: number): number {
  return mode === 0 && Math.abs(deltaY) < 20
    ? Math.exp(-Math.max(-20, Math.min(20, deltaY)) * 0.008)
    : wheelFactor(deltaY, mode);
}

/** 全体表示か（倍率が、全体表示と、ほぼ同じ） */
export const isFitted = (pose: Pose, fit: number): boolean => pose.scale <= fit + 1e-6;

/** 移動：`dx`・`dy`（ホイールの向きのまま：下へ回すと、図は上へ動く）。移動の範囲を守る */
export function panByWheel(pose: Pose, dx: number, dy: number, nat: Size, view: Size): Pose {
  return clampPan({ ...pose, x: pose.x - dx, y: pose.y - dy }, nat, view);
}

/**
 * 窓の大きさが変わった（`prev` → `view`）ときの姿勢：全体表示のままだった（`prev` の全体表示と同じ倍率）なら、新しい窓の全体表示に合わせ直す。そうでなければ、倍率・位置を保ち、移動の範囲に収める。
 * `fitOf`：全体表示の倍率（フロー＝等倍まで・ボード＝ラスタ画像は 2 倍まで：呼び手の規則）。
 * **0 の窓（隠れている）は、数えない**：新しい大きさが 0 なら、姿勢を動かさない。前の大きさが 0 なら、全体表示だったとは見ない。窓が一時的に 0 になって戻ったとき、開いた倍率・動かした位置を、全体表示・等倍に戻さない（`fitOf` は、0 の窓に 1 を返すので、見分けないと、全体表示と取り違える）
 */
export function resizedPose(
  pose: Pose,
  nat: Size,
  prev: Size,
  view: Size,
  fitOf: (nat: Size, view: Size) => number,
): Pose {
  if (view.w <= 0 || view.h <= 0) return pose; // 隠れている間（0 の窓）は、動かさない
  const fit = fitOf(nat, view);
  const known = prev.w > 0 && prev.h > 0;
  if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
  return clampPan({ ...pose, scale: Math.max(pose.scale, fit) }, nat, view);
}

/** 番号の丸の大きさの係数（`--fz`）：画面の上で一定に見えるよう、倍率の逆数（0.4〜4）。画面（`FlowCanvas`・`useStageViewport`）と、書き出しのスクリプト（`ZOOM_SOURCE`）が、同じ式を使う */
export const fzOf = (scale: number): number => Math.min(4, Math.max(0.4, 1 / scale));
/** 選びの枠・光の太さの係数（`--fr`）：縮小しても、画面の上で 3px 前後（縮小が深いほど、太く：0.6〜10） */
export const frOf = (scale: number): number => Math.min(10, Math.max(0.6, 1 / scale));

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
 * ふつうのホイール＝移動。**全体表示のとき**は、`panWhenFitted` が真なら移動（範囲に収まるので、動かない姿勢を返す）・偽なら null（何もしない：呼ぶ側は `preventDefault` しない）
 */
export function wheelPose(
  pose: Pose,
  e: WheelLike,
  rect: { left: number; top: number; width: number; height: number },
  nat: Size,
  view: Size,
  fit: number,
  panWhenFitted: true,
): Pose;
export function wheelPose(
  pose: Pose,
  e: WheelLike,
  rect: { left: number; top: number; width: number; height: number },
  nat: Size,
  view: Size,
  fit: number,
  panWhenFitted: boolean,
): Pose | null;
export function wheelPose(
  pose: Pose,
  e: WheelLike,
  rect: { left: number; top: number; width: number; height: number },
  nat: Size,
  view: Size,
  fit: number,
  panWhenFitted: boolean,
): Pose | null {
  if (isZoomWheel(e)) {
    const cursor = { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
    return zoomAt(pose, nat, view, fit, pose.scale * zoomWheelFactor(e.deltaY, e.deltaMode), cursor);
  }
  if (!panWhenFitted && isFitted(pose, fit)) return null;
  return panByWheel(pose, wheelPx(e.deltaX, e.deltaMode, view.w), wheelPx(e.deltaY, e.deltaMode, view.h), nat, view);
}

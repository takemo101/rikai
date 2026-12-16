// フローのキャンバスの、拡大縮小・移動の計算（F77）：**純粋関数**。`focus/zoom.ts`（拡大表示と同じ計算：`Pose`・`zoomAt`・`clampPan`・`fitScale`）を、そのまま使う。
// 座標：「世界」＝配置の座標（`FlowLayout`）。`q`＝世界の点から、外接の左上を引いたもの（キャンバスの中身の、左上が原点）。`Pose` の x・y は、**外接の中心**が、窓の中心から、どれだけ離れているか（px）。
// 外接には、余白（`PAD`）を足した大きさ（`nat`）で、移動の範囲を決める。

import type { FlowDirection } from '../../shared/flow';
import { clampPan, clampScale, fitPose, fitScale, type Pose, wheelFactor } from '../focus/zoom';
import type { Size } from '../lib/geom';
import type { Rect } from './laid';

/** 全体の外に取る余白（px。世界の座標） */
export const PAD = 56;
/** 全体表示の上限（等倍）：小さなフローを、窓いっぱいに引き伸ばさない */
export const FIT_CAP = 1;

// 倍率の規則（1 か所）：
//   下限（縮小の限界）＝**全体に合わせる**（`fitOf`。`focus/zoom.ts` の `clampScale`）。上限＝800%（`ZOOM_MAX`）。「全体に合わせる」ボタンは、いつも、この純粋な全体。
//   **読める倍率**（`readableScale`）：全体が収まる倍率（`fit`）が `OPEN_FIT_MIN`（0.75）以上なら、全体のまま（読める）。未満なら `READ_SCALE`（0.9）。
//     ・フローを開いたとき（`openPose`）・一覧／コメント／変更の項目から、カードを中央へ寄せるとき（`centerOn`）は、この倍率を下限にする（それ以上に寄せていれば、倍率は変えない）。
//     ・図の上のクリックでは、寄せない（`flowSel` の `reveal` を出さない）：ダブルクリックが、動かない図の上で、続けて同じカードに当たる。
/** 全体が収まる倍率が、これ以上なら、開いたとき・寄せるとき、全体のまま（読める）。未満なら、`READ_SCALE` を下限にする */
export const OPEN_FIT_MIN = 0.75;
/** 読める倍率：カードの字（題 15px・あらすじ 12.5px：`flow.css`）が、画面の上で、題 13px 以上・あらすじ 11px 以上になる倍率。題・あらすじ・札まで出る（密度 `LOD_SUMMARY` 以上） */
export const READ_SCALE = 0.9;

/** 密度（LOD）：縮小が進むと、文字を出さない（200 枚でも、読めるまで寄れば、読める）。`full`＝題・あらすじ・札・`title`＝題だけ・`box`＝色の箱だけ */
export type Lod = 'full' | 'title' | 'box';
export const LOD_SUMMARY = 0.65;
export const LOD_TITLE = 0.4;
export const lodOf = (scale: number): Lod => (scale < LOD_TITLE ? 'box' : scale < LOD_SUMMARY ? 'title' : 'full');

/** 開く・寄せるときの下限の倍率：全体が読める（`OPEN_FIT_MIN` 以上）なら全体（`fit`）・読めないなら `READ_SCALE` */
export const readableScale = (fit: number): number => (fit >= OPEN_FIT_MIN ? fit : READ_SCALE);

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

/** 点 `q` が、窓の真ん中に来る姿勢（倍率は、いまのものを、読める倍率〔`readableScale`〕まで上げる。それ以上なら、変えない）。移動の範囲は、守る */
export function centerOn(pose: Pose, bounds: Rect, view: Size, fit: number, q: { x: number; y: number }): Pose {
  const scale = clampScale(Math.max(pose.scale, readableScale(fit)), fit);
  const next = { scale, x: -(q.x - bounds.w / 2) * scale, y: -(q.y - bounds.h / 2) * scale };
  return clampPan(next, natOf(bounds), view);
}

/** 開始カード：最初の `start`（なければ、1 番目のカード）。`skip` が真のもの（版の差で、前の版にだけあるカード）は、数えない。カードがなければ null */
export function startCard<T extends { card: { id: string; kind: string } }>(
  cards: readonly T[],
  skip?: (id: string) => boolean,
): T | null {
  const live = skip ? cards.filter((c) => !skip(c.card.id)) : cards;
  return live.find((c) => c.card.kind === 'start') ?? live[0] ?? null;
}

/**
 * フローを開いたときの姿勢：全体が収まる倍率が `OPEN_FIT_MIN` 以上なら全体に合わせる。未満なら `READ_SCALE` で、**開始カード**を、LR なら左寄り（外接の余白の分）・中央の高さ、
 * TB なら上寄り・中央の横位置に見せる（横長・縦長のフローが、色の塊の全体表示で開かない）。移動の範囲は、守る。開始カードがなければ（空のフロー）、全体表示
 */
export function openPose(bounds: Rect, view: Size, direction: FlowDirection, start: Rect | null): Pose {
  const nat = natOf(bounds);
  const fit = fitOf(nat, view);
  const scale = readableScale(fit);
  if (!start || scale <= fit + 1e-6) return fitPose(fit);
  const qx = start.x - bounds.x;
  const qy = start.y - bounds.y;
  const edge = PAD * scale; // 外接の余白の分だけ、窓の縁から離す
  // 窓の中の位置（screenOf）の式を、姿勢 x・y について解く
  const pose =
    direction === 'TB'
      ? { scale, x: -(qx + start.w / 2 - bounds.w / 2) * scale, y: edge - view.h / 2 - (qy - bounds.h / 2) * scale }
      : { scale, x: edge - view.w / 2 - (qx - bounds.w / 2) * scale, y: -(qy + start.h / 2 - bounds.h / 2) * scale };
  return clampPan(pose, nat, view);
}

/** 番号の丸の大きさの係数（`--fz`）：画面の上で一定に見えるよう、倍率の逆数（0.4〜4）。画面（`FlowCanvas`）と、書き出しのスクリプト（`FLOW_MATH_SOURCE`）が、同じ式を使う */
export const fzOf = (scale: number): number => Math.min(4, Math.max(0.4, 1 / scale));
/** 選びの枠・光の太さの係数（`--fr`）：縮小しても、画面の上で 3px 前後（縮小が深いほど、太く：0.6〜10） */
export const frOf = (scale: number): number => Math.min(10, Math.max(0.6, 1 / scale));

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

/**
 * 窓の大きさが変わった（`prev` → `view`）ときの姿勢：全体表示のままだった（`prev` の全体表示と同じ倍率）なら、新しい窓の全体表示に合わせ直す。そうでなければ、倍率・位置を保ち、移動の範囲に収める。
 * **0 の窓（隠れている）は、数えない**：新しい大きさが 0 なら、姿勢を動かさない。前の大きさが 0 なら、全体表示だったとは見ない。窓が一時的に 0 になって戻ったとき、開いた倍率・動かした位置を、全体表示・等倍に戻さない（`fitOf` は、0 の窓に 1 を返すので、見分けないと、全体表示と取り違える）
 */
export function resizedPose(pose: Pose, nat: Size, prev: Size, view: Size): Pose {
  if (view.w <= 0 || view.h <= 0) return pose; // 隠れている間（0 の窓）は、動かさない
  const fit = fitOf(nat, view);
  const known = prev.w > 0 && prev.h > 0;
  if (known && isFitted(pose, fitOf(nat, prev))) return fitPose(fit);
  return clampPan({ ...pose, scale: Math.max(pose.scale, fit) }, nat, view);
}

/** 全体表示か（倍率が、全体表示と、ほぼ同じ） */
export const isFitted = (pose: Pose, fit: number): boolean => pose.scale <= fit + 1e-6;

// ホイール：**ふつうのホイール・2 本指のスクロール＝移動**（縦に長いフローを、下へ読み進められる）・**Ctrl／⌘ ＋ ホイール（トラックパッドのつまむ動きも、この形で届く）＝拡大縮小**。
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

/** 移動：`dx`・`dy`（ホイールの向きのまま：下へ回すと、図は上へ動く）。移動の範囲を守る */
export function panByWheel(pose: Pose, dx: number, dy: number, nat: Size, view: Size): Pose {
  return clampPan({ ...pose, x: pose.x - dx, y: pose.y - dy }, nat, view);
}

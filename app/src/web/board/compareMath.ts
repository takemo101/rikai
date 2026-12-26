// 比較の計算（F78）：**純粋関数**。画像の版（`Pic`）の一覧・左右の選び・仕切りの位置（0〜1）・並べるときの全体の大きさ。
// 画像の版は、`asset.hist`（前の画像：新しい順・最大 8）と、いまの画像から導く（ページの前の版は、取らない）。

import type { BoardFrame } from '../../shared/board';
import { refMedia, shownSlot } from '../../shared/boardMedia';
import type { FrameState } from '../../shared/types';
import { revText } from '../lib/boardText';
import type { Size } from '../lib/geom';
import { clamp } from '../lib/geom';

/** 画像の 1 つの版：`rev`・`w`・`h` は、`asset` がない（画像がまだない）ときは null。`current`＝いまの画像 */
export interface Pic {
  image: string;
  rev: number | null;
  w: number | null;
  h: number | null;
  current: boolean;
  /** 動画の版だけ（`image` は、動画の名前）。`asset` がなければ、値がない */
  video?: { fps?: number; frames?: number };
}

/**
 * そのフレームの、素材の版（新しい順：いま見せている素材〔テイク・採用は `state`〕→ `hist`）。比べられるのは、2 つ以上あるとき。
 * `hist` には、種類の違う版（静止画 ↔ 動画の差し替え）も混ざる：動画の版は `video` を持つ
 */
export function picsOf(frame: BoardFrame, state?: FrameState): Pic[] {
  const slot = shownSlot(frame, state);
  const a = slot.asset;
  const now: Pic = {
    image: slot.name,
    rev: a?.rev ?? null,
    w: a?.w ?? null,
    h: a?.h ?? null,
    current: true,
    ...(slot.kind === 'video' ? { video: { fps: a?.fps, frames: a?.frames } } : {}),
  };
  const hist: Pic[] = (a?.hist ?? []).map((h) => ({
    image: refMedia(h),
    rev: h.rev,
    w: h.w,
    h: h.h,
    current: false,
    ...(h.video !== undefined ? { video: { fps: h.fps, frames: h.frames } } : {}),
  }));
  return [now, ...hist];
}

/** 画像の版の表示（`v2`）。`rev` がなければ（`asset` がない）、`v1` */
export const picRevText = (p: Pic): string => revText(p.rev ?? 1);

/** 進み具合の線の位置（0〜1）が指すフレームの添字（`n` 枚：端は丸める） */
export const jumpIndex = (frac: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(frac * n)));

/** `rev` の版。なければ（null・消えた版）いまの画像 */
export function picOf(pics: readonly Pic[], rev: number | null | undefined): Pic {
  const now = pics[0] as Pic; // `picsOf` は、いつも、いまの画像を含む
  return rev == null ? now : (pics.find((p) => p.rev === rev) ?? now);
}

/** 比べる 2 つの選び（`rev`。なければ既定） */
export interface PairSel {
  left?: number | null;
  right?: number | null;
}

/**
 * 比べる 2 つ：既定は、左＝1 つ前・右＝いまの画像。選びがあれば、それ（消えた版は既定へ）。画像の版が 1 つしかなければ null（比べられない）
 */
export function pairOf(pics: readonly Pic[], sel: PairSel = {}): { left: Pic; right: Pic } | null {
  if (pics.length < 2) return null;
  const now = pics[0] as Pic;
  const prev = pics[1] as Pic;
  const right = sel.right == null ? now : picOf(pics, sel.right);
  const wantedLeft = sel.left == null ? prev : picOf(pics, sel.left);
  // 左右が同じ版になったら、左は、右の 1 つ前（なければ、いまの画像）：同じ画像を、2 回見比べない
  if (wantedLeft.image !== right.image) return { left: wantedLeft, right };
  const others = pics.filter((p) => p.image !== right.image);
  const older = others.find((p) => pics.indexOf(p) > pics.indexOf(right));
  return { left: older ?? others[0] ?? wantedLeft, right };
}

/** 仕切りの位置の既定（中央） */
export const DIVIDER_DEFAULT = 0.5;

/** 仕切りの位置（0〜1）：画面の x から、画像の箱（`rect`）の中での位置。箱の幅が 0 なら、既定 */
export function dividerAt(clientX: number, rect: { left: number; width: number }): number {
  if (!(rect.width > 0) || !Number.isFinite(clientX)) return DIVIDER_DEFAULT;
  return clamp(Math.round(((clientX - rect.left) / rect.width) * 1000) / 1000, 0, 1);
}

/** 左の版（上の層）を、仕切りまで見せる `clip-path`（右側を切る） */
export const clipOf = (pos: number): string => `inset(0 ${Math.round((1 - clamp(pos, 0, 1)) * 10000) / 100}% 0 0)`;

/** 並べるときの、2 枚の間（世界の px：拡大縮小と一緒に動く） */
export const SIDE_GAP = 40;

/** 比較の舞台の、全体の大きさ：重ねる＝1 枚ぶん・並べる＝2 枚（広い窓は左右・狭い窓〔`stacked`〕は上下） */
export function compareNat(one: Size, mode: 'slider' | 'side', stacked: boolean): Size {
  if (mode === 'slider') return one;
  return stacked ? { w: one.w, h: one.h * 2 + SIDE_GAP } : { w: one.w * 2 + SIDE_GAP, h: one.h };
}

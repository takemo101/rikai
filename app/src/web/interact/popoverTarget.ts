// 最大表示（F74）の浮かぶカード（入力欄・スレッド）を置く、**対象の箱**（画面の座標）。DOM を読むだけ（書き換えない）。置き方そのものの計算は `geometry.ts` の `popoverPosition`（純粋）。
// 入力欄の対象：フローのカード・線＝その要素の箱・範囲（比率）＝基準の箱 × 比率・文／ブロック＝入力中の強調の行（Markdown の本文は、要素そのもの。枠の中は、枠が測った矩形を、画面の座標へ直したもの）。
// スレッドの対象：位置の見える矩形（`overlay/locs.ts`）・範囲は基準の箱 × 比率。見つからなければ null（呼ぶ側が、窓の中央の上寄りに置く）。
import type { Rect } from '../../shared/types';
import { marksBox } from '../board/markGeom';
import { type Box, bottom, right } from '../lib/geom';
import { frameRegionGeom, locBoxes, locRegion, type RegionGeom, regionGeom } from '../overlay/locs';
import type { DocModel, ThreadLoc } from '../store/doc';
import type { ComposerState } from '../store/ui';

/** 対象の箱（辺で持つ） */
export interface Spot {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 行ごとの箱の外接：左端は最初の行・上端は最初の行・下端は最後の行（文の始まりにそろえ、文の下に置く）。見える箱がなければ null */
function hull(boxes: readonly Box[]): Spot | null {
  const bs = boxes.filter((b) => b.width > 0 || b.height > 0);
  const first = bs[0];
  const last = bs[bs.length - 1];
  if (!first || !last) return null;
  return { left: first.left, top: first.top, right: Math.max(...bs.map(right)), bottom: bottom(last) };
}

/** 範囲（比率）の、画面の箱：基準の箱 × 比率。基準が見えなければ null */
function regionSpot(g: RegionGeom | null): Spot | null {
  const base = g?.base;
  if (!g || !base) return null;
  const left = base.left + g.rect.x * base.width;
  const top = base.top + g.rect.y * base.height;
  return { left, top, right: left + g.rect.w * base.width, bottom: top + g.rect.h * base.height };
}

/** 入力中の対象（`composer.anchor`）の箱。まだ測れていない（枠の中の矩形が届く前）・見えない所は null */
export function composerSpot(model: DocModel | null, composer: ComposerState): Spot | null {
  if (!model) return null;
  const ratio: Rect | undefined = composer.anchor.rect;
  const { pending, pendingFrame, pendingFlow, pendingBoard } = model;
  // フローのカード・線：キャンバスの上の、その要素の箱（同じ文書なので、そのまま測る：`overlay/locs.ts` の `locBoxes` と同じ）
  if (composer.anchor.flow) return pendingFlow?.isConnected ? hull([pendingFlow.getBoundingClientRect()]) : null;
  // ボードのフレーム：そのフレームの、いまの view での要素（グリッド＝カード・ストリップ／フォーカス＝大きな 1 枚）の箱。見えていなければ null（窓の中央に出る）。
  // 印のあるコメント（書き込み）：印の外接を、画像の箱に掛けた、画面の箱（画像が拡大縮小・移動で動いても、印の近く）
  if (composer.anchor.board) {
    if (!pendingBoard?.isConnected) return null;
    const r = pendingBoard.getBoundingClientRect();
    const bb = marksBox(composer.anchor.board.marks ?? []);
    if (!bb) return hull([r]);
    // 動画：印の下にはタイムライン・操作帯がある。下端を舞台の下端まで伸ばして、カードを帯に重ねない
    const screen = pendingBoard.closest('.vd-screen')?.getBoundingClientRect();
    return {
      left: r.left + bb[0] * r.width,
      top: r.top + bb[1] * r.height,
      right: r.left + bb[2] * r.width,
      bottom: screen?.bottom ?? r.top + bb[3] * r.height,
    };
  }
  if (ratio) {
    // 範囲：Markdown の本文は基準の要素・枠の中は基準のブロックの箱（`place.ts` が、範囲の枠を置くのと同じ値）
    if (pending) return regionSpot(regionGeom(pending, ratio));
    if (pendingFrame) return regionSpot(frameRegionGeom(pendingFrame, ratio));
    return null;
  }
  if (pending) return pending.isConnected ? hull([...pending.getClientRects()]) : null;
  if (pendingFrame) return hull(pendingFrame.rects.map((r) => pendingFrame.frame.toScreen(r)));
  return null;
}

/** スレッドの位置の箱（印を押した場所）。位置なし・見えない所は null */
export function threadSpot(loc: ThreadLoc | undefined): Spot | null {
  const boxes = locBoxes(loc);
  return boxes.length ? hull(boxes) : regionSpot(locRegion(loc));
}

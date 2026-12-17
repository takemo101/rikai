// 位置（`ThreadLoc`）を読む窓口（その 2：測る・スクロールする）。種類・要素・順は `store/doc.ts`。
// 番号の丸（`place.ts`）・範囲の枠・関連の線（`Connectors.tsx`）・密度ストリップ（`DensityStrip.tsx`）・カードの選択のスクロール（`chooseThread.ts`・`panel/ThreadsPanel.tsx`）は、本文の位置を、ここを通してだけ読む（`locs` の中身を、直接読まない）。
// 測る値は、画面（ビューポート）の座標。DOM を書き換えない（読みだけ）。
// 新しい種類（枠の中の位置など）は、`ThreadLoc` に足し、ここの `switch` に `case` を足す（`default` を置かない：足し忘れは、型の誤りになる）。枠の位置は、枠の座標で持ち、ここで画面の座標へ直す。
import type { Rect } from '../../shared/types';
import { frameOf } from '../doc/render/blocks';
import { type Box, clamp, type Pt } from '../lib/geom';
import { useBoardSel } from '../store/boardSel';
import { type BlockEl, locEl, locRatio, type ThreadLoc } from '../store/doc';
import { useFlowSel } from '../store/flowSel';
import { clampRegionRect } from './layout';
import { visible } from './linkFrame';

const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** ブロックの要素そのものの箱。本文から外れた要素（描き直しの前の、古いもの）・大きさのない要素（閉じた `<details>` の中など）は null */
function blockBox(el: BlockEl): DOMRect | null {
  if (!el.isConnected) return null;
  const r = el.getBoundingClientRect();
  return !r.width && !r.height ? null : r;
}

/** 文の、最初の強調の、最初の行の上端。見えない所は null */
function firstLineTop(marks: readonly HTMLElement[]): number | null {
  const first = marks[0];
  return first?.isConnected ? (first.getClientRects()[0]?.top ?? null) : null;
}

/**
 * `el` の祖先（`stop` の手前まで）のうち、中身がはみ出して、隠れているもの（`overflow` が `visible` でない）の外に、点があるか。
 * `pre`・表・形式の枠の、横スクロールの外にある強調には、線を引かない（点が、そこにないものを指さない）
 */
function hiddenByScroll(el: Element, p: Pt, stop: Element): boolean {
  for (let a = el.parentElement; a && a !== stop; a = a.parentElement) {
    if (a.scrollWidth <= a.clientWidth && a.scrollHeight <= a.clientHeight) continue; // はみ出していない（ふつうの箱は、ここで抜ける）
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const r = a.getBoundingClientRect();
    if (p.x < r.left - 1 || p.x > r.right + 1 || p.y < r.top - 1 || p.y > r.bottom + 1) return true;
  }
  return false;
}

/** 文の、行ごとの矩形と、線の端点を決めるための補助（行の高さ・隠れの判定） */
export interface TextLines {
  /** 見える行の矩形（本文の順） */
  rects: Box[];
  /** 最後の行の、行の高さ（`line-height`。`normal` など、数でないときは NaN） */
  lineHeight: () => number;
  /** 点 `p` が、横にスクロールする箱（`stop`：本文の容器の手前まで）の外へ、隠れているか */
  hidden: (p: Pt, stop: Element) => boolean;
}

/** 強調（`mark`）の、見える行。見える行がなければ（閉じた `<details>`・描き直しの前の古い要素）null。入力中の強調（位置ではない）にも使う */
export function markLines(marks: readonly HTMLElement[]): TextLines | null {
  const rects: Box[] = [];
  let last: HTMLElement | null = null;
  for (const m of marks) {
    if (!m.isConnected) continue;
    for (const r of m.getClientRects())
      if (visible(r)) {
        rects.push(r);
        last = m;
      }
  }
  const lastMark = last;
  if (!lastMark) return null;
  return {
    rects,
    lineHeight: () => Number.parseFloat(getComputedStyle(lastMark).lineHeight),
    hidden: (p, stop) => hiddenByScroll(lastMark, p, stop),
  };
}

type FrameLoc = Extract<ThreadLoc, { kind: 'frame' }>;

/**
 * 枠の中の位置の、見える矩形（画面の座標・本文の順）。枠が本文から外れた・大きさのないもの、枠の箱の外へ出た矩形（枠の中でスクロールして隠れた文字）は除く。
 * 枠の座標 → 画面の座標は、ここで（`PageFrameRef.toScreen`）：本文のスクロールでは、測り直さない
 */
function frameRects(loc: Pick<FrameLoc, 'frame' | 'rects'>): DOMRect[] {
  const { iframe } = loc.frame;
  if (!iframe.isConnected) return [];
  const ib = iframe.getBoundingClientRect();
  if (!visible(ib)) return [];
  const out: DOMRect[] = [];
  for (const r of loc.rects) {
    const b = loc.frame.toScreen(r);
    if (visible(b) && b.right > ib.left && b.left < ib.right && b.bottom > ib.top && b.top < ib.bottom) out.push(b);
  }
  return out;
}

/** 文の位置の、見える行（文でなければ null） */
export function locLines(loc: ThreadLoc | undefined): TextLines | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'text':
      return markLines(loc.marks);
    case 'frame':
      return loc.shape === 'text'
        ? { rects: frameRects(loc), lineHeight: () => Number.NaN, hidden: () => false }
        : null;
    case 'block':
    case 'region':
    case 'flow':
    case 'board':
    case 'none':
      return null;
  }
}

/**
 * 位置の、見える矩形（画面の座標）。文：行ごと・ブロック：対象の要素（画像・図は、その要素：`frameOf`）。見えない所（本文から外れた・大きさがない）は空。
 * 範囲：空（範囲の枠は、基準と比率で決まる：`locRegion`）・位置なし：空
 */
export function locBoxes(loc: ThreadLoc | undefined): Box[] {
  if (!loc) return [];
  switch (loc.kind) {
    case 'text':
      return markLines(loc.marks)?.rects ?? [];
    case 'block': {
      if (!loc.el.isConnected) return [];
      const r = frameOf(loc.el).getBoundingClientRect();
      return visible(r) ? [r] : [];
    }
    case 'frame':
      return loc.shape === 'region' ? [] : frameRects(loc); // 範囲の枠は、基準の箱と比率で決まる（`locRegion`）
    case 'flow': {
      // フローのカード・線：キャンバスの上の要素の箱（同じ文書なので、そのまま測る）。窓の外へ動かした・隠れた・大きさのないものは、空
      if (!loc.el.isConnected) return [];
      const r = loc.el.getBoundingClientRect();
      return visible(r) ? [r] : [];
    }
    case 'board': {
      // ボードのフレーム：そのフレームの、いまの view での要素の箱（見えない・大きさのないもの、要素のない〔`placed` が偽〕ものは、空：最大表示の浮かぶカードは、窓の中央に出る）
      if (!loc.placed || !loc.el.isConnected) return [];
      const r = loc.el.getBoundingClientRect();
      return visible(r) ? [r] : [];
    }
    case 'region':
    case 'none':
      return [];
  }
}

/**
 * 対象の上端（画面の座標。目盛りの高さの基準：密度ストリップ）。見えない所（閉じた `<details>` の中・本文から外れた古い要素）・位置なしは null。
 * 文：最初の強調の最初の行・ブロック：その要素の上端・範囲：範囲の上端（極端な比率でも、ブロックの外へは出さない）
 */
export function locTop(loc: ThreadLoc | undefined): number | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'text':
      return firstLineTop(loc.marks);
    case 'frame': {
      const m = frameRects(loc)[0];
      if (!m) return null;
      // 範囲：基準のブロックの箱 × 比率（Markdown の範囲と同じ：極端な比率でも、基準の箱の外へは出さない）
      return loc.shape === 'region' && loc.region ? clamp(m.top + loc.region.y * m.height, m.top, m.bottom) : m.top;
    }
    case 'block':
      return blockBox(loc.el)?.top ?? null;
    case 'flow': // 本文に目盛りがない（キャンバスは、スクロールしない）：密度ストリップは、出さない
    case 'board': // ボードも、同じ（グリッドは、自分でスクロールする）
      return null;
    case 'region': {
      const r = blockBox(loc.el);
      if (!r) return null;
      // 基準は、作った時点のもの（`loc.frame`）が、まだ本文にあればそれ・なければ、測り直す（画像の読み込みで変わる）
      const m = (loc.frame.isConnected ? loc.frame : frameOf(loc.el)).getBoundingClientRect();
      return m.height ? clamp(m.top + loc.rect.y * m.height, r.top, r.bottom) : r.top;
    }
    case 'none':
      return null;
  }
}

/**
 * 番号の丸の高さ（画面の座標）。見えない所・位置なしは null（丸を出さない）。
 * `regionTop`：範囲の上端（`locRegion` の基準と比率から求めた値。丸の組と枠は、同じ値を使う）。なければ、ブロックの上端。文・ブロックの丸は、`locTop` と同じ
 */
export function badgeTop(loc: ThreadLoc | undefined, regionTop: number | undefined): number | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'text':
      return firstLineTop(loc.marks);
    case 'frame': {
      const m = frameRects(loc)[0];
      return m ? (loc.shape === 'region' ? (regionTop ?? m.top) : m.top) : null;
    }
    case 'block':
      return blockBox(loc.el)?.top ?? null;
    case 'flow': // 番号の丸は、キャンバスが、カード・線に直接描く（`flow/FlowMarks.tsx`）：この層には、置かない
    case 'board': // ボードも、同じ（フレームの札・画像の上の丸は、`board/` が描く）
      return null;
    case 'region': {
      const r = blockBox(loc.el);
      return r ? (regionTop ?? r.top) : null;
    }
    case 'none':
      return null;
  }
}

/** 範囲の、描くための値：比率（`rect`）と、その基準の箱（`base`。画面の座標） */
export interface RegionGeom {
  /** 描く比率。html-app の枠のブロックは、基準の周りに収める（古い基準の極端な値で、本文の高さが伸びない）。それ以外は、そのまま */
  rect: Rect;
  /** 保存した比率の基準（範囲を作るときと同じ：`frameOf`）の箱。本文から外れた要素・大きさのない基準は null（枠を出さない） */
  base: Box | null;
}

/** 要素（ブロック）と比率から、範囲の描く値を求める。収めた結果が空なら null（描かない）。入力中の対象（位置ではない）にも使う */
export function regionGeom(el: BlockEl, ratio: Rect): RegionGeom | null {
  const rect = el.classList.contains('htmlapp') ? clampRegionRect(ratio) : ratio;
  if (!rect) return null;
  const m = el.isConnected ? frameOf(el).getBoundingClientRect() : null;
  return { rect, base: m?.width && m.height ? boxOf(m) : null };
}

/** 枠の中の範囲の、描く値：基準のブロックの箱（`rects[0]`・枠の座標）を画面の座標にして、比率とそろえる。基準が見えない（隠れた・枠の外）なら null。入力中の対象（`DocModel.pendingFrame`）にも使う */
export function frameRegionGeom(base: Pick<FrameLoc, 'frame' | 'rects'>, ratio: Rect): RegionGeom | null {
  const b = frameRects(base)[0];
  return b ? { rect: ratio, base: boxOf(b) } : null;
}

/** 範囲の位置の、描く値（範囲でなければ null） */
export function locRegion(loc: ThreadLoc | undefined): RegionGeom | null {
  if (!loc) return null;
  const ratio = locRatio(loc);
  if (!ratio) return null;
  switch (loc.kind) {
    case 'frame':
      return frameRegionGeom(loc, ratio);
    case 'region':
      return regionGeom(loc.el, ratio);
    case 'text':
    case 'block':
    case 'flow':
    case 'board':
    case 'none':
      return null;
  }
}

/** 枠の中の位置の、スクロールして中央に見せる矩形（画面の座標・上端と高さ）。見つからなければ null */
function frameTarget(loc: FrameLoc): Pick<Box, 'top' | 'height'> | null {
  if (loc.frame.fitted()) {
    // 枠が、窓の高さに固定されているとき（`100vh` の循環：`htmlpage/pageFit.ts`）：枠の外へ出た矩形も使う（`frameRects` は、見える矩形だけ）：枠の中の、いま見えていない所へ動かす
    const first = loc.rects[0];
    if (!first) return null;
    const b = loc.frame.toScreen(first);
    const g = loc.shape === 'region' && loc.region ? loc.region : null;
    return { top: g ? b.top + g.y * b.height : b.top, height: g ? g.h * b.height : b.height };
  }
  // 枠は、本文（`#docscroll`）の中の 1 つの箱。矩形（範囲は、基準の箱 × 比率）の中央が、本文の見える範囲（バーの下〜下端）の中央に来るように、本文をスクロールする
  const g = locRegion(loc);
  const base = g?.base;
  return g && base
    ? { top: base.top + g.rect.y * base.height, height: g.rect.h * base.height }
    : (frameRects(loc)[0] ?? null);
}

/** 本文をスクロールして、その位置を、画面の中央に見せる（滑らかに）。位置がない・見つからなければ、何もしない。HTML のページでは、上端を覆う固定のバー（`lib/docCover.ts`）を除いた、見える範囲の中央 */
export function scrollToLoc(loc: ThreadLoc | undefined): void {
  if (!loc) return;
  switch (loc.kind) {
    case 'frame': {
      const r = frameTarget(loc);
      if (r) loc.frame.scrollToCenter(r);
      return;
    }
    case 'text':
    case 'block':
    case 'region':
      locEl(loc)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    case 'flow': // フロー：キャンバスは、スクロールしない。カード・線を選んで、画面の中央へ寄せる（`flow/FlowCanvas.tsx`）
      useFlowSel.getState().select({ kind: loc.target, id: loc.id }, true);
      return;
    case 'board': // ボード：そのフレームを選び、見える所へ寄せる（グリッドはスクロール・ストリップ／フォーカスはそのフレームへ移る：`board/`）
      useBoardSel.getState().select(loc.frame, { reveal: true });
      return;
    case 'none':
      return;
  }
  loc satisfies never; // 種類を足したら、ここが型の誤りになる（`void` の関数は、`case` の足し忘れを、型で見つけられないので）
}

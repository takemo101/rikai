// 完全な HTML のページ（枠の中の文）の、コメントの位置づけ：**DOM にも、枠にも触れない純粋な関数だけ**（画面の側の計算）。
// 枠は、文字の索引（`PageDoc`：`text`・`blocks`。`shared/htmlpage-bridge.ts` が検査したもの）を送る。位置づけ（`findQuote`・`locateQuote`・`locateBlock`）は、Markdown の本文（`doc/render/highlights.ts` の `applyHighlights`）と
// **同じ関数・同じ規則**で、ここで行う：文＝引用・前後の文脈（同じ引用が複数あるときは、付けたときと同じブロックを決め手に〔`prefer`〕）／ブロック＝`blockHash`・近い内容・同じ位置。
// オフセットは、**見える形**（`PageDoc.text`。`reveal` 済み）。枠へ送る（`hl`・`locate`）ときだけ、生のオフセットに直す（`PageDoc.map.toRaw`）。
import { type BlockInfo, findQuote } from '../../shared/anchor';
import type { HlMark, HlState, LocateTarget, PageDoc, PageZone } from '../../shared/htmlpage-bridge';
import { type Budget, locateQuote, newBudget, type Prepared, prepare } from '../../shared/reanchor';
import { locateSlide, type SlideItem, slideOfOffset } from '../../shared/slides';
import type { Anchor, Rect, Thread } from '../../shared/types';
import { followViewOf } from '../lib/followView';
import type { Approx, FollowView, PageFrameRef, SlideFollowView, ThreadLoc } from '../store/doc';
import { elementSpot } from './pageReanchor';

/** 位置：文＝見える形の文字の索引の [s, e)／ブロック＝枠のブロックの `id`（`sel`：要素の selector。付けたときのもの）と、その始まり。`probe`：ブロックが見つからず、`sel` だけを枠に探させる（`id` は空：`pageReanchor.ts`）／範囲＝ブロックと同じ（基準のブロック）に、その箱に対する比率（`Anchor.rect`）を添えたもの */
export type FrameSpot =
  | { shape: 'text'; s: number; e: number }
  | { shape: 'block'; id: string; sel?: string; probe?: true; s: number }
  | { shape: 'region'; id: string; sel?: string; probe?: true; s: number; ratio: Rect }
  /** スライド全体（スライド表示のラベル・確認問題：`anchor.slide` だけ）。`index`：0 始まりのスライド・`s`：そのスライドの最初のブロックの始まり（並びの順）。枠へは、何も頼まない（矩形・強調なし） */
  | { shape: 'slide'; index: number; s: number };

/** 各スレッドの位置づけ。`spots` が null のスレッドは、位置なし（見つからない） */
export interface FrameLayout {
  spots: Map<string, FrameSpot | null>;
  approx: Map<string, Approx>;
  follow: Map<string, FollowView>;
  /** スライド表示のとき（`layoutFrameThreads` に `slides` を渡した）：スレッド ID → いまのスライド（0 始まり）。位置から導く。決まらないものは、入らない */
  slideOf: Map<string, number>;
  /** スライド全体を指すスレッドの、探し直しの結果（見つかったものは、入らない） */
  slideFollow: Map<string, SlideFollowView>;
}

/** スライド全体だけを指す位置（ラベル・確認問題）：`slide` があり、文・要素・範囲を持たない */
export const isSlideAnchor = (a: Anchor): boolean =>
  !!a.slide && !a.quote && !a.sel && !a.rect && !a.blockId && !a.blockHash;

/** 前後の文脈を、引用と同じブロックの中だけにする（文字の索引は、ブロックの境に `\n` を持つ：その手前・向こうを、捨てる） */
function withinBlock(a: Anchor): Anchor {
  return { ...a, prefix: a.prefix.slice(a.prefix.lastIndexOf('\n') + 1), suffix: a.suffix.split('\n', 1)[0] ?? '' };
}

const infoCache = new WeakMap<PageDoc, BlockInfo[]>();
/** `locateBlock` の入力（`BlockInfo`）。ブロックの `text` は、親が `text.slice(s, e)` で作ったもの（`PageDoc.blocks[].text`） */
export function blockInfos(doc: PageDoc): BlockInfo[] {
  let list = infoCache.get(doc);
  if (!list) {
    list = doc.blocks.map((b) => ({ id: b.id, hash: b.hash, tag: b.tag, text: b.text }));
    infoCache.set(doc, list);
  }
  return list;
}

/**
 * 文字の位置（見える形）を含むブロックの番号（`doc.blocks` の添字）。入れ子のブロックは、いちばん内側（橋の `blockIdxAt` と同じ規則：始まりが `c` 以下で最後のもののうち、`c` を含むもの）。なければ -1
 */
export function blockIndexAt(doc: PageDoc, c: number): number {
  const bs = doc.blocks;
  let lo = 0;
  let hi = bs.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((bs[mid]?.s ?? 0) <= c) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  for (; k >= 0; k--) if ((bs[k]?.e ?? 0) > c) return k;
  return -1;
}

/**
 * 同じ引用が、前後の文脈まで同じ文で、複数あるとき（`findQuote` の同点）の決め手：始まりの位置が、**付けたときと同じブロック**（`blockId`・`blockHash` の両方）か。
 * 付けた版でなければ、使わない（番号がずれる）。決められなければ、別の箇所に付けない（近い文の探し直しで、要確認になる）
 */
function sameBlockAs(doc: PageDoc, a: Pick<Anchor, 'blockId' | 'blockHash'>): (start: number) => boolean {
  return (start) => {
    const b = doc.blocks[blockIndexAt(doc, start)];
    return !!a.blockId && !!b && b.id === a.blockId && b.hash === a.blockHash;
  };
}

/**
 * 各スレッドの位置を決める（`applyHighlights` の、枠の中の文字版）。
 * @param threads このページのスレッド
 * @param version 見ている版（これより新しい版で作ったスレッドは、位置なし）
 * 範囲（`anchor.rect`）は、基準のブロック（`blockId`・`blockHash`）の位置：ブロックと同じ探し方（`locateBlock`）で、枠の中の範囲の枠は、その箱 × 比率
 */
export function layoutFrameThreads(
  doc: PageDoc,
  threads: readonly Thread[],
  version: number,
  slides?: readonly Pick<SlideItem, 'id' | 'title'>[],
): FrameLayout {
  const spots = new Map<string, FrameSpot | null>();
  const approx = new Map<string, Approx>();
  const follow = new Map<string, FollowView>();
  const slideOf = new Map<string, number>();
  const slideFollow = new Map<string, SlideFollowView>();
  // スライド全体を指すスレッドの並び（スライドの最初のブロックの始まり）
  const slideStart = new Map<number, number>();
  if (slides)
    for (const b of doc.blocks)
      if (b.slide !== undefined && b.slide >= 0 && !slideStart.has(b.slide)) slideStart.set(b.slide, b.s);
  // 引用がそのままでは見つからないものだけ、近い文を探す（F70）。`prepare` は、本文の長さに比例：使うときだけ、1 回
  const budget: Budget = newBudget();
  let prepared: Prepared | undefined;
  const preparedText = (): Prepared => {
    prepared ??= prepare(doc.text);
    return prepared;
  };
  const infos = blockInfos(doc);
  for (const t of threads) {
    const a = t.anchor;
    if (t.version > version || !a) {
      spots.set(t.id, null);
      continue;
    }
    // スライド全体を指す（ラベル・確認問題）：`id` →（なければ）題で、スライドを探す（`locateSlide`）。`id`・題が決める 1 枚だけ付ける（moved）。近いだけのもの（review）は、付けない（候補を見せる）
    if (slides && a.slide && isSlideAnchor(a)) {
      const r = locateSlide(a.slide, slides);
      const at = r.state === 'found' || r.state === 'moved' ? r.index : -1;
      spots.set(t.id, at >= 0 ? { shape: 'slide', index: at, s: slideStart.get(at) ?? 0 } : null);
      if (r.index >= 0) slideOf.set(t.id, r.index);
      if (r.state !== 'found')
        slideFollow.set(t.id, {
          state: r.state === 'moved' ? 'moved' : r.state,
          title: a.slide.title ?? '',
          candidates:
            r.state === 'moved'
              ? [{ index: r.index, title: slides[r.index]?.title ?? '' }]
              : r.candidates.map((i) => ({ index: i, title: slides[i]?.title ?? '' })),
        });
      continue;
    }
    if (a.quote) {
      // 付けた版を見ているときだけ、ブロックの番号を決め手にする（版が違えば、番号は、ずれている）
      const prefer = t.version === version ? sameBlockAs(doc, a) : undefined;
      let r = locateQuote(doc.text, preparedText, a, budget, prefer);
      // スライド表示：前後の文脈が、ブロックの境（スライドの境）をまたぐと、スライドを並べ替えたとき、前後が変わって見つからなくなる。そのときだけ、同じブロックの中の文脈で、もう 1 度探す
      if (slides && r.state !== 'exact') {
        const hit = findQuote(doc.text, withinBlock(a), prefer);
        if (hit) r = { state: 'exact', hit };
      }
      if (r.state === 'exact') spots.set(t.id, { shape: 'text', s: r.hit.start, e: r.hit.end });
      else {
        // 付け替えた（moved）：高い確信で、1 か所に決まったときだけ。付けられなければ、孤児と同じ（位置なし）
        const moved = r.state === 'moved' ? r.hit : null;
        follow.set(t.id, followViewOf(r, doc.text, !!moved));
        spots.set(t.id, moved ? { shape: 'text', s: moved.start, e: moved.end } : null);
      }
    } else {
      const place = elementSpot(doc, infos, a); // 要素・範囲：基準のブロック（`blockHash`・近い内容・同じ位置）→ `sel` の `id`（`pageReanchor.ts`）
      if (place.approx) approx.set(t.id, place.approx);
      spots.set(t.id, a.rect ? asRegion(place.spot, a.rect) : place.spot);
    }
    // スライド表示：いまのスライドは、**位置から導く**（並べ替えで付いてくる）。位置が決まらない（孤児・要確認）ものだけ、保存した `slide` の手がかりで探す
    if (slides) {
      const spot = spots.get(t.id);
      const at = spot && spot.shape !== 'slide' ? slideOfOffset(doc, spot.s) : -1;
      if (at >= 0) slideOf.set(t.id, at);
      else if (!spot && a.slide) {
        const r = locateSlide(a.slide, slides);
        if (r.index >= 0) slideOf.set(t.id, r.index);
      }
    }
  }
  return { spots, approx, follow, slideOf, slideFollow };
}

/** 入力中の対象（`composer.anchor`）の位置。文：`findQuote`（付けたときと同じブロックを決め手に）／ブロック・範囲：`elementSpot`。見つからなければ null */
export function pendingSpot(doc: PageDoc, anchor: Anchor | null): FrameSpot | null {
  if (!anchor) return null;
  if (anchor.quote) {
    const hit = findQuote(doc.text, anchor, sameBlockAs(doc, anchor));
    return hit ? { shape: 'text', s: hit.start, e: hit.end } : null;
  }
  const spot = elementSpot(doc, blockInfos(doc), anchor).spot;
  return anchor.rect ? asRegion(spot, anchor.rect) : spot;
}

/** ブロックの位置を、範囲（基準のブロックに、比率を添える）にする。位置がなければ null */
function asRegion(spot: FrameSpot | null, ratio: Rect): FrameSpot | null {
  return spot?.shape === 'block' ? { ...spot, shape: 'region', ratio } : null;
}

/** スレッドの強調の状態：選んでいる・マウスを置いている（`active`）・解決済み（`resolved`）・ほか（`live`）。枠へ送る `hl` と、枠の上に重ねる矩形（`pageComments.ts` の `paint`）が、同じ分類を使う */
export function hlStateOf(
  tid: string,
  sets: { lit: ReadonlySet<string>; resolved: ReadonlySet<string> },
): 'active' | 'resolved' | 'live' {
  return sets.lit.has(tid) ? 'active' : sets.resolved.has(tid) ? 'resolved' : 'live';
}

/** 強調の状態を決める入力 */
export interface HlInput {
  /** 解決済みのスレッド ID */
  resolved: ReadonlySet<string>;
  /** 選んでいる・マウスを置いているスレッド（強く光らせる） */
  lit: ReadonlySet<string>;
  /** コメントの印を出すか（`ui.marks`）。false の間は、入力中の対象（pending）以外は、強調しない（F56） */
  marks: boolean;
  /** 入力中の対象 */
  pending: FrameSpot | null;
}

/** 枠へ送る `hl` の `marks`：文の位置だけ（ブロックは、強調しない）。オフセットは、生に直す（`PageDoc.map.toRaw`）。数は、橋の上限（`PAGE_LOCATE_MAX`）の内側にそろえる */
export function hlMarksOf(doc: PageDoc, layout: FrameLayout, input: HlInput, limit: number): HlMark[] {
  const out: HlMark[] = [];
  const add = (tid: string, s: number, e: number, st: HlState): void => {
    const rs = doc.map.toRaw(s);
    const re = doc.map.toRaw(e);
    if (re > rs) out.push({ tid, s: rs, e: re, st });
  };
  if (input.marks) {
    for (const [tid, spot] of layout.spots) {
      if (out.length >= limit - 1) break;
      if (spot?.shape !== 'text') continue;
      add(tid, spot.s, spot.e, hlStateOf(tid, input));
    }
  }
  if (input.pending?.shape === 'text') add(PENDING_TID, input.pending.s, input.pending.e, 'pending');
  return out;
}

/** 入力中の対象の、`hl`・`locate` の `tid`（スレッド ID は `t…` なので、重ならない） */
export const PENDING_TID = 'pending';

/** 枠へ送る `locate` の目標：位置のあるスレッドと、入力中の対象（`tid` は `PENDING_TID`） */
export function locateTargetsOf(
  doc: PageDoc,
  layout: FrameLayout,
  pending: FrameSpot | null,
  limit: number,
): LocateTarget[] {
  const out: LocateTarget[] = [];
  const add = (tid: string, spot: FrameSpot): void => {
    if (spot.shape === 'slide') return; // スライド全体：枠に測らせるものがない
    if (spot.shape === 'text') {
      const s = doc.map.toRaw(spot.s);
      const e = doc.map.toRaw(spot.e);
      if (e > s) out.push({ tid, k: 'text', s, e });
    } else
      out.push({
        tid,
        k: 'blk',
        id: spot.id,
        ...(spot.sel ? { sel: spot.sel } : {}),
      });
  };
  for (const [tid, spot] of layout.spots) {
    if (out.length >= limit - 1) break;
    if (spot) add(tid, spot);
  }
  if (pending) add(PENDING_TID, pending);
  return out;
}

/**
 * 枠へ教える、押せる矩形（`zones`）：範囲のコメントの枠（基準のブロックの箱 × 比率：`overlay/place.ts` の範囲の枠と同じ）→ 要素のコメントの外枠（ブロックの箱）の順。
 * 枠は、ポインターの位置が重なる矩形のうち、**面積が最小のもの**（同じ面積は、この順で先）を選ぶ：小さい箱が、大きい箱の内側にあるので、内側を指す（本文の `regionTidAt` と同じ規則）。
 * 文のコメントは含めない（枠が、強調〔`hl`〕の文字の位置で見る）。測れていない（隠れた・見つからない）ものは含めない。座標は、整数に丸める（枠の検査が、整数を求める）
 */
export function zonesOf(layout: FrameLayout, rects: ReadonlyMap<string, Rect[]>, limit: number): PageZone[] {
  const regions: PageZone[] = [];
  const blocks: PageZone[] = [];
  const add = (list: PageZone[], tid: string, x: number, y: number, w: number, h: number): void => {
    const z = { tid, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    if (z.w >= 1 && z.h >= 1) list.push(z);
  };
  for (const [tid, spot] of layout.spots) {
    const rs = rects.get(tid);
    if (!spot || spot.shape === 'text' || spot.shape === 'slide' || !rs?.length) continue;
    if (spot.shape === 'region') {
      const b = rs[0] as Rect;
      add(regions, tid, b.x + spot.ratio.x * b.w, b.y + spot.ratio.y * b.h, spot.ratio.w * b.w, spot.ratio.h * b.h);
    } else for (const r of rs) add(blocks, tid, r.x, r.y, r.w, r.h);
  }
  return [...regions, ...blocks].slice(0, limit);
}

/** 位置づけの結果の、位置（`locsOf`）：枠の中の位置か、位置なしだけ */
export type PageThreadLoc = Extract<ThreadLoc, { kind: 'frame' | 'none' }>;

/**
 * 各スレッドの、`DocModel.locs`（位置）と `nums`（番号）。`rects`：測れた矩形（`tid` → 枠の座標の矩形。まだ測れていないスレッドは、空）。
 * ・位置なし：位置づけで見つからなかった・要素のコメントで、ブロックが見つからず `sel` だけを枠に探させた（`probe`）のに、枠が見つけられなかった（矩形が、空で返った）
 * ・番号：矩形がある（文字が見えている）ものだけ、文書の中の位置（`FrameSpot.s`）の順（同じ位置は、渡された順）。隠れた文字（タブ・閉じた `<details>`）は、番号も丸も出さない（「見つからない」とは別：カードは、位置を持つ）
 */
export function locsOf(
  layout: FrameLayout,
  threads: readonly Thread[],
  rects: ReadonlyMap<string, Rect[]>,
  frame: PageFrameRef,
): { locs: Map<string, PageThreadLoc>; nums: Map<string, number> } {
  const locs = new Map<string, PageThreadLoc>();
  const order: { tid: string; at: number }[] = [];
  for (const t of threads) {
    const spot = layout.spots.get(t.id);
    if (!spot || (spot.shape !== 'text' && spot.shape !== 'slide' && spot.probe && rects.get(t.id)?.length === 0)) {
      locs.set(t.id, { kind: 'none' });
      continue;
    }
    const rs = rects.get(t.id) ?? [];
    locs.set(t.id, {
      kind: 'frame',
      frame,
      shape: spot.shape,
      order: spot.s,
      rects: rs,
      ...(spot.shape === 'region' ? { region: spot.ratio } : {}),
    });
    if (rs.length) order.push({ tid: t.id, at: spot.s });
  }
  order.sort((a, b) => a.at - b.at); // 同じ位置は、渡された順（安定）
  const nums = new Map<string, number>();
  order.forEach((o, i) => {
    nums.set(o.tid, i + 1);
  });
  return { locs, nums };
}

/** 位置が変わったか見るための署名（`emit`：同じなら、モデルを作り直さない）。種類を足したら、ここが型の誤りになる */
export function locSigOf(loc: PageThreadLoc): unknown {
  switch (loc.kind) {
    case 'frame':
      return [loc.shape, loc.order, loc.rects, loc.region];
    case 'none':
      return loc.kind;
  }
}

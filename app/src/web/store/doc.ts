// DocModel：本文（命令的な島）を描いたあとの、「どこに何があるか」。
// **書くのは Article（Markdown の本文）・`htmlpage/pageComments.ts`（完全な HTML のページ：枠の中の位置）・`flow/useFlowComments.ts`（フローのページ：カード・線の位置）・`board/useBoardComments.ts`（ボードのページ：フレームの位置）。`App.tsx` は、本文がない案内のとき、`setModel(null)` で消すだけ**。パネル・番号の層と範囲の枠（`overlay/`）・入口のバー（`interact/`）は、読むだけ。
// 本文の DOM は、React が差分更新しない島なので、要素への参照は、ここ経由で受け渡す（古いものは、epoch で見分ける）。枠の中の位置は、DOM を持てないので、枠の座標の矩形で持つ（`'frame'`）。
import { useCallback, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import type { FollowReason } from '../../shared/reanchor';
import type { Rect } from '../../shared/types';
import type { Box } from '../lib/geom';
import type { View } from '../lib/view';

/** ブロックの要素：本文の直下の、HTML の要素と、インラインの `<svg>`（AI が書く図） */
export type BlockEl = HTMLElement | SVGElement;

/** 本文のブロック（`data-bid`・`data-bhash` を持つ要素）の、本文の順の一覧の 1 件 */
export interface BlockRef {
  /** `data-bid` */
  id: string;
  /** `data-bhash`（内容のハッシュ。`data-hash` ではない） */
  hash: string;
  /** 小文字のタグ名（`p`・`h2`・`pre`・`table` など） */
  tag: string;
  /** コメントの位置づけに使う本文の文字（`.diffbox`・Mermaid・html-app の中は除く） */
  text: string;
  el: BlockEl;
}

/**
 * 完全な HTML のページの枠（`htmlpage/`）：位置は枠の座標（枠の中の CSS px）で持ち、画面の座標へは、読むときに直す（スクロールでは、測り直さない）。
 * `toScreen`：枠の矩形（枠の座標）→ 画面（ビューポート）の矩形。枠の左上＋座標×縮小率（`getBoundingClientRect` の幅 ÷ `offsetWidth`：幅の切り替えの縮小・ズームを吸収）
 */
export interface PageFrameRef {
  iframe: HTMLIFrameElement;
  toScreen(r: Rect): DOMRect;
  /** `toScreen` の逆：画面（ビューポート）の矩形 → 枠の座標（整数にはしない） */
  toFrame(b: Box): Rect;
  /** 枠が、窓の高さに固定されているか（`100vh` の循環：`htmlpage/pageFit.ts`）。固定のあいだ、本文は、スクロールしない（枠の中の文書が、スクロールする） */
  fitted(): boolean;
  /** 枠の中の文書を、`dy`（画面の px。正：下へ）だけスクロールさせる（枠の橋へ `scroll` を送る）。固定していなければ false（呼ぶ側が、本文をスクロールする） */
  scrollBy(dy: number, smooth: boolean): boolean;
  /** 画面の矩形（上端・高さ）を、見える範囲の中央へ動かす（滑らかに）。固定中は枠の中の文書を・そうでなければ本文（`#docscroll`。上端を覆う固定のバーを除いた範囲）をスクロールする */
  scrollToCenter(r: Pick<Box, 'top' | 'height'>): void;
}

/** スレッドが、本文のどこを指しているか */
export type ThreadLoc =
  /** 文：`mark.hl[data-tid]`（複数の要素にまたがることがある） */
  | { kind: 'text'; marks: HTMLElement[] }
  /** ブロック：`.blk-thread[data-tid]` */
  | { kind: 'block'; el: BlockEl }
  /** 画像・図の中の範囲：基準の要素 `el`（ブロック）・比率の基準 `frame`（`frameOf`）・比率 `rect` */
  | { kind: 'region'; el: BlockEl; frame: Element; rect: Rect }
  /**
   * 枠の中の位置（完全な HTML のページ）：`order`：文書の中の位置（文字の索引のオフセット。枠どうしの順）・`rects`：枠の座標の矩形（隠れた文字・まだ測っていないときは空）。
   * `shape`：文＝行ごとの矩形（`text`）／ブロック＝その要素の箱（`block`）／範囲＝基準のブロックの箱（`rects[0]`）と、その箱に対する比率（`region`）。
   * `slide`（スライド表示：ラベル・確認問題）：スライド全体を指す。位置の印は、舞台に出さない（`rects` は、いつも空）。
   * 範囲の枠・番号の丸の高さは、Markdown の範囲と同じ計算（`overlay/locs.ts` の `locRegion`・`place.ts`）：基準の箱 × 比率
   */
  | {
      kind: 'frame';
      frame: PageFrameRef;
      shape: 'text' | 'block' | 'region' | 'slide';
      order: number;
      rects: Rect[];
      region?: Rect;
    }
  /**
   * フローのカード・線（`flow/`：F77）：位置は、`id` で決まる（文字の索引・矩形の測定は、ない）。`el`：キャンバスの上の、そのカード（`button`）・線（札、なければ `g`）。
   * `order`：フローの中の順（カードは、原本の順・線は、その後ろに、原本の順）。**位置の印は、キャンバスが、カード・線に直接描く**（`#badges` の層は使わない）
   */
  | { kind: 'flow'; target: 'card' | 'edge'; id: string; el: BlockEl; order: number }
  /**
   * ボードのフレーム（`board/`：F78）：位置は、フレームの `id` で決まる（文字の索引・矩形の測定は、ない）。`frame`：付け先のフレームの `id`（`locateBoard` が見つけた：`found`・`moved`）・
   * `el`：そのフレームの、いまの view での要素（グリッド＝カードの画像・ストリップ／フォーカス＝大きな 1 枚・ストリップの別のフレーム＝帯の縮小図）。要素が見えていないとき（`placed` が偽）は、ボードの本体（`#article`）。
   * `order`：ボードの中の順（フレームの順 × 10 万＋スレッドの作った順）。`image`：付けた画像が、いまの画像と同じ（`same`）か、新しくなった（`older`：印は、前の画像のもの）か
   */
  | { kind: 'board'; frame: string; el: BlockEl; placed: boolean; order: number; image: 'same' | 'older' }
  /** 見つからない（修正で文が変わった） */
  | { kind: 'none' };

export type Approx = 'similar' | 'position';

/** 近い文の候補（要確認）：本文の文字（`textIndex`）での範囲と、その文 */
export interface FollowCand {
  start: number;
  end: number;
  score: number;
  text: string;
}

/**
 * 引用がそのままでは見つからないスレッドの、探し直しの結果（F70）。そのまま見つかるスレッドは、入らない。
 * `moved`：自動で付け替えた（`locs` は、付け替えた先の文）・`review`／`orphan`：付け替えない（`locs` は `none`）
 */
export interface FollowView {
  state: 'moved' | 'review' | 'orphan';
  reason: FollowReason;
  score: number;
  /** moved：いまの文（付け替えた先） */
  now: string | null;
  /** review：近い文（近い順。最大 3 件）。moved・orphan：空 */
  candidates: FollowCand[];
}

/**
 * スライド全体を指すスレッド（`anchor.slide`：ラベル・確認問題）の、探し直しの結果（`locateSlide`）。見つかった（id が一致）ものは、入らない。
 * `moved`：題が同じ 1 枚に付け替えた（自動）・`review`：題が近いスライドがある（付け替えない：`candidates`）・`orphan`：見つからない
 */
export interface SlideFollowView {
  state: 'moved' | 'review' | 'orphan';
  /** 保存した手がかり（題・番号。カードの文言に使う） */
  title: string;
  /** moved：付け替えた先 / review：近いスライド（近い順。最大 3 件）。0 始まりの位置と題 */
  candidates: { index: number; title: string }[];
}

/** フローのスレッドの付け先（`locateFlow` が、見つけた：`found`・`moved`）：カードか線の `id` */
export interface FlowAtView {
  kind: 'card' | 'edge';
  id: string;
}

/**
 * フローのカード・線を指すスレッド（`anchor.flow`）の、探し直しの結果（`locateFlow`）。見つかった（`id` が一致）ものは、入らない。
 * `moved`：題・端点が同じものに、自動で付け替えた（`candidates[0]`）・`review`：近いものがある（付け替えない：`candidates`）・`orphan`：見つからない
 */
export interface FlowFollowView {
  state: 'moved' | 'review' | 'orphan';
  kind: 'card' | 'edge';
  /** 保存した手がかり（カードの題・線の「端点（ラベル）」。文言に使う） */
  was: string;
  /** moved：付け替えた先 / review：近いもの（近い順。最大 3 件）。`title`：カードの題・線の「端点（ラベル）」 */
  candidates: { kind: 'card' | 'edge'; id: string; title: string }[];
}

/**
 * ボードのフレームを指すスレッド（`anchor.board`）の、付け先（`locateBoard` が見つけた：`same`・`older`・`moved`）。`index`：フレームの位置（0 始まり）・
 * `image`：付けた画像が、いまの画像と同じか・`rev`：付けた画像の版（`asset.hist` にあるときだけ。「v1 への印」。なければ null：「前の画像への印」で、比較はない）
 */
export interface BoardAtView {
  frame: string;
  index: number;
  image: 'same' | 'older';
  rev: number | null;
}

/**
 * ボードのフレームを指すスレッドの、探し直しの結果（`locateBoard`）。見つかった（`id` が一致）ものは、入らない。
 * `moved`：題が同じ 1 つのフレームに、自動で付け替えた（`candidates[0]`）・`review`：題が近いフレームがある（付け替えない：`candidates`）・`orphan`：見つからない
 */
export interface BoardFollowView {
  state: 'moved' | 'review' | 'orphan';
  /** 保存した手がかり（題・位置。文言に使う） */
  was: string;
  /** moved：付け替えた先 / review：近いフレーム（近い順。最大 3 件）。`n`：位置（1 始まり） */
  candidates: { id: string; n: number; title: string }[];
}

/**
 * フレーム 1 つぶんの、コメントの数（グリッドのカード・左の一覧・フィルム・フォーカスの札）：`open`＝未解決・`unsent`＝そのうち、未送信の発言があるもの・`done`＝解決済み・`yours`＝あなたの番（AI の返信・未回答の質問）がある・
 * `first`＝最初に開くスレッド（未解決の最初・なければ、解決済みの最初）・`confused`＝未解決の「わからない」がある・`ok`＝「わかった」がある・`ask`＝未回答の AI の質問がある
 */
export interface BoardFrameMark {
  open: number;
  unsent: number;
  done: number;
  yours: boolean;
  first: string;
  confused: boolean;
  ok: boolean;
  ask: boolean;
}

/** 前の版との差分の件数（v2 以降で、「前の版からの変更を表示」が入っているときだけ） */
export interface DiffSummary {
  changed: number;
  added: number;
  removed: number;
}

export interface DocModel {
  /** 描くたびに増える（読む側が、古いものを見分ける）。`nextEpoch()` で付ける */
  epoch: number;
  /** どの版の本文か：`<slug>/<page>/<version>`（`View.key`）。別のページの件数を、見せないための印 */
  key: string;
  /** 本文の順 */
  blocks: BlockRef[];
  /** スレッド ID → 位置（このページ・版の、すべてのスレッド。キーは、本文の順とは限らない） */
  locs: Map<string, ThreadLoc>;
  /** スレッド ID → 番号（本文の順。1 から）。locs が `none` のスレッドは、入らない */
  nums: Map<string, number>;
  /** 近い内容・同じ位置のブロックに表示した（本文の文字が変わった）スレッド */
  approx: Map<string, Approx>;
  /** スレッド ID → 近い文の探し直しの結果（そのまま見つからない文のコメントだけ。F70） */
  follow: Map<string, FollowView>;
  /** 入力中の対象（`composer.anchor`）を、本文で強調した要素。ないときは null。枠の中（完全な HTML のページ）の対象は、要素を持たない：`pendingAt` */
  pending: HTMLElement | SVGElement | null;
  /** 枠の中の、入力中の対象の位置（文字の索引のオフセット：`ThreadLoc.order` と同じ座標）。入力欄を、スレッドの間のどこへ入れるか（`panel/logic.ts`）に使う。枠でない・対象がないときは、なし */
  pendingAt?: number | null;
  /** 枠の中の、入力中の対象の矩形（枠の座標。測れていないときは空）。範囲：その基準のブロックの箱（入力中の範囲の枠 `.regionbox.pending` を、基準の箱 × 入力欄の比率〔`composer.anchor.rect`〕で置く：`overlay/place.ts`）。文・要素：その行・箱（最大表示の浮かぶ入力カードを置く：`interact/popoverTarget.ts`） */
  pendingFrame?: { frame: PageFrameRef; rects: Rect[] } | null;
  /** 差分の件数。差分を出していなければ null */
  diff: DiffSummary | null;
  /** スライド表示（F73）：スレッド ID → いまのスライド（0 始まり）。**位置から導く**（並べ替えで、付いてくる）。位置が決まらない（孤児・スライドの外）スレッドは、入らない。スライド表示の枠でなければ、なし */
  slideOf?: Map<string, number>;
  /** スライド表示：スライド全体を指すスレッドの、探し直しの結果（`SlideFollowView`）。なければ、なし */
  slideFollow?: Map<string, SlideFollowView>;
  /** フローのページ（F77）：スレッド ID → 付け先（カード・線）。**`id`、なければ題・端点から導く**（見つからないものは、入らない）。フローのページでなければ、なし */
  flowAt?: Map<string, FlowAtView>;
  /** フローのページ：付け先が、そのままは見つからないスレッドの、探し直しの結果（`FlowFollowView`）。なければ、なし */
  flowFollow?: Map<string, FlowFollowView>;
  /** フローのページ：入力中の対象（`composer.anchor.flow`）の、キャンバスの上の要素（なければ null）。`pending` は、フローでは使わない：`#badges` の層が、本文の上に「新」を置くため */
  pendingFlow?: BlockEl | null;
  /** ボードのページ（F78）：スレッド ID → 付け先（フレーム）。**`id`、なければ題から導く**（見つからないものは、入らない）。ボードのページでなければ、なし */
  boardAt?: Map<string, BoardAtView>;
  /** ボードのページ：付け先が、そのままは見つからないスレッドの、探し直しの結果（`BoardFollowView`）。なければ、なし */
  boardFollow?: Map<string, BoardFollowView>;
  /** ボードのページ：フレームの `id` → コメントの数（左の一覧・カード・フィルムの札）。コメントのないフレームは入らない */
  boardFrames?: ReadonlyMap<string, BoardFrameMark>;
  /** ボードのページ：入力中の対象（`composer.anchor.board`）の、フレームの要素（なければ null）。`pending` は、ボードでは使わない */
  pendingBoard?: BlockEl | null;
}

interface DocStore {
  /** 描いていない（トピックなし・読み込み中）間は null */
  model: DocModel | null;
  setModel: (model: DocModel | null) => void;
}

export const useDoc = create<DocStore>()((set) => ({
  model: null,
  setModel: (model) => set({ model }),
}));

/** いまのページ・版（`view`）の本文の model。別のページ・版の古いものが残っているとき・`view` がないときは null */
export function useDocFor(view: View | null): DocModel | null {
  const model = useDoc((s) => s.model);
  return model && view && model.key === view.key ? model : null;
}

/**
 * 自分の書いた `DocModel` を出す窓口（`publish`）。離れたとき、まだ自分のものなら消す（ほかのページの本文が、すでに書き換えていれば、触らない）。
 * 位置を測る部分は共通にしない：書き手ごとに違う
 */
export function useOwnModel(): (model: DocModel) => void {
  const last = useRef<DocModel | null>(null);
  useLayoutEffect(
    () => () => {
      if (last.current && useDoc.getState().model === last.current) useDoc.getState().setModel(null);
    },
    [],
  );
  return useCallback((model) => {
    last.current = model;
    useDoc.getState().setModel(model);
  }, []);
}

let epoch = 0;
/** DocModel.epoch に付ける、単調に増える数 */
export const nextEpoch = (): number => ++epoch;

// 位置（`ThreadLoc`）を読む窓口（その 1：種類・要素・順）。本文の位置を読む所は、ここと `overlay/locs.ts`（その 2：測る・スクロールする）の関数を通す：`locs` の中身（`kind`・`marks`・`el`・`rect`）を、直接読まない。
// 新しい種類（枠の中の位置など）は、`ThreadLoc` に足し、これらの `switch` に `case` を足す（`default` を置かない：足し忘れは、型の誤りになる）。

/** 位置の種類。位置のないもの（`locs` に入っていない・`none`）は `'none'` */
export type LocKind = ThreadLoc['kind'];
export const locKind = (loc: ThreadLoc | undefined): LocKind => loc?.kind ?? 'none';

/** 位置の、先頭の要素（文は最初の mark）。見つからなければ null */
export function locEl(loc: ThreadLoc | undefined): HTMLElement | SVGElement | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'text':
      return loc.marks[0] ?? null;
    case 'block':
    case 'region':
    case 'flow':
    case 'board':
      return loc.el;
    case 'frame':
    case 'none':
      return null;
  }
}

/** 位置を表す、本文の DOM の要素のすべて（文：すべての mark・ブロック・範囲：その要素）。`.linked` を付ける先 */
export function locEls(loc: ThreadLoc | undefined): (HTMLElement | SVGElement)[] {
  if (!loc) return [];
  switch (loc.kind) {
    case 'text':
      return loc.marks;
    case 'block':
    case 'region':
    case 'flow':
    case 'board':
      return [loc.el];
    case 'frame':
    case 'none':
      return [];
  }
}

/** ブロック・範囲の位置の、ブロックの要素（文・位置なしは null）。同じブロックを指すコメントを見分ける（`doc/hit.ts`・拡大表示） */
export function locBlockEl(loc: ThreadLoc | undefined): BlockEl | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'block':
    case 'region':
      return loc.el;
    case 'text':
    case 'frame':
    case 'flow':
    case 'board':
    case 'none':
      return null;
  }
}

/** 範囲の位置の、保存した比率（描くための収めは、していない）。範囲でなければ null */
export function locRatio(loc: ThreadLoc | undefined): Rect | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'region':
      return loc.rect;
    case 'frame':
      return loc.shape === 'region' ? (loc.region ?? null) : null;
    case 'text':
    case 'block':
    case 'flow':
    case 'board':
    case 'none':
      return null;
  }
}

/** 位置の形（文・ブロック・範囲・なし）。枠の中の位置は、枠が持つ形（`shape`）。種類（`locKind`）が `frame` でも、線の端点・矩形の読み方は、形で決める */
export type LocShape = 'text' | 'block' | 'region' | 'slide' | 'flow' | 'board' | 'none';
export function locShape(loc: ThreadLoc | undefined): LocShape {
  if (!loc) return 'none';
  switch (loc.kind) {
    case 'text':
    case 'block':
    case 'region':
    case 'flow':
    case 'board':
    case 'none':
      return loc.kind;
    case 'frame':
      return loc.shape;
  }
}

/** 枠の中の位置の、文書の中の順（`order`）。枠の位置でなければ null */
export function locOrder(loc: ThreadLoc | undefined): number | null {
  if (!loc) return null;
  switch (loc.kind) {
    case 'frame':
    case 'flow':
    case 'board':
      return loc.order;
    case 'text':
    case 'block':
    case 'region':
    case 'none':
      return null;
  }
}

/** 本文の順で、スレッドを並べる比較。位置のあるものが先・位置が同じ（または、どちらもない）なら、順を変えない。枠の中の位置どうしは、文書の中の位置（`order`）の順 */
export function docOrder(model: DocModel | null, a: string, b: string): number {
  const la = model?.locs.get(a);
  const lb = model?.locs.get(b);
  const oa = locOrder(la);
  const ob = locOrder(lb);
  if (oa !== null && ob !== null) return oa - ob;
  const ea = model ? locEl(la) : null;
  const eb = model ? locEl(lb) : null;
  if (ea && eb) return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  if (ea) return -1;
  if (eb) return 1;
  if (oa !== null) return -1; // DOM の位置と枠の位置は、1 つのページに混ざらない：混ざっても、順が矛盾しないよう、DOM が先
  if (ob !== null) return 1;
  return 0;
}

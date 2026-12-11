// スライス F：スライドのあるページ（規約の `section.slide` が 2 枚以上：`shared/slides.ts` の `hasDeck`）の、表示（通常｜スライド）。
// **ページごとの選びを、タブの間だけ覚える**（保存しない：`rikai-ui` に入れない。再読み込みで、既定〔スライド〕へ戻る）。選んでいないページは、スライド（利用者の判断 Q1：AI が規約で書いたのは、スライドで見せたいから）。
// 規約のないページ（`hasDeck` が偽）は、この値を読まない（呼ぶ側が、`hasDeck` で先に分ける）。ほかのスライスを知らない（1 つの操作は、1 回の `set`）。
import type { StateCreator } from 'zustand';
import type { UiStore } from '../createUi';

export interface SlideViewState {
  /** `<slug>/<page>` → 最後に選んだ表示（true＝スライド）。選んでいないページは、ない（既定：スライド） */
  slideViewByPage: Readonly<Record<string, boolean>>;
  /** 右のパネルの絞り込み（スライド表示のとき）：`this`＝このスライドのコメントだけ（既定）・`all`＝すべて。未解決・解決済み・すべて（`tab`）とは、直交する。タブの間だけ覚える（保存しない） */
  slideFilter: SlideFilter;
  /** 概観（窓いっぱいのスライドの一覧：`layout/SlideOverview.tsx`）を開いているか。保存しない（再読み込み・スライド表示を離れると、閉じる） */
  overview: boolean;
}

export type SlideFilter = 'this' | 'all';

export interface SlideViewActions {
  /** このページの表示を選ぶ（`pageId`：`<slug>/<page>`）。同じ値のときは、何もしない */
  setSlideView: (pageId: string, slide: boolean) => void;
  setSlideFilter: (filter: SlideFilter) => void;
  openOverview: () => void;
  closeOverview: () => void;
}

export type SlideViewSlice = SlideViewState & SlideViewActions;

export function initialSlideView(): SlideViewState {
  return { slideViewByPage: {}, slideFilter: 'this', overview: false };
}

/** このページの、表示の選びの印（`slideViewByPage` のキー：`<slug>/<page>`） */
export const slidePageId = (slug: string, page: string): string => `${slug}/${page}`;

/** このページを、スライドで見せるか（選んでいなければ、スライド）。`hasDeck` の判定は、呼ぶ側 */
export const slideViewOf = (s: SlideViewState, pageId: string): boolean => s.slideViewByPage[pageId] ?? true;

export const createSlideViewSlice: StateCreator<UiStore, [], [], SlideViewSlice> = (set) => ({
  ...initialSlideView(),
  setSlideView: (pageId, slide) =>
    set((s) => (slideViewOf(s, pageId) === slide ? s : { slideViewByPage: { ...s.slideViewByPage, [pageId]: slide } })),
  setSlideFilter: (filter) => set((s) => (s.slideFilter === filter ? s : { slideFilter: filter })),
  openOverview: () => set((s) => (s.overview ? s : { overview: true })),
  closeOverview: () => set((s) => (s.overview ? { overview: false } : s)),
});

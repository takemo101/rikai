// スライス F：スライド表示（スライドのあるページ：規約の `section.slide` が 2 枚以上：`shared/slides.ts` の `hasDeck`）の、右のパネルの絞り込み・概観。
// スライドのあるページは、いつもスライドで見せる（「通常」へ戻す選び・その記憶は、持たない：`PageFrame` が `hasDeck` だけで決める）。ここの値は、保存しない（`rikai-ui` に入れない）。
// ほかのスライスを知らない（1 つの操作は、1 回の `set`）。
import type { StateCreator } from 'zustand';
import type { UiStore } from '../createUi';

export interface SlideViewState {
  /** 右のパネルの絞り込み（スライド表示のとき）：`this`＝このスライドのコメントだけ（既定）・`all`＝すべて。未解決・解決済み・すべて（`tab`）とは、直交する。タブの間だけ覚える（保存しない） */
  slideFilter: SlideFilter;
  /** 概観（窓いっぱいのスライドの一覧：`layout/SlideOverview.tsx`）を開いているか。保存しない（再読み込み・スライド表示を離れると、閉じる） */
  overview: boolean;
  /** 通常の表示の、解説欄（舞台の下）を広げているか。null：まだ選んでいない（窓の高さで決める：低い窓は、畳んで始める）。スライドを移っても保つ。保存しない（最大表示のシートは、`stage.notes`：別の状態） */
  notesOpen: boolean | null;
}

export type SlideFilter = 'this' | 'all';

export interface SlideViewActions {
  setSlideFilter: (filter: SlideFilter) => void;
  openOverview: () => void;
  closeOverview: () => void;
  setNotesOpen: (open: boolean) => void;
}

export type SlideViewSlice = SlideViewState & SlideViewActions;

export function initialSlideView(): SlideViewState {
  return { slideFilter: 'this', overview: false, notesOpen: null };
}

export const createSlideViewSlice: StateCreator<UiStore, [], [], SlideViewSlice> = (set) => ({
  ...initialSlideView(),
  setSlideFilter: (filter) => set((s) => (s.slideFilter === filter ? s : { slideFilter: filter })),
  openOverview: () => set((s) => (s.overview ? s : { overview: true })),
  closeOverview: () => set((s) => (s.overview ? { overview: false } : s)),
  setNotesOpen: (open) => set((s) => (s.notesOpen === open ? s : { notesOpen: open })),
});

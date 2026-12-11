// スライド表示（F73）の、スライドの一覧と現在の位置の置き場（Zustand）：枠の `slides`・`slide-state`（`htmlpage/pageSlides.ts` が検査して、ここへ入れる）を、左のスライド一覧・操作帯・解説欄が読む。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：**書くのは `pageSlides.ts` だけ**・読むのは一覧・操作帯・解説欄だけ（`pageOutline.ts`・`pageSel.ts` と同じ流儀）。スライドの本体（HTML）は枠の中で、親は持てない。
// 現在の位置は、枠が持つ（truth）。ここは、**表示のための写し**：親は `go`（`goto` を頼む）で頼み、`slide-state` で確かめる（楽観的に、書き換えない）。
// ブラウザの状態は `store/` に置く（機能フォルダと層が、互いに import しない向きにする）。
import { createStore, type StoreApi, useStore } from 'zustand';
import type { SlideItem, SlidePos } from '../../shared/slides';

export interface SlidesStore {
  /** どの版の本文か（`View.key`）。いまの版のものだけを読む（別のページのスライドを、出さない） */
  key: string | null;
  /** スライド表示の枠が、いま出ているか（`key` の枠）。コメントの入口（`Interact`）が、スライド表示のあいだ、出さない判定に使う */
  active: boolean;
  /** 枠の文字の索引の版（`PageDoc.rev`）。`slides` と同じ */
  rev: number;
  /** スライドの一覧（検査済み）。`slides` が届くまでは空 */
  items: readonly SlideItem[];
  /** `slides` が 1 度でも届いたか（空のページと、まだ届かないあいだを、分ける） */
  ready: boolean;
  /** 現在のスライド（0 始まり）と、出ている段階（枠の `slide-state`） */
  cur: number;
  step: number;
  /** `goto` を頼む（`pageSlides.ts` が登録する。検査済みの位置だけ）。枠がなければ null */
  go: ((pos: SlidePos) => void) | null;
  /** ◀ ▶ を 1 回進める。**頼んだ位置（まだ `slide-state` で確かめていない）から**数える：続けて押しても、押した分だけ進む（表示の位置は、書き換えない）。枠がなければ null */
  move: ((dir: 'next' | 'prev') => void) | null;
  /** 進み具合の線（`layout/DeckScrub.tsx`）を、つかんで動かしている間：真。枠の切り替えの動きを止める（`pageSlides.ts` が `fx` に反映）・最大表示の操作帯を消さない（`useIdle`）。枠・ページが変われば、偽に戻る */
  scrubbing: boolean;
  setScrubbing: (on: boolean) => void;
  /** 縮小図（枠に撮らせた PNG：`htmlpage/slideThumbs.ts` が検査して入れる）。鍵は `thumbKey`（版・外観・`id`・`hash`）。値：PNG の data URL・null＝撮れなかった（「題と番号のカード」を出す）。ないもの＝まだ（要求していない・待っている） */
  thumbs: Readonly<Record<string, string | null>>;
  /** 枠の外観（`light`｜`dark`：縮小図の鍵に入れる。外観が変われば、撮り直す） */
  mode: string;
  /** 縮小図を撮らせる（見えている行だけ：`want`）・見えなくなった（`unwant`）。枠がなければ null */
  want: ((index: number) => void) | null;
  unwant: ((index: number) => void) | null;
  setThumb: (key: string, png: string | null) => void;
  setMode: (mode: string) => void;
  /** 枠を作った：前の枠のスライドを、残さない */
  begin: (
    key: string,
    ctl: {
      go: (pos: SlidePos) => void;
      move: (dir: 'next' | 'prev') => void;
      want?: (index: number) => void;
      unwant?: (index: number) => void;
    },
  ) => void;
  publish: (rev: number, items: readonly SlideItem[]) => void;
  setPos: (cur: number, step: number) => void;
  /** この版のものを消す（枠を消すとき。別の版のものが、すでに入っていれば、残す） */
  clear: (key: string) => void;
}

const EMPTY = {
  rev: 0,
  items: [] as readonly SlideItem[],
  ready: false,
  cur: 0,
  step: 0,
  scrubbing: false,
  thumbs: {} as Readonly<Record<string, string | null>>,
};

/** スライドの置き場を 1 つ作る。画面の本文は `useSlides`（1 つ）。版を並べて比べる画面は、左右の枠ごとに作る（`compare/comparePage.ts`） */
export function createSlidesStore(): StoreApi<SlidesStore> {
  return createStore<SlidesStore>()((set) => ({
    key: null,
    active: false,
    ...EMPTY,
    mode: 'light',
    go: null,
    move: null,
    want: null,
    unwant: null,
    begin: (key, ctl) =>
      set({
        key,
        active: true,
        go: ctl.go,
        move: ctl.move,
        want: ctl.want ?? null,
        unwant: ctl.unwant ?? null,
        ...EMPTY,
      }),
    publish: (rev, items) =>
      set((s) => ({ rev, items, ready: true, cur: Math.min(s.cur, Math.max(0, items.length - 1)), step: 0 })),
    setScrubbing: (on) => set((s) => (s.scrubbing === on ? s : { scrubbing: on })),
    setPos: (cur, step) => set((s) => (s.cur === cur && s.step === step ? s : { cur, step })),
    setThumb: (key, png) => set((s) => (s.thumbs[key] === png ? s : { thumbs: { ...s.thumbs, [key]: png } })),
    setMode: (mode) => set((s) => (s.mode === mode ? s : { mode })),
    clear: (key) =>
      set((s) =>
        s.key === key ? { key: null, active: false, go: null, move: null, want: null, unwant: null, ...EMPTY } : s,
      ),
  }));
}

const main = createSlidesStore();

/** 画面の本文（スライド表示の枠）の、スライドの置き場。`useSlides(selector)`・`useSlides.getState()`・`useSlides.subscribe(...)` */
export const useSlides = Object.assign(<T>(selector: (s: SlidesStore) => T): T => useStore(main, selector), {
  getState: main.getState,
  setState: main.setState,
  subscribe: main.subscribe,
  getInitialState: main.getInitialState,
});
export const slidesStore: StoreApi<SlidesStore> = main;

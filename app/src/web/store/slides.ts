// スライド表示（F73）の、スライドの一覧と現在の位置の置き場（Zustand）：枠の `slides`・`slide-state`（`htmlpage/pageSlides.ts` が検査して、ここへ入れる）を、左のスライド一覧・操作帯・解説欄が読む。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：**書くのは `pageSlides.ts` だけ**・読むのは一覧・操作帯・解説欄だけ（`pageOutline.ts`・`pageSel.ts` と同じ流儀）。スライドの本体（HTML）は枠の中で、親は持てない。
// 現在の位置は、枠が持つ（truth）。ここは、**表示のための写し**：親は `go`（`goto` を頼む）で頼み、`slide-state` で確かめる（楽観的に、書き換えない）。
// ブラウザの状態は `store/` に置く（機能フォルダと層が、互いに import しない向きにする）。
import { create } from 'zustand';
import type { SlideItem, SlidePos } from '../../shared/slides';

interface SlidesStore {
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
  /** 枠を作った：前の枠のスライドを、残さない */
  begin: (key: string, ctl: { go: (pos: SlidePos) => void; move: (dir: 'next' | 'prev') => void }) => void;
  publish: (rev: number, items: readonly SlideItem[]) => void;
  setPos: (cur: number, step: number) => void;
  /** この版のものを消す（枠を消すとき。別の版のものが、すでに入っていれば、残す） */
  clear: (key: string) => void;
}

const EMPTY = { rev: 0, items: [] as readonly SlideItem[], ready: false, cur: 0, step: 0 };

export const useSlides = create<SlidesStore>()((set) => ({
  key: null,
  active: false,
  ...EMPTY,
  go: null,
  move: null,
  begin: (key, ctl) => set({ key, active: true, go: ctl.go, move: ctl.move, ...EMPTY }),
  publish: (rev, items) =>
    set((s) => ({ rev, items, ready: true, cur: Math.min(s.cur, Math.max(0, items.length - 1)), step: 0 })),
  setPos: (cur, step) => set((s) => (s.cur === cur && s.step === step ? s : { cur, step })),
  clear: (key) => set((s) => (s.key === key ? { key: null, active: false, go: null, move: null, ...EMPTY } : s)),
}));

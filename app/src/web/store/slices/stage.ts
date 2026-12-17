// スライス F：舞台（本文を窓いっぱいに見せる）の一時の状態。最大表示（F74：全ページ）・重ねて開いた欄・解説のシート・浮かぶカード。**保存しない**（再読み込みで通常へ戻る）。
// `ui.sideOpen`・`sideW`・`panelW` などの保存値は、**書き換えない**（最大表示は、CSS のクラスだけで、列の割り当てを上書きする：`styles/app.css` の最大表示のブロック）。
// 1 つの操作は 1 回の `set`。ほかのスライスの項目は、直接書かず、公開された「次の状態を返す関数」を合成する（`closeSideDrawerState`）。
// 比べる画面（C）が開くときは、最大表示を解く：`compare.ts` が、`leaveMax` を自分の `set` に合成する。
// スライドの絞り込み・概観・解説欄（`slideFilter`・`overview`・`notesOpen`）は、別のスライス（`deckUi.ts`）。
import type { StateCreator } from 'zustand';
import { hasMarks } from '../../../shared/boardMarks';
import type { UiStore } from '../createUi';
import { closeSideDrawerState } from './settings';

/** 最大表示で、重ねて開いている欄 */
export type MaxDrawer = 'side' | 'panel';

/** 最大表示の状態（`leaveMax` が戻すもの）。比べる画面などが開くとき、これだけを初期値にする */
export interface MaxState {
  /** 最大表示（左の一覧・右のコメント欄・上のバーを畳んで、本文を窓いっぱいに）。全ページ（Markdown・HTML ページ） */
  max: boolean;
  /** 最大表示で、本文の上に重ねて開いている欄（同時に開くのは 1 つ）。null：どちらも閉じている */
  drawer: MaxDrawer | null;
  /** 最大表示で、解説のシートを開いているか（スライドのあるページだけ） */
  notes: boolean;
  /** 最大表示で、その場で開いているスレッド（印・番号の丸を押した：浮かぶカード）。null：開いていない */
  pop: string | null;
  /** 最大表示で、浮かぶ入力カードを、閉じた入力欄の ID（入力欄そのものと下書きは残る：右の欄・通常へ戻った画面に出る）。null：閉じていない */
  composerHidden: number | null;
}

export interface StageState extends MaxState {
  /** ボードの書き込み（フォーカス）の view を開いているか（`board/BoardView.tsx` が入れる）：印のある入力欄を、浮かぶカードで出す（最大表示でなくても：`composerPopoverOn`） */
  drawView: boolean;
}

export interface StageActions {
  /** 最大表示に入る。版を並べて比べているときは、入らない（比べる画面は、窓の幅を要る） */
  enterMax: () => void;
  /** 通常へ戻る（欄・浮かぶカード・解説のシートも、しまう） */
  exitMax: () => void;
  /** 重ねて開く欄を、開く（もう開いていれば閉じる）。別の欄が開いていれば、そちらを閉じて開く。浮かぶスレッドは、閉じる */
  toggleDrawer: (which: MaxDrawer) => void;
  closeDrawer: () => void;
  setNotes: (on: boolean) => void;
  /** そのスレッドを、その場で開く（浮かぶカード）。最大表示のときだけ。重ねて開いた欄は、閉じる */
  openPop: (tid: string) => void;
  closePop: () => void;
  /** 浮かぶ入力カードを、閉じる（入力欄・下書きは残す）。入力欄がなければ、何もしない */
  hideComposerPopover: () => void;
  /** ボードの書き込みの view を、開いている・閉じた（`StageState.drawView`） */
  setDrawView: (on: boolean) => void;
}

export type StageSlice = StageState & StageActions;

/** 最大表示を解いた状態（次の状態だけを返す。比べる画面を開く操作が、自分の 1 回の `set` に合成する） */
export const leaveMax = (): MaxState => ({ max: false, drawer: null, notes: false, pop: null, composerHidden: null });

export function initialStage(): StageState {
  return { ...leaveMax(), drawView: false };
}

/**
 * 浮かぶ入力カードを、出しているか：最大表示で（ボードの書き込みの view〔`drawView`〕では、印のある入力欄だけ、最大表示でなくても）、入力欄が開いていて、そのカードを閉じていない・拡大表示が開いていない（入力欄は、ドックのもの）。
 * 右の欄は、出している間、入力欄を出さない（入力欄は、1 つだけ）
 */
export const composerPopoverOn = (
  s: Pick<UiStore, 'max' | 'composer' | 'composerHidden' | 'lightbox' | 'drawView'>,
): boolean =>
  (s.max || (s.drawView && hasMarks(s.composer?.anchor))) &&
  s.lightbox === null &&
  s.composer !== null &&
  s.composerHidden !== s.composer.id;

export const createStageSlice: StateCreator<UiStore, [], [], StageSlice> = (set) => ({
  ...initialStage(),

  enterMax: () => set((s) => (s.compare || s.max ? s : { ...leaveMax(), max: true, ...closeSideDrawerState() })),
  exitMax: () => set((s) => (s.max ? leaveMax() : s)),
  toggleDrawer: (which) => set((s) => (s.max ? { drawer: s.drawer === which ? null : which, pop: null } : s)),
  closeDrawer: () => set((s) => (s.drawer === null ? s : { drawer: null })),
  setNotes: (notes) => set((s) => (s.max && s.notes !== notes ? { notes } : s)),
  openPop: (tid) => set((s) => (s.max ? { pop: tid, drawer: null } : s)),
  closePop: () => set((s) => (s.pop === null ? s : { pop: null })),
  hideComposerPopover: () =>
    set((s) => (s.composer && s.composerHidden !== s.composer.id ? { composerHidden: s.composer.id } : s)),
  setDrawView: (drawView) => set((s) => (s.drawView === drawView ? s : { drawView })),
});

// 画面の広さ：左の一覧・右のコメントの幅の、上限・既定と、窓の幅の購読。
import { useSyncExternalStore } from 'react';
import { PANEL_DEFAULT, PANEL_MIN, SIDE_DEFAULT, SIDE_MAX, SIDE_MIN } from '../lib/storage';
import { useUi } from '../store/ui';

/** 左の一覧の既定の幅（CSS の --side-w の既定。〜900px は 168px：そこでは、自動で隠れている）と、本文の領域に残す最小の幅。取っ手で変えられる範囲は `SIDE_MIN`〜`SIDE_MAX` */
export const SIDE_W = SIDE_DEFAULT;
export const SIDE_W_NARROW = 168;
export const DOC_MIN = 360;
/** 狭い窓（CSS の `@media (max-width: 900px)` と同じ）：右の幅の下限を下げ、本文の領域を、広く残す */
export const NARROW_MAX = 900;
export const PANEL_MIN_NARROW = 220;
export const DOC_MIN_NARROW = 400;
/**
 * 1100px 以下の窓では、左の一覧を、自動で隠す（保存した sideOpen は、書き換えない）：半画面（720〜1100px）で、本文が読める幅を残すため
 * （左の一覧 230 と右のコメント 380 を並べると、1100px で本文が 490px・900px で 400px しかなかった。0.28.0 で、隠す境界を、788px 未満から、1100px 以下に上げた）。
 * 隠している間は、☰ で、本文の上に重ねて出せる（ドロワー）。1101px からは、保存した開閉
 */
export const SIDE_AUTO_HIDE_BELOW = 1101;
/** この幅以下の窓では、右のコメントの既定の幅を、細くする（本文を広く残す）。利用者が取っ手で決めた幅は、そのまま（`effectiveSavedWidth`） */
export const PANEL_NARROW_BELOW = 1101;
export const PANEL_DEFAULT_NARROW = 280;
/** 矢印キーの、1 回の変化量 */
export const KEY_STEP = 24;

export const isNarrow = (innerWidth: number): boolean => innerWidth <= NARROW_MAX;
export const sideAutoHidden = (innerWidth: number): boolean => innerWidth < SIDE_AUTO_HIDE_BELOW;

/** 左の一覧を、本文の列の横に並べているか：保存した開閉。ただし、自動で隠す窓（1100px 以下）では、並べない */
export function sideShown(sideOpen: boolean, innerWidth: number): boolean {
  return sideOpen && !sideAutoHidden(innerWidth);
}

/** 左の一覧を、本文の上に重ねて（ドロワー）出しているか：自動で隠す窓で、☰ で出したとき */
export function drawerOpen(narrowSideOpen: boolean, innerWidth: number): boolean {
  return narrowSideOpen && sideAutoHidden(innerWidth);
}

/** 右の幅の下限：広い窓は PANEL_MIN（280）・狭い窓（〜900px）は 220 */
export function panelMin(innerWidth: number): number {
  return isNarrow(innerWidth) ? PANEL_MIN_NARROW : PANEL_MIN;
}

/**
 * 右の幅の上限：窓の 70%。ただし、左の一覧（出していれば。幅 `sideW`：既定は 230〔狭い窓は 168〕）と合わせて、本文の領域が、広い窓は 360px・狭い窓は 400px 以上、残る幅まで。下限は panelMin
 */
export function panelMax(shown: boolean, innerWidth: number, sideW?: number): number {
  const narrow = isNarrow(innerWidth);
  const side = shown ? (sideW ?? (narrow ? SIDE_W_NARROW : SIDE_W)) : 0;
  const docMin = narrow ? DOC_MIN_NARROW : DOC_MIN;
  return Math.max(panelMin(innerWidth), Math.min(Math.floor(innerWidth * 0.7), innerWidth - side - docMin));
}

/** 実際に使う幅：覚えている幅（下限 min。既定は PANEL_MIN）を、上限で抑える。覚えている幅は、書き換えない */
export function panelWidth(saved: number, max: number, min: number = PANEL_MIN): number {
  return Math.min(Math.max(min, Number(saved) || min), max);
}

/**
 * 覚えている幅のうち、窓の幅に応じて使う値：1100px 以下で、利用者が決めていない（`user` が false）なら、細い既定（280）。
 * 利用者が決めた幅は、取っ手でちょうど既定と同じ値（380）にしたときも、そのまま（値でなく、印で決める）。印のない保存（古い版）の、380 は、既定のまま。
 */
export function effectiveSavedWidth(saved: number, innerWidth: number, user: boolean): number {
  return innerWidth < PANEL_NARROW_BELOW && !user && Number(saved) === PANEL_DEFAULT ? PANEL_DEFAULT_NARROW : saved;
}

/** 取っ手の「もとの幅」（ダブルクリック）：窓の幅に応じた既定（1100px 以下は 280・それより広ければ 380）。狭い窓（〜900px）の取っ手は、保存した幅に印を付けられないので、この値を、その窓の間だけ使う */
export const defaultPanelWidth = (innerWidth: number): number =>
  innerWidth < PANEL_NARROW_BELOW ? PANEL_DEFAULT_NARROW : PANEL_DEFAULT;

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};
const innerWidth = (): number => window.innerWidth;

/**
 * 左の一覧の幅の上限：窓 − 右の幅 − 本文の最小（360）、ただし `SIDE_MAX`（480）まで。下限は `SIDE_MIN`。右のコメントの幅が優先（窓を狭めたとき、先に縮むのは左の一覧：保存した幅は、書き換えない）。
 * 右の幅の上限（`panelMax`）は、左を既定（230）以下として数えるので、既定の幅の左の一覧は、いつも収まる
 */
export const sideMax = (innerWidth: number, panelW: number): number =>
  Math.max(SIDE_MIN, Math.min(SIDE_MAX, innerWidth - DOC_MIN - panelW));

/** 実際に使う左の幅：覚えている幅を、下限・上限で抑える。覚えている幅は、書き換えない */
export const sideWidth = (saved: number, max: number): number => Math.min(Math.max(SIDE_MIN, saved), max);

/**
 * 右の幅（`panelSaved`：覚えている幅）と、左の幅（`savedSide`）の、実際の値。**右の幅は、左の一覧を既定（230）以下として数えて抑える**：左を広げても、右は動かない。左は、残りに収まる（`sideMax`）。
 * `shown` が false なら、左は 0（並べていない）。`sideMax`：左の取っ手の上限
 */
export function sideLayout(
  shown: boolean,
  innerWidth: number,
  panelSaved: number,
  savedSide: number,
): { w: number; side: number; sideMax: number } {
  const w = panelWidth(panelSaved, panelMax(shown, innerWidth, Math.min(savedSide, SIDE_W)), panelMin(innerWidth));
  const upper = sideMax(innerWidth, w);
  return { w, side: shown ? sideWidth(savedSide, upper) : 0, sideMax: upper };
}
/** いまの右の幅・下限・上限と、左の一覧の出し方・幅（窓の大きさ・左の一覧の開閉で変わる）。狭い窓の取っ手の幅は、保存せず、ここだけで使う */
export function usePanelGeometry(): {
  w: number;
  min: number;
  max: number;
  /** 左の一覧を、本文の列の横に並べている */
  sideShown: boolean;
  /** 左の一覧の、いまの幅（並べていないときは 0）・その下限・上限 */
  side: number;
  sideMin: number;
  sideMax: number;
  /** 左の一覧を、本文の上に重ねて出している（ドロワー） */
  drawer: boolean;
  /** 自動で隠す窓（1100px 以下） */
  autoHidden: boolean;
  /** 狭い窓（〜900px） */
  narrow: boolean;
} {
  const width = useSyncExternalStore(subscribe, innerWidth);
  const sideOpen = useUi((s) => s.ui.sideOpen);
  const narrowSideOpen = useUi((s) => s.narrowSideOpen);
  const savedSide = useUi((s) => s.ui.sideW);
  const narrow = isNarrow(width);
  // 狭い窓（〜900px）で、取っ手で変えた幅（その窓の間だけ）は、いつも、利用者が決めた幅
  const saved = useUi((s) => (narrow && s.panelWNarrow !== null ? s.panelWNarrow : s.ui.panelW));
  const user = useUi((s) => (narrow && s.panelWNarrow !== null) || s.ui.panelUser);
  const shown = sideShown(sideOpen, width);
  const min = panelMin(width);
  const { w, side, sideMax: sideUpper } = sideLayout(shown, width, effectiveSavedWidth(saved, width, user), savedSide);
  return {
    w,
    min,
    // 取っ手で広げられる上限は、いまの左の幅を引いたもの
    max: panelMax(shown, width, side),
    sideShown: shown,
    side,
    sideMin: SIDE_MIN,
    sideMax: sideUpper,
    drawer: drawerOpen(narrowSideOpen, width),
    autoHidden: sideAutoHidden(width),
    narrow,
  };
}

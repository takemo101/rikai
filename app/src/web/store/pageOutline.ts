// 完全な HTML のページの、左の目次（F61）の見出しの置き場（Zustand）：枠の文字の索引（`PageDoc.headings`）から、`htmlpage/pageOutline.ts` が作った見出しを、目次（`layout/Outline.tsx`）が読む。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：書くのは、枠 1 つぶんの土台（`htmlpage/pageAids.ts`）だけ・読むのは目次だけ。位置（`DocModel.locs`）とは別（見出しは、コメントではない）。
// ブラウザの状態は `store/` に置く（機能フォルダと層が、互いに import しない向きにする）。
import { create } from 'zustand';

/**
 * 目次の見出し（枠の中）。`layout/outlineHeadings.ts` の `Heading` と同じ形（`scrollBy`・`fitted` は、枠の見出しでは、いつもある）。
 * `at`：文字の索引のオフセット（見える形。`sectionCountsAt` が、コメントの位置〔`ThreadLoc.order`〕と並べる）
 */
export interface PageOutlineHeading {
  level: 1 | 2 | 3;
  text: string;
  /** 見出しの上端（画面の座標）。測れないときは NaN */
  top(): number;
  /** 枠が窓の高さに固定されているとき、枠の中の文書を `dy`（画面の px）スクロールして true。固定していなければ false */
  scrollBy(dy: number): boolean;
  /** 枠が窓の高さに固定されているか */
  fitted(): boolean;
  at: number;
}

interface PageOutlineStore {
  /** どの版の本文か（`View.key`）。目次は、いまの版のものだけを読む（別のページの見出しを、出さない） */
  key: string | null;
  headings: readonly PageOutlineHeading[];
  /** 見出しの矩形が測り直された回数（`top()` の答えが変わった：目次が、読んでいる見出しを測り直す） */
  tick: number;
  publish: (key: string, headings: readonly PageOutlineHeading[]) => void;
  touch: () => void;
  /** この版のものを消す（枠を消すとき。別の版のものが、すでに入っていれば、残す） */
  clear: (key: string) => void;
}

export const usePageOutline = create<PageOutlineStore>()((set) => ({
  key: null,
  headings: [],
  tick: 0,
  publish: (key, headings) => set((s) => ({ key, headings, tick: s.tick + 1 })),
  touch: () => set((s) => ({ tick: s.tick + 1 })),
  clear: (key) => set((s) => (s.key === key ? { key: null, headings: [], tick: s.tick + 1 } : s)),
}));

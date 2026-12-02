// 枠の中で、利用者が文を選んだ（検査済み）：入口のバー（`interact/ActionBar.tsx`）が、これを見て、「コメント」を出す。
// 本文（Markdown）の選択は、画面の `mouseup`・`getSelection()` で読める。枠の中の選択は、別の文書なので読めない：枠の橋が送る `selection`（`htmlpage/pageComments.ts` が検査して、ここへ入れる）。
// 置き場の理由：書くのは `htmlpage/pageComments.ts` だけ・読むのは `interact/ActionBar.tsx` だけ（ブラウザの状態は `store/` に置く：機能フォルダを import しない向きにするため）。
import { create } from 'zustand';
import type { Anchor } from '../../shared/types';

/** 選んだ文：アンカーと、バーを出す位置（画面の座標。本文の選択と同じ決め方：矩形の右端 +24・上端 −38） */
export interface PageSel {
  anchor: Anchor;
  right: number;
  top: number;
}

interface PageSelStore {
  /** 選んでいる文。選びが外れた・枠を消した間は null */
  sel: PageSel | null;
  show: (sel: PageSel) => void;
  clear: () => void;
}

export const usePageSel = create<PageSelStore>()((set) => ({
  sel: null,
  show: (sel) => set({ sel }),
  clear: () => set((s) => (s.sel ? { sel: null } : s)),
}));

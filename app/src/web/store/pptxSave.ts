// 「PowerPoint で保存」（F75）の進み具合の置き場（Zustand）：作っている最中だけ `run` がある。書くのは `layout/pptxSave.ts`（`startPptxSave`）だけ・読むのは、ボタン（`layout/SavePptx.tsx`）と進み具合の表示（`PptxProgress`）。
// 置き場の理由：ボタンは 2 か所（上のバー・狭い窓の「表示」のメニュー）にあり、進み具合の表示は別の場所（画面の隅）：どれも、同じ 1 つの実行を、見る。実行は、ボタンの部品が消えても（メニューが閉じても）、続く。
// ブラウザの状態は `store/` に置く（機能フォルダと層が、互いに import しない向きにする）。
import { create } from 'zustand';

export interface PptxRun {
  /** いま撮っているスライド（1 始まり）・全体の枚数 */
  current: number;
  total: number;
  /** やめる（中止の合図を送る：撮っている最中の 1 枚は、すぐ解く） */
  cancel: () => void;
}

interface PptxSaveStore {
  /** 作っている最中の実行（なければ null）。同時に 1 つだけ */
  run: PptxRun | null;
  begin: (total: number, cancel: () => void) => void;
  progress: (current: number, total: number) => void;
  end: () => void;
}

export const usePptxSave = create<PptxSaveStore>()((set) => ({
  run: null,
  begin: (total, cancel) => set({ run: { current: 1, total, cancel } }),
  progress: (current, total) => set((s) => (s.run ? { run: { ...s.run, current, total } } : s)),
  end: () => set({ run: null }),
}));

// 「PDF で保存」（F76）の状態の置き場（Zustand）：印刷の枠を作ってから、片付くまで、`run` がある。書くのは `layout/pdfSave.ts`（`startPdfSave`）だけ・読むのは、ボタン（`layout/SavePdf.tsx`）と「印刷の画面を開きました」の表示（`SavePdf` の中の `#pdf-opened`）。
// 置き場の理由：ボタンは 2 か所（上のバー・狭い窓の「表示」のメニュー）にあり、表示は別の場所（画面の隅）：どれも、同じ 1 つの実行を見る。実行は、メニューが閉じても続く。
import { create } from 'zustand';

export interface PdfRun {
  /** `building`＝枠を作って、印刷の画面が出るのを待っている（ボタンは `aria-busy`）・`open`＝印刷の画面が出た（`afterprint` を待つ：「閉じる」が残る） */
  phase: 'building' | 'open';
  /** 枠を片付ける（やめる） */
  cancel: () => void;
  /** 資料のスクリプトを、取り除いた（印刷では動かさない）：札で、知らせる */
  scripts: boolean;
}

interface PdfSaveStore {
  /** 実行中のもの（なければ null）。同時に 1 つだけ */
  run: PdfRun | null;
  begin: (cancel: () => void, scripts: boolean) => void;
  opened: () => void;
  end: () => void;
}

export const usePdfSave = create<PdfSaveStore>()((set) => ({
  run: null,
  begin: (cancel, scripts) => set({ run: { phase: 'building', cancel, scripts } }),
  opened: () => set((s) => (s.run ? { run: { ...s.run, phase: 'open' } } : s)),
  end: () => set({ run: null }),
}));

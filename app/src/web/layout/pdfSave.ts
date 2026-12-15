// 「PDF で保存」（F76）を、始める（React の外：ボタンは 2 か所〔上のバー・狭い窓の「表示」のメニュー〕にあり、どちらも、ここを呼ぶ）。
// いま見ているスライドのあるページ（deck）の、いまの版を、**「HTML を保存」と同じ書き出し**（`doc/export/exportPdf.ts`）にして、**隔離した使い捨ての枠**（`doc/export/printFrame.ts`）に入れ、枠の中から、ブラウザの印刷の画面を開かせる。
// 利用者が、送信先を「PDF に保存」にする（文字は選べる・検索できる PDF：画像ではない）。**ファイルは、ブラウザが作る**：ここでは、保存しない。
// 同時に 1 つ（`store/pdfSave.ts` に実行があれば、始めない）。失敗は、エラーのトースト（組み立ての失敗・印刷の画面が出なかった）。印刷の画面が閉じたら、何も言わない（ブラウザの画面が、結果を見せている）。
import { exportFailureMessage } from '../doc/export/exportCommon';
import { exportPdfDocument } from '../doc/export/exportPdf';
import { openPrintFrame } from '../doc/export/printFrame';
import { FLOW_NO_OTHER_EXPORT, PDF_PRINT_BLOCKED, PDF_SAVE_FAILED, PDF_SCRIPTS_NOT_RUN } from '../lib/messages';
import { isFlowPage, type View } from '../lib/view';
import { usePdfSave } from '../store/pdfSave';
import { toast } from '../store/ui';

/** 保存を始める（`source`：いま見ている版の HTML のソース）。すでに実行中なら、何もしない */
export function startPdfSave(view: View, source: string): void {
  const store = usePdfSave.getState();
  if (store.run) return;
  if (isFlowPage(view)) {
    toast(FLOW_NO_OTHER_EXPORT, true); // フロー（F77）は、スライドではない：ボタンは出さない。始められたときの案内
    return;
  }
  let doc: { html: string; removed: number };
  try {
    doc = exportPdfDocument(view, source);
  } catch (e) {
    toast(exportFailureMessage(e, PDF_SAVE_FAILED), true);
    return;
  }
  // `onBegin`（印刷の画面が出た）は、`session.done` の前に来うる：置き場の `run` は、すぐ下で、同じ同期の流れの中で作る（`opened` は、`run` があるときだけ効く）
  const session = openPrintFrame(doc.html, { onBegin: () => usePdfSave.getState().opened() });
  if (!session) return; // 枠が、すでにある（別の経路で作られた）：作らない
  store.begin(session.cancel, doc.removed > 0);
  // 資料のスクリプトを取り除いたときだけ、印刷の前に、知らせる（スクリプトで描く資料は、空白になりうる）
  if (doc.removed > 0) toast(PDF_SCRIPTS_NOT_RUN);
  void session.done.then((result) => {
    usePdfSave.getState().end();
    if (result === 'blocked') toast(PDF_PRINT_BLOCKED, true);
  });
}

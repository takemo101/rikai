// 「PDF で保存」（F76。上のバー `#top`。「HTML を保存」の隣）：スライドのあるページ（deck）の、いま見ている版を、ブラウザの**印刷の画面**から、PDF として保存する（利用者が、送信先を「PDF に保存」にする：文字は選べる・検索できる。1 スライドが 1 ページ）。
// 書き出した HTML（`doc/export/exportPdf.ts`）を、**隔離した使い捨ての枠**（`doc/export/printFrame.ts`）で印刷させる：始め方・失敗は `layout/pdfSave.ts`。コメントは含まない。
// スライドのあるページを見ているときだけ出す（ソースの字句の検査 `hasDeck`：「HTML のソースを保存」を隠す条件〔`TopBar.tsx`〕と同じ）。並べて比べる画面では出さない（`SaveHtml` と同じ）。
// **狭い窓（≤ 560px）では、上のバーに置かず、「表示」のメニューの中のボタンにする**（`ViewMenu`：「PowerPoint で保存」と同じ流儀）。押せない間（印刷の枠を作っている・印刷の画面を開いている）は `disabled`・作っている間は `aria-busy`。
// 印刷の画面が出たあとは、「印刷の画面を開きました」の札（`#pdf-opened`）を出す：`afterprint` を出さない環境でも、「閉じる」で、枠を片付けられる。
import { FileDown, X } from 'lucide-react';
import { PDF_OPENED, PDF_SCRIPTS_NOTE } from '../lib/messages';
import { usePdfSave } from '../store/pdfSave';
import { busyOf, type ExportButton } from './exportButton';

export function SavePdf({ pdf }: { pdf: ExportButton }) {
  const run = usePdfSave((s) => s.run);
  return (
    <>
      {pdf.show ? (
        <button
          type="button"
          id="btn-save-pdf"
          className="iconbtn"
          title={pdf.title}
          aria-label="PDF で保存"
          aria-busy={busyOf(pdf)}
          disabled={pdf.running}
          onClick={pdf.start}
        >
          <FileDown aria-hidden="true" focusable="false" />
        </button>
      ) : null}
      {run?.phase === 'open' ? (
        <div id="pdf-opened" role="status">
          <span>
            {PDF_OPENED}
            {run.scripts ? PDF_SCRIPTS_NOTE : ''}
          </span>
          <button
            type="button"
            className="ghost small pdf-close"
            aria-label="印刷の画面の案内を閉じる"
            title="案内を閉じます（開いている印刷の画面も、閉じます）"
            onClick={run.cancel}
          >
            <X aria-hidden="true" focusable="false" />
            閉じる
          </button>
        </div>
      ) : null}
    </>
  );
}

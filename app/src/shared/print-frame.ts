// 「PDF で保存」（F76）の、印刷用の使い捨ての枠の契約：画面（`web/doc/export/printFrame.ts`）と、枠の中の文書（`server/appframe-print.ts`：`/appframe/print`）が、同じ値・同じ形を使う。DOM に触れない純粋なものだけ。
//
// なぜ、枠の文書を、サーバーが配るのか：画面の CSP（`server/app.ts` の `indexCsp`：`script-src 'self'`）は、`srcdoc`・`blob:`・`data:` の枠に**引き継がれる**（実測：Chrome 150。インラインのスクリプトが止まる）。
// 書き出した HTML（スライドの実行部・印刷の CSS を動かす）も、`window.print()` を呼ぶ小さな実行部も、インラインのスクリプトなので、`srcdoc` では動かない。画面の CSP を緩めずに動かせる枠は、
// **自分の CSP を持つ URL の文書**だけ：`/appframe/print`（`frame-src http://<host>/appframe/` の下）。中身（書き出した HTML）は、**画面が `postMessage` で渡す**（サーバーは、資料を読まない・解析しない）。
//
// やり取り（`{ __rikai: 1, type, … }`。枠のオリジンは `null`：送り先は `'*'`・受け側は `e.source` と形で検査する）：
//   枠 → 画面：`print-ready`（受け口ができた）・`print-begin`（`beforeprint`：印刷の画面を出す）・`print-end`（`afterprint`：閉じた）・`print-returned`（`window.print()` が返った）。内容のない知らせだけ（`parsePrintEvent`）
//   画面 → 枠：`print-doc { html }`（書き出した HTML：1 回だけ）
import { parseBare } from './frame-check';

/** 印刷用の枠の文書の置き場（`server/app.ts`）。`indexCsp` の `frame-src http://<host>/appframe/` の下：画面の CSP を変えずに、枠として入れられる */
export const PRINT_FRAME_PATH = '/appframe/print';

/** 枠 → 画面の知らせの型（4 つだけ。内容を持たない） */
export const PRINT_EVENTS = ['print-ready', 'print-begin', 'print-end', 'print-returned'] as const;
export type PrintEvent = (typeof PRINT_EVENTS)[number];

/** 画面 → 枠：書き出した HTML を運ぶ知らせの型 */
export const PRINT_DOC_TYPE = 'print-doc';

/** 枠から来た値を検査する：4 つの知らせのどれかなら、その型。それ以外（余分なキー・別の型・配列・null）は null */
export function parsePrintEvent(data: unknown): PrintEvent | null {
  for (const type of PRINT_EVENTS) if (parseBare(data, type)) return type;
  return null;
}

/** 画面 → 枠：書き出した HTML を渡す知らせ */
export const printDocMessage = (html: string): { __rikai: 1; type: typeof PRINT_DOC_TYPE; html: string } => ({
  __rikai: 1,
  type: PRINT_DOC_TYPE,
  html,
});

/** 画面が、印刷の画面が出るのを待つ上限（ms）：枠の作成から、`print-begin`・`print-end` のどちらかが来るまで。来なければ、ブラウザが印刷を止めた（`window.print()` を無視した）とみなす */
export const PRINT_BEGIN_MS = 10_000;
/** `window.print()` が返ってから、`afterprint` が来なくても、枠を片付けるまで（ms）。`afterprint` を出さない環境の取りこぼしの保険 */
export const PRINT_KEEP_MS = 60_000;

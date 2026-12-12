// 「PDF で保存」（F76）の、印刷用の使い捨ての枠の契約：画面（`web/doc/export/printFrame.ts`）と、枠の中の文書（`server/appframe-print.ts`：`/appframe/print`）が、同じ値・同じ形を使う。DOM に触れない純粋なものだけ。
//
// なぜ、枠の文書を、サーバーが配るのか：画面の CSP（`server/app.ts` の `indexCsp`：`script-src 'self'`）は、`srcdoc`・`blob:`・`data:` の枠に**引き継がれる**（実測：Chrome 150。インラインのスクリプトが止まる）。
// 書き出した HTML（スライドの実行部・印刷の CSS を動かす）も、`window.print()` を呼ぶ小さな実行部も、インラインのスクリプトなので、`srcdoc` では動かない。画面の CSP を緩めずに動かせる枠は、
// **自分の CSP を持つ URL の文書**だけ：`/appframe/print`（`frame-src http://<host>/appframe/` の下）。中身（書き出した HTML）は、**画面が `postMessage` で渡す**（サーバーは、資料を読まない・解析しない）。
//
// やり取り（`{ __rikai: 1, type, … }`。枠のオリジンは `null`：送り先は `'*'`・受け側は `e.source` と形で検査する）：
//   枠 → 画面：`print-ready`（受け口ができた）・`print-call`（`window.print()` を呼ぶ直前：読み込みが終わった）・`print-begin`（`beforeprint`：印刷の画面を出す）・`print-end`（`afterprint`：閉じた）・`print-returned`（`window.print()` が返った）。内容のない知らせだけ（`parsePrintEvent`）。
//   **各知らせは、1 つの枠で 1 回だけ効く**（画面が、2 回目以降を、見張りの延長に使わない）。枠の中で動くのは、こちらの実行部と、資料から**取り除いたあとの**静的な文書だけ（`web/doc/export/printInert.ts`）：偽造は、資料からは、できない
//   画面 → 枠：`print-doc { html }`（書き出した HTML：1 回だけ）
import { parseBare } from './frame-check';

/** 印刷用の枠の文書の置き場（`server/app.ts`）。`indexCsp` の `frame-src http://<host>/appframe/` の下：画面の CSP を変えずに、枠として入れられる */
export const PRINT_FRAME_PATH = '/appframe/print';

/** 枠 → 画面の知らせの型（5 つだけ。内容を持たない） */
export const PRINT_EVENTS = ['print-ready', 'print-call', 'print-begin', 'print-end', 'print-returned'] as const;
export type PrintEvent = (typeof PRINT_EVENTS)[number];

/** 画面 → 枠：書き出した HTML を運ぶ知らせの型 */
export const PRINT_DOC_TYPE = 'print-doc';

/** 枠から来た値を検査する：5 つの知らせのどれかなら、その型。それ以外（余分なキー・別の型・配列・null）は null */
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

// 時間（ms）。**段ごとの見張り**（読み込みの重さを、誤報にしない）と、**枠の寿命の上限**（見張りを、偽の知らせで延ばし続けられない）。
/** 枠の作成から `print-ready` まで（枠の文書は、定数の小さなもの） */
export const PRINT_READY_MS = 10_000;
/** `print-ready` から `print-call` まで（書き出した HTML を渡し、入れ、読み込み・フォントを待つ：重いデッキ向けに、長く取る） */
export const PRINT_LOAD_MS = 60_000;
/** `print-call` から `print-begin`・`print-end` のどちらかまで：来なければ、ブラウザが印刷を止めた（`window.print()` を無視した）とみなす */
export const PRINT_BEGIN_MS = 10_000;
/** `window.print()` が返ってから、`afterprint` が来なくても、枠を片付けるまで。`afterprint` を出さない環境の取りこぼしの保険 */
export const PRINT_KEEP_MS = 60_000;
/** 枠の寿命の上限（作成から `print-begin` まで） */
export const PRINT_LIFE_MS = 5 * 60_000;
/** `print-begin`（印刷の画面を出した）から、枠を、必ず片付けるまで。利用者が、印刷の画面を開いたまま、設定を選ぶ時間：短くすると、開いている印刷の画面を壊す恐れがある（実際の印刷の画面は、自動で確かめられない） */
export const PRINT_OPEN_MS = 10 * 60_000;

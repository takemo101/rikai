// 「PDF で保存」（F76）が印刷する文書：スライドのあるページ（deck）の、いま見ている版を、**「HTML を保存」と同じ書き出し**（`exportStandaloneHtml`：CSP の `<meta>`・スライドの実行部・印刷の CSS〔`@page` 1920×1080・1 スライド 1 ページ〕・検査）にして、
// ①印刷の画面の既定のファイル名になる `<title>`（`<トピック>-<ページ>-v<版>`）に差し替え、②**資料の JavaScript を、すべて取り除く**（`printInert.ts`：印刷の枠は `allow-modals` つき）。PDF 自体は作らない（ブラウザの印刷の画面が作る：文字は選べる・検索できる）。
// 印刷する枠は `printFrame.ts`・始め方は `layout/pdfSave.ts`。
import { hasDeck } from '../../../shared/deck-scan';
import { fileStem } from '../../lib/download';
import type { View } from '../../lib/view';
import { assertExportable, ExportError } from './exportCommon';
import { standaloneHtml } from './exportPage';

const NOT_DECK = 'スライドのあるページだけ、PDF で保存できます';

/**
 * 印刷する文書の文字列：`exportStandaloneHtml` と**同じ書き出し・同じ検査・同じ上限**（ファイルにはせず、文字列で返す：検査のためだけの `Blob` は作らない）。違いは 2 つ：
 *   - `<title>` を `title` に置き換える（資料自身の `<title>` に勝つ。Chrome は、印刷する文書の `<title>` を、「PDF に保存」の既定のファイル名にする）
 *   - **資料の JavaScript を、すべて取り除く**（`printInert.ts`：印刷の枠は `allow-modals` つきなので、資料の JS を動かさない）。取り除いたあと、解釈し直して検査する：1 つでも残れば、`ExportError`。`removed`：取り除いた、動かすものの数
 * スライドのあるページ（`hasDeck`）だけ。そうでなければ、作る前に `ExportError`
 */
function exportStandaloneText(view: View, source: string, title: string): { html: string; removed: number } {
  if (!hasDeck(source)) throw new ExportError(NOT_DECK);
  const { html, problems, removed } = standaloneHtml(view, source, { title, inert: true });
  assertExportable(html, problems);
  return { html, removed };
}

/**
 * 印刷する文書（HTML の文字列）・その `<title>`・取り除いた、資料の「動かすもの」の数（`removed`：スクリプト・`on*`・実行できる URL）。
 * スライドのあるページでない・検査に通らない（資料の JS が、取り除いたあとにも残る）・大きすぎる、ときは `ExportError`（印刷しない）
 */
export function exportPdfDocument(view: View, source: string): { html: string; title: string; removed: number } {
  const title = fileStem(view.slug, view.page, view.version);
  return { ...exportStandaloneText(view, source, title), title };
}

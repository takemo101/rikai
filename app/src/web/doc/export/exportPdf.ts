// 「PDF で保存」（F76）が印刷する文書：スライドのあるページ（deck）の、いま見ている版を、**「HTML を保存」と同じ書き出し**（`exportStandaloneHtml`：CSP の `<meta>`・スライドの実行部・印刷の CSS〔`@page` 1920×1080・1 スライド 1 ページ〕・検査）にして、
// ①印刷の画面の既定のファイル名になる `<title>`（`<トピック>-<ページ>-v<版>`）に差し替え、②**資料の JavaScript を、すべて取り除く**（`printInert.ts`：印刷の枠は `allow-modals` つき）。PDF 自体は作らない（ブラウザの印刷の画面が作る：文字は選べる・検索できる）。
// 印刷する枠は `printFrame.ts`・始め方は `layout/pdfSave.ts`。
import { pdfTitle } from '../../lib/download';
import type { View } from '../../lib/view';
import { exportStandaloneText } from './exportPage';

/**
 * 印刷する文書（HTML の文字列）・その `<title>`・取り除いた、資料の「動かすもの」の数（`removed`：スクリプト・`on*`・実行できる URL）。
 * スライドのあるページでない・検査に通らない（資料の JS が、取り除いたあとにも残る）・大きすぎる、ときは `ExportError`（印刷しない）
 */
export function exportPdfDocument(view: View, source: string): { html: string; title: string; removed: number } {
  const title = pdfTitle(view.slug, view.page, view.version);
  return { ...exportStandaloneText(view, source, title), title };
}

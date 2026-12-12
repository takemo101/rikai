// 「PDF で保存」（F76）が印刷する文書：スライドのあるページ（deck）の、いま見ている版を、**「HTML を保存」と同じ書き出し**（`exportStandaloneHtml`：CSP の `<meta>`・スライドの実行部・印刷の CSS〔`@page` 1920×1080・1 スライド 1 ページ〕・検査）にして、
// 印刷の画面の既定のファイル名になる `<title>`（`<トピック>-<ページ>-v<版>`）だけを、差し替える。PDF 自体は作らない（ブラウザの印刷の画面が作る：文字は選べる・検索できる）。印刷する枠は `printFrame.ts`・始め方は `layout/pdfSave.ts`。
import { pdfTitle } from '../../lib/download';
import type { View } from '../../lib/view';
import { exportStandaloneText } from './exportPage';

/** 印刷する文書（HTML の文字列）と、その `<title>`。スライドのあるページでない・検査に通らない・大きすぎる、ときは `ExportError`（印刷しない） */
export function exportPdfDocument(view: View, source: string): { html: string; title: string } {
  const title = pdfTitle(view.slug, view.page, view.version);
  return { html: exportStandaloneText(view, source, title), title };
}

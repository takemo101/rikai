// @vitest-environment jsdom
// 「PDF で保存」（F76）が印刷する文書（`exportPdfDocument`）：**「HTML を保存」と同じ書き出し**（`exportStandaloneHtml`：CSP の `<meta>`・スライドの実行部・印刷の CSS・検査）に、
// 印刷の画面の既定のファイル名になる `<title>`（`<トピック>-<ページ>-v<版>`：保存の名前の規則）だけを足したもの。スライドのあるページ（deck）だけ。
// 印刷の CSS（1 スライド 1 ページ・色を出す）は、実際の Chrome の `page.pdf()` で確かめる（`e2e/slide-pdf.spec.ts`）。
import { describe, expect, test } from 'vitest';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { exportStandaloneHtml } from '../../../src/web/doc/export/exportPage';
import { exportPdfDocument } from '../../../src/web/doc/export/exportPdf';
import { auditStandaloneExport, STANDALONE_DECK_STYLE } from '../../../src/web/doc/export/exportStandaloneDoc';
import type { View } from '../../../src/web/lib/view';

const DECK = `<!doctype html><html><head><meta charset="utf-8"><title>資料の題</title><style>body{background:#fff}</style></head><body>
<section class="slide" id="a"><h2>一</h2></section>
<section class="slide" id="b"><h2>二</h2></section>
</body></html>`;
const viewOf = (slug: string, page: string, version: number, title = 'ページ名'): View =>
  ({ slug, page, version, pages: { [page]: { title, kind: 'html' } } }) as unknown as View;

const titleOf = (html: string): string => new DOMParser().parseFromString(html, 'text/html').title;

describe('exportPdfDocument', () => {
  test('`<title>` は `<トピック>-<ページ>-v<版>`（保存の名前の規則：root のページは、ページ名を省く）。資料自身の `<title>` に勝つ', () => {
    expect(titleOf(exportPdfDocument(viewOf('my-topic', 'plan', 3), DECK).html)).toBe('my-topic-plan-v3');
    expect(exportPdfDocument(viewOf('my-topic', 'plan', 3), DECK).title).toBe('my-topic-plan-v3');
    expect(titleOf(exportPdfDocument(viewOf('t', 'root', 12), DECK).html)).toBe('t-v12');
    // 名前に使えない文字は、保存の名前と同じ規則で `-` に（パス区切り・非 ASCII・空白）
    expect(exportPdfDocument(viewOf('a/b', '日本 語', 1), DECK).title).toBe('a-b-page-v1');
  });

  test('資料に `<title>` がなくても、`<title>` は 1 つ。`<head>` の最初の子は、CSP の `<meta>`（書き出しと同じ）', () => {
    const none = DECK.replace(/<title>.*?<\/title>/, '');
    const { html } = exportPdfDocument(viewOf('t', 'p', 2), none);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('title')).toHaveLength(1);
    expect(doc.title).toBe('t-p-v2');
    expect(doc.head.firstElementChild?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
  });

  test('書き出しの検査（`auditStandaloneExport`）に通り、「HTML を保存」の書き出しと、`<title>` 以外は同じ', async () => {
    const view = viewOf('t', 'p', 1);
    const { html } = exportPdfDocument(view, DECK);
    expect(auditStandaloneExport(html, false, true)).toEqual([]);
    const saved = await exportStandaloneHtml(view, DECK).blob.text();
    expect(html.replace('<title>t-p-v1</title>', '<title>資料の題</title>')).toBe(saved);
  });

  test('スライドのあるページだけ。スライドが 1 枚・`data-no-deck`・規約なしは、`ExportError`（書き出さない）', () => {
    const one = '<!doctype html><title>x</title><section class="slide">1</section>';
    const noDeck = DECK.replace('<body>', '<body data-no-deck>');
    const plain = '<!doctype html><title>x</title><h1>図</h1><p>本文</p>';
    for (const src of [one, noDeck, plain, '']) {
      expect(() => exportPdfDocument(viewOf('t', 'p', 1), src)).toThrow(ExportError);
    }
    try {
      exportPdfDocument(viewOf('t', 'p', 1), plain);
    } catch (e) {
      expect((e as Error).message).toMatch(/スライド/);
    }
  });
});

describe('印刷の CSS', () => {
  test('背景の色が、印刷の画面の「背景のグラフィック」のチェックなしでも出る（`print-color-adjust: exact`）。`@media print` の中だけ', () => {
    const at = STANDALONE_DECK_STYLE.indexOf('@media print{');
    expect(at).toBeGreaterThan(0);
    const print = STANDALONE_DECK_STYLE.slice(at);
    expect(print).toContain(
      'html[data-rk-deck],html[data-rk-deck] *,html[data-rk-deck] *::before,html[data-rk-deck] *::after{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}',
    );
    expect(STANDALONE_DECK_STYLE.slice(0, at)).not.toContain('print-color-adjust');
  });
});

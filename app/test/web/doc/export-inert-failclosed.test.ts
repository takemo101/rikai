// @vitest-environment jsdom
// 「PDF で保存」の、資料の JS の取り除き（`printInert.ts`）が**漏らしたとき**（取り除きの不具合・解釈し直しで現れる構造）：取り除いたあとの文字列の再検査（`activeContentProblems`）が、書き出しを止める（`ExportError`＝印刷しない）。
// 取り除きの関数を、何もしないものに差し替えて、再検査だけが効く状態にする。
import { expect, test, vi } from 'vitest';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { exportPdfDocument } from '../../../src/web/doc/export/exportPdf';
import type { View } from '../../../src/web/lib/view';

vi.mock('../../../src/web/doc/export/printInert', async (orig) => ({
  ...(await orig<typeof import('../../../src/web/doc/export/printInert')>()),
  stripActiveContent: () => 0,
}));

const view = { slug: 't', page: 'p', version: 1, pages: { p: { title: 'T', kind: 'html' } } } as unknown as View;
const deck = (extra: string): string =>
  `<!doctype html><title>x</title><section class="slide">1${extra}</section><section class="slide">2</section>`;

test('取り除きが漏らしても、再検査が止める：スクリプト・`on*`・実行できる URL・枠のどれが残っても、書き出さない', () => {
  for (const leak of [
    '<script>alert(1)</script>',
    '<p onclick="alert(1)">x</p>',
    '<a href="javascript:alert(1)">x</a>',
    '<iframe srcdoc="x"></iframe>',
    '<noscript>x</noscript>',
  ])
    expect(() => exportPdfDocument(view, deck(leak)), leak).toThrow(ExportError);
});

test('漏れがなければ（資料にスクリプトがない）、そのまま書き出せる（再検査が、何でも止めるのではない）', () => {
  expect(exportPdfDocument(view, deck('<p>本文</p>')).removed).toBe(0);
});

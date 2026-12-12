// @vitest-environment jsdom
// 書き出しの共通部（`exportCommon.ts`）：失敗の文言の規則（`exportFailureMessage`）・検査と上限（`assertExportable`：`Blob` を作らずに、`Blob` と同じ大きさで見る）。
import { expect, test, vi } from 'vitest';
import {
  assertExportable,
  ExportError,
  exportFailureMessage,
  MAX_BYTES,
} from '../../../src/web/doc/export/exportCommon';
import { exportPdfDocument } from '../../../src/web/doc/export/exportPdf';
import { safeDecode } from '../../../src/web/lib/dom';
import type { View } from '../../../src/web/lib/view';

test('exportFailureMessage：`ExportError` は、そのまま。それ以外は、一般の文言', () => {
  expect(exportFailureMessage(new ExportError('そのまま'), '一般')).toBe('そのまま');
  expect(exportFailureMessage(new RangeError('内部'), '一般')).toBe('一般');
  expect(exportFailureMessage('文字', '一般')).toBe('一般');
});

test('assertExportable：問題があれば、大きさより先に断る。上限は、UTF-8 のバイト数（文字数ではない）', () => {
  expect(() => assertExportable('<p>', ['x'])).toThrow(/安全の検査に通らなかった/);
  expect(() => assertExportable('<p>', [])).not.toThrow();
  const ok = `${'あ'.repeat(Math.floor(MAX_BYTES / 3))}aa`; // ちょうど上限（MAX_BYTES はバイト）：通る
  expect(MAX_BYTES - Math.floor(MAX_BYTES / 3) * 3).toBe(2);
  expect(() => assertExportable(ok, [])).not.toThrow();
  expect(() => assertExportable(`${ok}a`, [])).toThrow(/大きすぎます/);
  expect(() => assertExportable('😀'.repeat(MAX_BYTES / 4 + 1), [])).toThrow(/大きすぎます/); // 2 つの UTF-16 単位で 4 バイト
  expect(() => assertExportable(`${'\ud800'.repeat(MAX_BYTES / 3)}\ud800`, [])).toThrow(/大きすぎます/); // 対のない単位は、3 バイト（`Blob` と同じ）
});

test('PDF の書き出し：スライドでないページは、作る前に断る・検査のためだけの `Blob` は作らない', () => {
  const view = { slug: 't', page: 'p', version: 1, pages: { p: { title: 'p', kind: 'html' } } } as unknown as View;
  const blob = vi.fn();
  vi.stubGlobal('Blob', blob);
  try {
    const plain = '<!doctype html><html><head></head><body><p>x</p></body></html>';
    expect(() => exportPdfDocument(view, plain)).toThrow('スライドのあるページだけ、PDF で保存できます');
    const deck = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<section class="slide" id="a"><h2>一</h2></section>
<section class="slide" id="b"><h2>二</h2></section>
</body></html>`;
    expect(exportPdfDocument(view, deck).title).toBe('t-p-v1');
    expect(blob).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('safeDecode：戻せるものは戻し、壊れた符号は、そのまま返す', () => {
  expect(safeDecode('%E3%81%82%20a')).toBe('あ a');
  expect(safeDecode('100%')).toBe('100%');
  expect(safeDecode('')).toBe('');
});

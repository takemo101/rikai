import { expect, test } from 'vitest';
import { flowHtmlSaved, htmlSaved } from '../../../src/web/lib/messages';

test('htmlSaved：置き換えたものがあれば、名前を並べて知らせる', () => {
  expect(htmlSaved('1 KB', [])).toBe('HTML を保存しました（1 KB）');
  expect(htmlSaved('1 KB', ['a.png', 'b'])).toBe(
    'HTML を保存しました（1 KB）。読み込めなかったものは、文字に置き換えました：a.png、b',
  );
});

test('flowHtmlSaved：上限は数から文言になる・入れなかったもの／置き換えたものがあれば注意', () => {
  const limits = { pages: 20, bytes: 5 * 1024 * 1024 };
  expect(flowHtmlSaved('1 KB', { included: 2, omitted: 0, skipped: 0 }, [], limits)).toEqual({
    text: 'HTML を保存しました（1 KB）。子ページ 2 件を含めました',
    warn: false,
  });
  expect(flowHtmlSaved('1 KB', { included: 1, omitted: 3, skipped: 1 }, ['x'], limits)).toEqual({
    text:
      'HTML を保存しました（1 KB）。子ページ 1 件を含めました。上限（20 ページ・5 MB）を超えた子ページ 3 件は、含めていません' +
      '。Markdown でない子ページ 1 件は、含めていません。読み込めなかったものは、文字に置き換えました：x',
    warn: true,
  });
});

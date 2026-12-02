// 画像の参照 → `/asset/<トピック>/<パス>`：marked が `%XX` に直した参照を、二重にエンコードしない（日本語・空白の画像名が、本文・書き出し・zip で出なかった）。
import { expect, test } from 'vitest';
import { assetPathOfSrc, assetSrcOfRef } from '../../../src/web/lib/assetUrl';

const NAME = '設計 図.png';
const URL_OF_NAME = '/asset/demo/%E8%A8%AD%E8%A8%88%20%E5%9B%B3.png';

test('エンコード済みの参照も、生の文字の参照も、同じ URL（1 回だけエンコード：%25 にならない）', () => {
  for (const ref of [
    'assets/%E8%A8%AD%E8%A8%88%20%E5%9B%B3.png', // marked の出力（`<assets/設計 図.png>`・`assets/設計%20図.png`）
    'assets/設計 図.png', // 生の HTML の `<img src>`
    'assets/設計%20図.png',
    './設計 図.png',
    '設計 図.png',
  ])
    expect(assetSrcOfRef('demo', ref), ref).toBe(URL_OF_NAME);
});

test("逆（assetPathOfSrc）で、元の名前に戻る：日本語・空白・絵文字・# ? ( ) ' %", () => {
  for (const name of [NAME, '設計.png', '😀 絵文字.png', "図 #1 (最終) 'v2'.png", 'q?.png', '100%.png', 'a%2Fb.png']) {
    const src = assetSrcOfRef('demo', `assets/${encodeURIComponent(name)}`);
    expect(assetPathOfSrc(src), name).toBe(name);
    // 生の文字の参照でも、同じ URL になる（`%` が入る名前は、生では「符号」に見えるので、除く）
    if (!name.includes('%')) expect(assetSrcOfRef('demo', `assets/${name}`), name).toBe(src);
  }
});

test('壊れた符号（% の後が 16 進でない）は、生の % として、エンコードする。サブディレクトリは、区切りを残す', () => {
  expect(assetSrcOfRef('demo', 'assets/100%.png')).toBe('/asset/demo/100%25.png');
  expect(assetSrcOfRef('demo', 'assets/%ZZ.png')).toBe('/asset/demo/%25ZZ.png');
  expect(assetSrcOfRef('demo', 'assets/dir/図 1.png')).toBe('/asset/demo/dir/%E5%9B%B3%201.png');
});

test('# と ? は、名前の文字（URL の「断片」「問い合わせ」にしない）。%23 も同じ', () => {
  expect(assetSrcOfRef('demo', 'assets/a#b.png')).toBe('/asset/demo/a%23b.png');
  expect(assetSrcOfRef('demo', 'assets/a%23b.png')).toBe('/asset/demo/a%23b.png');
  expect(assetSrcOfRef('demo', 'assets/a?b.png')).toBe('/asset/demo/a%3Fb.png');
});

test('悪い名前：%2F・NUL は、戻した名前のまま（区切りを含む名前・NUL を、そのまま持つ。入口の検査・安全な名前の検査が拒否する）', () => {
  expect(assetSrcOfRef('demo', 'assets/..%2Fx.png')).toBe('/asset/demo/..%2Fx.png');
  expect(assetPathOfSrc('/asset/demo/..%2Fx.png')).toBe('../x.png');
  expect(assetSrcOfRef('demo', 'assets/a%00b.png')).toBe('/asset/demo/a%00b.png');
  expect(assetPathOfSrc('/asset/demo/a%00b.png')).toBe('a\u0000b.png');
});

test('壊れた符号の URL は、名前を読めない（null）', () => {
  expect(assetPathOfSrc('/asset/demo/%E0%A4%A')).toBeNull();
});

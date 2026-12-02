// 画像のファイル名の許可リスト：日本語・空白・記号を含む、ふつうの名前は通る。パスの区切り・`..`・制御文字・予約名などは通らない（zip slip・展開できない名前）。
// TypeScript の関数と、書き出した HTML の中で動くスクリプトの関数が、同じ名前の一覧で、同じ結果になること。
import { expect, test } from 'vitest';
import { ASSET_NAME_SCRIPT, isSafeAssetName } from '../../src/shared/assetName';

const script = new Function(`${ASSET_NAME_SCRIPT}; return isSafeAssetName;`)() as (n: unknown) => boolean;

const SAFE = [
  'c-49c8b5dc9b3edfc5.png',
  'a.png',
  'A1.JPG',
  'image_1-2.webp',
  'x',
  'a.b.c.gif',
  `${'c-4b66'.padEnd(124, 'a')}.png`, // 128 文字
  '_a.png',
  // 日本語・空白・記号・絵文字
  '日本語.png',
  '設計 図.png',
  '設計　図.png', // 全角スペース
  'か\u3099.png', // NFD の濁点
  'ガ.png',
  '【図1】システム構成.png',
  'スクリーンショット（1）.png',
  '図1・構成「最終」.png',
  '😀.png',
  '😀 絵文字.png',
  '👨\u200D👩\u200D👧.png', // ZWJ の連結
  "図 #1 (最終) 'v2'.png",
  '100%.png',
  'a%2e%2e.png', // 戻さない：名前の文字として、そのまま
  'Screenshot 2026-12-03 at 10.20.30\u202FAM.png', // macOS（U+202F）
  `${'長い名前'.repeat(12)}.png`, // 48 文字・144 バイト
];

const UNSAFE: unknown[] = [
  '',
  '.',
  '..',
  '../x',
  '..png',
  'a/b.png',
  'a\\b.png',
  '/etc/passwd',
  'assets/a.png',
  'a..b.png',
  '設計..図.png',
  'a.',
  ' a.png', // 先頭の空白
  'a.png ', // 末尾の空白
  'a .', // 末尾の `.`
  '.hidden',
  '.設計.png',
  '-a.png',
  '\u3099a.png', // 先頭が結合文字
  '\u200Da.png',
  // 制御文字・書式文字・行区切り
  'a\u0000b.png',
  'a\nb.png',
  'a\tb.png',
  'a\r.png',
  'a\u007f.png',
  'a\u0085b.png',
  'a\u202Eb.png', // 右から左への上書き（名前の見かけを偽る）
  'a\u200Bb.png', // ゼロ幅スペース
  'a\u2028b.png',
  'a\uFEFFb.png',
  'a\uE000b.png', // 私用領域
  'a\uD800b.png', // 壊れたサロゲート
  // Windows が嫌う文字
  'a:b.png',
  'a?b.png',
  'a*b.png',
  'a"b.png',
  'a<b>.png',
  'a|b.png',
  '設計/図.png',
  '設計\\図.png',
  // 予約名（拡張子つき・名前の後ろの空白つき）
  'CON',
  'con.png',
  'PRN.txt',
  'AUX',
  'NUL.png',
  'COM1',
  'com9.png',
  'LPT0.png',
  'con .png',
  // 長さ
  'x'.repeat(129),
  'あ'.repeat(129),
  '長'.repeat(67), // 201 バイト
  // 文字列でない
  null,
  undefined,
  42,
  {},
  ['a.png'],
];

test('許す名前：日本語・空白・記号・絵文字・NFD・macOS のスクリーンショットの名前。TS とスクリプトの関数が、同じ結果', () => {
  for (const n of SAFE) {
    expect(isSafeAssetName(n), n).toBe(true);
    expect(script(n), `script ${n}`).toBe(true);
  }
});

test('通さない名前：区切り・..・制御文字・書式文字・Windows の予約名・先頭の . - 空白・末尾の . 空白・長すぎ・文字列でない。TS とスクリプトの関数が、同じ結果', () => {
  for (const n of UNSAFE) {
    expect(isSafeAssetName(n), JSON.stringify(n)).toBe(false);
    expect(script(n), `script ${JSON.stringify(n)}`).toBe(false);
  }
});

test('長さの境目：128 文字・200 バイトまで', () => {
  expect(isSafeAssetName('x'.repeat(128))).toBe(true);
  expect(isSafeAssetName('長'.repeat(66))).toBe(true); // 198 バイト
  expect(isSafeAssetName('長'.repeat(67))).toBe(false); // 201 バイト
  expect(script('長'.repeat(66))).toBe(true);
  expect(script('長'.repeat(67))).toBe(false);
});

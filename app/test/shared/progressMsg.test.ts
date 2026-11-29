// AI の進捗メッセージの検査（`normProgress`）：境界の値だけ。
import { describe, expect, test } from 'vitest';
import { normProgress, PROGRESS_MAX } from '../../src/shared/progressMsg';

const ok = (s: unknown) => {
  const r = normProgress(s);
  if (!r.ok) throw new Error(`断られた: ${r.error}`);
  return r.text;
};

describe('normProgress', () => {
  test('60 字は通り、61 字は断る（切り詰めない）。全角・絵文字も、1 字として数える', () => {
    expect(PROGRESS_MAX).toBe(60);
    expect(ok('a'.repeat(60))).toBe('a'.repeat(60));
    expect(normProgress('a'.repeat(61))).toEqual({
      ok: false,
      error: '進捗メッセージは 60 字以内にしてください（いま 61 字）',
    });
    expect(ok('あ'.repeat(60))).toBe('あ'.repeat(60));
    expect(normProgress('あ'.repeat(61)).ok).toBe(false);
    // サロゲートペア（UTF-16 では 2 つ）：コードポイントで数える
    expect(ok('😀'.repeat(60))).toBe('😀'.repeat(60));
    expect(normProgress('😀'.repeat(61)).ok).toBe(false);
  });

  test('改行・タブ・その他の制御文字・行区切り・向きの偽装は、断る（途中にあるもの）', () => {
    for (const bad of [
      'a\nb',
      'a\r\nb',
      'a\tb',
      'a\u0000b',
      'a\u007fb',
      'a\u0085b',
      'a\u2028b',
      'a\u2029b',
      'a\u202eb',
      'a\u2066b',
      'a\u200fb',
    ])
      expect(normProgress(bad).ok, JSON.stringify(bad)).toBe(false);
  });

  test('空・空白だけは断る。前後の空白（標準入力の末尾の改行など）は、落として通す', () => {
    for (const bad of ['', '   ', '\n', ' \t\n']) expect(normProgress(bad).ok, JSON.stringify(bad)).toBe(false);
    expect(ok('  認証の節を書き直しています\n')).toBe('認証の節を書き直しています');
    // 落としたあとの長さで数える
    expect(ok(` ${'a'.repeat(60)} `)).toBe('a'.repeat(60));
  });

  test('文字でない値（未指定・数・配列・オブジェクト）は断る。タグに見える文字は、そのまま通す（画面が、文字として出す）', () => {
    for (const bad of [undefined, null, 1, ['a'], { text: 'a' }]) expect(normProgress(bad).ok).toBe(false);
    expect(ok('<b>太字</b> & <img src=x>')).toBe('<b>太字</b> & <img src=x>');
  });
});

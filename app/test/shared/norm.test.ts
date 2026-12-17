// 検査の部品（`shared/norm.ts`）：誤りの文言（AI が読む）・文字数の数え方・巨大な入力の早い断り。
import { expect, test } from 'vitest';
import { cpLength, enumOf, own, textOf, unknownKey } from '../../src/shared/norm';

const GEO = { keys: ['x', 'marks'], hint: '座標は書けません' };

test('own：継承したキーを拾わない', () => {
  expect(own({ a: 1 }, 'a')).toBe(1);
  expect(own({ a: 1 }, 'toString')).toBeUndefined();
  expect(own(JSON.parse('{"__proto__":{"x":1}}'), '__proto__')).toEqual({ x: 1 });
  expect(own({}, '__proto__')).toBeUndefined();
});

test('cpLength：見える化した字は 1 字・サロゲートペアも 1 字', () => {
  expect(cpLength('a\\u202Eb\\u{E0041}')).toBe(4);
  expect(cpLength('😀😀')).toBe(2);
});

test('unknownKey：幾何のキーは hint・近い名前は案内・なければ一覧。キーは見える形・40 字まで', () => {
  const allowed = ['title', 'summary'];
  expect(unknownKey('w', 'X', allowed, GEO)).toBe('w.X は使えません（座標は書けません）');
  expect(unknownKey('w', 'Marks', allowed, GEO)).toBe('w.Marks は使えません（座標は書けません）');
  expect(unknownKey('w', 'titel', allowed, GEO)).toBe('w.titel は使えません。`title` では？');
  expect(unknownKey('w', 'qqqq', allowed, GEO)).toBe('w.qqqq は使えません（使えるキー：title・summary）');
  expect(unknownKey('w', 'a\u202eb', allowed, GEO)).toContain('w.a\\u202Eb は');
  expect(unknownKey('w', 'k'.repeat(100), allowed, GEO)).toContain(`w.${'k'.repeat(40)} は`);
});

test('textOf：必須・型・空・巨大・長すぎ・正常（空白を整える）', () => {
  const run = (o: Record<string, unknown>, max = 5, required = false) => {
    const errs: string[] = [];
    return { v: textOf(o, 't', max, 'w', errs, required), errs };
  };
  expect(run({})).toEqual({ v: undefined, errs: [] });
  expect(run({}, 5, true).errs).toEqual(['w.t が必要です']);
  expect(run({ t: 3 }).errs).toEqual(['w.t は文字列で指定してください']);
  expect(run({ t: '   ' }, 5, true).errs).toEqual(['w.t が空']);
  expect(run({ t: '   ' })).toEqual({ v: undefined, errs: [] });
  expect(run({ t: 'x'.repeat(61) }).errs).toEqual(['w.t は 5 字まで']);
  expect(run({ t: 'abcdef' }).errs).toEqual(['w.t は 5 字まで']);
  expect(run({ t: ' a   b ' })).toEqual({ v: 'a b', errs: [] });
  expect(run({ t: '😀😀😀😀😀' }).v).toBe('😀😀😀😀😀');
});

test('enumOf：なければ既定・列挙の外は断って既定', () => {
  const errs: string[] = [];
  expect(enumOf({}, 'k', ['a', 'b'] as const, 'a', 'w', errs)).toBe('a');
  expect(enumOf({ k: 'b' }, 'k', ['a', 'b'] as const, 'a', 'w', errs)).toBe('b');
  expect(errs).toEqual([]);
  expect(enumOf({ k: 'c' }, 'k', ['a', 'b'] as const, 'a', 'w', errs)).toBe('a');
  expect(errs).toEqual(['w.k は a / b のどれか']);
});

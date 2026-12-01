// 数式の字句解析の、解析器ごとの状態：`$$` があるかは、`createMathLexer()` の組ごと（別の組の解析に、引きずられない）。記法の規則そのものは、test/web/doc/math-syntax.test.ts
import { expect, test } from 'vitest';
import { createMathLexer } from '../../src/shared/mathLex';

const startOf = (lexer: ReturnType<typeof createMathLexer>, src: string) =>
  lexer.block.start?.call({} as never, src) ?? undefined;

test('`$$` があるかの状態は、組ごと：片方が `$$` の資料を解析しても、もう片方の、段落の割り込みの探索は、動かない', () => {
  const a = createMathLexer();
  const b = createMathLexer();
  const src = '文です。\n$$ x $$\n';
  expect(startOf(a, src), '解析の前（まだ何も覚えていない）').toBeUndefined();
  expect(a.noteSource('文です。\n$$ x $$\n')).toBe('文です。\n$$ x $$\n'); // 文字列は、そのまま返す
  expect(startOf(a, src)).toBe(4); // 段落を、`$$` の行の前（改行の位置）で切る
  expect(startOf(b, src), '別の組は、引きずられない').toBeUndefined();
  a.noteSource('数式のない資料');
  expect(startOf(a, src), '次の資料に、`$$` がなければ、探索しない').toBeUndefined();
});

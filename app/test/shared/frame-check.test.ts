// 枠から来た値の検査の道具（`shared/frame-check.ts`）：内容のない知らせ（`parseBare`）は、`{ __rikai: 1, type }` の 2 つのキーだけ。
import { expect, test } from 'vitest';
import { exactKeys, parseBare } from '../../src/shared/frame-check';

test('parseBare：{ __rikai: 1, type } のちょうど 2 つのキーだけ。余分なキー・足りない・別の type・型違い・継承したキーは、不可', () => {
  expect(parseBare({ __rikai: 1, type: 'moved' }, 'moved')).toBe(true);
  expect(parseBare({ type: 'over', __rikai: 1 }, 'over')).toBe(true);
  for (const bad of [
    { __rikai: 1, type: 'moved', x: 1 },
    { __rikai: 1, type: 'moved', height: 10 },
    { __rikai: 1 },
    { type: 'moved' },
    { __rikai: 2, type: 'moved' },
    { __rikai: '1', type: 'moved' },
    { __rikai: 1, type: 'over' },
    { __rikai: 1, type: 'Moved' },
    { __rikai: 1, type: ['moved'] },
    Object.create({ __rikai: 1, type: 'moved' }),
    { __rikai: 1, type: 'moved', __proto__: { a: 1 }, b: 1 },
    [],
    ['moved'],
    null,
    undefined,
    'moved',
    1,
  ])
    expect(parseBare(bad, 'moved'), JSON.stringify(bad)).toBe(false);
});

test('exactKeys：自分の持つキーが、過不足なくそろう（順は問わない）', () => {
  expect(exactKeys({ a: 1, b: 2 }, ['b', 'a'])).toBe(true);
  expect(exactKeys({ a: 1 }, ['a', 'b'])).toBe(false);
  expect(exactKeys({ a: 1, b: 2 }, ['a'])).toBe(false);
  expect(exactKeys(Object.create({ a: 1 }), ['a'])).toBe(false);
});

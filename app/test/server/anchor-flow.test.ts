// コメントの位置（Anchor）の `flow`（F77：フローのカード・線を指す印 `{ kind, id, title?, from?, to?, label? }`）：`normFlowRef`・`normAnchor` は、検査して持つだけ。
// **既存の保存形は、変わらない**：`flow` がなければ、出力にキーが現れない。敵意のある入力：型の取り違え・継承したキー・見えない文字・長すぎる手がかり。
import { expect, test } from 'vitest';
import { normAnchor, normFlowRef } from '../../src/server/anchor';

const base = {
  blockId: 'b3',
  blockHash: 'k9x',
  blockTag: 'P',
  blockText: '本文です。',
  quote: '本文',
  prefix: '',
  suffix: '',
  label: '',
};

test('normFlowRef：カード・線の id（導いた ID を含む）。手がかりは、種類に合うものだけ。余分なキーは持たない', () => {
  expect(normFlowRef({ kind: 'card', id: 'check' })).toEqual({ kind: 'card', id: 'check' });
  expect(
    normFlowRef({ kind: 'card', id: 'check', title: ' 金額は\n 5 万円以上？ ', from: 'a', label: 'x', extra: 1 }),
  ).toEqual({
    kind: 'card',
    id: 'check',
    title: '金額は 5 万円以上？',
  });
  expect(normFlowRef({ kind: 'edge', id: 'check>pay#2', from: 'check', to: 'pay', label: '少額', title: 'x' })).toEqual(
    {
      kind: 'edge',
      id: 'check>pay#2',
      from: 'check',
      to: 'pay',
      label: '少額',
    },
  );
  expect(normFlowRef({ kind: 'edge', id: 'again' })).toEqual({ kind: 'edge', id: 'again' });
  expect(Object.keys(normFlowRef({ kind: 'edge', id: 'a>b', to: 'b', from: 'a' }) as object)).toEqual([
    'kind',
    'id',
    'from',
    'to',
  ]);
});

test('normFlowRef：種類・id が合わなければ、持たない（null）。カードの id に導いた ID は不可・線の id の形の誤りも不可', () => {
  for (const bad of [
    null,
    undefined,
    'card',
    7,
    [],
    {},
    { kind: 'card' },
    { id: 'a' },
    { kind: 'node', id: 'a' },
    { kind: 'Card', id: 'a' },
    { kind: 'card', id: 'a>b' },
    { kind: 'card', id: '' },
    { kind: 'card', id: 'a b' },
    { kind: 'card', id: 1 },
    { kind: 'card', id: 'a'.repeat(65) },
    { kind: 'edge', id: 'a>b#1' },
    { kind: 'edge', id: 'a>b>c' },
    { kind: 'edge', id: '>' },
  ]) {
    expect(normFlowRef(bad), JSON.stringify(bad)).toBeNull();
  }
});

test('normFlowRef：手がかりの文字は、見える形にする。長すぎる（切らない）・空・型が違うものは、省く。端点の形が違うものは、省く', () => {
  expect(normFlowRef({ kind: 'card', id: 'a', title: 'a\u202Eb\u200Bc' })).toEqual({
    kind: 'card',
    id: 'a',
    title: 'a\\u202Eb\\u200Bc',
  });
  expect(normFlowRef({ kind: 'card', id: 'a', title: 'あ'.repeat(120) })?.title).toHaveLength(120);
  expect(normFlowRef({ kind: 'card', id: 'a', title: 'あ'.repeat(121) })).toEqual({ kind: 'card', id: 'a' });
  expect(normFlowRef({ kind: 'card', id: 'a', title: '   ' })).toEqual({ kind: 'card', id: 'a' });
  expect(normFlowRef({ kind: 'card', id: 'a', title: { a: 1 } })).toEqual({ kind: 'card', id: 'a' });
  expect(normFlowRef({ kind: 'edge', id: 'e', from: 'a>b', to: 7, label: 'あ'.repeat(61) })).toEqual({
    kind: 'edge',
    id: 'e',
  });
  expect(normFlowRef({ kind: 'edge', id: 'e', label: 'あ'.repeat(60) })?.label).toHaveLength(60);
});

test('normFlowRef：継承したキー・__proto__ は読まない', () => {
  const inherited = Object.create({ kind: 'card', id: 'a' }) as object;
  expect(normFlowRef(inherited)).toBeNull();
  const hostile = JSON.parse('{"kind":"card","id":"a","__proto__":{"title":"x"},"constructor":{"id":"b"}}');
  expect(normFlowRef(hostile)).toEqual({ kind: 'card', id: 'a' });
  expect(({} as { title?: string }).title).toBeUndefined();
});

test('normAnchor：flow があれば持つ。なければ、キーが現れない（いままでの保存形と同じ）。不正な flow は、アンカーごと壊さず、flow だけ持たない', () => {
  const old = normAnchor(base);
  expect(old).toEqual(base);
  expect(Object.keys(old as object)).not.toContain('flow');
  expect(normAnchor({ ...base, flow: { kind: 'card', id: 'check', title: '題' } })).toEqual({
    ...base,
    flow: { kind: 'card', id: 'check', title: '題' },
  });
  expect(normAnchor({ ...base, flow: { kind: 'card' } })).toEqual(base);
  expect(normAnchor({ ...base, flow: 'check' })).toEqual(base);
  expect(JSON.stringify(normAnchor({ ...base, flow: undefined }))).toBe(JSON.stringify(old));
});

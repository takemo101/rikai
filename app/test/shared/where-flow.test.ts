// フローのページのコメントの位置の手がかり（`shared/where-flow.ts`）：保存した `vN.flow.json` の、付け先（カード・線）の行。嘘の位置は出さない。作り物のフロー。
import { expect, test } from 'vitest';
import { type Flow, normFlow, readFlow, serializeFlow } from '../../src/shared/flow';
import { indexFlow, indexJsonItems, whereOfFlow } from '../../src/shared/where-flow';

const make = (raw: unknown): { flow: Flow; text: string } => {
  const errs: string[] = [];
  const flow = normFlow(raw, 'flow', errs) as Flow;
  expect(errs).toEqual([]);
  return { flow, text: serializeFlow(flow) };
};

const RAW = {
  cards: [
    { id: 'a', title: 'カード a' },
    { id: 'b', title: 'カード b', summary: '要約' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'a', to: 'b' },
    { id: 'back', from: 'b', to: 'a', label: '戻る' },
  ],
};

test('indexFlow：カード・線の行（1 始まり・開始と終了を含む）。保存の形から、決まった形で求まる', () => {
  const { text } = make(RAW);
  const lines = text.split('\n');
  expect(lines[3]).toBe('    {');
  expect(lines[4]).toBe('      "id": "a",');
  const idx = indexFlow(text);
  expect(idx.cards).toEqual([
    [4, 8],
    [9, 14],
  ]);
  expect(idx.edges).toEqual([
    [17, 20],
    [21, 24],
    [25, 30],
  ]);
});

test('whereOfFlow：カードは id の行。線は、id・導いた ID（a>b・a>b#2）の行。headings は空・block は付かない', () => {
  const { flow, text } = make(RAW);
  const at = (ref: Parameters<typeof whereOfFlow>[2]) => whereOfFlow(text, flow, ref, 3);
  expect(at({ kind: 'card', id: 'a' })).toEqual({ headings: [], lines: [4, 8], version: 3 });
  expect(at({ kind: 'card', id: 'b' })).toEqual({ headings: [], lines: [9, 14], version: 3 });
  expect(at({ kind: 'edge', id: 'a>b' })).toEqual({ headings: [], lines: [17, 20], version: 3 });
  expect(at({ kind: 'edge', id: 'a>b#2' })?.lines).toEqual([21, 24]);
  expect(at({ kind: 'edge', id: 'back' })?.lines).toEqual([25, 30]);
  // 嘘の位置は出さない：ない id・種類の取り違え・id を書いた線の導いた ID
  expect(at({ kind: 'card', id: 'zzz' })).toBeNull();
  expect(at({ kind: 'card', id: 'a>b' })).toBeNull();
  expect(at({ kind: 'edge', id: 'a' })).toBeNull();
  expect(at({ kind: 'edge', id: 'b>a' })).toBeNull();
});

test('線のないフロー（"edges": []）・題に改行・行の規則に似た文字を入れても、行がずれない', () => {
  const { flow, text } = make({
    cards: [
      { id: 'a', title: '一行目\n    {\n    }' },
      { id: 'b', title: '  "cards": [' },
    ],
  });
  expect(text).toContain('"edges": []');
  expect(indexFlow(text).edges).toEqual([]);
  expect(whereOfFlow(text, flow, { kind: 'card', id: 'b' }, 1)?.lines).toEqual([9, 13]);
  expect(whereOfFlow(text, flow, { kind: 'edge', id: 'a>b' }, 1)).toBeNull();
});

test('決まった形でない文字（手で書き換えた・順を入れ替えた・数が合わない）は、where を出さない', () => {
  const { flow, text } = make(RAW);
  // 整形が違う（詰めた JSON）
  expect(whereOfFlow(JSON.stringify(flow), flow, { kind: 'card', id: 'a' }, 1)).toBeNull();
  // カードの順が、flow（読み直したもの）と違う：id の行が合わない
  const swapped = { ...flow, cards: [...flow.cards].reverse() };
  expect(whereOfFlow(serializeFlow(swapped), flow, { kind: 'card', id: 'a' }, 1)).toBeNull();
  // 数が合わない（別の版の文字を渡した）
  const other = make({ cards: [{ id: 'a', title: 'x' }] });
  expect(whereOfFlow(other.text, flow, { kind: 'card', id: 'a' }, 1)).toBeNull();
  // 読み直した flow なら、保存した文字と必ず合う
  expect(whereOfFlow(text, readFlow(text) as Flow, { kind: 'card', id: 'a' }, 1)?.lines).toEqual([4, 8]);
});

test('indexJsonItems：配列ごとの項目の行。形が崩れた文字は、項目を数えない', () => {
  const text = [
    '{',
    '  "a": [',
    '    {',
    '      "id": "x"',
    '    },',
    '    {',
    '      "id": "y"',
    '    }',
    '  ],',
    '  "b": [',
    '    {',
    '    }',
    '  ]',
    '}',
  ].join('\n');
  const { items } = indexJsonItems(text, ['a', 'b']);
  expect(items).toEqual({
    a: [
      [3, 5],
      [6, 8],
    ],
    b: [[11, 12]],
  });
  expect(indexJsonItems('{ "a": [ { } ] }', ['a']).items).toEqual({ a: [] });
  expect(indexJsonItems(text, ['c']).items).toEqual({ c: [] });
});

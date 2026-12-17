// ボードのページの `where`（`shared/where-board.ts`）：保存した `vN.board.json` の、フレームの行。入れ子の `asset`・`hist` があっても、フレームの `{` `}` を取り違えない。**嘘の位置は出さない**（手で書き換えた・数が合わない → null）。作り物の資料。
import { expect, test } from 'vitest';
import { type Board, readBoard, serializeBoard } from '../../src/shared/board';
import { indexBoard, whereOfBoard } from '../../src/shared/where-board';

const SHA1 = '0123456789abcdef';
const SHA2 = 'fedcba9876543210';
const BOARD: Board = {
  aspect: '4:3',
  frames: [
    {
      id: 'a',
      image: 'a-v2.png',
      title: 'A',
      caption: '説明',
      asset: { w: 40, h: 30, sha: SHA1, rev: 2, hist: [{ image: 'a.png', w: 40, h: 30, sha: SHA2, rev: 1 }] },
    },
    { id: 'b', image: 'b.png', title: 'B' },
    { id: 'c', image: 'c.png', title: 'C', change: '直した', asset: { w: 1, h: 1, sha: SHA1, rev: 1, hist: [] } },
  ],
};
const TEXT = serializeBoard(BOARD);
const rangeText = (text: string, lines: [number, number]): string[] => text.split('\n').slice(lines[0] - 1, lines[1]);

test('whereOfBoard：フレームの { から } までの行（asset・hist の入れ子があっても、取り違えない）。headings は空・block・approx は付かない', () => {
  for (const [id, first, last] of [
    ['a', '    {', '    },'],
    ['b', '    {', '    },'],
    ['c', '    {', '    }'],
  ] as const) {
    const w = whereOfBoard(TEXT, BOARD, id, 3);
    expect(w).toMatchObject({ headings: [], version: 3 });
    expect(w).not.toHaveProperty('block');
    expect(w).not.toHaveProperty('approx');
    const lines = rangeText(TEXT, w?.lines ?? [0, 0]);
    expect(lines[0], id).toBe(first);
    expect(lines.at(-1), id).toBe(last);
    expect(lines[1], id).toBe(`      "id": ${JSON.stringify(id)},`);
  }
  // 入れ子の asset・hist は、a の範囲の中にある
  const a = rangeText(TEXT, whereOfBoard(TEXT, BOARD, 'a', 1)?.lines ?? [0, 0]).join('\n');
  expect(a).toContain('"hist": [');
  expect(a).not.toContain('"id": "b"');
});

test('indexBoard：frames の項目の数と同じ数の範囲を返す。hist の中の { を、フレームと数えない', () => {
  expect(indexBoard(TEXT).frames).toHaveLength(3);
  expect(
    indexBoard(serializeBoard({ aspect: '1:1', frames: [{ id: 'x', image: 'x.png', title: 't' }] })).frames,
  ).toHaveLength(1);
});

test('whereOfBoard：嘘の位置は出さない。id がない・数が合わない・手で書き換えた文字（インデント違い・id の行が違う）は null', () => {
  expect(whereOfBoard(TEXT, BOARD, 'nothing', 1)).toBeNull();
  expect(whereOfBoard(TEXT, { ...BOARD, frames: BOARD.frames.slice(0, 2) }, 'a', 1)).toBeNull();
  expect(whereOfBoard(JSON.stringify(BOARD), BOARD, 'a', 1)).toBeNull(); // 1 行の JSON
  expect(whereOfBoard(JSON.stringify(BOARD, null, 4), BOARD, 'a', 1)).toBeNull(); // 4 字下げ
  const swapped = TEXT.replace('"id": "a"', '"id": "z"');
  expect(whereOfBoard(swapped, BOARD, 'a', 1)).toBeNull(); // 読んだボードと、id の行が合わない
  const reordered = TEXT.replace(
    '      "id": "b",\n      "image": "b.png",',
    '      "image": "b.png",\n      "id": "b",',
  );
  expect(whereOfBoard(reordered, BOARD, 'b', 1)).toBeNull(); // キーの順が違う
  expect(whereOfBoard('', BOARD, 'a', 1)).toBeNull();
});

test('whereOfBoard：保存した文字を readBoard で読み直したボードと組み合わせて使う（asset のあるボードでも、同じ）', () => {
  const read = readBoard(TEXT) as Board;
  expect(whereOfBoard(TEXT, read, 'b', 2)).toEqual(whereOfBoard(TEXT, BOARD, 'b', 2));
});

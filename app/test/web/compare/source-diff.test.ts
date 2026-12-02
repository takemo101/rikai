// 完全な HTML のページを並べて比べる画面の「ソースの差分」（`compare/sourceDiff.ts`）：行ごとの差分・行番号・畳み方・計算の上限。DOM に触れない純粋な関数。資料は、作り物。
import { expect, test } from 'vitest';
import { diffLines, type LineOp, MAX_LINE_CELLS, sourceItems, splitLines } from '../../../src/web/compare/sourceDiff';

const view = (ops: readonly LineOp[]): string[] => ops.map((o) => `${o.t}:${o.s}:${o.a ?? '-'}/${o.b ?? '-'}`);

test('行に分ける：LF・CRLF・CR。末尾の改行の後ろは、行にしない。空は 0 行', () => {
  expect(splitLines('a\nb')).toEqual(['a', 'b']);
  expect(splitLines('a\r\nb\rc\n')).toEqual(['a', 'b', 'c']);
  expect(splitLines('')).toEqual([]);
  expect(splitLines('\n')).toEqual(['']);
});

test('同じソース（改行の種類だけ違うものも）：変更なし。畳むと、表示する行がない', () => {
  const d = diffLines('<p>a</p>\n<p>b</p>\n', '<p>a</p>\r\n<p>b</p>');
  expect([d.added, d.removed, d.limited]).toEqual([0, 0, false]);
  expect(d.ops.every((o) => o.t === 'eq')).toBe(true);
  expect(sourceItems(d.ops)).toEqual([]);
});

test('1 行の変更：削除と追加が、行番号（左・右）つきで出る。前後の同じ行は、行番号が合う', () => {
  const d = diffLines('<h1>題</h1>\n<p>古い</p>\n<p>終</p>', '<h1>題</h1>\n<p>新しい</p>\n<p>終</p>');
  expect(view(d.ops)).toEqual([
    'eq:<h1>題</h1>:1/1',
    'del:<p>古い</p>:2/-',
    'ins:<p>新しい</p>:-/2',
    'eq:<p>終</p>:3/3',
  ]);
  expect([d.added, d.removed]).toEqual([1, 1]);
});

test('追加だけ・削除だけ・行がずれる変更：番号は、それぞれの版の行', () => {
  const add = diffLines('a\nb', 'a\nx\ny\nb');
  expect(view(add.ops)).toEqual(['eq:a:1/1', 'ins:x:-/2', 'ins:y:-/3', 'eq:b:2/4']);
  expect([add.added, add.removed]).toEqual([2, 0]);
  const del = diffLines('a\nx\ny\nb', 'a\nb');
  expect(view(del.ops)).toEqual(['eq:a:1/1', 'del:x:2/-', 'del:y:3/-', 'eq:b:4/2']);
  const all = diffLines('', 'a\nb');
  expect(view(all.ops)).toEqual(['ins:a:-/1', 'ins:b:-/2']);
  expect(diffLines('', '').ops).toEqual([]);
});

test('並べ替え・複数の変更：共通の部分列は、同じとして残る（行の対応づけ）', () => {
  const d = diffLines('1\n2\n3\n4\n5', '1\n3\n4\nx\n5');
  expect(view(d.ops)).toEqual(['eq:1:1/1', 'del:2:2/-', 'eq:3:3/2', 'eq:4:4/3', 'ins:x:-/4', 'eq:5:5/5']);
});

test('ミニファイされた 1 行の HTML：その 1 行の、置き換え（固まらない）', () => {
  const a = `<html>${'<p>あ</p>'.repeat(5000)}</html>`;
  const b = `<html>${'<p>あ</p>'.repeat(5000)}<p>新</p></html>`;
  const d = diffLines(a, b);
  expect(d.ops.map((o) => o.t)).toEqual(['del', 'ins']);
  expect([d.added, d.removed, d.limited]).toEqual([1, 1, false]);
});

test('計算の上限：変更のある部分の行数の積が MAX_LINE_CELLS を超えたら、丸ごと「削除 → 追加」（対応づけない）。前後の同じ行は、残る', () => {
  const n = Math.ceil(Math.sqrt(MAX_LINE_CELLS)) + 10;
  const left = ['head', ...Array.from({ length: n }, (_, i) => `l${i}`), 'tail'].join('\n');
  const right = ['head', ...Array.from({ length: n }, (_, i) => `r${i}`), 'tail'].join('\n');
  const t0 = performance.now();
  const d = diffLines(left, right);
  expect(performance.now() - t0).toBeLessThan(2000);
  expect(d.limited).toBe(true);
  expect([d.added, d.removed]).toEqual([n, n]);
  expect(d.ops[0]).toMatchObject({ t: 'eq', s: 'head', a: 1, b: 1 });
  expect(d.ops.at(-1)).toMatchObject({ t: 'eq', s: 'tail', a: n + 2, b: n + 2 });
  expect(d.ops.slice(1, 1 + n).every((o) => o.t === 'del')).toBe(true); // 削除が先・追加があと
});

test('畳み方：変更の前後 3 行を残し、間の同じ行の続きは「N 行」に畳む。畳んでも 1 行しか減らないところは、畳まない', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `l${i}`);
  const changed = lines.map((s, i) => (i === 3 || i === 25 ? `${s}!` : s));
  const items = sourceItems(diffLines(lines.join('\n'), changed.join('\n')).ops);
  const shape = items.map((it) => (it.kind === 'skip' ? `skip${it.lines}` : it.op.t === 'eq' ? 'eq' : it.op.t));
  // 先頭 0〜2 は同じ（3 の前の 3 行）・del/ins・3 行・畳み（間）・3 行・del/ins・3 行・末尾（28・29：2 行）
  expect(shape).toEqual([
    'eq',
    'eq',
    'eq',
    'del',
    'ins',
    'eq',
    'eq',
    'eq',
    'skip15',
    'eq',
    'eq',
    'eq',
    'del',
    'ins',
    'eq',
    'eq',
    'eq',
    'eq',
  ]);
  // 間の同じ行が 1 行だけ残るとき（前後の窓が、1 行を残して離れる）は、畳まず、その 1 行を出す（全部が見える）
  const d = diffLines('a\n1\n2\n3\n4\n5\n6\n7\nb', 'A\n1\n2\n3\n4\n5\n6\n7\nB');
  const one = sourceItems(d.ops);
  expect(one.some((it) => it.kind === 'skip')).toBe(false);
  expect(one).toHaveLength(d.ops.length);
  // 全部が同じ行なら、表示するものがない（畳んだ印だけにならない）
  expect(sourceItems(diffLines(lines.join('\n'), lines.join('\n')).ops)).toEqual([]);
});

test('同点（同じ長さの共通部分列が複数）：前の版の先頭側の行を削除し、今の版の末尾側に追加する（文字の差分・ブロックの対応づけと同じ辿り方）', () => {
  const d = diffLines('p\na\nb\na\nb\nq', 'p\nb\na\nb\na\nq');
  expect(d.ops.map((o) => `${o.t} ${o.a ?? '-'}:${o.b ?? '-'} ${o.s}`)).toEqual([
    'eq 1:1 p',
    'del 2:- a',
    'eq 3:2 b',
    'eq 4:3 a',
    'eq 5:4 b',
    'ins -:5 a',
    'eq 6:6 q',
  ]);
});

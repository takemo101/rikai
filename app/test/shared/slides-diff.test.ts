// 版を並べて比べる画面の、スライドの対応づけ（`diffSlides`：純粋）：`id` で対応づけ、`hash`（枠の橋が出した値）で「変わった」を決める。追加・削除・変更・移動・同じ。
import { describe, expect, test } from 'vitest';
import { diffSlides, type SlideDiffRow } from '../../src/shared/slides';

const s = (id: string, hash = id): { id: string; hash: string } => ({ id, hash });
const kinds = (rows: SlideDiffRow[]): string[] => rows.map((r) => `${r.id}:${r.kind}`);

describe('diffSlides', () => {
  test('同じ：すべて same・位置が対応する', () => {
    const d = diffSlides([s('a'), s('b')], [s('a'), s('b')]);
    expect(d.rows).toEqual([
      { id: 'a', l: 0, r: 0, kind: 'same', moved: false },
      { id: 'b', l: 1, r: 1, kind: 'same', moved: false },
    ]);
    expect(d.counts).toEqual({ same: 2, changed: 0, moved: 0, added: 0, removed: 0 });
  });

  test('変更：`id` が同じで `hash` が違う。位置は左右それぞれ', () => {
    const d = diffSlides([s('a', 'x1'), s('b')], [s('a', 'x2'), s('b')]);
    expect(kinds(d.rows)).toEqual(['a:changed', 'b:same']);
    expect(d.counts.changed).toBe(1);
  });

  test('追加（右にだけ）・削除（左にだけ）：削除は、左で直前にあった行の、すぐあとに入る。先頭の削除は先頭', () => {
    const d = diffSlides([s('x'), s('a'), s('del'), s('b')], [s('a'), s('new'), s('b')]);
    expect(kinds(d.rows)).toEqual(['x:removed', 'a:same', 'del:removed', 'new:added', 'b:same']);
    expect(d.rows[0]).toMatchObject({ l: 0, r: null });
    expect(d.rows[3]).toMatchObject({ l: null, r: 1 });
    expect(d.counts).toMatchObject({ added: 1, removed: 2, same: 2 });
  });

  test('移動：`id`・`hash` が同じで、並びの順が変わった 1 枚だけが moved。先頭へ 1 枚入れても、残りは動いていない', () => {
    const moved = diffSlides([s('a'), s('b'), s('c'), s('d')], [s('a'), s('c'), s('d'), s('b')]);
    expect(kinds(moved.rows)).toEqual(['a:same', 'c:same', 'd:same', 'b:moved']);
    const inserted = diffSlides([s('a'), s('b'), s('c')], [s('n'), s('a'), s('b'), s('c')]);
    expect(kinds(inserted.rows)).toEqual(['n:added', 'a:same', 'b:same', 'c:same']);
    const swapped = diffSlides([s('a'), s('b')], [s('b'), s('a')]);
    expect(swapped.counts.moved).toBe(1);
  });

  test('変更されて、動いた：印は changed（`moved: true` で、移動も伝える）', () => {
    const d = diffSlides([s('a'), s('b', 'b1'), s('c')], [s('b', 'b2'), s('a'), s('c')]);
    const b = d.rows.find((r) => r.id === 'b');
    expect(b).toMatchObject({ kind: 'changed' });
    expect(d.rows.filter((r) => r.moved).length).toBe(1);
  });

  test('空・片方が空：すべて追加／削除。重複した id（検査は通らない入力）でも、固まらない', () => {
    expect(kinds(diffSlides([], [s('a')]).rows)).toEqual(['a:added']);
    expect(kinds(diffSlides([s('a')], []).rows)).toEqual(['a:removed']);
    expect(diffSlides([], []).rows).toEqual([]);
    expect(diffSlides([s('a'), s('a')], [s('a'), s('a')]).rows).toHaveLength(1);
  });

  test('200 枚の入れ替え：固まらない（`SLIDES_MAX`）', () => {
    const l = Array.from({ length: 200 }, (_, i) => s(`s${i}`));
    const r = [...l].reverse();
    const t = Date.now();
    const d = diffSlides(l, r);
    expect(Date.now() - t).toBeLessThan(500);
    expect(d.rows).toHaveLength(200);
  });
});

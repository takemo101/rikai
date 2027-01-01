import { expect, test } from 'vitest';
import type { Board, BoardFrame } from '../../src/shared/board';
import { boardChanges } from '../../src/web/board/boardChanges';

const frame = (id: string, extra: Partial<BoardFrame> = {}): BoardFrame => ({
  id,
  image: `${id}.png`,
  title: id,
  ...extra,
});
const board = (...frames: BoardFrame[]): Board => ({ aspect: '4:3', frames });

test('追加・削除・説明の変更を、前の値つきで出す', () => {
  const prev = board(frame('a', { caption: '前の説明' }), frame('b'), frame('gone', { title: '消える' }));
  const next = board(frame('a', { caption: '新しい説明' }), frame('b'), frame('c'));
  const d = boardChanges(prev, next);
  expect([d.changed, d.added, d.removed]).toEqual([1, 1, ['消える']]);
  expect(d.byId.get('a')).toEqual({
    kind: 'changed',
    lines: ['説明：前は「前の説明」'],
  });
  expect(d.byId.get('c')).toEqual({ kind: 'added', lines: [] });
  expect(d.byId.has('b')).toBe(false);
});

test('AI の理由（change）だけの違いは、変更にしない', () => {
  const prev = board(frame('a'), frame('b'));
  const next = board(frame('a', { change: '理由' }), frame('b'));
  const d = boardChanges(prev, next);
  expect(d.changed).toBe(0);
  expect(d.byId.size).toBe(0);
});

test('画像の差し替えと、順番の入れ替え', () => {
  const d = boardChanges(board(frame('a'), frame('b')), board(frame('b'), frame('a', { image: 'a2.png' })));
  expect(d.reordered).toBe(true);
  expect(d.byId.get('a')).toEqual({ kind: 'changed', lines: ['画像を差し替えました'] });
});

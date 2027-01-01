// ボードの「変更を重ねる」：前の版との突き合わせ（`shared/board.ts` の `diffBoards`）を、コマごとの印と、前の値の行にする。
import { type Board, type BoardFrame, diffBoards } from '../../shared/board';

export interface FrameChange {
  kind: 'added' | 'changed';
  /** 「説明：前は…」のような行（added は空） */
  lines: string[];
}

export interface BoardChanges {
  byId: ReadonlyMap<string, FrameChange>;
  changed: number;
  added: number;
  removed: string[];
  reordered: boolean;
}

const before = (label: string, value: string | undefined): string => `${label}：前は${value ? `「${value}」` : 'なし'}`;

export function boardChanges(prev: Board, next: Board): BoardChanges {
  const diff = diffBoards(prev, next);
  const byId = new Map<string, FrameChange>();
  const removed: string[] = [];
  let changed = 0;
  let added = 0;
  for (const row of diff.frames) {
    if (row.kind === 'removed') {
      removed.push((prev.frames[row.prev as number] as BoardFrame).title);
      continue;
    }
    if (row.kind === 'added') {
      added++;
      byId.set(row.id, { kind: 'added', lines: [] });
      continue;
    }
    const a = prev.frames[row.prev as number] as BoardFrame;
    const lines: string[] = [];
    if (row.fields.includes('title')) lines.push(before('題', a.title));
    if (row.fields.includes('caption')) lines.push(before('説明', a.caption));
    if (row.fields.includes('note')) lines.push(before('メモ', a.note));
    if (row.imageChanged) lines.push('画像を差し替えました');
    // `change`（AI の理由）だけの違いは、変更にしない
    if (!lines.length) continue;
    changed++;
    byId.set(row.id, { kind: 'changed', lines });
  }
  return { byId, changed, added, removed, reordered: diff.reordered };
}

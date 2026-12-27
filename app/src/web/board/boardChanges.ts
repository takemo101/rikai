// ボードの「変更を重ねる」：前の版との突き合わせ（`shared/board.ts` の `diffBoards`）を、コマごとの印と、前の値の行にする。
import { type Board, type BoardFrame, diffBoards } from '../../shared/board';
import { shownSlot } from '../../shared/boardMedia';
import type { FrameState } from '../../shared/types';
import { durBadge } from './video/playerText';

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

export function boardChanges(prev: Board, next: Board, stateOf: (id: string) => FrameState | undefined): BoardChanges {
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
    const b = next.frames[row.next as number] as BoardFrame;
    const lines: string[] = [];
    if (row.fields.includes('title')) lines.push(before('題', a.title));
    if (row.fields.includes('caption')) lines.push(before('説明', a.caption));
    if (row.fields.includes('note')) lines.push(before('メモ', a.note));
    // 尺は、見えている札の言い方で比べる（省いた `sec` と既定の秒は同じ）
    const was = durBadge(a, stateOf(row.id));
    const now = durBadge(b, stateOf(row.id));
    if (row.fields.includes('sec') && was !== now) lines.push(`尺：${was} → ${now}`);
    if (row.imageChanged)
      lines.push(shownSlot(b, stateOf(row.id)).kind === 'video' ? '動画を差し替えました' : '画像を差し替えました');
    // `change`（AI の理由）だけの違いは、変更にしない
    if (!lines.length) continue;
    changed++;
    byId.set(row.id, { kind: 'changed', lines });
  }
  return { byId, changed, added, removed, reordered: diff.reordered };
}

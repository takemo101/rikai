// 「このコマについて聞く」の引用：AI が `id` で探せて、人にも分かる 1 行
import type { Board } from '../../shared/board';

export function frameRef(board: Board, id: string): string | null {
  const i = board.frames.findIndex((f) => f.id === id);
  const f = board.frames[i];
  return f ? `コマ ${i + 1}「${f.title}」（id: ${f.id}）` : null;
}

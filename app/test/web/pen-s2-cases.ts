// 筆圧のない印の golden（変更前の出力）の入力
import type { BoardMark } from '../../src/shared/types';

const pts = (n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [0.1 + (i * 0.8) / Math.max(1, n - 1), 0.3 + 0.2 * Math.sin(i)]);
export const GOLDEN_MARKS: BoardMark[] = [
  ...(['pen', 'arrow', 'rect', 'ellipse', 'pin'] as const).flatMap((kind) =>
    ([1, 2, 3] as const).map((width): BoardMark => {
      const n = kind === 'pen' ? 9 : kind === 'pin' ? 1 : 2;
      return { kind, color: 'red', width, points: pts(n), ...(kind === 'pin' ? { text: '付箋' } : {}) };
    }),
  ),
  { kind: 'pen', color: 'blue', width: 2, points: [[0.5, 0.5]] },
];

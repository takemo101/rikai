// 2 本同期（F86）の、コマの時刻。fps の違う素材は、左の時刻をそのまま入れると、コマの境目で前のコマが出る。
import { describe, expect, it } from 'vitest';
import { comaTime } from '../../src/web/board/video/useDeck';

describe('comaTime', () => {
  it('境目の時刻（30fps の 12 コマ目＝24fps の 10 コマ目の頭）は、次のコマの真ん中にする', () => {
    expect(comaTime(12.5 / 30, 24, 48)).toBeCloseTo(10.5 / 24, 9);
  });
  it('短い素材は、最後のコマで止まる', () => {
    expect(comaTime(1.9, 24, 38)).toBeCloseTo(37.5 / 24, 9);
  });
});

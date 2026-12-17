// ペンの線の間引き（F79：`board/draw/simplify.ts`）：64 点以下・始点と終点を残す・もう一度かけても同じ・形を保つ・誤差の上限。
import { describe, expect, test } from 'vitest';
import { PEN_POINTS_MAX } from '../../src/shared/boardMarks';
import { douglasPeucker, simplifyPen } from '../../src/web/board/draw/simplify';

type P = [number, number];
const round4 = (n: number): number => Math.round(n * 10000) / 10000;

/** 手書きの円（生の点が多い）：中心 (0.5, 0.5)・半径 0.2・揺れ（決まった値）つき */
function circle(n: number, r = 0.2): P[] {
  return Array.from({ length: n }, (_, i): P => {
    const a = (i / (n - 1)) * Math.PI * 2;
    const wobble = Math.sin(i * 12.9898) * 0.0004;
    return [round4(0.5 + Math.cos(a) * (r + wobble)), round4(0.5 + Math.sin(a) * (r + wobble))];
  });
}

describe('simplifyPen', () => {
  test('手書きの円（1000 点）：64 点以下・始点と終点を残す・円の形を保つ（中心から半径の近くにある）', () => {
    const raw = circle(1000);
    const out = simplifyPen(raw, 1);
    expect(out.length).toBeLessThanOrEqual(PEN_POINTS_MAX);
    expect(out.length).toBeGreaterThan(12);
    expect(out[0]).toEqual(raw[0]);
    expect(out[out.length - 1]).toEqual(raw[raw.length - 1]);
    for (const [x, y] of out) expect(Math.abs(Math.hypot(x - 0.5, y - 0.5) - 0.2)).toBeLessThan(0.002);
  });

  test('揺れが大きい（許容 0.002 では 64 点を超える）線：許容を 2 倍ずつ上げて、形を保ったまま減らす（等間隔に取るのは、最後の手段）', () => {
    const noisy = circle(1000).map(
      ([x, y], i): P => [round4(x + Math.sin(i * 7.7) * 0.004), round4(y + Math.cos(i * 5.3) * 0.004)],
    );
    const out = simplifyPen(noisy, 1);
    expect(out.length).toBeLessThan(PEN_POINTS_MAX); // 許容を上げて、64 点に届く前に収まる（等間隔なら、ちょうど 64）
    expect(out.length).toBeGreaterThan(8);
    expect(out[0]).toEqual(noisy[0]);
    expect(out[out.length - 1]).toEqual(noisy[999]);
  });

  test('もう一度かけても、同じ（べき等）', () => {
    for (const n of [80, 300, 1000]) {
      const once = simplifyPen(circle(n), 0.75);
      expect(simplifyPen(once, 0.75)).toEqual(once);
    }
  });

  test('直線は 2 点・同じ点の連続は 1 つに・点が 1 つ・2 つはそのまま', () => {
    const line: P[] = Array.from({ length: 50 }, (_, i): P => [round4(0.1 + i * 0.01), round4(0.2 + i * 0.005)]);
    expect(simplifyPen(line, 1)).toEqual([line[0], line[49]]);
    expect(
      simplifyPen(
        [
          [0.1, 0.1],
          [0.1, 0.1],
          [0.1, 0.1],
        ],
        1,
      ),
    ).toEqual([[0.1, 0.1]]);
    expect(simplifyPen([[0.2, 0.3]], 1)).toEqual([[0.2, 0.3]]);
    expect(
      simplifyPen(
        [
          [0.2, 0.3],
          [0.4, 0.5],
        ],
        1,
      ),
    ).toEqual([
      [0.2, 0.3],
      [0.4, 0.5],
    ]);
    expect(simplifyPen([], 1)).toEqual([]);
  });

  test('許容を上限（0.05）まで上げても 64 点を超える（大きなジグザグ）ときは、等間隔に 64 点を取る（始点・終点を含む）', () => {
    const zig: P[] = Array.from({ length: 400 }, (_, i): P => [round4(0.05 + (i / 399) * 0.9), i % 2 ? 0.1 : 0.9]);
    const out = simplifyPen(zig, 1);
    expect(out).toHaveLength(PEN_POINTS_MAX);
    expect(out[0]).toEqual(zig[0]);
    expect(out[out.length - 1]).toEqual(zig[399]);
  });

  test('縦長の画像（aspect が大きい）でも、y の距離を幅の単位に直して測る：横の揺れと縦の揺れが、同じ長さで扱われる', () => {
    // 同じ形（縦の揺れ 0.003）：aspect 4（縦長）では、揺れが 0.012 になって残り、aspect 0.25（横長）では、0.00075 になって落ちる
    const wobble: P[] = [
      [0.1, 0.5],
      [0.2, 0.503],
      [0.3, 0.5],
    ];
    expect(douglasPeucker(wobble, 0.002, 4)).toHaveLength(3);
    expect(douglasPeucker(wobble, 0.002, 0.25)).toHaveLength(2);
  });

  test('長い線（4096 点）でも、深い再帰にならず、速い', () => {
    const t0 = performance.now();
    const out = simplifyPen(circle(4096), 0.5);
    expect(out.length).toBeLessThanOrEqual(PEN_POINTS_MAX);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

// ペンの線の間引き（F79：`board/draw/simplify.ts`）：64 点以下・始点と終点を残す・もう一度かけても同じ・形を保つ・誤差の上限。
import { describe, expect, test } from 'vitest';
import { PEN_POINTS_MAX } from '../../src/shared/boardMarks';
import { douglasPeucker, simplifyPen, simplifyPenPressure } from '../../src/web/board/draw/simplify';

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

describe('simplifyPenPressure（F81）', () => {
  const line = (n: number): P[] => Array.from({ length: n }, (_, i): P => [round4(0.1 + (0.8 * i) / (n - 1)), 0.5]);

  test('筆圧が一定：simplifyPen と同じ点を残し、筆圧は同じ値のまま', () => {
    const raw = circle(1000);
    const out = simplifyPenPressure(raw, Array(raw.length).fill(0.6), 1, 2);
    expect(out.points).toEqual(simplifyPen(raw, 1));
    expect(out.pressures.every((p) => p === 0.6)).toBe(true);
  });

  test('直線でも、途中で筆圧が大きく膨らむ点は残す（筆圧の誤差を見ない間引きは、直線の 2 点だけにする）', () => {
    const raw = line(101);
    const prs = raw.map((_, i) => (i === 50 ? 1 : 0.1));
    expect(simplifyPen(raw, 1)).toHaveLength(2);
    const out = simplifyPenPressure(raw, prs, 1, 2);
    expect(out.points.some(([x]) => x === raw[50]?.[0])).toBe(true);
    expect(out.pressures).toContain(1);
  });

  test('64 点以下・始点と終点・points と pressures は同じ長さ・筆圧は小数 2 桁・もう一度かけても同じ', () => {
    const raw = circle(1000);
    const prs = raw.map((_, i) => 0.5 + 0.5 * Math.sin(i / 7) * Math.cos(i / 31));
    const out = simplifyPenPressure(raw, prs, 1, 3);
    expect(out.points.length).toBeLessThanOrEqual(PEN_POINTS_MAX);
    expect(out.pressures).toHaveLength(out.points.length);
    expect(out.points[0]).toEqual(raw[0]);
    expect(out.points.at(-1)).toEqual(raw[999]);
    for (const p of out.pressures) expect(Math.round(p * 100) / 100).toBe(p);
    expect(simplifyPenPressure(out.points, out.pressures, 1, 3)).toEqual(out);
  });

  test('同じ位置の続く点：筆圧の大きい方を残す／等間隔に取り直しても、筆圧は同じ添字', () => {
    const dup = simplifyPenPressure(
      [
        [0.1, 0.1],
        [0.1, 0.1],
        [0.5, 0.5],
      ],
      [0.2, 0.9, 0.4],
      1,
      2,
    );
    expect(dup.pressures).toEqual([0.9, 0.4]);
    const raw = circle(1000, 0.4).map(
      ([x, y], i): P => [round4(x + Math.sin(i * 3.1) * 0.03), round4(y + Math.cos(i * 2.3) * 0.03)],
    );
    const prs = raw.map((_, i) => round4(i / 999));
    const out = simplifyPenPressure(raw, prs, 1, 2);
    out.points.forEach((pt, i) => {
      const at = raw.findIndex(([x, y]) => x === pt[0] && y === pt[1]);
      expect(out.pressures[i]).toBe(Math.round((prs[at] as number) * 100) / 100);
    });
  });
});

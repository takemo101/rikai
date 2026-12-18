// 筆圧つきのペンの輪郭（F81：`web/board/penOutline.ts`）：円＋外接線の台形の和集合。純粋関数。
import { describe, expect, test } from 'vitest';
import { penOutline } from '../../src/web/board/penOutline';

/** 部分パス（M…Z）に分け、数を取り出す */
const subs = (d: string): number[][] =>
  d
    .split('Z')
    .filter(Boolean)
    .map((s) => (s.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number));

/** 台形（4 点・8 数）の、符号つきの面積（靴紐の公式） */
const area = (n: number[]): number => {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    a += (n[2 * i] as number) * (n[2 * j + 1] as number) - (n[2 * j] as number) * (n[2 * i + 1] as number);
  }
  return a / 2;
};

describe('penOutline', () => {
  test('小さな例の d を固定する（半径の違う 2 点：円 2 つ＋台形 1 つ）', () => {
    expect(
      penOutline(
        [
          [10, 10],
          [30, 10],
        ],
        [2, 4],
      ),
    ).toBe(
      'M8 10A2 2 0 1 0 12 10A2 2 0 1 0 8 10Z' +
        'M26 10A4 4 0 1 0 34 10A4 4 0 1 0 26 10Z' +
        'M9.8 11.99L29.6 13.98L29.6 6.02L9.8 8.01Z',
    );
  });

  test('半径が同じなら、台形の幅は直径（線に直交する向き）', () => {
    const t = subs(
      penOutline(
        [
          [0, 0],
          [10, 0],
        ],
        [3, 3],
      ),
    )[2] as number[];
    // M(0,-3)→(10,-3)→(10,3)→(0,3) ではなく、向きは n⁺ が先：幅 6
    const ys = [t[1], t[3], t[5], t[7]] as number[];
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(6);
  });

  test('半径が違うと、台形の端の幅が、それぞれの円の直径になる（接線の長さの補正はあるが、ほぼ直径）', () => {
    const t = subs(
      penOutline(
        [
          [0, 0],
          [100, 0],
        ],
        [2, 6],
      ),
    )[2] as number[];
    const startW = Math.hypot((t[0] as number) - (t[6] as number), (t[1] as number) - (t[7] as number));
    const endW = Math.hypot((t[2] as number) - (t[4] as number), (t[3] as number) - (t[5] as number));
    expect(startW).toBeCloseTo(4, 1);
    expect(endW).toBeCloseTo(12, 1);
  });

  test('部分パスの向きが、すべて同じ（穴が開かない）：円も台形も、あらゆる向きの区間で', () => {
    const pts: [number, number][] = [
      [10, 10],
      [60, 20],
      [40, 80],
      [5, 50],
      [90, 90],
    ];
    const t = subs(penOutline(pts, [2, 6, 3, 8, 1]));
    const signs = t.filter((n) => n.length === 8).map((n) => Math.sign(area(n)));
    expect(signs.length).toBe(4);
    expect(new Set(signs).size).toBe(1);
    // 円の向きは台形と同じ（円は sweep=0。台形が円と逆だと、重なりが打ち消される）
    expect(signs[0]).toBe(-1);
  });

  test('同じ位置の重複点・一方が他方を含む区間は、台形を作らず NaN も出さない', () => {
    const d = penOutline(
      [
        [10, 10],
        [10, 10],
        [11, 10],
      ],
      [5, 5, 9],
    );
    expect(d).not.toMatch(/NaN|Infinity/);
    expect(subs(d).filter((n) => n.length === 8).length).toBe(0);
  });

  test('点が 1 つ・半径 0 でも落ちない', () => {
    expect(penOutline([[5, 5]], [0])).toBe('M5 5A0 0 0 1 0 5 5A0 0 0 1 0 5 5Z');
    expect(penOutline([], [])).toBe('');
  });
});

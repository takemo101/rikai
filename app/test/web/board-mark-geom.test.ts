// 書き込みの印の、画面の形（F79：`web/board/markGeom.ts`）：印 1 つ → SVG の `d`・色・太さ・白い縁取り。画像の左上 (0,0)・右下 (1,1) の正規化の座標を、画像の大きさに掛ける。画面の SVG と、送る画像の合成が、同じ `d` を使う。
import { describe, expect, test } from 'vitest';
import { MARK_COLOR_VALUE, MARK_WIDTH_RATIO } from '../../src/shared/boardMarks';
import type { BoardMark } from '../../src/shared/types';
import { containBox, markAnchor, markShape, marksBox } from '../../src/web/board/markGeom';

const mark = (kind: BoardMark['kind'], points: [number, number][], over: Partial<BoardMark> = {}): BoardMark => ({
  kind,
  color: 'red',
  width: 2,
  points,
  ...over,
});

describe('markShape', () => {
  test('四角：対角の 2 隅から、閉じた長方形（点の順に依らない）。色・太さは、固定の表から', () => {
    const a = markShape(
      mark('rect', [
        [0.2, 0.25],
        [0.5, 0.75],
      ]),
      1000,
      400,
    );
    expect(a.d).toBe('M200 100 H500 V300 H200 Z');
    expect(a.stroke).toBe(MARK_COLOR_VALUE.red);
    expect(a.width).toBeCloseTo(MARK_WIDTH_RATIO[2] * 1000);
    expect(a.halo).toBeGreaterThan(a.width); // 白い縁取りは、線より太い
    expect(a.fill).toBeNull();
    expect(
      markShape(
        mark('rect', [
          [0.5, 0.75],
          [0.2, 0.25],
        ]),
        1000,
        400,
      ).d,
    ).toBe(a.d);
  });

  test('線の太さは、画像の幅に対する比率（細・中・太）：画像が 2 倍の大きさなら、太さも 2 倍', () => {
    const w = (width: 1 | 2 | 3, W: number): number =>
      markShape(
        mark(
          'pen',
          [
            [0, 0],
            [1, 1],
          ],
          { width },
        ),
        W,
        W,
      ).width;
    expect(w(1, 800)).toBeCloseTo(0.004 * 800);
    expect(w(2, 800)).toBeCloseTo(0.0075 * 800);
    expect(w(3, 800)).toBeCloseTo(0.013 * 800);
    expect(w(2, 1600)).toBeCloseTo(w(2, 800) * 2);
  });

  test('丸：外接の楕円（2 つの円弧で閉じる）。中心・半径は、対角の 2 隅から', () => {
    const s = markShape(
      mark(
        'ellipse',
        [
          [0.1, 0.2],
          [0.5, 0.6],
        ],
        { color: 'green' },
      ),
      1000,
      1000,
    );
    expect(s.d).toBe('M100 400 A200 200 0 1 0 500 400 A200 200 0 1 0 100 400 Z');
    expect(s.stroke).toBe(MARK_COLOR_VALUE.green);
  });

  test('矢印：始点→終点の線＋終点の矢じり（2 本）。右向き・下向きで、矢じりは、終点の手前に開く', () => {
    const right = markShape(
      mark('arrow', [
        [0.1, 0.5],
        [0.6, 0.5],
      ]),
      1000,
      1000,
    ).d;
    expect(right.startsWith('M100 500 L600 500 M')).toBe(true);
    const nums = right.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    // [100,500, 600,500, h1x,h1y, 600,500, h2x,h2y]
    expect(nums).toHaveLength(10);
    const [, , , , h1x, h1y, , , h2x, h2y] = nums as number[];
    expect(h1x).toBeLessThan(600);
    expect(h2x).toBeLessThan(600);
    expect((h1y as number) + (h2y as number)).toBeCloseTo(1000, 0); // 線の上下に、対称
    expect(h1y).not.toBeCloseTo(500, 0);
    // 矢じりの長さは、画像の幅の下限を持つ（細い線でも見える）
    expect(600 - (h1x as number)).toBeGreaterThanOrEqual(1000 * 0.022 * Math.cos((28 * Math.PI) / 180) - 0.01);
  });

  test('ペン：点の列の折れ線（M … L …）。付箋ピン：点の円（塗りつぶし）', () => {
    expect(
      markShape(
        mark('pen', [
          [0.1, 0.1],
          [0.2, 0.3],
          [0.3, 0.1],
        ]),
        500,
        500,
      ).d,
    ).toBe('M50 50 L100 150 L150 50');
    const pin = markShape(mark('pin', [[0.5, 0.5]], { color: 'blue', text: 'ここ' }), 1000, 600);
    expect(pin.fill).toBe(MARK_COLOR_VALUE.blue);
    expect(pin.d.startsWith('M490 300 A10 10')).toBe(true); // 半径は、画像の幅の 1%
  });

  test('点が足りない印（検査の前の値）でも、落ちない：空の d', () => {
    expect(markShape(mark('rect', []), 100, 100).d).toBe('');
    expect(markShape(mark('arrow', [[0.5, 0.5]]), 100, 100).d).toBe('');
    expect(markShape(mark('ellipse', [[0.5, 0.5]]), 100, 100).d).toBe('');
  });
});

describe('markAnchor・marksBox：番号の丸の位置・選んだ印の枠', () => {
  test('最初の印の近く：付箋ピン＝点・矢印＝始点・ほかは外接の左上。印がなければ null', () => {
    expect(markAnchor([mark('pin', [[0.4, 0.6]])])).toEqual([0.4, 0.6]);
    expect(
      markAnchor([
        mark('arrow', [
          [0.7, 0.8],
          [0.1, 0.1],
        ]),
      ]),
    ).toEqual([0.7, 0.8]);
    expect(
      markAnchor([
        mark('rect', [
          [0.5, 0.6],
          [0.2, 0.3],
        ]),
      ]),
    ).toEqual([0.2, 0.3]);
    expect(
      markAnchor([
        mark('pen', [
          [0.5, 0.2],
          [0.3, 0.9],
          [0.6, 0.4],
        ]),
      ]),
    ).toEqual([0.3, 0.2]);
    expect(
      markAnchor([
        mark('rect', [
          [0.5, 0.6],
          [0.2, 0.3],
        ]),
        mark('pin', [[0.9, 0.9]]),
      ]),
    ).toEqual([0.2, 0.3]); // 最初の印
    expect(markAnchor([])).toBeNull();
  });

  test('marksBox：すべての印の外接（正規化の座標）', () => {
    expect(
      marksBox([
        mark('rect', [
          [0.2, 0.3],
          [0.5, 0.4],
        ]),
        mark('pin', [[0.9, 0.1]]),
      ]),
    ).toEqual([0.2, 0.1, 0.9, 0.4]);
    expect(marksBox([])).toBeNull();
  });
});

describe('containBox：画像を枠に、全体が入るように置いた場所（並べる比較で、左右の画像の大きさが違うとき）', () => {
  test('同じ縦横比なら、枠いっぱい。横長の画像は、上下に余白・縦長の画像は、左右に余白（中央）', () => {
    expect(containBox(800, 600, 400, 300)).toEqual({ left: 0, top: 0, width: 1, height: 1 });
    const wide = containBox(800, 800, 800, 400);
    expect(wide).toEqual({ left: 0, top: 0.25, width: 1, height: 0.5 });
    const tall = containBox(800, 800, 400, 800);
    expect(tall).toEqual({ left: 0.25, top: 0, width: 0.5, height: 1 });
  });

  test('大きさが分からない・枠が 0 のときは、枠いっぱい', () => {
    const full = { left: 0, top: 0, width: 1, height: 1 };
    expect(containBox(800, 600, null, null)).toEqual(full);
    expect(containBox(0, 600, 400, 300)).toEqual(full);
    expect(containBox(800, 600, 0, 300)).toEqual(full);
  });
});

describe('markShape：筆圧（F81）', () => {
  const pen = (over: Partial<BoardMark> = {}): BoardMark =>
    mark(
      'pen',
      [
        [0.1, 0.5],
        [0.3, 0.5],
        [0.5, 0.6],
      ],
      over,
    );

  test('筆圧なしの印は、変更前の d・width・halo・fill・stroke が 1 文字も変わらない（golden）', async () => {
    const { GOLDEN_MARKS } = await import('./pen-s2-cases');
    const golden = (await import('./pen-s2-golden.json')).default;
    const now = GOLDEN_MARKS.map((m) => markShape(m, 1000, 600));
    expect(now).toEqual(golden.shapes.map((s) => ({ ...s, haloFill: false })));
  });

  test('筆圧つき：塗りの輪郭・線なし・縁取りは塗り＋外への広がりが今と同じ', () => {
    const s = markShape(pen({ pressures: [0, 0.5, 1] }), 1000, 600);
    const base = MARK_WIDTH_RATIO[2] * 1000;
    expect(s.width).toBe(0);
    expect(s.fill).toBe(s.stroke);
    expect(s.haloFill).toBe(true);
    expect(s.halo).toBe(Math.max(2, 1000 * 0.004));
    // p=0.5 の点の半径は基準の半分（今の太さ）・p=0 は 0.3 倍・p=1 は 1.7 倍
    const arcs = [...s.d.matchAll(/A([\d.]+) /g)].map((m) => Number(m[1]));
    expect(arcs[0]).toBeCloseTo((base * 0.3) / 2, 1);
    expect(arcs[2]).toBeCloseTo(base / 2, 1);
    expect(arcs[4]).toBeCloseTo((base * 1.7) / 2, 1);
  });

  test('pressures の長さが points と違っても落ちず、折れ線に戻る', () => {
    const s = markShape(pen({ pressures: [0.2, 0.9] }), 1000, 600);
    expect(s.d).toBe(markShape(pen(), 1000, 600).d);
    expect(s.haloFill).toBe(false);
    expect(s.width).toBeGreaterThan(0);
  });
});

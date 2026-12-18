// 書き込みの印（F79。`shared/boardMarks.ts`）：`normMarks`（種類ごとの点の数・座標の丸め・NaN・文字の上限・色・太さ・上限・AI の印・最小の大きさ・べき等）・`markBBox`・`markAt`・`feedbackMark`。座標・文は、作り物。
import { expect, test } from 'vitest';
import {
  feedbackMark,
  hasMarks,
  markAt,
  markBBox,
  normMarks,
  PRESSURE_FLAT,
  PRESSURE_SCALE_MAX,
  PRESSURE_SCALE_MIN,
  penPath,
  pressureScale,
} from '../../src/shared/boardMarks';
import type { BoardMark } from '../../src/shared/types';

const rect = (over: Record<string, unknown> = {}) => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.2, 0.2],
    [0.6, 0.5],
  ],
  ...over,
});
const pen = (n: number, over: Record<string, unknown> = {}) => ({
  kind: 'pen',
  color: 'blue',
  width: 1,
  points: Array.from({ length: n }, (_, i) => [0.1 + i * 0.01, 0.1 + (i % 3) * 0.02]),
  ...over,
});
const pin = (over: Record<string, unknown> = {}) => ({
  kind: 'pin',
  color: 'green',
  width: 3,
  points: [[0.5, 0.5]],
  text: 'ここ',
  ...over,
});

function check(raw: unknown, opts: { ai?: boolean } = {}): { marks: BoardMark[] | null; errs: string[] } {
  const errs: string[] = [];
  const marks = normMarks(raw, 'marks', errs, opts);
  if (errs.length) expect(marks).toBeNull();
  return { marks, errs };
}
const errsOf = (raw: unknown, opts: { ai?: boolean } = {}): string[] => check(raw, opts).errs;

test('normMarks：なければ空の配列。配列でないものは断る。正しい印は、新しいオブジェクトに整える（キーの順は kind・color・width・points・pressures・text）', () => {
  expect(check(undefined)).toEqual({ marks: [], errs: [] });
  expect(check(null)).toEqual({ marks: [], errs: [] });
  expect(check([])).toEqual({ marks: [], errs: [] });
  expect(errsOf({})).toEqual(['marks は配列で指定してください']);
  expect(errsOf('x')).toEqual(['marks は配列で指定してください']);
  const raw = [rect(), pin()];
  const { marks } = check(raw);
  expect(marks).toEqual([
    {
      kind: 'rect',
      color: 'red',
      width: 2,
      points: [
        [0.2, 0.2],
        [0.6, 0.5],
      ],
    },
    { kind: 'pin', color: 'green', width: 3, points: [[0.5, 0.5]], text: 'ここ' },
  ]);
  const [first, second] = marks as BoardMark[];
  expect(Object.keys(second as BoardMark)).toEqual(['kind', 'color', 'width', 'points', 'text']);
  expect(first).not.toBe(raw[0]);
  expect(first?.points[0]).not.toBe(raw[0]?.points[0]);
});

test('normMarks：色・太さを省くと、赤・中。列挙の外（色の名前・数・文字）は断る', () => {
  expect(
    check([
      {
        kind: 'arrow',
        points: [
          [0.1, 0.1],
          [0.5, 0.5],
        ],
      },
    ]).marks,
  ).toEqual([
    {
      kind: 'arrow',
      color: 'red',
      width: 2,
      points: [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
    },
  ]);
  for (const color of ['#ff0000', 'RED', 'purple', 1, true])
    expect(errsOf([rect({ color })]), String(color)).toEqual(['marks[0].color は red / blue / green / black のどれか']);
  for (const width of [0, 4, 1.5, '2', 'thick', -1])
    expect(errsOf([rect({ width })]), String(width)).toEqual(['marks[0].width は 1 / 2 / 3 のどれか']);
  expect(errsOf([rect({ kind: 'star' })])).toEqual(['marks[0].kind は pen / arrow / rect / ellipse / pin のどれか']);
  expect(errsOf([rect({ kind: undefined })])).toEqual(['marks[0].kind は pen / arrow / rect / ellipse / pin のどれか']);
});

test('normMarks：種類ごとの点の数（矢印・四角・丸は 2・ピンは 1・ペンは 2〜64）', () => {
  for (const kind of ['arrow', 'rect', 'ellipse']) {
    expect(errsOf([rect({ kind, points: [[0.1, 0.1]] })]), kind).toEqual([
      `marks[0].points は 2 点（${{ arrow: '矢印', rect: '四角', ellipse: '丸' }[kind]}）`,
    ]);
    expect(
      errsOf([
        rect({
          kind,
          points: [
            [0.1, 0.1],
            [0.5, 0.5],
            [0.9, 0.9],
          ],
        }),
      ]),
      kind,
    ).toHaveLength(1);
    expect(errsOf([rect({ kind })]), kind).toEqual([]);
  }
  expect(errsOf([pin({ points: [] })])).toEqual(['marks[0].points は 1 点（付箋ピン）']);
  expect(
    errsOf([
      pin({
        points: [
          [0.1, 0.1],
          [0.2, 0.2],
        ],
      }),
    ]),
  ).toEqual(['marks[0].points は 1 点（付箋ピン）']);
  expect(errsOf([pen(1)])).toEqual(['marks[0].points は 2〜64 点（ペン）']);
  expect(errsOf([pen(2)])).toEqual([]);
  expect(errsOf([pen(64)])).toEqual([]);
  expect(errsOf([pen(65)])).toEqual(['marks[0].points は 2〜64 点（ペン）']);
  expect(errsOf([rect({ points: 'x' })])).toEqual(['marks[0].points は配列で指定してください']);
  expect(errsOf([rect({ points: undefined })])).toEqual(['marks[0].points は配列で指定してください']);
  // 巨大な配列は、回さずに断る
  expect(errsOf([pen(2, { points: new Array(10_000_000) })])).toEqual(['marks[0].points は 2〜64 点（ペン）']);
});

test('normMarks：座標は有限の数だけ（NaN・Infinity・文字・null・3 つ組は断る）。範囲外の有限の数は 0〜1 に丸める。4 桁にする', () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '0.5', null, undefined, {}, [0.5]])
    expect(
      errsOf([
        rect({
          points: [
            [0.1, 0.1],
            [bad, 0.5],
          ],
        }),
      ]),
      String(bad),
    ).toEqual(['marks[0].points[1] は [x, y]（有限の数 2 つ。0〜1：画像の左上が (0,0)）']);
  expect(
    errsOf([
      rect({
        points: [
          [0.1, 0.1],
          [0.5, 0.5, 0.5],
        ],
      }),
    ]),
  ).toHaveLength(1);
  expect(errsOf([rect({ points: [[0.1, 0.1], 'a'] })])).toHaveLength(1);
  expect(
    check([
      rect({
        points: [
          [-5, 2],
          [1e300, -1e300],
        ],
      }),
    ]).marks?.[0]?.points,
  ).toEqual([
    [0, 1],
    [1, 0],
  ]);
  expect(
    check([
      rect({
        points: [
          [0.123456, 0.1],
          [0.55554, 0.99996],
        ],
      }),
    ]).marks?.[0]?.points,
  ).toEqual([
    [0.1235, 0.1],
    [0.5555, 1],
  ]);
});

test('normMarks：べき等（何度かけても同じ）。出力は、入力と別のオブジェクト', () => {
  const once = check([
    rect({
      points: [
        [0.123456, 0.2],
        [0.6, 0.5],
      ],
    }),
    pen(10),
    pin({ text: '  a  b ' }),
  ]).marks;
  expect(check(once).marks).toEqual(once);
});

test('normMarks：ピンの文は必須（1〜80 字・コードポイント）。見える形・空白は 1 つ。pin 以外の text は断る', () => {
  expect(errsOf([pin({ text: undefined })])).toEqual(['marks[0].text が必要です（付箋ピンの文：1〜80 字）']);
  expect(errsOf([pin({ text: '' })])).toEqual(['marks[0].text が空（付箋ピンの文は必須です）']);
  expect(errsOf([pin({ text: ' \n ' })])).toEqual(['marks[0].text が空（付箋ピンの文は必須です）']);
  expect(errsOf([pin({ text: 5 })])).toEqual(['marks[0].text が必要です（付箋ピンの文：1〜80 字）']);
  expect(errsOf([pin({ text: 'あ'.repeat(80) })])).toEqual([]);
  expect(errsOf([pin({ text: '😀'.repeat(80) })])).toEqual([]);
  expect(errsOf([pin({ text: 'あ'.repeat(81) })])).toEqual(['marks[0].text は 80 字まで']);
  expect(errsOf([pin({ text: 'あ'.repeat(80 * 13) })])).toEqual(['marks[0].text は 80 字まで']);
  expect(check([pin({ text: 'a\u202Eb\n c' })]).marks?.[0]?.text).toBe('a\\u202Eb c');
  expect(errsOf([rect({ text: 'x' })])).toEqual(['marks[0].text は pin だけに付けられます']);
});

test('normMarks：未知のキー（bbox・at・継承・__proto__）は断る。継承したキーは、値として拾わない', () => {
  expect(errsOf([rect({ bbox: [0, 0, 1, 1] })])).toEqual([
    'marks[0].bbox は使えません（使えるキー：kind・color・width・points・pressures・text）',
  ]);
  const inherited = Object.create({
    kind: 'rect',
    points: [
      [0.1, 0.1],
      [0.5, 0.5],
    ],
  });
  expect(errsOf([inherited])).toEqual(['marks[0].kind は pen / arrow / rect / ellipse / pin のどれか']);
  const proto = JSON.parse('{"kind":"rect","points":[[0.1,0.1],[0.5,0.5]],"__proto__":{"color":"blue"}}');
  expect(errsOf([proto])).toEqual([
    'marks[0].__proto__ は使えません（使えるキー：kind・color・width・points・pressures・text）',
  ]);
  expect(errsOf([null])).toEqual(['marks[0] はオブジェクトで指定してください']);
  expect(errsOf([[]])).toEqual(['marks[0] はオブジェクトで指定してください']);
  expect(errsOf(['rect'])).toEqual(['marks[0] はオブジェクトで指定してください']);
});

test('normMarks：上限（1 コメントに印 12・点の合計 256）。巨大な配列は、回さずに断る', () => {
  const rects = (n: number) => Array.from({ length: n }, () => rect());
  expect(errsOf(rects(12))).toEqual([]);
  expect(errsOf(rects(13))).toEqual(['marks は 12 個まで']);
  expect(errsOf(new Array(50_000_000))).toEqual(['marks は 12 個まで']);
  // 点の合計：ペン 4 本 × 64 点 ＝ 256（通る）・もう 1 点で、断る（印は 12 以下）
  expect(errsOf([pen(64), pen(64), pen(64), pen(64)])).toEqual([]);
  expect(errsOf([pen(64), pen(64), pen(64), pen(64), pin()])).toEqual(['marks の点の合計は 256 点まで']);
});

test('normMarks：AI の印は 4 つまで・ペンは使えない（ai オプション）', () => {
  const fours = Array.from({ length: 4 }, () => pin());
  expect(errsOf(fours, { ai: true })).toEqual([]);
  expect(errsOf([...fours, pin()], { ai: true })).toEqual(['marks は 4 個まで（AI が付ける印）']);
  expect(errsOf([pen(5)], { ai: true })).toEqual([
    'marks[0].kind は、AI が付ける印には pen を使えません（pin・arrow・rect・ellipse）',
  ]);
  expect(errsOf([pen(5)])).toEqual([]);
});

test('normMarks：小さすぎる印（外接の長い辺が 0.4% 未満）は、誤クリックとして断る。細長い印・ピンは通る', () => {
  const tiny = 0.002; // 下限（0.004）の半分
  for (const kind of ['arrow', 'rect', 'ellipse'])
    expect(
      errsOf([
        rect({
          kind,
          points: [
            [0.5, 0.5],
            [0.5 + tiny, 0.5 + tiny],
          ],
        }),
      ]),
      kind,
    ).toEqual(['marks[0] が小さすぎます（画像の 0.4% 以上の大きさが要ります）']);
  expect(
    errsOf([
      pen(2, {
        points: [
          [0.5, 0.5],
          [0.5, 0.5 + tiny],
        ],
      }),
    ]),
  ).toHaveLength(1);
  expect(
    errsOf([
      rect({
        points: [
          [0.1, 0.5],
          [0.9, 0.5],
        ],
      }),
    ]),
  ).toEqual([]); // 高さ 0 の細長い四角
  expect(
    errsOf([
      rect({
        points: [
          [0.5, 0.5],
          [0.504, 0.5],
        ],
      }),
    ]),
  ).toEqual([]); // ちょうど下限
  expect(errsOf([pin({ points: [[0, 0]] })])).toEqual([]);
});

test('markBBox・markAt：外接と、3×3 の位置の言葉（9 つ）', () => {
  expect(
    markBBox({
      points: [
        [0.6, 0.2],
        [0.1, 0.9],
        [0.3, 0.4],
      ],
    }),
  ).toEqual([0.1, 0.2, 0.6, 0.9]);
  const at = (x: number, y: number) => markAt([x, y, x, y]);
  expect([
    at(0.1, 0.1),
    at(0.5, 0.1),
    at(0.9, 0.1),
    at(0.1, 0.5),
    at(0.5, 0.5),
    at(0.9, 0.5),
    at(0.1, 0.9),
    at(0.5, 0.9),
    at(0.9, 0.9),
  ]).toEqual(['左上', '上', '右上', '左', '中央', '右', '左下', '下', '右下']);
  expect(markAt([0.38, 0.56, 0.62, 0.653])).toBe('中央'); // 中心 (0.5, 0.6065)
  // 境目（1/3・2/3）は、次のマスへ
  expect([at(1 / 3 - 0.0001, 0.5), at(1 / 3, 0.5), at(2 / 3 - 0.0001, 0.5), at(2 / 3, 0.5)]).toEqual([
    '左',
    '中央',
    '中央',
    '右',
  ]);
});

test('feedbackMark：AI が読む形（bbox・at を足す）。ペンは points を出さず、pointsCount・path（等間隔に 8 点まで）。ピンは text', () => {
  const r = feedbackMark(check([rect()]).marks?.[0] as BoardMark);
  expect(r).toEqual({
    kind: 'rect',
    color: 'red',
    width: 2,
    points: [
      [0.2, 0.2],
      [0.6, 0.5],
    ],
    bbox: [0.2, 0.2, 0.6, 0.5],
    at: '中央',
  });
  expect(Object.keys(r)).toEqual(['kind', 'color', 'width', 'points', 'bbox', 'at']);
  const p = feedbackMark(check([pin()]).marks?.[0] as BoardMark);
  expect(p).toMatchObject({ kind: 'pin', text: 'ここ', points: [[0.5, 0.5]], bbox: [0.5, 0.5, 0.5, 0.5], at: '中央' });
  const long = check([pen(64)]).marks?.[0] as BoardMark;
  const pr = feedbackMark(long);
  expect(pr).not.toHaveProperty('points');
  expect(pr.pointsCount).toBe(64);
  expect(pr.path).toHaveLength(8);
  expect(pr.path?.[0]).toEqual(long.points[0]);
  expect(pr.path?.[7]).toEqual(long.points[63]);
  const short = feedbackMark(check([pen(5)]).marks?.[0] as BoardMark);
  expect(short.path).toHaveLength(5);
  expect(Object.keys(pr)).toEqual(['kind', 'color', 'width', 'pointsCount', 'path', 'bbox', 'at']);
  expect(
    penPath([
      [0, 0],
      [1, 1],
    ]),
  ).toEqual([
    [0, 0],
    [1, 1],
  ]);
});

test('hasMarks：印が 1 つ以上あるか（なければ、本文が空のコメントは、作れない）', () => {
  expect(hasMarks(null)).toBe(false);
  expect(hasMarks({})).toBe(false);
  expect(hasMarks({ board: { marks: [] } })).toBe(false);
  expect(hasMarks({ board: { marks: [{}] } })).toBe(true);
});

test('pressures：ペンだけ・points と同じ長さ・0〜1 に丸めて小数 2 桁・べき等・キーの順は points の次。持たない印は、今と同じ形', () => {
  const raw = pen(3, { pressures: [0.123, 1.5, -1] });
  const { marks, errs } = check([raw]);
  expect(errs).toEqual([]);
  expect(marks?.[0]?.pressures).toEqual([0.12, 1, 0]);
  expect(Object.keys(marks?.[0] as object)).toEqual(['kind', 'color', 'width', 'points', 'pressures']);
  expect(check(marks).marks).toEqual(marks); // べき等
  expect(check([pen(3, { pressures: [0.5, 0.5, 0.5] })]).marks?.[0]?.pressures).toEqual([0.5, 0.5, 0.5]); // 一定でも落とさない
  expect(check([pen(3), pin(), rect()]).marks?.every((m) => !('pressures' in m))).toBe(true);
  expect(JSON.stringify(check([pen(2)]).marks)).toBe(
    '[{"kind":"pen","color":"blue","width":1,"points":[[0.1,0.1],[0.11,0.12]]}]',
  );
  expect(feedbackMark(marks?.[0] as BoardMark)).not.toHaveProperty('pressures');
  // pressures は点の数に数えない（256 点ちょうどまで通る）
  const four = Array.from({ length: 4 }, () => pen(64, { pressures: Array(64).fill(0.4) }));
  expect(errsOf(four)).toEqual([]);
});

test('pressures の誤り：長さ違い・数でない・NaN・配列でない・pen 以外・AI の印は断る（値を文言に入れない）', () => {
  const bad = 'marks[0].pressures は points と同じ長さの数の配列（各 0〜1）';
  expect(errsOf([pen(3, { pressures: [0.1, 0.2] })])).toEqual([bad]);
  expect(errsOf([pen(3, { pressures: [0.1, 0.2, 0.3, 0.4] })])).toEqual([bad]);
  expect(errsOf([pen(3, { pressures: [0.1, '0.2', 0.3] })])).toEqual([bad]);
  expect(errsOf([pen(3, { pressures: [0.1, Number.NaN, 0.3] })])).toEqual([bad]);
  expect(errsOf([pen(3, { pressures: [0.1, Number.POSITIVE_INFINITY, 0.3] })])).toEqual([bad]);
  expect(errsOf([pen(3, { pressures: 'x' })])).toEqual([bad]);
  expect(errsOf([rect({ pressures: [0.1, 0.2] })])).toEqual(['marks[0].pressures は pen だけに付けられます']);
  expect(errsOf([pin({ pressures: [0.1] })])).toEqual(['marks[0].pressures は pen だけに付けられます']);
  expect(errsOf([pen(3, { pressures: [0.1, 0.2, 0.3] })], { ai: true })).toEqual([
    'marks[0].kind は、AI が付ける印には pen を使えません（pin・arrow・rect・ellipse）',
  ]);
});

test('pressureScale：0.3 + 1.4p（p=0.5 で 1・0 で最小・1 で最大）', () => {
  expect(PRESSURE_SCALE_MIN).toBe(0.3);
  expect(PRESSURE_SCALE_MAX).toBe(1.7);
  expect(pressureScale(0)).toBeCloseTo(0.3, 10);
  expect(pressureScale(0.5)).toBeCloseTo(1, 10);
  expect(pressureScale(1)).toBeCloseTo(1.7, 10);
  expect(PRESSURE_FLAT).toBe(0.02);
});

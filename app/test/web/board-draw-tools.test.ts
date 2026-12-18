// 書き込みの道具の、純粋な部分（F79：`board/draw/tools.ts`）：座標の正規化（拡大・移動・窓の大きさに依らない）・ジェスチャー → 印（誤クリック・ペンの間引き・付箋ピン）・上限（サーバーと同じ定数）・当たり判定（消しゴム）・入力欄の対象。
import { describe, expect, test } from 'vitest';
import { normMarks } from '../../src/shared/boardMarks';
import type { Anchor, BoardMark, Thread } from '../../src/shared/types';
import { hitIndexes, hitMark, markDistance } from '../../src/web/board/draw/hit';
import {
  arbitrate,
  groupOf,
  limitOf,
  markCountOnFrame,
  markFromGesture,
  marksAnchor,
  PREVIEW_MAX,
  pressuresOf,
  previewPoints,
  sampleSegment,
  toNorm,
} from '../../src/web/board/draw/tools';
import { thread } from './helpers';

const rect = (over: Partial<BoardMark> = {}): BoardMark => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.2, 0.2],
    [0.6, 0.5],
  ],
  ...over,
});
const gesture = (over: Partial<Parameters<typeof markFromGesture>[0]> = {}): Parameters<typeof markFromGesture>[0] => ({
  tool: 'rect',
  pts: [
    [0.2, 0.2],
    [0.6, 0.5],
  ],
  color: 'red',
  width: 2,
  aspect: 0.75,
  travel: 200,
  ...over,
});

describe('toNorm：画面の点 → 画像の 0〜1', () => {
  test('画像の箱に対する比率（4 桁）。画像の外は、端に丸める', () => {
    const box = { left: 100, top: 50, width: 800, height: 600 };
    expect(toNorm(100, 50, box)).toEqual([0, 0]);
    expect(toNorm(900, 650, box)).toEqual([1, 1]);
    expect(toNorm(500, 350, box)).toEqual([0.5, 0.5]);
    expect(toNorm(300, 140, box)).toEqual([0.25, 0.15]);
    expect(toNorm(-500, 9999, box)).toEqual([0, 1]);
    expect(toNorm(100 + 800 / 3, 50, box)).toEqual([0.3333, 0]);
  });

  test('拡大・移動・窓の大きさを変えても、画像の同じ点は、同じ座標（±0.002）', () => {
    // 画像の点 (0.37, 0.61) を、いろいろな箱（倍率・位置）で、画面の座標にして、戻す
    const want: [number, number] = [0.37, 0.61];
    for (const box of [
      { left: 0, top: 0, width: 800, height: 600 },
      { left: 260, top: 90, width: 1200, height: 900 }, // 1.5 倍
      { left: -400, top: -250, width: 3200, height: 2400 }, // 4 倍・移動
      { left: 310.5, top: 77.25, width: 421.3, height: 316.0 }, // 窓が小さい
    ]) {
      const got = toNorm(box.left + want[0] * box.width, box.top + want[1] * box.height, box);
      expect(got?.[0]).toBeCloseTo(want[0], 2);
      expect(got?.[1]).toBeCloseTo(want[1], 2);
    }
  });

  test('箱がまだ測れていない（幅・高さが 0）・NaN は null', () => {
    expect(toNorm(10, 10, { left: 0, top: 0, width: 0, height: 100 })).toBeNull();
    expect(toNorm(10, 10, { left: 0, top: 0, width: 100, height: 0 })).toBeNull();
    expect(toNorm(Number.NaN, 10, { left: 0, top: 0, width: 100, height: 100 })).toBeNull();
  });
});

describe('markFromGesture：ジェスチャー → 印', () => {
  test('四角・丸・矢印：始点と終点の 2 点。色・太さを持つ。サーバーの検査（normMarks）を、そのまま通る', () => {
    for (const tool of ['rect', 'ellipse', 'arrow'] as const) {
      const m = markFromGesture(gesture({ tool, color: 'blue', width: 3 }));
      expect(m).toEqual({
        kind: tool,
        color: 'blue',
        width: 3,
        points: [
          [0.2, 0.2],
          [0.6, 0.5],
        ],
      });
      const errs: string[] = [];
      expect(normMarks([m], 'm', errs)).toEqual([m]);
      expect(errs).toEqual([]);
    }
  });

  test('誤クリック：画面で 4px 以下しか動いていない・画像の 0.4% 未満は、作らない（付箋ピンは、押すだけ）', () => {
    expect(markFromGesture(gesture({ travel: 3 }))).toBeNull();
    expect(markFromGesture(gesture({ travel: 4 }))).toBeNull(); // 4px：ちょうどは、クリックの範囲
    expect(markFromGesture(gesture({ travel: 5 }))).not.toBeNull();
    expect(
      markFromGesture(
        gesture({
          pts: [
            [0.3, 0.3],
            [0.302, 0.301],
          ],
        }),
      ),
    ).toBeNull(); // 外接が 0.4% 未満
    expect(markFromGesture(gesture({ tool: 'pin', travel: 0, pts: [[0.4, 0.4]] }))).toEqual({
      kind: 'pin',
      color: 'red',
      width: 2,
      points: [[0.4, 0.4]],
      text: '', // 文は、入力カードで入れる（空のままは、送れない）
    });
    expect(markFromGesture(gesture({ pts: [] }))).toBeNull();
  });

  test('ペン：離したとき、間引く（64 点以下）。始点と終点を残す。ほとんど動かない線は、作らない', () => {
    const raw = Array.from({ length: 500 }, (_, i): [number, number] => {
      const a = (i / 499) * Math.PI * 2;
      return [
        Math.round((0.5 + 0.3 * Math.cos(a)) * 10000) / 10000,
        Math.round((0.5 + 0.3 * Math.sin(a)) * 10000) / 10000,
      ];
    });
    const m = markFromGesture(gesture({ tool: 'pen', pts: raw }));
    expect(m?.points.length).toBeLessThanOrEqual(64);
    expect(m?.points[0]).toEqual(raw[0]);
    expect(m?.points[m.points.length - 1]).toEqual(raw[499]);
    expect(normMarks([m], 'm', [])).not.toBeNull();
    expect(markFromGesture(gesture({ tool: 'pen', pts: [[0.5, 0.5]] }))).toBeNull();
    expect(
      markFromGesture(
        gesture({
          tool: 'pen',
          pts: [
            [0.5, 0.5],
            [0.5, 0.5],
            [0.501, 0.5],
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe('上限（サーバーの `normMarks`・`boardAnchorOf` と同じ定数）', () => {
  const pen = (n: number): BoardMark => ({
    kind: 'pen',
    color: 'red',
    width: 2,
    points: Array.from({ length: n }, (_, i): [number, number] => [i / 100, 0.5]),
  });

  test('1 コメントに印 12 まで', () => {
    const g = Array.from({ length: 11 }, () => rect());
    expect(limitOf(g, rect(), 0)).toBeNull();
    expect(limitOf([...g, rect()], rect(), 0)).toBe('perComment');
  });

  test('1 コメントの点の合計 256 まで（ペン 64 点 × 4 = 256）', () => {
    expect(limitOf([pen(64), pen(64), pen(64)], pen(64), 0)).toBeNull();
    expect(limitOf([pen(64), pen(64), pen(64), pen(64)], rect(), 0)).toBe('points');
    expect(limitOf([pen(64), pen(64), pen(64)], pen(65), 0)).toBe('points');
  });

  test('同じ画像の人の印は 60 まで（すでにある数＋組＋足す 1）', () => {
    expect(limitOf([], rect(), 59)).toBeNull();
    expect(limitOf([], rect(), 60)).toBe('perFrame');
    expect(limitOf([rect(), rect()], rect(), 58)).toBe('perFrame');
    expect(limitOf([rect(), rect()], rect(), 57)).toBeNull();
  });

  test('markCountOnFrame：人が作った・同じページ・同じフレーム・同じ画像のコメントの印だけを数える', () => {
    const at = (frame: string, image: string, n: number, over: Partial<Thread> = {}): Thread =>
      thread({
        id: `t${Math.random()}`,
        anchor: {
          blockId: '',
          blockHash: '',
          blockTag: 'figure',
          blockText: '',
          quote: '',
          prefix: '',
          suffix: '',
          label: '',
          board: { frame: { id: frame, image }, marks: Array.from({ length: n }, () => rect()) },
        },
        ...over,
      });
    const threads = [
      at('a', 'a.png', 3),
      at('a', 'a.png', 2),
      at('a', 'a2.png', 5), // 別の画像
      at('b', 'a.png', 7), // 別のフレーム
      at('a', 'a.png', 4, { origin: 'ai' }), // AI の印は数えない
      at('a', 'a.png', 1, { page: 'other' }), // 別のページ
    ];
    expect(markCountOnFrame(threads, 'root', 'a', 'a.png')).toBe(5);
    expect(markCountOnFrame(threads, 'root', 'zzz', 'a.png')).toBe(0);
  });
});

describe('当たり判定（消しゴム）', () => {
  const tol = 0.012;
  test('四角：縁に当たる・内側の中央は当たらない', () => {
    const r = rect();
    expect(hitMark(r, [0.4, 0.2], tol, 0.75)).toBe(true); // 上辺
    expect(hitMark(r, [0.2, 0.35], tol, 0.75)).toBe(true); // 左辺
    expect(hitMark(r, [0.4, 0.35], tol, 0.75)).toBe(false); // 中
    expect(hitMark(r, [0.4, 0.2 + 0.0107], tol, 0.75)).toBe(true); // 線から、画面の約 10px（当たる範囲：tol＋線の太さの半分）
    expect(hitMark(r, [0.4, 0.2 + 0.04], tol, 0.75)).toBe(false);
    expect(hitMark(r, [0.9, 0.9], tol, 0.75)).toBe(false);
  });

  test('丸：楕円の線に当たる・中心は当たらない', () => {
    const e = rect({ kind: 'ellipse' });
    expect(hitMark(e, [0.6, 0.35], tol, 0.75)).toBe(true); // 右端
    expect(hitMark(e, [0.4, 0.2], tol, 0.75)).toBe(true); // 上端
    expect(hitMark(e, [0.4, 0.35], tol, 0.75)).toBe(false); // 中心
  });

  test('矢印・ペン：線の近くに当たる。付箋ピン：点の近く', () => {
    const arrow = rect({ kind: 'arrow' });
    expect(hitMark(arrow, [0.4, 0.35], tol, 0.75)).toBe(true); // 線の上
    expect(hitMark(arrow, [0.2, 0.5], tol, 0.75)).toBe(false);
    const pen: BoardMark = {
      kind: 'pen',
      color: 'red',
      width: 1,
      points: [
        [0.1, 0.1],
        [0.3, 0.1],
        [0.3, 0.3],
      ],
    };
    expect(hitMark(pen, [0.2, 0.1], tol, 0.75)).toBe(true);
    expect(hitMark(pen, [0.3, 0.2], tol, 0.75)).toBe(true);
    expect(hitMark(pen, [0.1, 0.3], tol, 0.75)).toBe(false);
    const pin: BoardMark = { kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'x' };
    expect(hitMark(pin, [0.505, 0.5], tol, 0.75)).toBe(true);
    expect(hitMark(pin, [0.6, 0.5], tol, 0.75)).toBe(false);
  });

  test('y は、画像の幅の単位に直して測る（縦長の画像でも、画面の上の距離が同じ）', () => {
    // 点 (0.5, 0.5) から、横線 y=0.5+0.01 までの、画面の上の距離：幅の単位で、0.01 × aspect
    const line: BoardMark = {
      kind: 'arrow',
      color: 'red',
      width: 1,
      points: [
        [0.1, 0.51],
        [0.9, 0.51],
      ],
    };
    expect(markDistance(line, [0.5, 0.5], 2)).toBeCloseTo(0.02, 5); // 縦長（H/W = 2）
    expect(markDistance(line, [0.5, 0.5], 0.5)).toBeCloseTo(0.005, 5); // 横長
  });

  test('hitIndexes：当たった印の添字', () => {
    const a = rect();
    const b = rect({
      points: [
        [0.7, 0.7],
        [0.9, 0.9],
      ],
    });
    expect(hitIndexes([a, b], [0.4, 0.2], tol, 0.75)).toEqual([0]);
    expect(hitIndexes([a, b], [0.8, 0.7], tol, 0.75)).toEqual([1]);
    expect(hitIndexes([a, b], [0.5, 0.9], tol, 0.75)).toEqual([]);
  });

  test('sampleSegment：速く動いても、飛ばさない（刻みごとの点・終点を含む）', () => {
    const pts = sampleSegment([0, 0], [0.5, 0], 0.1, 1);
    expect(pts).toHaveLength(5);
    expect(pts[4]).toEqual([0.5, 0]);
    expect(sampleSegment([0.2, 0.2], [0.2, 0.2], 0.1, 1)).toEqual([[0.2, 0.2]]);
  });
});

describe('入力欄の対象', () => {
  const frame = {
    id: 'task',
    image: 'onb-task.png',
    title: '最初のタスク',
    asset: { w: 800, h: 600, sha: 'x', rev: 2, hist: [] },
  };

  test('marksAnchor：フレームの位置・手がかり・印・ラベル（「フレーム 5・四角・矢印：題」）', () => {
    const a = marksAnchor(frame, 5, [rect(), rect({ kind: 'arrow' }), rect()]);
    expect(a.label).toBe('フレーム 5・四角・矢印：最初のタスク');
    expect(a.blockTag).toBe('figure');
    expect(a.board?.frame).toEqual({ id: 'task', image: 'onb-task.png', n: 5, title: '最初のタスク', rev: 2 });
    expect(a.board?.marks).toHaveLength(3);
    expect(a.rect).toBeUndefined(); // `Anchor.rect` は使わない（外接は marks から導く）
  });

  test('groupOf：入力欄の対象が、このフレーム・この画像の印のときだけ、その印', () => {
    const a: Anchor = marksAnchor(frame, 5, [rect()]);
    expect(groupOf(a, 'task', 'onb-task.png')).toHaveLength(1);
    expect(groupOf(a, 'other', 'onb-task.png')).toBeNull();
    expect(groupOf(a, 'task', 'onb-task-v2.png')).toBeNull();
    expect(groupOf(null, 'task', 'onb-task.png')).toBeNull();
    expect(
      groupOf(
        { ...a, board: { frame: a.board?.frame ?? { id: 'task', image: 'onb-task.png' } } },
        'task',
        'onb-task.png',
      ),
    ).toBeNull(); // 印のない（全体の）入力欄
  });
});

describe('筆圧（F81）', () => {
  const pts: [number, number][] = Array.from({ length: 30 }, (_, i): [number, number] => [
    Math.round((0.1 + i * 0.02) * 10000) / 10000,
    0.3,
  ]);

  test('筆圧つきのペン：pressures を持つ印になり、normMarks を通る。筆圧を渡さない（マウス・指・固定のペン）と、キーを持たない', () => {
    const prs = pts.map((_, i) => i / 29);
    const m = markFromGesture(gesture({ tool: 'pen', pts, pressures: prs }));
    expect(m?.pressures?.length).toBe(m?.points.length);
    expect(m?.pressures?.at(0)).toBe(0);
    expect(m?.pressures?.at(-1)).toBe(1);
    expect(normMarks(m ? [m] : [], 'm', [])).toEqual(m ? [m] : []);
    expect(markFromGesture(gesture({ tool: 'pen', pts }))).not.toHaveProperty('pressures');
  });

  test('pressuresOf：ペンで、最大と最小の差が 0.02 以上のときだけ。0.5 固定・差が小さい・ペンでない・空は、持たない', () => {
    expect(pressuresOf(true, [0.2, 0.5, 0.9])).toEqual([0.2, 0.5, 0.9]);
    expect(pressuresOf(true, [0.5, 0.5, 0.5])).toBeUndefined();
    expect(pressuresOf(true, [0.5, 0.51, 0.505])).toBeUndefined();
    expect(pressuresOf(true, [0.5, 0.52])).toBeDefined();
    expect(pressuresOf(false, [0.2, 0.9])).toBeUndefined();
    expect(pressuresOf(true, [])).toBeUndefined();
  });

  test('arbitrate：いまの線とあとから来るポインターの 5 つの組み合わせ', () => {
    expect(arbitrate(null, 'touch')).toBe('start');
    expect(arbitrate({ pen: true }, 'touch')).toBe('ignore');
    expect(arbitrate({ pen: true }, 'pen')).toBe('discard');
    expect(arbitrate({ pen: true }, 'mouse')).toBe('discard');
    expect(arbitrate({ pen: false }, 'pen')).toBe('replace');
    expect(arbitrate({ pen: false }, 'touch')).toBe('discard');
    expect(arbitrate({ pen: false }, 'mouse')).toBe('discard');
  });

  test('previewPoints：点と筆圧を、同じ添字で上限まで減らす（始点・終点を残す）。上限以下はそのまま', () => {
    const many: [number, number][] = Array.from({ length: 4000 }, (_, i): [number, number] => [i / 4000, 0.5]);
    const prs = many.map((_, i) => i / 4000);
    const v = previewPoints(many, prs);
    expect(v.points).toHaveLength(PREVIEW_MAX);
    expect(v.points[0]).toEqual(many[0]);
    expect(v.points.at(-1)).toEqual(many[3999]);
    v.points.forEach(([x], i) => {
      expect(v.pressures[i]).toBe(x);
    });
    expect(previewPoints(many.slice(0, 10), prs.slice(0, 10)).points).toHaveLength(10);
  });
});

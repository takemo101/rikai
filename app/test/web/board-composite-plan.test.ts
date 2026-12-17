// 送る画像（F79）の、純粋な計画：合成の命令（`board/draw/compositePlan.ts`）・どの印が、どの画像に入るか（`board/draw/sendPlan.ts`）。canvas・DOM に触れない。
// 画面の SVG と、送る画像の合成は、同じ `markShape` の `d` から描く（`Path2D(d)`）：命令の `d` が、画面の `<path d>` と同じ文字であることを見る。番号は、サーバー・画面と同じ `boardNo`。
import { describe, expect, test } from 'vitest';
import { boardNo, sendsMarks } from '../../src/shared/board';
import type { BoardMark, Thread } from '../../src/shared/types';
import {
  BADGE_FILL,
  COMPOSITE_SIDES,
  compositePlan,
  compositeSize,
  noteOf,
  numberText,
} from '../../src/web/board/draw/compositePlan';
import { sendKey, sendPlan } from '../../src/web/board/draw/sendPlan';
import { markShape } from '../../src/web/board/markGeom';
import { msg, thread } from './helpers';

const mark = (over: Partial<BoardMark> = {}): BoardMark => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.3, 0.55],
    [0.7, 0.7],
  ],
  ...over,
});

describe('compositeSize：長い辺は、元の大きさと 1600 の小さい方（拡大しない）', () => {
  test('大きい画像は縮める（縦横比を保つ）・小さい画像は、そのまま・候補は 1600・1200・800', () => {
    expect(COMPOSITE_SIDES).toEqual([1600, 1200, 800]);
    expect(compositeSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(compositeSize(3000, 4000, 1200)).toEqual({ w: 900, h: 1200 });
    expect(compositeSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
    expect(compositeSize(1000, 1, 800)).toEqual({ w: 800, h: 1 }); // 1px 未満にしない
  });
});

describe('compositePlan', () => {
  test('印の形は、画面と同じ markShape の d・色・太さ・縁取り（同じ文字から描く）', () => {
    const m = mark();
    const plan = compositePlan(800, 600, [{ no: 1, marks: [m] }]);
    const s = markShape(m, 800, 600);
    expect(plan.width).toBe(800);
    expect(plan.height).toBe(600);
    expect(plan.ops[0]).toEqual({
      op: 'path',
      d: s.d,
      stroke: '#dc2626',
      width: s.width,
      halo: Math.round(s.halo * 100) / 100,
      fill: null,
      haloFill: false,
    });
  });

  test('番号の丸：矩形は外接の左上・矢印と付箋ピンは始点・色は琥珀・印のあとに描く（いちばん上）', () => {
    const plan = compositePlan(800, 600, [
      { no: 1, marks: [mark()] },
      {
        no: 2,
        marks: [
          mark({
            kind: 'arrow',
            points: [
              [0.1, 0.1],
              [0.3, 0.2],
            ],
          }),
        ],
      },
      { no: 12, marks: [mark({ kind: 'pin', points: [[0.5, 0.9]], text: 'ここ' })] },
    ]);
    const badges = plan.ops.filter((o) => o.op === 'badge');
    expect(badges).toHaveLength(3);
    expect(badges[0]).toMatchObject({ x: 240, y: 330, fill: BADGE_FILL, label: '1' }); // (0.3, 0.55) × (800, 600)
    expect(badges[1]).toMatchObject({ x: 80, y: 60, label: '2' });
    expect(badges[2]).toMatchObject({ x: 400, label: '12' });
    expect(badges[0]).toMatchObject({ r: 13.2 }); // 800px の幅で、半径 13.2px
    // 順：印（path）→ 付箋の文（note）→ 丸（badge）
    const order = plan.ops.map((o) => o.op);
    expect(order.lastIndexOf('path')).toBeLessThan(order.indexOf('note'));
    expect(order.lastIndexOf('note')).toBeLessThan(order.indexOf('badge'));
  });

  test('丸は、画像の中に収める（端の印でも、丸が欠けない）', () => {
    const plan = compositePlan(800, 600, [
      {
        no: 1,
        marks: [
          mark({
            points: [
              [0, 0],
              [0.4, 0.4],
            ],
          }),
        ],
      },
    ]);
    const b = plan.ops.find((o) => o.op === 'badge');
    expect(b).toMatchObject({ x: 13.2, y: 13.2 });
    const far = compositePlan(800, 600, [{ no: 1, marks: [mark({ kind: 'pin', points: [[1, 1]], text: 'x' })] }]);
    expect(far.ops.find((o) => o.op === 'badge')).toMatchObject({ x: 786.8, y: 586.8 });
  });

  test('99 番まで：100 番以降は「99+」', () => {
    expect(numberText(1)).toBe('1');
    expect(numberText(99)).toBe('99');
    expect(numberText(100)).toBe('99+');
  });

  test('付箋ピンの文：14 字まで（超えたら 13 字＋…）・幅は見積もり（ASCII 0.55em・それ以外 1em）・右が足りなければ左に置く', () => {
    expect(noteOf('短い', 10, 5)).toEqual({ text: '短い', w: 10 + 2 * 10 });
    expect(noteOf('abcd', 10, 5).w).toBeCloseTo(10 + 4 * 5.5);
    const long = noteOf('あいうえおかきくけこさしすせそ', 10, 5);
    expect(long.text).toBe('あいうえおかきくけこさしす…');
    expect(Array.from(long.text)).toHaveLength(14);
    const plan = compositePlan(800, 600, [
      { no: 1, marks: [mark({ kind: 'pin', points: [[0.95, 0.5]], text: '「保存」より「作る」？' })] },
    ]);
    const note = plan.ops.find((o) => o.op === 'note');
    expect(note?.op === 'note' && note.x + note.w).toBeLessThanOrEqual(800); // 画像の右へ、はみ出さない
    expect(note?.op === 'note' && note.x).toBeLessThan(760); // 左側に置いた
  });

  test('同じ入力 → 同じ命令（決定的）・入力を変えない', () => {
    const entries = [{ no: 3, marks: [mark(), mark({ kind: 'ellipse' })] }];
    const frozen = JSON.stringify(entries);
    expect(compositePlan(640, 480, entries)).toEqual(compositePlan(640, 480, entries));
    expect(JSON.stringify(entries)).toBe(frozen);
  });
});

// ---- sendPlan ----

const anchorOf = (frame: string, image: string, marks?: BoardMark[], n = 1, title = frame): Thread['anchor'] => ({
  blockId: '',
  blockHash: '',
  blockTag: 'figure',
  blockText: title,
  quote: '',
  prefix: '',
  suffix: '',
  label: `フレーム ${n}：${title}`,
  board: { frame: { id: frame, image, n, title }, ...(marks ? { marks } : {}) },
});
const t = (
  id: string,
  frame: string,
  over: Partial<Thread> = {},
  marks?: BoardMark[],
  image = `${frame}.png`,
  n = 1,
): Thread =>
  thread({
    id,
    anchor: anchorOf(frame, image, marks, n),
    messages: [msg({ id: `m-${id}`, text: `本文 ${id}` })],
    ...over,
  });

describe('sendPlan：未送信のボードのコメントを、フレームごとに', () => {
  test('印のあるコメントは、同じフレーム・同じ画像の 1 枚にまとまる（番号は boardNo）。印のないコメントは、画像を作らない', () => {
    const threads = [
      t('t1', 'a', {}, [mark()]),
      t('t2', 'a', {}, [mark({ kind: 'arrow' })]),
      t('t3', 'a'), // 全体へのコメント
      t('t4', 'b'),
      t('t5', 'b', {}, [mark({ kind: 'pin', points: [[0.5, 0.5]], text: 'x' })], 'b.png', 2),
    ];
    const plan = sendPlan(threads);
    expect(plan.map((g) => g.frame)).toEqual(['a', 'b']);
    const a = plan[0];
    expect(a?.images).toHaveLength(1);
    expect(a?.images[0]?.entries.map((e) => e.no)).toEqual([1, 2]);
    expect(a?.images[0]?.entries.map((e) => e.no)).toEqual(['t1', 't2'].map((id) => boardNo(threads, 'root', 'a', id)));
    expect(a?.comments.map((c) => [c.tid, c.no, c.marks])).toEqual([
      ['t1', 1, 1],
      ['t2', 2, 1],
      ['t3', null, 0],
    ]);
    expect(plan[1]?.images).toHaveLength(1); // b：印のあるコメント（t5）がある
    expect(plan[1]?.images[0]?.entries.map((e) => e.no)).toEqual([1]);
    expect(plan[1]?.comments.map((c) => c.tid)).toEqual(['t4', 't5']);
  });

  test('入れない：最初の発言が送信済みのコメント（印は、送った）・解決済み・AI のコメント・本文も未送信もないもの', () => {
    const sentFirst = t('t1', 'a', { messages: [msg({ id: 'm1', sent: true }), msg({ id: 'm2', text: '返信' })] }, [
      mark(),
    ]);
    expect(sendsMarks(sentFirst)).toBe(false);
    const resolved = t('t2', 'a', { resolved: true }, [mark()]);
    expect(sendsMarks(resolved)).toBe(false);
    const ai = t('t3', 'a', { origin: 'ai' }, [mark()]);
    expect(sendsMarks(ai)).toBe(false);
    const sentAll = t('t4', 'a', { messages: [msg({ id: 'm4', sent: true })] }, [mark()]);
    const plan = sendPlan([sentFirst, resolved, ai, sentAll]);
    // 返信が未送信の、送信済みの印のコメントは、一覧には出る（送る内容）が、送る画像には入らない
    expect(plan.flatMap((g) => g.images)).toEqual([]);
    expect(plan.flatMap((g) => g.comments.map((c) => c.tid))).toEqual(['t1', 't2', 't3']);
    expect(plan[0]?.comments.find((c) => c.tid === 't3')?.ai).toBe(true);
  });

  test('番号は、送らないコメントも数える（送信済みの 1 番があれば、今回の印は 2 番）', () => {
    const threads = [t('t1', 'a', { messages: [msg({ id: 'm1', sent: true })] }, [mark()]), t('t2', 'a', {}, [mark()])];
    const plan = sendPlan(threads);
    expect(plan[0]?.images[0]?.entries.map((e) => e.no)).toEqual([2]);
  });

  test('画像が違う（新しい画像が出たあとの、前の画像への未送信の印）は、別の画像の要求。ページ・フレームの順', () => {
    const threads = [
      t('t1', 'a', {}, [mark()], 'a1.png'),
      t('t2', 'a', {}, [mark()], 'a2.png'),
      t('t3', 'z', { page: 'other' }, [mark()], 'z.png', 9),
    ];
    const plan = sendPlan(threads);
    expect(plan[0]?.images.map((i) => i.image)).toEqual(['a1.png', 'a2.png']);
    expect(plan.map((g) => `${g.page}/${g.frame}`)).toEqual(['root/a', 'other/z']);
    expect(new Set(plan.flatMap((g) => g.images).map(sendKey)).size).toBe(3);
  });

  test('ボードのコメントがなければ、空', () => {
    expect(sendPlan([thread()])).toEqual([]);
    expect(sendPlan([])).toEqual([]);
  });
});

describe('compositePlan：筆圧（F81）', () => {
  test('筆圧なしの命令は、変更前（golden）と同じ。haloFill は false', async () => {
    const { GOLDEN_MARKS } = await import('./pen-s2-cases');
    const golden = (await import('./pen-s2-golden.json')).default;
    const plan = compositePlan(1000, 600, [
      { no: 1, marks: GOLDEN_MARKS.slice(0, 8) },
      { no: 2, marks: GOLDEN_MARKS.slice(8) },
    ]);
    expect(plan.ops).toEqual(golden.plan.ops.map((o) => (o.op === 'path' ? { ...o, haloFill: false } : o)));
  });

  test('筆圧つきの path：画面と同じ d・width 0・haloFill・縁取りは max(2, 0.004w)', () => {
    const m = mark({
      kind: 'pen',
      points: [
        [0.2, 0.5],
        [0.6, 0.5],
      ],
      pressures: [0.1, 0.9],
    });
    const op = compositePlan(800, 400, [{ no: 1, marks: [m] }]).ops[0];
    const s = markShape(m, 800, 400);
    expect(op).toEqual({ op: 'path', d: s.d, stroke: s.stroke, width: 0, halo: 3.2, fill: s.stroke, haloFill: true });
  });
});

describe('drawPlan：幅 0 の色の線は引かない（F81）', () => {
  test('canvas は lineWidth = 0 を無視して前の値のままにするので、width 0 のときは stroke しない・haloFill なら白で塗る', async () => {
    const { drawPlan } = await import('../../src/web/board/draw/composite');
    (globalThis as { Path2D?: unknown }).Path2D = class {};
    const log: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) =>
        k === 'stroke' || k === 'fill' ? () => log.push(`${k}:${t.strokeStyle}/${t.fillStyle}/${t.lineWidth}`) : t[k],
      set: (t, k: string, v) => Reflect.set(t, k, v),
    }) as unknown as CanvasRenderingContext2D;
    drawPlan(ctx, {
      width: 100,
      height: 100,
      ops: [{ op: 'path', d: 'M0 0', stroke: '#f00', width: 0, halo: 3, fill: '#f00', haloFill: true }],
    });
    // 白で塗る → 縁取り（白・3）を stroke → 色で塗る。色の stroke は無い
    expect(log).toEqual(['fill:#ffffff/#ffffff/3', 'stroke:#ffffff/#ffffff/3', 'fill:#ffffff/#f00/3']);
  });
});

// フローの自動配置（F77：`web/flow/layout.ts`）：決定的・id 順の正規化（配列の順に依らない）・向き・空・1 枚・上限（200 枚・400 本）・固定の大きさ（文字だけ直しても動かない）・前の版との平行移動のそろえ。
import { describe, expect, test } from 'vitest';
import { edgeIdsOf, type Flow, type FlowCard, type FlowEdge } from '../../src/shared/flow';
import { CARD_H, CARD_W, type FlowLayout, type LaidCard } from '../../src/web/flow/laid';
import { alignTo, layoutFlow } from '../../src/web/flow/layout';

const card = (id: string, over: Partial<FlowCard> = {}): FlowCard => ({ id, kind: 'step', title: `題 ${id}`, ...over });
const flow = (cards: FlowCard[], edges: FlowEdge[], direction: Flow['direction'] = 'LR'): Flow => ({
  direction,
  cards,
  edges,
});
const at = (l: FlowLayout, id: string) => {
  const c = l.cards.find((x) => x.card.id === id);
  if (!c) throw new Error(`カードがありません: ${id}`);
  return c;
};
const pos = (l: FlowLayout) =>
  l.cards.map((c) => [c.card.id, c.x, c.y] as const).sort((a, b) => a[0].localeCompare(b[0]));

const CHAIN = flow(
  ['a', 'b', 'c', 'd'].map((id) => card(id)),
  [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'd', label: '次へ' },
  ],
);

/** 決まった疑似乱数（LCG）で作る、分岐・合流・戻り線のあるフロー */
function bigFlow(n: number, extra: number): Flow {
  let s = 12345;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const id = (i: number): string => `c${String(i).padStart(3, '0')}`;
  const cards = Array.from({ length: n }, (_, i) => card(id(i), { kind: i === 0 ? 'start' : 'step' }));
  const seen = new Set<string>();
  const edges: FlowEdge[] = [];
  const add = (a: number, b: number): void => {
    if (a === b || seen.has(`${a}>${b}`)) return;
    seen.add(`${a}>${b}`);
    edges.push({ from: id(a), to: id(b), label: 'x' });
  };
  for (let i = 1; i < n; i++) add(Math.max(0, i - 1 - Math.floor(rnd() * 3)), i);
  for (let k = 0; k < extra * 3 && edges.length < n - 1 + extra; k++) add(Math.floor(rnd() * n), Math.floor(rnd() * n));
  return flow(cards, edges);
}

/** 経費の申請に近い形：開始 → 判断 →（はい：上長 → 経理／いいえ：経理）→ 確認 → 判断 →（不備なし：支払い／不備あり：修正）。幅の広い分岐・縦の鎖 */
const BRANCHY = (direction: Flow['direction'], loop = false): Flow =>
  flow(
    ['apply', 'check', 'boss', 'acct', 'audit', 'budget', 'join', 'ok', 'pay', 'fix'].map((id) => card(id)),
    [
      { from: 'apply', to: 'check' },
      { from: 'check', to: 'boss', label: 'はい' },
      { from: 'check', to: 'acct', label: 'いいえ' },
      { from: 'boss', to: 'acct' },
      { from: 'acct', to: 'audit' },
      { from: 'acct', to: 'budget' },
      { from: 'audit', to: 'join' },
      { from: 'budget', to: 'join' },
      { from: 'join', to: 'ok' },
      { from: 'ok', to: 'pay', label: '不備なし' },
      { from: 'ok', to: 'fix', label: '不備あり' },
      ...(loop ? [{ from: 'fix', to: 'apply', label: '再提出' }] : []),
    ],
    direction,
  );

describe('縦（TB）の配置：縦に長く・分岐は横に広がる', () => {
  test('TB は、縦長（高さが幅より大きい）。LR は、横長。同じフローで、向きだけが違う', () => {
    const tb = layoutFlow(BRANCHY('TB'));
    const lr = layoutFlow(BRANCHY('LR'));
    expect(tb.bounds.h).toBeGreaterThan(tb.bounds.w);
    expect(lr.bounds.w).toBeGreaterThan(lr.bounds.h);
  });

  test('TB：同じ段の分岐（監査・予算／成功・修正）は、同じ高さ（y）で、横に並ぶ（窓の幅を使う）', () => {
    const l = layoutFlow(BRANCHY('TB'));
    expect(at(l, 'audit').y).toBe(at(l, 'budget').y);
    expect(at(l, 'audit').x).not.toBe(at(l, 'budget').x);
    expect(Math.abs(at(l, 'audit').x - at(l, 'budget').x)).toBeGreaterThanOrEqual(CARD_W); // 重ならない
    expect(at(l, 'pay').y).toBe(at(l, 'fix').y);
    // 上から下：段が進むほど、y が増える
    for (const [a, b] of [
      ['apply', 'check'],
      ['check', 'acct'],
      ['acct', 'join'],
      ['join', 'ok'],
      ['ok', 'pay'],
    ] as const)
      expect(at(l, b).y).toBeGreaterThan(at(l, a).y + CARD_H - 1);
  });

  test('TB の線の点列：ループのない線は、すべて下へ進む。ループ（再提出）があると、戻る線が 1 本以上でき、ほかは下へ進む', () => {
    const goesDown = (e: FlowLayout['edges'][number]): boolean =>
      (e.points[e.points.length - 1]?.y ?? 0) > (e.points[0]?.y ?? 0);
    const down = (l: FlowLayout): number => l.edges.filter(goesDown).length;
    const dag = layoutFlow(BRANCHY('TB'));
    expect(down(dag)).toBe(dag.edges.length);
    const loop = layoutFlow(BRANCHY('TB', true));
    expect(down(loop)).toBeLessThan(loop.edges.length);
    expect(down(loop)).toBeGreaterThan(loop.edges.length / 2);
  });

  test('TB と LR で、段の間隔が違っても、どちらも、カードは重ならない（同じ段の間は 32px 以上）', () => {
    for (const dir of ['TB', 'LR'] as const) {
      const l = layoutFlow(bigFlow(40, 14).cards.length ? { ...bigFlow(40, 14), direction: dir } : BRANCHY(dir));
      for (let i = 0; i < l.cards.length; i++)
        for (let j = i + 1; j < l.cards.length; j++) {
          const a = l.cards[i] as LaidCard;
          const b = l.cards[j] as LaidCard;
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart, `${dir}: ${a.card.id} と ${b.card.id}`).toBe(true);
        }
    }
  });
});

describe('layoutFlow', () => {
  test('決定的：同じ入力は、同じ出力。入力を変えない', () => {
    const f = bigFlow(40, 12);
    const before = JSON.stringify(f);
    expect(layoutFlow(f)).toEqual(layoutFlow(f));
    expect(JSON.stringify(f)).toBe(before);
  });

  test('配列の順を入れ替えても（カード・線）、同じ位置：id の昇順で、渡している', () => {
    const f = bigFlow(30, 10);
    const reversed = flow([...f.cards].reverse(), [...f.edges].reverse());
    expect(pos(layoutFlow(reversed))).toEqual(pos(layoutFlow(f)));
    // 表示の順は、原本のまま
    expect(layoutFlow(reversed).cards.map((c) => c.card.id)).toEqual([...f.cards].reverse().map((c) => c.id));
  });

  test('向き：LR は、段が左から右へ・TB は、上から下へ（線の点列も、同じ向き）', () => {
    const lr = layoutFlow(CHAIN);
    expect(at(lr, 'a').x).toBeLessThan(at(lr, 'b').x);
    expect(at(lr, 'b').x).toBeLessThan(at(lr, 'c').x);
    expect(at(lr, 'a').y).toBe(at(lr, 'd').y);
    const tb = layoutFlow({ ...CHAIN, direction: 'TB' });
    expect(tb.direction).toBe('TB');
    expect(at(tb, 'a').y).toBeLessThan(at(tb, 'b').y);
    expect(at(tb, 'b').y).toBeLessThan(at(tb, 'c').y);
    expect(at(tb, 'a').x).toBe(at(tb, 'd').x);
    const e = tb.edges[0];
    expect(e?.points.at(-1)?.y ?? 0).toBeGreaterThan(e?.points[0]?.y ?? 0);
  });

  test('空：カードも線もなく、外接は 0。1 枚：固定の大きさで、外接と一致', () => {
    const empty = layoutFlow(flow([], [], 'TB'));
    expect(empty).toEqual({ direction: 'TB', cards: [], edges: [], bounds: { x: 0, y: 0, w: 0, h: 0 } });
    const one = layoutFlow(flow([card('only')], []));
    expect(one.cards).toHaveLength(1);
    expect(one.cards[0]).toMatchObject({ w: CARD_W, h: CARD_H });
    expect(one.bounds).toEqual({ x: one.cards[0]?.x, y: one.cards[0]?.y, w: CARD_W, h: CARD_H });
  });

  test('上限（200 枚・400 本）：配置でき、カードは重ならず、線は、すべて、2 点以上。札は、label・condition のある線だけ', () => {
    const f = bigFlow(200, 201);
    expect(f.cards).toHaveLength(200);
    expect(f.edges.length).toBeGreaterThanOrEqual(399);
    const l = layoutFlow(f);
    expect(l.cards).toHaveLength(200);
    expect(l.edges).toHaveLength(f.edges.length);
    for (const c of l.cards) {
      expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true);
      expect(c.x).toBeGreaterThanOrEqual(l.bounds.x);
      expect(c.y + c.h).toBeLessThanOrEqual(l.bounds.y + l.bounds.h);
    }
    for (let i = 0; i < l.cards.length; i++)
      for (let j = i + 1; j < l.cards.length; j++) {
        const a = l.cards[i];
        const b = l.cards[j];
        if (!a || !b) continue;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    expect(l.edges.every((e) => e.points.length >= 2)).toBe(true);
    expect(l.edges.every((e) => e.label !== null)).toBe(true); // bigFlow の線は、すべて label つき
    expect(layoutFlow(CHAIN).edges.map((e) => e.label !== null)).toEqual([false, false, true]);
  }, 20_000);

  test('線の id：導いた ID（同じ組の 2 本目は #2）・書いた id。戻り線・孤立したカードも配置する', () => {
    const f = flow(
      [card('a'), card('b'), card('solo')],
      [
        { from: 'a', to: 'b', label: '一' },
        { from: 'a', to: 'b', label: '二' },
        { id: 'retry', from: 'b', to: 'a' },
      ],
    );
    const l = layoutFlow(f);
    expect(l.edges.map((e) => e.id)).toEqual(['a>b', 'a>b#2', 'retry']);
    expect(l.edges.map((e) => e.id)).toEqual(edgeIdsOf(f.edges));
    expect(l.cards).toHaveLength(3);
    expect(l.edges.every((e) => e.points.length >= 2)).toBe(true);
  });

  test('題・あらすじ・線の札の文字だけを直しても、配置は、同じ（大きさは固定）', () => {
    const f = flow(
      ['a', 'b', 'c'].map((id) => card(id)),
      [
        { from: 'a', to: 'b', label: 'はい' },
        { from: 'a', to: 'c', label: 'いいえ', condition: 'x > 1' },
      ],
    );
    const g = flow(
      ['a', 'b', 'c'].map((id) => card(id, { title: `${id}`.repeat(40), summary: 'あらすじ'.repeat(40) })),
      [
        { from: 'a', to: 'b', label: 'とても長い選択肢の言葉'.repeat(4) },
        { from: 'a', to: 'c', label: 'ちがう', condition: 'y'.repeat(100) },
      ],
    );
    const a = layoutFlow(f);
    const b = layoutFlow(g);
    expect(pos(b)).toEqual(pos(a));
    expect(b.bounds).toEqual(a.bounds);
    expect(b.edges.map((e) => e.points)).toEqual(a.edges.map((e) => e.points));
  });
});

describe('alignTo（前の版との平行移動をそろえる）', () => {
  test('先頭に新しいカードを足して、共通のカードが、まとめて動いても、共通のカードは、前の位置のまま', () => {
    const prev = layoutFlow(CHAIN);
    const next = flow([card('z'), ...CHAIN.cards], [{ from: 'z', to: 'a' }, ...CHAIN.edges]);
    const raw = layoutFlow(next);
    expect(at(raw, 'a').x).not.toBe(at(prev, 'a').x); // そろえないと、全体が、1 段ずれる
    const aligned = layoutFlow(next, prev);
    for (const id of ['a', 'b', 'c', 'd'])
      expect(at(aligned, id)).toMatchObject({ x: at(prev, id).x, y: at(prev, id).y });
    expect(at(aligned, 'z').x).toBeLessThan(at(prev, 'a').x); // 新しいカードは、前の外側へ
    // 線・札・外接も、同じだけ動く
    const dx = at(aligned, 'a').x - at(raw, 'a').x;
    expect(aligned.bounds.x).toBeCloseTo(raw.bounds.x + dx, 5);
    expect(aligned.edges[3]?.label?.x).toBeCloseTo((raw.edges[3]?.label?.x ?? 0) + dx, 5);
  });

  test('共通のカードがなければ、そのまま。ずれがなければ、同じ参照', () => {
    const solo = layoutFlow(flow([card('x')], []));
    const l = layoutFlow(CHAIN);
    expect(alignTo(l, solo)).toBe(l);
    expect(alignTo(l, layoutFlow(CHAIN))).toBe(l);
  });
});

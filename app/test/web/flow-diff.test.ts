// 「変更を重ねる」の和のグラフ（F77・FL3：`web/flow/diff.ts`）：追加・削除（図に残す）・変更の印・変えた項目の一覧・同じカードの `id`（重ねる前後で同じ）・
// 線の `id`（導いた ID が、和のグラフで、ずれない）・向き・印の入れ物がプロトタイプを持たない。
import { describe, expect, test } from 'vitest';
import { edgeIdsOf, type Flow, type FlowCard, type FlowEdge } from '../../src/shared/flow';
import { overlayFlows } from '../../src/web/flow/diff';
import { layoutFlow } from '../../src/web/flow/layout';

const card = (id: string, over: Partial<FlowCard> = {}): FlowCard => ({ id, kind: 'step', title: `題 ${id}`, ...over });
const flow = (cards: FlowCard[], edges: FlowEdge[], direction: Flow['direction'] = 'LR'): Flow => ({
  direction,
  cards,
  edges,
});

// 前：a → b → c／b → d（却下）／d → a（再申請：`id` つき）
const PREV = flow(
  ['a', 'b', 'c', 'd'].map((id) => card(id)),
  [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: '承認' },
    { from: 'b', to: 'd', label: '却下' },
    { id: 'retry', from: 'd', to: 'a', label: '再申請' },
  ],
);
// 今：c の題を変える・d を消す（b → d・retry も消える）・e を足す（c → e）・a → b の線を a → c につなぎ替える
const NEXT = flow(
  [card('a'), card('b'), card('c', { title: '支払う', tone: 'good' }), card('e', { kind: 'end' })],
  [
    { from: 'a', to: 'c' },
    { from: 'b', to: 'c', label: '承認' },
    { from: 'c', to: 'e' },
  ],
);

describe('overlayFlows', () => {
  test('印：追加・削除・変更（種類を取り違えない）。変わらないものに、印はない', () => {
    const o = overlayFlows(PREV, NEXT);
    expect({ ...o.marks }).toEqual({
      c: 'chg',
      d: 'del',
      e: 'add',
      'a>b': 'del', // 端点を変えると、導いた ID の線は、「削除」＋「追加」に見える
      'a>c': 'add',
      'b>d': 'del',
      retry: 'del',
      'c>e': 'add',
    });
    expect(o.marks.a).toBeUndefined();
    expect(o.marks.b).toBeUndefined();
    expect(o.total).toEqual({ add: 3, chg: 1, del: 4 });
  });

  test('和のグラフ：削除したカード・線は、残る（見えるまま）。変更は、今の版の中身。向きは今の版', () => {
    const o = overlayFlows(PREV, flow(NEXT.cards, NEXT.edges, 'TB'));
    expect(o.flow.direction).toBe('TB');
    expect(o.directionChanged).toBe(true);
    expect(o.flow.cards.map((c) => c.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(o.flow.cards.find((c) => c.id === 'c')?.title).toBe('支払う'); // 今の版
    expect(o.flow.cards.find((c) => c.id === 'd')?.title).toBe('題 d'); // 前の版（削除）
    const ids = edgeIdsOf(o.flow.edges);
    expect([...ids].sort()).toEqual(['a>b', 'a>c', 'b>c', 'b>d', 'c>e', 'retry']);
    // 削除した線の端点は、和のグラフの中にある（線が、宙に浮かない）
    const cardIds = new Set(o.flow.cards.map((c) => c.id));
    for (const e of o.flow.edges) {
      expect(cardIds.has(e.from)).toBe(true);
      expect(cardIds.has(e.to)).toBe(true);
    }
  });

  test('同じカード・線は、重ねる前後で、`id` が同じ（配置が動いても）。削除したカードも、配置に入る', () => {
    const o = overlayFlows(PREV, NEXT);
    const before = layoutFlow(NEXT);
    const after = layoutFlow(o.flow);
    for (const c of before.cards) expect(after.cards.some((x) => x.card.id === c.card.id)).toBe(true);
    expect(after.cards.some((x) => x.card.id === 'd')).toBe(true);
    for (const e of before.edges) expect(after.edges.some((x) => x.id === e.id)).toBe(true);
    expect(after.edges.some((x) => x.id === 'retry')).toBe(true);
  });

  test('変えた項目の一覧：カード→線・追加→変更→削除。変えた項目の名前つき。線は「元 → 先（語）」・押して移る先のカード', () => {
    const o = overlayFlows(PREV, NEXT);
    expect(o.changes.map((c) => [c.target, c.id, c.mark])).toEqual([
      ['card', 'e', 'add'],
      ['card', 'c', 'chg'],
      ['card', 'd', 'del'],
      ['edge', 'a>c', 'add'],
      ['edge', 'c>e', 'add'],
      ['edge', 'a>b', 'del'],
      ['edge', 'b>d', 'del'],
      ['edge', 'retry', 'del'],
    ]);
    const c = o.changes.find((x) => x.id === 'c');
    expect(c).toMatchObject({ text: '支払う', fields: ['題', '色'], go: 'c' });
    expect(o.changes.find((x) => x.id === 'b>d')).toMatchObject({ text: '題 b → 題 d（却下）', go: 'b' });
    expect(o.changes.find((x) => x.id === 'retry')?.text).toBe('題 d → 題 a（再申請）'); // 削除した線の端点は、前の版の題
  });

  test('`id` を書いた線のつなぎ替えは、「変更」（元・先が違う）。語だけの変更も', () => {
    const p = flow([card('a'), card('b'), card('c')], [{ id: 'r', from: 'a', to: 'b', label: 'はい' }]);
    const n = flow([card('a'), card('b'), card('c')], [{ id: 'r', from: 'a', to: 'c', label: 'いいえ' }]);
    const o = overlayFlows(p, n);
    expect(o.changes).toEqual([
      { target: 'edge', id: 'r', mark: 'chg', text: '題 a → 題 c（いいえ）', fields: ['先', '語'], go: 'a' },
    ]);
    expect(o.flow.edges).toEqual([{ id: 'r', from: 'a', to: 'c', label: 'いいえ' }]);
  });

  test('同じ組の線の「何本目か」が、前後でずれても、導いた ID は、和のグラフで、変わらない（行の `id` を、そのまま書き込む）', () => {
    // 前：`p`（`id` つき）と、`a>b#2`（導いた ID：`p` も、同じ組の 1 本目と数える）。今：`a>b`（導いた ID）の 1 本だけ
    const p = flow(
      [card('a'), card('b')],
      [
        { id: 'p', from: 'a', to: 'b' },
        { from: 'a', to: 'b', label: 'y' },
      ],
    );
    const n = flow([card('a'), card('b')], [{ from: 'a', to: 'b', label: 'x' }]);
    const o = overlayFlows(p, n);
    expect(edgeIdsOf(o.flow.edges).sort()).toEqual(['a>b', 'a>b#2', 'p']);
    expect({ ...o.marks }).toEqual({ p: 'del', 'a>b#2': 'del', 'a>b': 'add' });
    expect(o.flow.edges.find((e) => e.label === 'x')).toMatchObject({ id: 'a>b' }); // 今の版の線
  });

  test('変わりがなければ、印も一覧も空（和は、今の版と同じ中身）', () => {
    const o = overlayFlows(PREV, PREV);
    expect({ ...o.marks }).toEqual({});
    expect(o.changes).toEqual([]);
    expect(o.total).toEqual({ add: 0, chg: 0, del: 0 });
    expect(o.flow.cards.map((c) => c.id)).toEqual(PREV.cards.map((c) => c.id));
  });

  test('印の入れ物は、プロトタイプを持たない：`constructor` などの `id` を、取り違えない', () => {
    const p = flow([card('a')], []);
    const n = flow([card('a'), card('constructor'), card('toString')], []);
    const o = overlayFlows(p, n);
    expect(Object.getPrototypeOf(o.marks)).toBeNull();
    expect(o.marks.constructor).toBe('add');
    expect(o.marks.toString).toBe('add');
    expect(o.marks.hasOwnProperty).toBeUndefined(); // 印のない `id` は、継承した関数にならない
    expect(o.marks.valueOf).toBeUndefined();
  });

  test('入力を変えない（新しいオブジェクトを返す）', () => {
    const p = JSON.stringify(PREV);
    const n = JSON.stringify(NEXT);
    overlayFlows(PREV, NEXT);
    expect(JSON.stringify(PREV)).toBe(p);
    expect(JSON.stringify(NEXT)).toBe(n);
  });
});

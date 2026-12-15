// フローのコメントの付け先（F77・FL2：`web/flow/flowThreads.ts`）：スレッドの付け先を、いまの版のフローから探し直す（保存しない）。
// 確かめること：`id` が一致（found）・`id` が変わって題・端点が同じ（moved）・近い（review：候補は近い順に 3 つまで）・見つからない（orphan）／カードと線／後の版のスレッドは入れない／
// 印（未解決・解決済み・あなたの番・最初に開くスレッド）／「選んだもの」の絞り込み／左の一覧の数（カードに決まったものだけ）／コメントの対象（`Anchor`：位置は `flow.id`）。
import { describe, expect, test } from 'vitest';
import type { Flow, FlowCard, FlowEdge } from '../../src/shared/flow';
import type { Anchor, FlowRef, Thread } from '../../src/shared/types';
import {
  cardAnchor,
  edgeAnchor,
  flowKeyAt,
  flowTargetOf,
  locateThreads,
  markKey,
  marksOf,
  openCountsByCard,
  scopeToFlow,
} from '../../src/web/flow/flowThreads';

const card = (id: string, title: string): FlowCard => ({ id, kind: 'step', title });
const flow = (cards: FlowCard[], edges: FlowEdge[]): Flow => ({ direction: 'LR', cards, edges });
const thread = (id: string, ref: FlowRef | undefined, over: Partial<Thread> = {}): Thread =>
  ({
    id,
    page: 'root',
    version: 1,
    resolved: false,
    messages: [],
    anchor: ref
      ? ({
          blockId: '',
          blockHash: '',
          blockTag: '',
          blockText: '',
          quote: '',
          prefix: '',
          suffix: '',
          label: '',
          flow: ref,
        } satisfies Anchor)
      : null,
    ...over,
  }) as unknown as Thread;

const F = flow(
  [card('a', '申請する'), card('b', '金額は 5 万円以上？'), card('c', '上長が承認します'), card('d', '支払う')],
  [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'はい' },
    { from: 'b', to: 'd', label: 'いいえ' },
    { id: 'again', from: 'c', to: 'a', label: '差し戻し' },
  ],
);

describe('locateThreads：カード', () => {
  test('id が一致：found（付け先と順）。follow はない', () => {
    const r = locateThreads([thread('t1', { kind: 'card', id: 'b', title: '古い題' })], 'root', 1, F).get('t1');
    expect(r).toEqual({ at: { kind: 'card', id: 'b' }, follow: null, order: 1 });
  });

  test('id が変わった・題が同じ（ちょうど 1 つ）：moved。付け替えた先を持つ。順は、新しい位置', () => {
    const r = locateThreads(
      [thread('t1', { kind: 'card', id: 'old-b', title: '金額は 5 万円以上？' })],
      'root',
      1,
      F,
    ).get('t1');
    expect(r?.at).toEqual({ kind: 'card', id: 'b' });
    expect(r?.order).toBe(1);
    expect(r?.follow).toEqual({
      state: 'moved',
      kind: 'card',
      was: '金額は 5 万円以上？',
      candidates: [{ kind: 'card', id: 'b', title: '金額は 5 万円以上？' }],
    });
  });

  test('id も題も変わったが、近い：review（付け先は決めない・候補の題）。遠ければ orphan・手がかりがなければ orphan', () => {
    const near = locateThreads([thread('t1', { kind: 'card', id: 'x', title: '上長が承認する' })], 'root', 1, F).get(
      't1',
    );
    expect(near?.at).toBeNull();
    expect(near?.order).toBeNull();
    expect(near?.follow?.state).toBe('review');
    expect(near?.follow?.candidates).toEqual([{ kind: 'card', id: 'c', title: '上長が承認します' }]);
    const far = locateThreads([thread('t2', { kind: 'card', id: 'x', title: 'まったく別の題' })], 'root', 1, F).get(
      't2',
    );
    expect(far).toEqual({
      at: null,
      follow: { state: 'orphan', kind: 'card', was: 'まったく別の題', candidates: [] },
      order: null,
    });
    const bare = locateThreads([thread('t3', { kind: 'card', id: 'x' })], 'root', 1, F).get('t3');
    expect(bare?.follow).toEqual({ state: 'orphan', kind: 'card', was: 'x', candidates: [] });
  });
});

describe('locateThreads：線', () => {
  test('導いた ID・書いた id が一致：found。順は、カードの数の後ろ', () => {
    const got = locateThreads(
      [thread('t1', { kind: 'edge', id: 'b>c' }), thread('t2', { kind: 'edge', id: 'again' })],
      'root',
      1,
      F,
    );
    expect(got.get('t1')).toEqual({ at: { kind: 'edge', id: 'b>c' }, follow: null, order: 5 });
    expect(got.get('t2')).toEqual({ at: { kind: 'edge', id: 'again' }, follow: null, order: 7 });
  });

  test('書いた id が変わった・端点が同じ（1 本）：moved。文言は「始点 → 終点（ラベル）」', () => {
    const r = locateThreads(
      [thread('t1', { kind: 'edge', id: 'retry', from: 'c', to: 'a', label: '再申請' })],
      'root',
      1,
      F,
    ).get('t1');
    expect(r?.at).toEqual({ kind: 'edge', id: 'again' });
    expect(r?.follow).toEqual({
      state: 'moved',
      kind: 'edge',
      was: 'c → a（再申請）',
      candidates: [{ kind: 'edge', id: 'again', title: '上長が承認します → 申請する（差し戻し）' }],
    });
  });

  test('端点が消えて、ラベルが近い線がある：review。なければ orphan', () => {
    const r = locateThreads(
      [thread('t1', { kind: 'edge', id: 'x', from: 'b', to: 'zz', label: 'いいえ' })],
      'root',
      1,
      F,
    ).get('t1');
    expect(r?.at).toBeNull();
    expect(r?.follow?.state).toBe('review');
    expect(r?.follow?.candidates.map((c) => c.id)).toEqual(['b>d']);
    const o = locateThreads([thread('t2', { kind: 'edge', id: 'x', from: 'q', to: 'zz' })], 'root', 1, F).get('t2');
    expect(o?.follow?.state).toBe('orphan');
  });
});

describe('locateThreads：対象', () => {
  test('別のページ・フローの印のないスレッド・後の版のスレッドは、入れない', () => {
    const ref: FlowRef = { kind: 'card', id: 'a' };
    const got = locateThreads(
      [
        thread('here', ref),
        thread('other', ref, { page: 'child' }),
        thread('plain', undefined),
        thread('future', ref, { version: 3 }),
      ],
      'root',
      2,
      F,
    );
    expect([...got.keys()]).toEqual(['here']);
  });

  test('flowKeyAt・flowTargetOf：範囲外は null・moved も付け先に数える・review・orphan は null', () => {
    expect(flowKeyAt(F, 'card', 9)).toBeNull();
    expect(flowKeyAt(F, 'edge', 3)?.key).toEqual({ kind: 'edge', id: 'again' });
    expect(flowTargetOf({ kind: 'card', id: 'a' }, F)).toEqual({ key: { kind: 'card', id: 'a' }, order: 0 });
    expect(flowTargetOf({ kind: 'card', id: 'z', title: '支払う' }, F)?.key).toEqual({ kind: 'card', id: 'd' });
    expect(flowTargetOf({ kind: 'card', id: 'z', title: '上長が承認する' }, F)).toBeNull();
    expect(flowTargetOf({ kind: 'card', id: 'z' }, F)).toBeNull();
  });
});

describe('印・絞り込み・一覧の数', () => {
  const ts = [
    thread('t1', { kind: 'card', id: 'b' }),
    thread('t2', { kind: 'card', id: 'b' }, { resolved: true }),
    thread('t3', { kind: 'card', id: 'b' }),
    thread('t4', { kind: 'edge', id: 'b>c' }, { resolved: true }),
    thread('t5', { kind: 'card', id: 'gone', title: 'まったく別の題' }),
    thread('t6', { kind: 'card', id: 'a' }),
  ];
  const located = locateThreads(ts, 'root', 1, F);

  test('marksOf：未解決・解決済みの数・あなたの番・最初に開くスレッド（未解決を先に）。付け先のないものは、入らない', () => {
    const m = marksOf(ts, located, (t) => t.id === 't3');
    expect(m.get(markKey({ kind: 'card', id: 'b' }))).toEqual({ open: 2, done: 1, yours: true, first: 't1' });
    expect(m.get(markKey({ kind: 'edge', id: 'b>c' }))).toEqual({ open: 0, done: 1, yours: false, first: 't4' });
    expect(m.get(markKey({ kind: 'card', id: 'a' }))).toEqual({ open: 1, done: 0, yours: false, first: 't6' });
    expect(m.size).toBe(3);
    // 解決済みが先に来ても、最初に開くのは、未解決
    const rev = marksOf([ts[1] as Thread, ts[0] as Thread], located, () => false);
    expect(rev.get(markKey({ kind: 'card', id: 'b' }))?.first).toBe('t1');
  });

  test('カードと線で id が同じでも、印のキーは混ざらない', () => {
    expect(markKey({ kind: 'card', id: 'x' })).not.toBe(markKey({ kind: 'edge', id: 'x' }));
  });

  test('scopeToFlow：選んでいなければ・まだ探していなければ、すべて。選んでいれば、その付け先だけ（位置のないものは、出ない）', () => {
    const at = new Map([...located].flatMap(([k, v]) => (v.at ? [[k, v.at] as const] : [])));
    expect(scopeToFlow(ts, at, null)).toBe(ts);
    expect(scopeToFlow(ts, undefined, { kind: 'card', id: 'b' })).toBe(ts);
    expect(scopeToFlow(ts, at, { kind: 'card', id: 'b' }).map((t) => t.id)).toEqual(['t1', 't2', 't3']);
    expect(scopeToFlow(ts, at, { kind: 'edge', id: 'b>c' }).map((t) => t.id)).toEqual(['t4']);
    expect(scopeToFlow(ts, at, { kind: 'card', id: 'd' })).toEqual([]);
  });

  test('openCountsByCard：未解決で、カードに決まったものだけ（線・解決済み・位置なしは、数えない）', () => {
    expect(Object.fromEntries(openCountsByCard(located, ts))).toEqual({ b: 2, a: 1 });
  });
});

describe('コメントの対象（Anchor）', () => {
  test('カード：位置は flow.id・文字の索引はない。題は 120 字まで・label は 1 行', () => {
    const a = cardAnchor({ id: 'b', title: '金額は 5 万円以上？' });
    expect(a.flow).toEqual({ kind: 'card', id: 'b', title: '金額は 5 万円以上？' });
    expect(a.label).toBe('カード：金額は 5 万円以上？');
    expect([a.blockId, a.quote, a.prefix, a.suffix, a.blockText]).toEqual(['', '', '', '', '']);
    expect(a.rect).toBeUndefined();
    expect(cardAnchor({ id: 'b', title: 'あ'.repeat(200) }).flow?.title).toHaveLength(120);
  });

  test('線：端点・ラベルを手がかりに持つ（ラベルがなければ、持たない）', () => {
    const cards = F.cards;
    const withLabel = edgeAnchor('b>c', { from: 'b', to: 'c', label: 'はい' }, { cards });
    expect(withLabel.flow).toEqual({ kind: 'edge', id: 'b>c', from: 'b', to: 'c', label: 'はい' });
    expect(withLabel.label).toBe('線：金額は 5 万円以上？ → 上長が承認します（はい）');
    expect(edgeAnchor('a>b', { from: 'a', to: 'b' }, { cards }).flow).toEqual({
      kind: 'edge',
      id: 'a>b',
      from: 'a',
      to: 'b',
    });
  });
});

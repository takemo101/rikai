// 選んでいるものとつながるカード（F77・`flow/related.ts`）と、線の向き・曲線（`flow/edgePath.ts`）：純粋関数。
import { beforeEach, describe, expect, test } from 'vitest';
import type { Flow } from '../../src/shared/flow';
import { edgePath, isBackEdge } from '../../src/web/flow/edgePath';
import { layoutFlow } from '../../src/web/flow/layout';
import { relatedCards } from '../../src/web/flow/related';
import { resetFlowSel, useFlowSel } from '../../src/web/store/flowSel';

const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: 'a' },
    { id: 'b', kind: 'decision', title: 'b' },
    { id: 'c', kind: 'step', title: 'c' },
    { id: 'd', kind: 'end', title: 'd' },
    { id: 'z', kind: 'step', title: '孤立' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'はい' },
    { from: 'b', to: 'd', label: 'いいえ' },
    { from: 'c', to: 'd' },
    { from: 'd', to: 'a', label: '戻る' },
  ],
};
const laid = layoutFlow(FLOW);

describe('relatedCards', () => {
  test('カード：線でつながる前後のカード（自分は含めない）。向きに依らない', () => {
    expect([...relatedCards(laid, { kind: 'card', id: 'b' })].sort()).toEqual(['a', 'c', 'd']);
    expect([...relatedCards(laid, { kind: 'card', id: 'a' })].sort()).toEqual(['b', 'd']); // d→a（戻り線）も、つながり
  });

  test('線：両端のカードだけ', () => {
    expect([...relatedCards(laid, { kind: 'edge', id: 'b>c' })].sort()).toEqual(['b', 'c']);
  });

  test('選びなし・孤立したカード・知らない id は、空', () => {
    expect(relatedCards(laid, null).size).toBe(0);
    expect(relatedCards(laid, { kind: 'card', id: 'z' }).size).toBe(0);
    expect(relatedCards(laid, { kind: 'edge', id: 'nope' }).size).toBe(0);
  });
});

describe('戻り線（isBackEdge）', () => {
  test('LR：終点が始点より左なら戻り線・TB：上なら戻り線。点が足りなければ偽', () => {
    const p = (x1: number, y1: number, x2: number, y2: number) => [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
    expect(isBackEdge(p(100, 0, 0, 50), 'LR')).toBe(true);
    expect(isBackEdge(p(0, 0, 100, 50), 'LR')).toBe(false);
    expect(isBackEdge(p(0, 100, 50, 0), 'TB')).toBe(true);
    expect(isBackEdge(p(0, 0, 50, 100), 'TB')).toBe(false);
    expect(isBackEdge([], 'LR')).toBe(false);
  });

  test('配置の結果：d→a だけが戻り線（順方向の線は、戻り線にしない）', () => {
    const back = laid.edges.filter((e) => isBackEdge(e.points, laid.direction)).map((e) => e.id);
    expect(back).toEqual(['d>a']);
  });
});

describe('edgePath（向きつき）：段の方向に接線をそろえる', () => {
  test('LR：どの制御点も、隣の点と同じ高さ（水平に出入りする）。TB は、同じ幅（垂直）', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 80 },
      { x: 200, y: 20 },
    ];
    const nums = (d: string): number[][] =>
      d
        .split('C')
        .slice(1)
        .map((seg) => seg.trim().split(/[ ]+/).map(Number));
    const lr = nums(edgePath(pts, 'LR'));
    expect(lr).toHaveLength(2);
    expect(lr[0]).toEqual([50, 0, 50, 80, 100, 80]); // 水平に出て、水平に入る
    expect(lr[1]).toEqual([150, 80, 150, 20, 200, 20]);
    const tb = nums(edgePath(pts, 'TB'));
    expect(tb[0]).toEqual([0, 40, 100, 40, 100, 80]);
  });

  test('戻り線（段と逆向き）も、同じ式：行き過ぎず、終点が矢じりの向きにそろう。2 点でも曲線', () => {
    const d = edgePath(
      [
        { x: 300, y: 0 },
        { x: 0, y: 40 },
      ],
      'LR',
    );
    expect(d).toBe('M300 0C150 0 150 40 0 40');
    expect(d).toMatch(/^[MC0-9. -]+$/);
  });

  test('向きなしは、いままでどおり（2 点は直線）', () => {
    expect(
      edgePath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ]),
    ).toBe('M0 0L10 5');
  });
});

describe('flowSel：詳細（モーダル）の状態', () => {
  const ONE: Flow = { direction: 'TB', cards: [{ id: 'a', kind: 'step', title: 'a' }], edges: [] };
  beforeEach(() => resetFlowSel());

  test('選んでいないときは、開けない・開いたあと、選びを外すと閉じる・つながる線で選びを移しても、開いたまま', () => {
    const st = () => useFlowSel.getState();
    st().openDetail();
    expect(st().detail).toBe(false); // 選んでいない
    st().select({ kind: 'card', id: 'a' });
    expect(st().detail).toBe(false); // 選ぶだけでは、開かない
    st().openDetail();
    expect(st().detail).toBe(true);
    st().select({ kind: 'edge', id: 'a>b' }, true);
    expect(st().detail).toBe(true); // モーダルの中で移る
    st().select(null);
    expect(st().detail).toBe(false);
    st().select({ kind: 'card', id: 'a' });
    st().openDetail();
    st().closeDetail();
    expect(st().detail).toBe(false);
    expect(st().sel).toEqual({ kind: 'card', id: 'a' }); // 閉じても、選びは残る
  });

  test('別のページへ移る（publish）・描くのをやめる（retract）と、閉じる。同じページで版が進むときは、そのまま', () => {
    const st = () => useFlowSel.getState();
    st().publish('demo/root', 'k1', ONE);
    st().select({ kind: 'card', id: 'a' });
    st().openDetail();
    st().publish('demo/root', 'k2', ONE); // 版が進んだ
    expect(st().detail).toBe(true);
    st().publish('demo/other', 'k3', ONE); // 別のページ
    expect(st().detail).toBe(false);
    st().select({ kind: 'card', id: 'a' });
    st().openDetail();
    st().retract('demo/other');
    expect(st().detail).toBe(false);
  });
});

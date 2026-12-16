// フローの自動配置（F77）：`Flow`（検査済みの原本）→ カードの位置・線の経路。**純粋関数**（DOM・ストア・時刻・乱数に触れない。同じ入力は、同じ出力）。
// 配置のライブラリ（`@dagrejs/dagre`）は、このファイルだけが読む：画面は、フローを開いたときだけ、このファイルを**動的に import** する（`useFlowLayout`）。
//
// 版をまたいで、位置を安定させる工夫（設計書 §4.2・§4.3。これ以上は、しない）：
//  ① **入力の順を `id` の昇順に正規化する**：AI が、配列の順を入れ替えても、配置は変わらない（決定的）。表示の順（`cards`・`edges`）は、原本の順のまま。
//  ② **大きさを固定する**：カード・線の札の大きさは、文字の長さで変えない：題・`summary`・`label` の文字だけを直した版は、配置が同じ。
//  ③ **前の版の配置（`prev`）があれば、共通のカードの中央値のずれを引く**（全体の平行移動をそろえる）。
// 構造を変える直し（挿入・つなぎ替え）は、層の配置では、動く所が出る（報告の実測）。

import { Graph, layout } from '@dagrejs/dagre';
import { edgeIdsOf, type Flow, type FlowDirection, type FlowEdge } from '../../shared/flow';
import { CARD_H, CARD_W, type FlowLayout, LABEL_H, LABEL_W, type LaidCard, type LaidEdge, type Rect } from './laid';

/** 段の間・同じ段の間（px）。向きごと：`LR` は、段が横に進み、同じ段のカードが縦に並ぶ（カードの高さ 108）。`TB` は、段が縦に進み、同じ段のカードが横に並ぶ（カードの幅 240：分岐が横に広がる） */
const SEP: Record<FlowDirection, { rank: number; node: number }> = {
  LR: { rank: 72, node: 32 },
  TB: { rank: 56, node: 32 },
};

const EMPTY: Omit<FlowLayout, 'direction'> = { cards: [], edges: [], bounds: { x: 0, y: 0, w: 0, h: 0 } };

/** 文字列の順（ロケールに依らない・決定的） */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const r1 = (n: number): number => Math.round(n * 10) / 10;

/** 中央値（偶数個は、中の 2 つの平均）。空は 0 */
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

/** 線の札を出すか：`label` か `condition` がある線（札のない線は、dagre に、札の場所を取らせない） */
const hasLabel = (e: FlowEdge): boolean => !!e.label || !!e.condition;

/**
 * 配置する。`prev`：前に見せていた、同じページの配置（あれば、共通のカードの中央値のずれを引く）。
 * 結果の座標は、原点が決まっている（`prev` がなければ、左上が 0・0 付近）：外接は `bounds`
 */
export function layoutFlow(flow: Flow, prev: FlowLayout | null = null): FlowLayout {
  if (!flow.cards.length) return { ...EMPTY, direction: flow.direction };

  const ids = edgeIdsOf(flow.edges);
  const g = new Graph({ multigraph: true });
  g.setGraph({
    rankdir: flow.direction,
    ranksep: SEP[flow.direction].rank,
    nodesep: SEP[flow.direction].node,
    edgesep: 16,
    marginx: 0,
    marginy: 0,
  });
  g.setDefaultEdgeLabel(() => ({}));
  // ① id の昇順で渡す（カード・線）
  for (const c of [...flow.cards].sort((a, b) => byText(a.id, b.id)))
    g.setNode(c.id, { width: CARD_W, height: CARD_H });
  const order = flow.edges.map((e, i) => ({ e, id: ids[i] ?? '' })).sort((a, b) => byText(a.id, b.id));
  for (const { e, id } of order) {
    const config = hasLabel(e) ? { width: LABEL_W, height: LABEL_H, labelpos: 'c' } : {};
    g.setEdge(e.from, e.to, config, id);
  }
  layout(g);

  const cards: LaidCard[] = flow.cards.map((card) => {
    const n = g.node(card.id);
    return { card, x: Math.round(n.x - CARD_W / 2), y: Math.round(n.y - CARD_H / 2), w: CARD_W, h: CARD_H };
  });
  const edges: LaidEdge[] = flow.edges.map((edge, i) => {
    const id = ids[i] ?? '';
    const d = g.edge(edge.from, edge.to, id);
    const label: Rect | null = hasLabel(edge)
      ? { x: r1(d.x - LABEL_W / 2), y: r1(d.y - LABEL_H / 2), w: LABEL_W, h: LABEL_H }
      : null;
    return {
      id,
      edge,
      points: (d.points as Array<{ x: number; y: number }>).map((p) => ({ x: r1(p.x), y: r1(p.y) })),
      label,
    };
  });

  const laid = { direction: flow.direction, cards, edges, bounds: boundsOf(cards, edges) };
  return prev ? alignTo(laid, prev) : laid;
}

function boundsOf(cards: readonly LaidCard[], edges: readonly LaidEdge[]): Rect {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const add = (x: number, y: number, w = 0, h = 0): void => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  };
  for (const c of cards) add(c.x, c.y, c.w, c.h);
  for (const e of edges) {
    for (const p of e.points) add(p.x, p.y);
    if (e.label) add(e.label.x, e.label.y, e.label.w, e.label.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * 前の配置との、全体の平行移動をそろえる：共通のカード（`id` が同じ）の中心のずれの、縦・横それぞれの中央値を、全体から引く（整数）。共通のカードがなければ、そのまま。
 * 構造を変える直しで、共通のカードが、まとまって動いても、全体が、画面の中で、ずれ続けない
 */
export function alignTo(next: FlowLayout, prev: FlowLayout): FlowLayout {
  const before = new Map<string, LaidCard>(prev.cards.map((c) => [c.card.id, c]));
  const dx: number[] = [];
  const dy: number[] = [];
  for (const c of next.cards) {
    const p = before.get(c.card.id);
    if (p) {
      dx.push(p.x - c.x);
      dy.push(p.y - c.y);
    }
  }
  const mx = Math.round(median(dx));
  const my = Math.round(median(dy));
  if (!mx && !my) return next;
  const moveRect = <T extends Rect>(r: T): T => ({ ...r, x: r1(r.x + mx), y: r1(r.y + my) });
  return {
    direction: next.direction,
    cards: next.cards.map(moveRect),
    edges: next.edges.map((e) => ({
      ...e,
      points: e.points.map((p) => ({ x: r1(p.x + mx), y: r1(p.y + my) })),
      label: e.label ? moveRect(e.label) : null,
    })),
    bounds: moveRect(next.bounds),
  };
}

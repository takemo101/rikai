// 「変更を重ねる」（F77・FL3）：前の版と今の版の、**和のグラフ**を作る（純粋関数。DOM・ストア・時刻に触れない）。
// 追加＝今の版にだけ・削除＝前の版にだけ（図に残す）・変更＝対応する（同じ `id`）が、項目が違う。突き合わせは、`diffFlows`（`shared/flow.ts`）。
// 和のグラフは、`layout.ts` の `layoutFlow` で配置する：**同じカードは、重ねる前後で動いても、`id` が同じ**（`id` で対応づけたまま、和に入れる）。
// 線は、全部に `id` を書き込む（導いた ID のまま）：和に、前の版だけの線が混ざると、同じ組の線の「何本目か」が、前後でずれて、導いた ID が変わるのを避ける。
// 画面の部品（`FlowCanvas`）へ渡す印 `marks` は、**カード・線の `id` → 印**。継承したキー（`constructor`・`toString`…）を、印と取り違えないよう、プロトタイプなしのオブジェクトで返す。
import {
  diffFlows,
  type Flow,
  type FlowCard,
  type FlowCardField,
  type FlowDiff,
  type FlowDiffCounts,
  type FlowEdge,
  type FlowEdgeField,
} from '../../shared/flow';

/** 印：追加（`add`）・削除（`del`）・変更（`chg`）。`FlowCanvas.marks` の値 */
export type FlowMark = 'add' | 'del' | 'chg';

/** 変えた項目の一覧の 1 行 */
export interface FlowChange {
  /** カードか線か */
  target: 'card' | 'edge';
  id: string;
  mark: FlowMark;
  /** カードの題・線は「元 → 先」（`label` があれば、続けて括弧）。削除は、前の版の文字 */
  text: string;
  /** 変えた項目の名前（`chg` のとき） */
  fields: string[];
  /** 押して移る先のカード（カード：そのカード・線：元のカード） */
  go: string;
}

export interface FlowOverlay {
  /** 和のグラフ（前の版のカードと線を、残したまま） */
  flow: Flow;
  marks: Readonly<Record<string, FlowMark>>;
  /** 変えた項目：カード→線の順。それぞれ、追加→変更→削除 */
  changes: FlowChange[];
  /** 追加・変更・削除の数（カード・線の合計）と、内訳 */
  total: { add: number; chg: number; del: number };
  counts: FlowDiff['counts'];
  /** 向き（`direction`）が変わった：和のグラフの向きは、今の版 */
  directionChanged: boolean;
}

const CARD_FIELD_LABEL: Record<FlowCardField, string> = {
  kind: '種類',
  title: '題',
  summary: 'あらすじ',
  tag: '札',
  tone: '色',
  page: '子ページ',
};
const EDGE_FIELD_LABEL: Record<FlowEdgeField, string> = {
  from: '元',
  to: '先',
  label: '語',
  condition: '条件',
};

const MARK_OF = { added: 'add', removed: 'del', changed: 'chg' } as const;
const ORDER: Record<FlowMark, number> = { add: 0, chg: 1, del: 2 };

const sum = (c: FlowDiffCounts): { add: number; chg: number; del: number } => ({
  add: c.added,
  chg: c.changed,
  del: c.removed,
});

/** 線の見せる文字：「元 → 先」（`label` があれば、続けて括弧） */
function edgeText(e: FlowEdge, titleOf: (id: string) => string): string {
  const head = `${titleOf(e.from)} → ${titleOf(e.to)}`;
  return e.label ? `${head}（${e.label}）` : head;
}

/**
 * 前の版（`prev`）と今の版（`next`）の、和のグラフと、印・変えた項目の一覧を作る。
 * カードは、今の版のもの（削除したカードだけ、前の版のもの）。線も同じ。向きは、今の版
 */
export function overlayFlows(prev: Flow, next: Flow): FlowOverlay {
  const diff = diffFlows(prev, next);
  const cards: FlowCard[] = [];
  const edges: FlowEdge[] = [];
  const marks: Record<string, FlowMark> = Object.create(null);
  const changes: FlowChange[] = [];

  for (const row of diff.cards) {
    const card = (row.next !== null ? next.cards[row.next] : prev.cards[row.prev as number]) as FlowCard;
    cards.push(card);
    if (row.kind === 'same') continue;
    const mark = MARK_OF[row.kind];
    marks[row.id] = mark;
    changes.push({
      target: 'card',
      id: row.id,
      mark,
      text: card.title,
      fields: row.fields.map((f) => CARD_FIELD_LABEL[f]),
      go: row.id,
    });
  }

  // 線の端点の題：今の版にあるカード（なければ、前の版）。和のグラフには、両方のカードが入っている
  const titles = new Map(cards.map((c) => [c.id, c.title]));
  const titleOf = (id: string): string => titles.get(id) ?? id;
  const edgeChanges: FlowChange[] = [];
  for (const row of diff.edges) {
    const edge = (row.next !== null ? next.edges[row.next] : prev.edges[row.prev as number]) as FlowEdge;
    edges.push({ ...edge, id: row.id });
    if (row.kind === 'same') continue;
    const mark = MARK_OF[row.kind];
    marks[row.id] = mark;
    edgeChanges.push({
      target: 'edge',
      id: row.id,
      mark,
      text: edgeText(edge, titleOf),
      fields: row.fields.map((f) => EDGE_FIELD_LABEL[f]),
      go: edge.from,
    });
  }

  const byMark = (a: FlowChange, b: FlowChange): number => ORDER[a.mark] - ORDER[b.mark]; // 安定ソート：同じ印は、版の順
  const cardChanges = changes.sort(byMark);
  edgeChanges.sort(byMark);

  const counts = diff.counts;
  const c = sum(counts.cards);
  const e = sum(counts.edges);
  return {
    flow: { direction: next.direction, cards, edges },
    marks,
    changes: [...cardChanges, ...edgeChanges],
    total: { add: c.add + e.add, chg: c.chg + e.chg, del: c.del + e.del },
    counts,
    directionChanged: diff.directionChanged,
  };
}

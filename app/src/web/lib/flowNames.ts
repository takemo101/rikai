// フロー（F77）の、画面の言葉と、クラス名の表。**カードの種類・色調・向きは、検査済みの列挙**（`shared/flow.ts`）：画面は、**表から引く**（文字列を連結して、クラス名・属性・CSS を作らない：設計書 §4.4）。
// 用語：「フローのカード」は、画面では「カード」（右のパネルのスレッドのカードは「コメント」と言う）。
// **画面と、書き出し（`doc/export/exportFlowDom.ts`）が、両方出す文は、ここ（`FLOW_TEXT`）に 1 つだけ置く**（書き出しは、画面と同じ言葉：手で同じにしない）。1 回きりの文は、それぞれの部品に書く。
import type { Flow, FlowDirection, FlowEdge, FlowKind, FlowTone } from '../../shared/flow';

export const KIND_LABEL: Record<FlowKind, string> = { start: '開始', step: '手順', decision: '判断', end: '終了' };
export const KIND_CLASS: Record<FlowKind, string> = {
  start: 'k-start',
  step: 'k-step',
  decision: 'k-decision',
  end: 'k-end',
};

export const TONE_LABEL: Record<FlowTone, string> = {
  neutral: '標準',
  info: '情報',
  good: '良い',
  warn: '注意',
  bad: '悪い',
};
export const TONE_CLASS: Record<FlowTone, string> = {
  neutral: 't-neutral',
  info: 't-info',
  good: 't-good',
  warn: 't-warn',
  bad: 't-bad',
};

export const DIRECTION_LABEL: Record<FlowDirection, string> = { LR: '左から右', TB: '上から下' };

/** つながる線を、並べる数の上限（出る・入る、それぞれ）：詳細（画面の `FlowModal`・書き出しの `exportFlowDom`） */
export const LINKS_MAX = 12;

/** 線の名前：`始点の題 → 終点の題（ラベル）`。端点のカードがなければ、`id`（コメントの対象・操作帯・書き出しの読み上げの一覧が、同じ名前を使う） */
export function edgeName(flow: Pick<Flow, 'cards'>, e: Pick<FlowEdge, 'from' | 'to' | 'label'>): string {
  const t = (id: string): string => flow.cards.find((c) => c.id === id)?.title ?? id;
  return `${t(e.from)} → ${t(e.to)}${e.label ? `（${e.label}）` : ''}`;
}

/** 子ページのカードの「開く」リンクの名前（`title`・`aria-label`）：一覧（画面の `CardList`・書き出し）が出す */
export const childOpenLabel = (title: string): string => `子ページ「${title}」を開く`;
/** つながる線の「線」ボタンの名前（`aria-label`）：始点・終点のカードの題 */
export const edgeDetailLabel = (from: string, to: string): string => `線の詳細：${from} から ${to}`;
/** 線の詳細の名前（`aria-label`・`data-label`）：ラベルがあればラベル、なければ `始点の題 → 終点の題` */
export const edgeDetailName = (label: string | undefined, from: string, to: string): string =>
  `線の詳細：${label || `${from} → ${to}`}`;
/** カードの詳細の名前（`aria-label`・`data-label`） */
export const cardDetailLabel = (title: string): string => `カードの詳細：${title}`;
/** つながる線が `LINKS_MAX` を超えたときの、末尾の 1 行 */
export const moreLinks = (n: number): string => `ほか ${n} 本`;

/** 上のバーの、向き・数の表示 */
export const directionText = (direction: FlowDirection): string => `向き：${DIRECTION_LABEL[direction]}`;
export const countText = (cards: number, edges: number): string => `カード ${cards}・線 ${edges}`;

/** 画面（`FlowBar`・`FlowCanvas`・`FlowStrip`・`FlowModal`・`FlowCard`・`CardList`）と、書き出しが、両方出す文 */
export const FLOW_TEXT = {
  flowLabel: 'フローの図',
  toolbar: 'フローの表示',
  zoomOut: '縮小',
  zoomIn: '拡大',
  zoomLevel: '拡大率',
  fit: '全体に合わせる',
  fitTitle: '全体が見えるように合わせます',
  sideHint: '一覧（☰）から、カードを選べます',
  directionTitle: '向きは、AI が、フローの JSON で決めます',
  listLabel: 'フローのカードの一覧',
  listHead: 'カード',
  selected: '選択中',
  stripNone: '選んだカード・線の操作',
  stripHint: 'カード・線を押すと選べます。選んだものをもう一度押す（ダブルクリック）と、詳細を見られます。',
  stripCard: '選んだカード：',
  stripEdge: '選んだ線：',
  detail: '詳細を見る',
  off: '外す',
  offLabel: '選択を外す',
  offTitle: '選択を外す（図の背景を押しても外れます）',
  close: '閉じる',
  edge: '線',
  noSum: 'あらすじは、書かれていません。',
  noCond: '条件は、書かれていません。',
  noLabel: '（ラベルなし）',
  outLinks: '出る線（このあと）',
  inLinks: '入る線（このまえ）',
  hasDocSr: '子ページあり',
} as const;

// 選んでいるものとつながるカード（F77。`targetOf`：操作帯・詳細が共通で使う「何を対象にするか」の導き方）：純粋関数。選んだカード → 線でつながる前後のカード（自分は含めない）・選んだ線 → 両端のカード・選びなし → 空。
// 画面は、これに入るカードに「つながる」印（弱い枠）を付け、選び・つながり以外を薄める。
import type { Anchor } from '../../shared/types';
import { edgeName } from '../lib/flowNames';
import type { FlowTarget } from '../store/flowSel';
import { cardAnchor, edgeAnchor } from './flowThreads';
import type { FlowLayout, LaidCard, LaidEdge } from './laid';

const NONE: ReadonlySet<string> = new Set();

export function relatedCards(layout: FlowLayout, sel: FlowTarget | null): ReadonlySet<string> {
  if (!sel) return NONE;
  const ids = new Set<string>();
  for (const { edge, id } of layout.edges) {
    if (sel.kind === 'edge') {
      if (id === sel.id) {
        ids.add(edge.from);
        ids.add(edge.to);
      }
    } else if (edge.from === sel.id) ids.add(edge.to);
    else if (edge.to === sel.id) ids.add(edge.from);
  }
  if (sel.kind === 'card') ids.delete(sel.id); // 自分への線（あり得ないが、検査は境界の側）に、頼らない
  return ids;
}

/** 選んでいるカード・線の、配置（`card`・`edge`：いまの版にないものは、どちらもなし）・名前（操作帯の題・コメントの対象の名前）・コメントの対象（なければ null）。操作帯（`FlowStrip`）と詳細（`FlowModal`）が、同じ導き方を使う */
export function targetOf(
  layout: FlowLayout,
  sel: FlowTarget | null,
): { card?: LaidCard; edge?: LaidEdge; name: string; anchor: Anchor | null } {
  const card = sel?.kind === 'card' ? layout.cards.find((c) => c.card.id === sel.id) : undefined;
  const edge = sel?.kind === 'edge' ? layout.edges.find((e) => e.id === sel.id) : undefined;
  if (card) return { card, name: card.card.title, anchor: cardAnchor(card.card) };
  if (!edge) return { name: '', anchor: null };
  const flow = { cards: layout.cards.map((c) => c.card) };
  return { edge, name: edgeName(flow, edge.edge), anchor: edgeAnchor(edge.id, edge.edge, flow) };
}

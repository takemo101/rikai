// 選んでいるものとつながるカード（F77）：純粋関数。選んだカード → 線でつながる前後のカード（自分は含めない）・選んだ線 → 両端のカード・選びなし → 空。
// 画面は、これに入るカードに「つながる」印（弱い枠）を付け、選び・つながり以外を薄める。
import type { FlowTarget } from '../store/flowSel';
import type { FlowLayout } from './laid';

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

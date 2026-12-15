// 図の下の、1 行の操作帯（F77）：「✓ 選択中」・種類・題・「詳細を見る」・「コメント」・「外す」。**図を覆わない・図を押さない**：図の窓の下に、いつも同じ高さで置く（選んでも、図の窓の大きさは変わらない）。影・覆い（グラデーション）を持たない。
// 選んでいないときは、使い方を 1 行で案内する（同じ高さのまま）。詳細（あらすじ・つながる線・子ページ）は、モーダル（`FlowModal.tsx`）で見る。
// 文字は、React の文字として出す（`innerHTML` を使わない）。ボタンは 28px・`aria-label` つき。選んだカード・線が、いまの版にないとき（版が変わった）は、何も選んでいない扱い。
import { Check, Maximize2, X } from 'lucide-react';
import type { Ref } from 'react';
import { KIND_LABEL } from '../lib/flowNames';
import type { View } from '../lib/view';
import { useFlowSel } from '../store/flowSel';
import { FlowCommentButton } from './FlowCommentButton';
import { cardAnchor, edgeAnchor, edgeName } from './flowThreads';
import type { FlowLayout } from './laid';

export function FlowStrip({
  layout,
  view,
  detailRef,
}: {
  layout: FlowLayout;
  view: View;
  /** 「詳細を見る」ボタン（詳細を閉じたあと、フォーカスを戻す先の 1 つ） */
  detailRef?: Ref<HTMLButtonElement>;
}) {
  const sel = useFlowSel((s) => s.sel);
  const card = sel?.kind === 'card' ? layout.cards.find((c) => c.card.id === sel.id) : undefined;
  const edge = sel?.kind === 'edge' ? layout.edges.find((e) => e.id === sel.id) : undefined;
  if (!card && !edge)
    return (
      <section className="flowstrip" aria-label="選んだカード・線の操作">
        <span className="fs-hint">
          カード・線を押すと選べます。選んだものをもう一度押す（ダブルクリック）と、詳細を見られます。
        </span>
      </section>
    );
  const anchor = card
    ? cardAnchor(card.card)
    : edge
      ? edgeAnchor(edge.id, edge.edge, { cards: layout.cards.map((c) => c.card) })
      : null;
  const name = card ? card.card.title : edge ? edgeName({ cards: layout.cards.map((c) => c.card) }, edge.edge) : '';
  return (
    <section className="flowstrip" aria-label={`選んだ${card ? 'カード' : '線'}：${name}`} data-sel-bar="">
      <span className="fs-sel">
        <Check aria-hidden="true" focusable="false" />
        選択中
      </span>
      <span className="fs-kind">{card ? KIND_LABEL[card.card.kind] : '線'}</span>
      <strong className="fs-title" title={name}>
        {name}
      </strong>
      <button
        type="button"
        className="fs-btn fs-detail"
        ref={detailRef}
        onClick={() => useFlowSel.getState().openDetail()}
      >
        <Maximize2 aria-hidden="true" focusable="false" />
        詳細を見る
      </button>
      {anchor ? <FlowCommentButton view={view} anchor={anchor} className="fd-comment fs-btn" /> : null}
      <button
        type="button"
        className="fs-btn fs-off"
        title="選択を外す（図の背景を押しても外れます）"
        aria-label="選択を外す"
        onClick={() => useFlowSel.getState().select(null)}
      >
        <X aria-hidden="true" focusable="false" />
        外す
      </button>
    </section>
  );
}

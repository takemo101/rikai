// 図の下の、1 行の操作帯（F77）：「✓ 選択中」・種類・題・「詳細を見る」・「コメント」・「外す」。**図を覆わない・図を押さない**：図の窓の下に、いつも同じ高さで置く（選んでも、図の窓の大きさは変わらない）。影・覆い（グラデーション）を持たない。
// 選んでいないときは、使い方を 1 行で案内する（同じ高さのまま）。詳細（あらすじ・つながる線・子ページ）は、モーダル（`FlowModal.tsx`）で見る。
// 文字は、React の文字として出す（`innerHTML` を使わない）。ボタンは 28px・`aria-label` つき。選んだカード・線が、いまの版にないとき（版が変わった）は、何も選んでいない扱い。
import { Bot, Check, Maximize2, X } from 'lucide-react';
import { useAskAbout } from '../chat/askAbout';
import { FLOW_TEXT, KIND_LABEL } from '../lib/flowNames';
import type { View } from '../lib/view';
import { useFlowSel } from '../store/flowSel';
import { FlowCommentButton } from './FlowCommentButton';
import type { FlowLayout } from './laid';
import { targetOf } from './related';

export function FlowStrip({ layout, view }: { layout: FlowLayout; view: View }) {
  const sel = useFlowSel((s) => s.sel);
  const { card, edge, name, anchor } = targetOf(layout, sel);
  const ask = useAskAbout(view);
  if (!card && !edge)
    return (
      <section className="flowstrip" aria-label={FLOW_TEXT.stripNone}>
        <span className="fs-hint">{FLOW_TEXT.stripHint}</span>
      </section>
    );
  return (
    <section
      className="flowstrip"
      aria-label={`${card ? FLOW_TEXT.stripCard : FLOW_TEXT.stripEdge}${name}`}
      data-sel-bar=""
    >
      <span className="fs-sel">
        <Check aria-hidden="true" focusable="false" />
        {FLOW_TEXT.selected}
      </span>
      <span className="fs-kind">{card ? KIND_LABEL[card.card.kind] : FLOW_TEXT.edge}</span>
      <strong className="fs-title" title={name}>
        {name}
      </strong>
      <button type="button" className="fs-btn fs-detail" onClick={() => useFlowSel.getState().openDetail()}>
        <Maximize2 aria-hidden="true" focusable="false" />
        {FLOW_TEXT.detail}
      </button>
      {anchor ? <FlowCommentButton view={view} anchor={anchor} className="fs-btn fs-comment" /> : null}
      {ask && anchor?.flow ? (
        <button
          type="button"
          className="fs-btn fs-ask"
          aria-label="AI に聞く"
          title="選んだものを引用して、AI に聞きます"
          onClick={() => ask(`${card ? 'カード' : '線'}「${name}」（id: ${anchor.flow?.id}）`)}
        >
          <Bot aria-hidden="true" focusable="false" />
          <span>AI に聞く</span>
        </button>
      ) : null}
      <button
        type="button"
        className="fs-btn fs-off"
        title={FLOW_TEXT.offTitle}
        aria-label={FLOW_TEXT.offLabel}
        onClick={() => useFlowSel.getState().select(null)}
      >
        <X aria-hidden="true" focusable="false" />
        {FLOW_TEXT.off}
      </button>
    </section>
  );
}

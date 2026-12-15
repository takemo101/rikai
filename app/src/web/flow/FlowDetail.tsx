// 選んだカード・線の詳細（F77）：キャンバスの下に出る帯（図の外：拡大縮小で動かない）。右のパネルは、コメントだけを持つ（詳細は、ここ）。
// カード：種類・札・題・あらすじ（全文）・色調・「開く」（子ページ：`page` があり、トピックにあるときだけ）・つながる線（押すと、その線を選ぶ）。
// 線：両端のカード（押すと、そのカードを選んで、中央へ寄せる）・`label`・`condition`（等幅）。カード・線の移り歩きが、キーボードでもできる（詳細の中の、普通のボタン）。
// **文字は、React の文字として出す**（`innerHTML` を使わない）。選んでいるものがなければ、何も出さない。
import { Check, FileText, MessageSquarePlus, X } from 'lucide-react';
import type { Anchor } from '../../shared/types';
import { openComposer } from '../interact/compose';
import { KIND_LABEL, TONE_LABEL } from '../lib/flowNames';
import type { View } from '../lib/view';
import { useFlowSel } from '../store/flowSel';
import { useUi } from '../store/ui';
import { cardAnchor, edgeAnchor } from './flowThreads';
import type { FlowLayout, LaidCard, LaidEdge } from './laid';

/**
 * 「コメント」：選んだカード・線に、コメントを付ける（既存の入力欄：`openComposer`。クイックラベルも、そのまま出る）。最新版で、トピックが開いているときだけ（過去の版・終了したトピックには、出さない）。
 * 入力欄が、この対象で開いている間は、押された状態（`aria-pressed`）。位置は `anchor.flow`（`id`・手がかり）で決まる：文字の索引・範囲は、ない
 */
function CommentButton({ view, anchor }: { view: View; anchor: Anchor }) {
  const on = useUi(
    (s) => s.composer?.anchor.flow?.kind === anchor.flow?.kind && s.composer?.anchor.flow?.id === anchor.flow?.id,
  );
  if (!view.isLatest || view.readOnly) return null;
  return (
    <button type="button" className="fd-comment" aria-pressed={on} onClick={() => openComposer(anchor)}>
      <MessageSquarePlus aria-hidden="true" focusable="false" />
      コメント
    </button>
  );
}

/** 選びの印（図のカード・一覧の行と同じ「✓」）と、「選択を外す」（図の背景を押しても外れる：外し方が、見つかる場所に、ボタンでも置く） */
function SelMark() {
  return (
    <span className="fd-selmark">
      <Check aria-hidden="true" focusable="false" />
      選択中
    </span>
  );
}
function Unselect() {
  return (
    <button
      type="button"
      className="fd-close"
      title="選択を外す（図の背景を押しても外れます）"
      aria-label="選択を外す"
      onClick={() => useFlowSel.getState().select(null)}
    >
      <X aria-hidden="true" focusable="false" />
      外す
    </button>
  );
}

/** つながる線の、並べる数の上限（多い判断のカードでも、詳細が、図を隠さない） */
const LINKS_MAX = 12;

export function FlowDetail({ layout, view, onOpen }: { layout: FlowLayout; view: View; onOpen: (id: string) => void }) {
  const sel = useFlowSel((s) => s.sel);
  if (!sel) return null;
  if (sel.kind === 'card') {
    const laid = layout.cards.find((c) => c.card.id === sel.id);
    return laid ? <CardDetail laid={laid} layout={layout} view={view} onOpen={onOpen} /> : null;
  }
  const edge = layout.edges.find((e) => e.id === sel.id);
  return edge ? <EdgeDetail edge={edge} layout={layout} view={view} /> : null;
}

const titleOf = (layout: FlowLayout, id: string): string =>
  layout.cards.find((c) => c.card.id === id)?.card.title ?? id;

function CardDetail({
  laid,
  layout,
  view,
  onOpen,
}: {
  laid: LaidCard;
  layout: FlowLayout;
  view: View;
  onOpen: (id: string) => void;
}) {
  const { card } = laid;
  const child = card.page ? view.pages[card.page] : undefined;
  const links = layout.edges.filter((e) => e.edge.from === card.id || e.edge.to === card.id);
  return (
    <section className="flowdetail" aria-label={`選んだカード：${card.title}`}>
      <div className="fd-head">
        <SelMark />
        <Unselect />
        <span className="fd-chip">{KIND_LABEL[card.kind]}</span>
        {card.tag ? <span className="fd-chip">{card.tag}</span> : null}
        {card.tone && card.tone !== 'neutral' ? <span className="fd-chip">色：{TONE_LABEL[card.tone]}</span> : null}
        <strong className="fd-title">{card.title}</strong>
        <CommentButton view={view} anchor={cardAnchor(card)} />
        {child ? (
          <button type="button" className="fd-open" onClick={() => onOpen(card.id)}>
            <FileText aria-hidden="true" focusable="false" />
            子ページ「{child.title}」を開く
          </button>
        ) : null}
      </div>
      {card.summary ? <p className="fd-sum">{card.summary}</p> : null}
      {links.length ? (
        <ul className="fd-links" aria-label="つながる線">
          {links.slice(0, LINKS_MAX).map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => useFlowSel.getState().select({ kind: 'edge', id: e.id })}>
                {e.edge.from === card.id ? `→ ${titleOf(layout, e.edge.to)}` : `${titleOf(layout, e.edge.from)} →`}
                {e.edge.label ? `（${e.edge.label}）` : ''}
              </button>
            </li>
          ))}
          {links.length > LINKS_MAX ? <li className="fd-more">ほか {links.length - LINKS_MAX} 本</li> : null}
        </ul>
      ) : null}
    </section>
  );
}

function EdgeDetail({ edge, layout, view }: { edge: LaidEdge; layout: FlowLayout; view: View }) {
  const { from, to, label, condition } = edge.edge;
  const go = (id: string): void => useFlowSel.getState().select({ kind: 'card', id }, true);
  return (
    <section className="flowdetail" aria-label="選んだ線">
      <div className="fd-head">
        <SelMark />
        <Unselect />
        <span className="fd-chip">線</span>
        <button type="button" className="fd-end" onClick={() => go(from)}>
          {titleOf(layout, from)}
        </button>
        <span aria-hidden="true">→</span>
        <button type="button" className="fd-end" onClick={() => go(to)}>
          {titleOf(layout, to)}
        </button>
        {label ? <strong className="fd-title">{label}</strong> : null}
        <CommentButton
          view={view}
          anchor={edgeAnchor(edge.id, edge.edge, { cards: layout.cards.map((c) => c.card) })}
        />
      </div>
      {condition ? <p className="fd-cond">{condition}</p> : null}
    </section>
  );
}

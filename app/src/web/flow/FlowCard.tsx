// フローのカード 1 枚（F77）：種類（`start`・`step`・`decision`・`end`）は、**形**で区別する（開始＝丸みの強い箱・手順＝箱・判断＝切り欠きのある形・終了＝二重の枠）。色だけにしない：種類の名前（「開始」「判断」…）を、文字でも出す。
// 色調（`tone`）・札（`tag`）・あらすじ（`summary`）。**文字は、React の文字として出す**（`innerHTML` を使わない）。クラス名は、列挙の表から引く（`lib/flowNames.ts`）。
// 子ページ（`page`）のあるカードは、しるしを出す。ダブルクリック（と、選んでいるカードをもう一度押す）で、詳細（モーダル：`FlowModal.tsx`）を開く（開く処理は、キャンバスが持つ）。**Tab の止まりにしない**（`tabIndex=-1`：200 枚を Tab で通らせない。キーボードは、左のカード一覧）。
import { Check, FileText } from 'lucide-react';
import { memo } from 'react';
import { KIND_CLASS, KIND_LABEL, TONE_CLASS } from '../lib/flowNames';
import { DIFF_MARK, type FlowDiffMark } from './diffMarks';
import { CARD_H, CARD_W, type LaidCard } from './laid';

export interface FlowCardProps {
  laid: LaidCard;
  /** 外接の左上（世界の座標）。カードは、これを原点にして置く */
  origin: { x: number; y: number };
  selected: boolean;
  /** 選んでいるカード・線につながっている（選んだカードの前後のカード・選んだ線の両端）：控えめな枠。選んでいるものがあるとき、これでも選びでもないカードは、薄まる（`flow.css`） */
  related?: boolean;
  /** 子ページがある（`page` が、トピックの中にある） */
  hasPage: boolean;
  /** コメントを書いている対象（`composer.anchor.flow`）：点線の枠 */
  pending?: boolean;
  /** 版の違いの印（「変更を重ねる」：FL3 が渡す）。なければ、印なし */
  mark?: FlowDiffMark;
  /** キャンバスの上の要素の表（`id` → 要素）へ、登録・外す（コメントの位置を、`id` で引く） */
  reg: (id: string, el: HTMLElement | null) => void;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
}

/** 判断の形：左右の角を切った六角形（外枠は、SVG で、線の太さを一定に描く） */
const DECISION_POINTS = `${CARD_H / 2.4},0 ${CARD_W - CARD_H / 2.4},0 ${CARD_W},${CARD_H / 2} ${CARD_W - CARD_H / 2.4},${CARD_H} ${CARD_H / 2.4},${CARD_H} 0,${CARD_H / 2}`;

export const FlowCardView = memo(function FlowCardView({
  laid,
  origin,
  selected,
  related,
  hasPage,
  pending,
  mark,
  reg,
  onPick,
  onOpen,
}: FlowCardProps) {
  const { card } = laid;
  const cls = [
    'fc',
    KIND_CLASS[card.kind],
    TONE_CLASS[card.tone ?? 'neutral'],
    selected ? 'sel' : related ? 'rel' : '',
    hasPage ? 'has-page' : '',
    pending ? 'pending' : '',
    mark ? DIFF_MARK[mark].cls : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={cls}
      data-card={card.id}
      ref={(el) => reg(card.id, el)}
      tabIndex={-1}
      aria-pressed={selected}
      aria-label={mark ? `${DIFF_MARK[mark].label}されたカード：${card.title}` : undefined}
      title={card.summary ? `${card.title}\n${card.summary}` : card.title}
      style={{ left: laid.x - origin.x, top: laid.y - origin.y, width: laid.w, height: laid.h }}
      onClick={(e) => {
        e.stopPropagation(); // 背景の「選びを外す」へ、届かせない
        onPick(card.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen(card.id);
      }}
    >
      {card.kind === 'decision' ? (
        <svg className="fc-shape" viewBox={`0 0 ${CARD_W} ${CARD_H}`} preserveAspectRatio="none" aria-hidden="true">
          <polygon points={DECISION_POINTS} vectorEffect="non-scaling-stroke" />
        </svg>
      ) : null}
      <span className="fc-head">
        {selected ? (
          <span className="fc-check" title="選択中">
            <Check aria-hidden="true" focusable="false" />
            <span className="turn-sr">選択中</span>
          </span>
        ) : null}
        {mark ? (
          <span className="fc-diff" aria-hidden="true">
            {DIFF_MARK[mark].sign} {DIFF_MARK[mark].label}
          </span>
        ) : null}
        <span className="fc-kind">{KIND_LABEL[card.kind]}</span>
        {card.tag ? <span className="fc-tag">{card.tag}</span> : null}
        {hasPage ? (
          <span className="fc-page" title="子ページがあります（詳細で、プレビューを見られます）">
            <FileText aria-hidden="true" focusable="false" />
            <span className="turn-sr">子ページあり</span>
          </span>
        ) : null}
      </span>
      <span className="fc-title">{card.title}</span>
      {card.summary ? <span className="fc-sum">{card.summary}</span> : null}
    </button>
  );
});

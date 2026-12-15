// フローのコメントの印（F77）：番号の丸を、**カード・線の札に、直接描く**（`#badges` の層は、フローでは使わない：本文のスクロールがない）。
// 丸の数：未解決のコメントの数（あなたの番＝青・ほかの未解決＝灰色）・解決のみ＝緑で「✓」と数。**色だけにしない**（数・「✓」・`aria-label`）。押すと、そのカード・線を選び、最初のコメントを開く。
// 位置：カードは右上の角・線は、札の右上（札がなければ、線の中ほど）。大きさは、拡大縮小に関わらず、画面の上で一定（`--fz`：キャンバスが、倍率の逆数を入れる）。
// コメントの印を隠している間（F56：`ui.marks`）は、置かない。ホバー：スレッドのカードと、お互いに光る（`data-tid`：`interact/hoverLink.ts` が `.linked` を付ける）。
import { Check } from 'lucide-react';
import { memo } from 'react';
import './flow-comments.css';
import { type FlowKey, type FlowMark, markKey } from './flowThreads';
import type { FlowLayout, Rect } from './laid';

export interface FlowMarksProps {
  layout: FlowLayout;
  marks: ReadonlyMap<string, FlowMark>;
  /** 世界の左上（キャンバスの子は、これを原点にして置く） */
  origin: { x: number; y: number };
  onPick: (key: FlowKey, first: string) => void;
}

/** 丸の中の文字と、読み上げ（色以外の手がかり） */
function textOf(m: FlowMark): { text: string; label: string } {
  if (m.open > 0)
    return {
      text: String(m.open),
      label: `${m.yours ? 'あなたの番：' : ''}未解決のコメント ${m.open} 件${m.done ? `（解決済み ${m.done} 件）` : ''}`,
    };
  return { text: String(m.done), label: `解決済みのコメント ${m.done} 件` };
}

const stateOf = (m: FlowMark): 'yours' | 'open' | 'done' => (m.open === 0 ? 'done' : m.yours ? 'yours' : 'open');

/** 線の丸を置く点：札の右上・札がなければ、点列の中ほど */
function edgeSpot(box: Rect | null, points: ReadonlyArray<{ x: number; y: number }>): { x: number; y: number } | null {
  if (box) return { x: box.x + box.w, y: box.y };
  const mid = points[Math.floor(points.length / 2)];
  return mid ? { x: mid.x, y: mid.y } : null;
}

export const FlowMarks = memo(function FlowMarks({ layout, marks, origin, onPick }: FlowMarksProps) {
  if (marks.size === 0) return null;
  const items: React.ReactNode[] = [];
  const push = (key: FlowKey, x: number, y: number): void => {
    const m = marks.get(markKey(key));
    if (!m) return;
    const st = stateOf(m);
    const { text, label } = textOf(m);
    items.push(
      <button
        type="button"
        key={markKey(key)}
        className={`fm fm-${st}`}
        data-tid={m.first}
        data-fmark={markKey(key)}
        tabIndex={-1}
        aria-label={label}
        title={label}
        style={{ left: x - origin.x, top: y - origin.y }}
        onClick={(e) => {
          e.stopPropagation(); // 背景の「選びを外す」へ、届かせない
          onPick(key, m.first);
        }}
      >
        {st === 'done' ? <Check aria-hidden="true" focusable="false" /> : null}
        {text}
      </button>,
    );
  };
  for (const c of layout.cards) push({ kind: 'card', id: c.card.id }, c.x + c.w, c.y);
  for (const e of layout.edges) {
    const at = edgeSpot(e.label, e.points);
    if (at) push({ kind: 'edge', id: e.id }, at.x, at.y);
  }
  return <>{items}</>;
});

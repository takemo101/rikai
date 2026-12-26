// フレームのコメントの札（F78）：グリッドのカードの右上（`FrameBadge`）・カードの札の行（`FrameChips`）・左の一覧の行（`ListMark`）・フィルム／フォーカスの角（`FrameBadge`）。
// **色だけにしない**：数・アイコン・`aria-label`（`badgeLabel`）。色は、状態：未送信＝琥珀・送信済み＝青・解決済み＝灰（`boardThreads.frameTone`）。**あなたの番**（`yours`：AI の返信・未回答の質問）は、青の太い縁（既存の意味）。
// 画像の上の札・左の一覧の丸は、コメントの印を隠している間（F56：`ui.marks`）は、置かない。札の行（文字）は、隠さない。
// 押すと、そのフレームの最初のコメント（未解決の最初）を開く（`onOpen`：右のパネルのカードを選ぶ）。押せない札（`onOpen` なし）は、`span`。
import { Check, CircleHelp, Eye, Lock, MessageSquare, RotateCcw, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FrameStatus } from '../../shared/types';
import type { BoardFrameMark } from '../store/doc';
import { useUi } from '../store/ui';
import { frameTone } from './boardThreads';
import { badgeLabel, COMMENT_TEXT } from './commentText';
import { FRAME_STATUS_TEXT } from './video/statusText';

/** 動画ボードのシーンの状態（F85）の絵：採用は鍵 */
export const STATUS_ICON = { review: Eye, redo: RotateCcw, adopted: Lock } as const;
const STATUS_CLASS = { review: '', redo: ' vd-redo', adopted: ' acc' } as const;

/** カードの札の行の、状態の札 */
export function StateChip({ status }: { status: FrameStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className={`bd-chip${STATUS_CLASS[status]}`} data-chip="state" data-state={status}>
      <Icon aria-hidden="true" focusable="false" />
      {FRAME_STATUS_TEXT[status]}
    </span>
  );
}

/** 左の一覧の行の、題の後ろの印：「作り直し」と「採用（固定）」だけ（「確認中」は出さない） */
export function ListState({ status }: { status: FrameStatus }) {
  if (status === 'review') return null;
  const Icon = STATUS_ICON[status];
  return (
    <Icon className={`vd-lstate${STATUS_CLASS[status]}`} data-state={status} aria-hidden="true" focusable="false" />
  );
}

/** 札の数：未解決があれば、その数・なければ、解決済みの数（✓つき） */
const countOf = (m: BoardFrameMark): { n: number; done: boolean } =>
  m.open > 0 ? { n: m.open, done: false } : { n: m.done, done: true };

interface BadgeProps {
  mark: BoardFrameMark | undefined;
  /** 札を押した（そのフレームの最初のコメントを開く）。なければ、押せない札 */
  onOpen?: (tid: string) => void;
  /** 大きさ：`s`＝左の一覧・フィルム（小さい） */
  small?: boolean;
}

/** 画像の角の、コメントの数の札（吹き出し＋数）。コメントがなければ（未解決も解決済みもなければ）、何も出さない */
export function FrameBadge({ mark, onOpen, small = false }: BadgeProps) {
  const shown = useUi((s) => s.ui.marks);
  const tone = frameTone(mark);
  if (!shown || !mark || !tone) return null;
  const { n, done } = countOf(mark);
  const label = badgeLabel(mark);
  const cls = `bd-fb ${tone}${mark.yours ? ' yours' : ''}${small ? ' s' : ''}`;
  const body: ReactNode = (
    <>
      {done ? <Check aria-hidden="true" focusable="false" /> : <MessageSquare aria-hidden="true" focusable="false" />}
      <span className="n">{n}</span>
    </>
  );
  return onOpen ? (
    <button
      type="button"
      className={cls}
      data-fbadge={tone}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()} // 舞台の窓の移動（ドラッグ）にしない
      onDoubleClick={(e) => e.stopPropagation()} // 全体 ↔ 等倍にしない
      onClick={(e) => {
        e.stopPropagation();
        onOpen(mark.first);
      }}
    >
      {body}
    </button>
  ) : (
    <span className={cls} data-fbadge={tone} role="img" aria-label={label} title={label}>
      {body}
    </span>
  );
}

/** カードの札の行：「1 件（未送信 1）」・「✓ わかった」・「わからない」・「AI の質問」。**文字で言う**（色だけにしない） */
export function FrameChips({ mark }: { mark: BoardFrameMark | undefined }) {
  if (!mark) return null;
  const tone = frameTone(mark);
  const chips: ReactNode[] = [];
  if (tone) {
    const { n, done } = countOf(mark);
    chips.push(
      <span className={`bd-chip tone-${tone}`} key="n" data-chip="count" title={badgeLabel(mark)}>
        {done ? <Check aria-hidden="true" focusable="false" /> : <MessageSquare aria-hidden="true" focusable="false" />}
        {done ? `解決済み ${n} 件` : `${n} 件${mark.unsent > 0 ? `（未送信 ${mark.unsent}）` : ''}`}
      </span>,
    );
  }
  if (mark.ok)
    chips.push(
      <span className="bd-chip ok" key="ok" data-chip="ok">
        <Check aria-hidden="true" focusable="false" />
        わかった
      </span>,
    );
  if (mark.confused)
    chips.push(
      <span className="bd-chip confused" key="confused" data-chip="confused">
        <CircleHelp aria-hidden="true" focusable="false" />
        わからない
      </span>,
    );
  if (mark.ask)
    chips.push(
      <span className="bd-chip ask" key="ask" data-chip="ask">
        <Sparkles aria-hidden="true" focusable="false" />
        {COMMENT_TEXT.ask}
      </span>,
    );
  return <>{chips}</>;
}

/** 左の一覧の行の、縮小図の上：コメントの数の丸（右上）と、「わからない」の札（左下） */
export function ListMark({ mark }: { mark: BoardFrameMark | undefined }) {
  const shown = useUi((s) => s.ui.marks);
  if (!shown || !mark) return null;
  return (
    <>
      <FrameBadge mark={mark} small />
      {mark.confused ? (
        <span className="bd-lconf" data-chip="confused">
          {COMMENT_TEXT.confusedTag}
        </span>
      ) : null}
    </>
  );
}

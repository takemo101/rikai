// 印のあるコメントの入力カード（F79）：書き込みの view で、印を描き終えると、印のそばに出る（`interact/ComposerPopover.tsx` が、浮かぶカードに載せる：最大表示でなくても）。
// 「コメントする」（本文つき）・「印だけ」（本文なし）・「前の ○ にまとめる」（前の未送信のコメントの印に足す）・「やめる」（Esc でも：組の印も捨てる）。保存は、既存の `comment`（`anchor.board.marks`）と `marks` API（まとめる）。
// **付箋ピンは、1 つずつ、自分の文を持つ**（必須・80 字まで）：組の中の付箋ごとに、欄を出す（空のままは、送れない）。印は、入力欄を開いている間に描いた分が、同じコメントの組に入る（`store/boardDraw.ts`）。
// 入力欄の対象（`ui.composer.anchor`）・書きかけの文（`ui.drafts.composer`）は、パネルの入力欄と同じ状態：カードを閉じても（Esc・×）残り、右のパネルの入力欄に出る。コメントにしたあとの処理（入力欄を閉じる・追加したカードを選ぶ）は、`PanelContext.afterComment`。
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { boardNo } from '../../../shared/board';
import {
  hasMarks,
  MARK_KIND_NAME,
  MARKS_PER_COMMENT,
  PIN_TEXT_MAX,
  POINTS_PER_COMMENT,
} from '../../../shared/boardMarks';
import type { BoardMark, Thread } from '../../../shared/types';
import { useMutations } from '../../api/mutations';
import { isModEnter } from '../../lib/keys';
import type { View } from '../../lib/view';
import { usePanel } from '../../panel/panelContext';
import { type FrameCtx, setPinText } from '../../store/boardDraw';
import { useBoardSel } from '../../store/boardSel';
import { type ComposerState, toast, useUi } from '../../store/ui';
import { kindsText } from '../commentText';
import { DRAW_TEXT } from './drawText';

interface Props {
  view: View;
  composer: ComposerState;
}

const seqOf = (t: Thread): number => Number(/^t(\d+)$/.exec(t.id)?.[1] ?? 0);

/** まとめる先：同じフレーム・同じ画像の、人が作った・すべての発言が未送信・印のある、いちばん新しいコメント（なければ null） */
export function mergeTarget(threads: readonly Thread[], page: string, frameId: string, image: string): Thread | null {
  let best: Thread | null = null;
  for (const t of threads) {
    const ref = t.anchor?.board;
    if (
      t.page !== page ||
      t.origin !== 'user' ||
      !hasMarks(t.anchor) ||
      ref?.frame.id !== frameId ||
      ref.frame.image !== image ||
      !t.messages.every((m) => m.author === 'user' && !m.sent)
    )
      continue;
    if (!best || seqOf(t) > seqOf(best)) best = t;
  }
  return best;
}

/** まとめられるか：足したあとの印が、1 コメントの上限（12・点 256）に収まる */
export const canMerge = (prev: readonly BoardMark[], add: readonly BoardMark[]): boolean =>
  prev.length + add.length <= MARKS_PER_COMMENT &&
  [...prev, ...add].reduce((n, m) => n + m.points.length, 0) <= POINTS_PER_COMMENT;

export function MarkComposer({ view, composer }: Props) {
  const { comment, marks: saveMarks, edit } = useMutations();
  const { afterComment } = usePanel();
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const draft = useUi((s) => s.drafts.composer);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const pinRefs = useRef<(HTMLInputElement | null)[]>([]);
  const ref = composer.anchor.board;
  const marks = ref?.marks ?? [];
  const idx = board && ref ? board.frames.findIndex((f) => f.id === ref.frame.id) : -1;
  const frame = idx >= 0 ? board?.frames[idx] : undefined;
  const threads = view.topic.threads;
  const pins = marks.map((m, i) => (m.kind === 'pin' ? i : -1)).filter((i) => i >= 0);
  const pinsOk = pins.every((i) => (marks[i]?.text ?? '').trim().length > 0);
  const text = draft.trim();

  const prev = ref ? mergeTarget(threads, view.page, ref.frame.id, ref.frame.image) : null;
  const prevNo = prev && ref ? boardNo(threads, view.page, ref.frame.id, prev.id) : null;
  const mergeable = !!prev && prevNo !== null && canMerge(prev.anchor?.board?.marks ?? [], marks);
  const nextNo =
    ref === undefined
      ? 1
      : threads.filter(
          (t) =>
            t.page === view.page &&
            t.origin === 'user' &&
            hasMarks(t.anchor) &&
            t.anchor?.board?.frame.id === ref.frame.id,
        ).length + 1;

  const ctx: FrameCtx | null =
    frame && ref ? { page: view.page, frame, n: idx + 1, image: ref.frame.image, threads } : null;

  // 開いたとき（入力欄が替わったとき）・付箋を足したとき：空の付箋の欄、なければ本文の欄へ
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入力欄が替わった・付箋の数が変わったときだけ
  useEffect(() => {
    const empty = pins.find((i) => !(marks[i]?.text ?? '').trim());
    if (empty !== undefined) pinRefs.current[empty]?.focus({ preventScroll: true });
    else area.current?.focus({ preventScroll: true });
  }, [composer.id, pins.length]);

  const send = async (): Promise<void> => {
    if (busy || !pinsOk) return;
    setBusy(true);
    const sent = { text: draft, imgs: [] as string[] };
    try {
      await comment(
        { topic: view.slug, page: view.page, version: view.version, anchor: composer.anchor, text, images: [] },
        {
          onOk: (res) => {
            useUi.getState().settleComposerSend(composer.id, sent);
            afterComment(res.thread, composer.id);
          },
        },
      );
    } finally {
      setBusy(false);
    }
  };

  const merge = async (): Promise<void> => {
    if (busy || !pinsOk || !prev || prevNo === null) return;
    const first = prev.messages[0];
    setBusy(true);
    try {
      const r = await saveMarks({
        topic: view.slug,
        thread: prev.id,
        marks: [...(prev.anchor?.board?.marks ?? []), ...marks],
      });
      if (!r) return;
      if (text && first) {
        const e = await edit({
          topic: view.slug,
          thread: prev.id,
          msg: first.id,
          text: first.text ? `${first.text}\n${text}` : text,
        });
        if (!e) return;
      }
      const ui = useUi.getState();
      ui.closeComposer();
      ui.setActive(prev.id);
      toast(DRAW_TEXT.merged(prevNo));
    } finally {
      setBusy(false);
    }
  };

  const kinds = kindsText(
    marks.map((m) => m.kind),
    MARK_KIND_NAME,
  );

  return (
    <div className="thread composer bd-mcomp" data-bd-mcomp="">
      <div className="th-head">
        <span className="no pending" title={DRAW_TEXT.composerLabel}>
          {nextNo}
        </span>
        <span className="bd-mhead">{DRAW_TEXT.composerHead(idx + 1, kinds)}</span>
      </div>
      {pins.map((i, k) => (
        <label className="bd-pinfield" key={i}>
          <span>{DRAW_TEXT.pinLabel(k + 1)}</span>
          <input
            type="text"
            ref={(el) => {
              pinRefs.current[i] = el;
            }}
            maxLength={PIN_TEXT_MAX}
            data-key="pin"
            placeholder={DRAW_TEXT.pinPlaceholder}
            value={marks[i]?.text ?? ''}
            onChange={(e) => ctx && setPinText(ctx, i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                area.current?.focus();
              }
            }}
          />
        </label>
      ))}
      <textarea
        ref={area}
        rows={3}
        data-key="composer"
        aria-label="コメント"
        placeholder={DRAW_TEXT.commentPlaceholder}
        value={draft}
        onChange={(e) => useUi.getState().setComposerDraft(e.target.value)}
        onKeyDown={(e) => {
          if (isModEnter(e.nativeEvent)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="row bd-mrow">
        {mergeable && prevNo !== null ? (
          <button
            type="button"
            className="ghost small"
            data-act="merge"
            title={DRAW_TEXT.mergeTitle(prevNo)}
            disabled={busy || !pinsOk}
            onClick={() => void merge()}
          >
            {DRAW_TEXT.merge(prevNo)}
          </button>
        ) : null}
        <span className="bd-msp" />
        <button
          type="button"
          className="ghost small"
          data-act="markonly"
          title={DRAW_TEXT.markOnlyTitle}
          disabled={busy || !pinsOk || text.length > 0}
          onClick={() => void send()}
        >
          {DRAW_TEXT.markOnly}
        </button>
        <button
          type="button"
          className="primary small"
          data-act="submit"
          disabled={busy || !pinsOk}
          onClick={() => void send()}
        >
          <Plus aria-hidden="true" focusable="false" />
          {DRAW_TEXT.submit}
        </button>
      </div>
      <div className="row bd-mrow">
        <button
          type="button"
          className="ghost small"
          data-act="cancel"
          onClick={() => useUi.getState().closeComposer()}
        >
          {DRAW_TEXT.cancel}
        </button>
      </div>
      <div className="hint composer-note">
        {DRAW_TEXT.composerKeys}
        <br />
        {DRAW_TEXT.composerNote}
      </div>
    </div>
  );
}

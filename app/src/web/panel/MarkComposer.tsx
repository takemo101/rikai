// 印のあるコメントの入力カード（F79）：書き込みの view で、印を描き終えると、印のそばに出る（`interact/ComposerPopover.tsx` が、浮かぶカードに載せる：最大表示でなくても）。
// 「コメントする」（本文つき）・「印だけ」（本文なし）・「前の ○ にまとめる」（前の未送信のコメントの印に足す）・「やめる」（Esc でも：組の印も捨てる）。保存は、既存の `comment`（`anchor.board.marks`）と `marks` API（まとめる）。
// **付箋ピンは、1 つずつ、自分の文を持つ**（必須・80 字まで）：組の中の付箋ごとに、欄を出す（空のままは、送れない）。印は、入力欄を開いている間に描いた分が、同じコメントの組に入る（`store/boardDraw.ts`）。
// 入力欄の対象（`ui.composer.anchor`）・書きかけの文（`ui.drafts.composer`）は、パネルの入力欄と同じ状態：カードを閉じても（Esc・×）残り、右のパネルの入力欄に出る。コメントにしたあとの処理（入力欄を閉じる・追加したカードを選ぶ）は、`PanelContext.afterComment`。

import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { boardNo } from '../../shared/board';
import { hasMarks, MARK_KIND_NAME, PIN_TEXT_MAX } from '../../shared/boardMarks';
import { markFrameOf, refMedia } from '../../shared/boardMedia';
import { useMutations } from '../api/mutations';
import { kindsText } from '../board/commentText';
import { DRAW_TEXT } from '../board/draw/drawText';
import { canMerge, mergeTarget } from '../board/draw/tools';
import { pageStates, stateOf } from '../board/video/frameStates';
import { TimeChip } from '../board/video/TimeChip';
import { isModEnter } from '../lib/keys';
import type { View } from '../lib/view';
import { type FrameCtx, setPinText } from '../store/boardDraw';
import { useBoardSel } from '../store/boardSel';
import { COMPOSER_IMG_KEY } from '../store/slices/composer';
import { type ComposerState, toast, useUi } from '../store/ui';
import { useVideoSel } from '../store/videoSel';
import { ImageBar } from './ImageBar';
import { usePanel } from './panelContext';
import { useDraftImgs } from './useImageAttach';

interface Props {
  view: View;
  composer: ComposerState;
}

export function MarkComposer({ view, composer }: Props) {
  const { comment, marks: saveMarks, edit } = useMutations();
  const { afterComment } = usePanel();
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const draft = useUi((s) => s.drafts.composer);
  // 範囲の切り抜き（「範囲を選ぶ」）。アップロード中は送らない（付ける前に送ると、画像が落ちる）
  const imgs = useDraftImgs(COMPOSER_IMG_KEY);
  const uploading = useUi((s) => (s.uploadingBy[COMPOSER_IMG_KEY] ?? 0) > 0);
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

  const coma = markFrameOf(ref?.at);
  // 区間つきは、まとめない（まとめ先は自分の区間を保つので、いまの区間が消える）
  const prev =
    ref && ref.at?.to === undefined ? mergeTarget(threads, view.page, ref.frame.id, refMedia(ref.frame), coma) : null;
  const prevNo = prev && ref ? boardNo(threads, view.page, ref.frame.id, prev.id) : null;
  // 切り抜きのある組は、まとめない（まとめ先の発言には、画像を足せない）
  const mergeable =
    !!prev && prevNo !== null && !imgs.length && !uploading && canMerge(prev.anchor?.board?.marks ?? [], marks);
  const nextNo =
    ref === undefined
      ? 1
      : threads.filter(
          (t) =>
            t.page === view.page &&
            t.origin === 'user' &&
            (hasMarks(t.anchor) || !!t.anchor?.board?.at) &&
            t.anchor?.board?.frame.id === ref.frame.id,
        ).length + 1;

  const ctx: FrameCtx | null =
    frame && ref
      ? {
          page: view.page,
          frame,
          n: idx + 1,
          image: refMedia(ref.frame),
          threads,
          state: stateOf(pageStates(view.topic.frames, view.page), frame.id),
          video: coma !== undefined,
          coma,
        }
      : null;

  // 開いたとき（入力欄が替わったとき）・付箋を足したとき：空の付箋の欄、なければ本文の欄へ
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入力欄が替わった・付箋の数が変わったときだけ
  useEffect(() => {
    const empty = pins.find((i) => !(marks[i]?.text ?? '').trim());
    if (empty !== undefined) pinRefs.current[empty]?.focus({ preventScroll: true });
    else area.current?.focus({ preventScroll: true });
  }, [composer.id, pins.length]);

  const send = async (): Promise<void> => {
    if (busy || uploading || !pinsOk) return;
    setBusy(true);
    const sent = { text: draft, imgs: [...imgs] };
    try {
      await comment(
        { topic: view.slug, page: view.page, version: view.version, anchor: composer.anchor, text, images: sent.imgs },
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
      {ref?.at ? (
        <div className="vd-chiphead">
          <TimeChip view={view} composer={composer} idle={false} />
        </div>
      ) : null}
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
        onFocus={() => useVideoSel.getState().pause()}
        onKeyDown={(e) => {
          if (isModEnter(e.nativeEvent)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <ImageBar imgKey={COMPOSER_IMG_KEY} slug={view.slug} />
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
          disabled={busy || uploading || !pinsOk || text.length > 0}
          onClick={() => void send()}
        >
          {DRAW_TEXT.markOnly}
        </button>
        <button
          type="button"
          className="primary small"
          data-act="submit"
          disabled={busy || uploading || !pinsOk}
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

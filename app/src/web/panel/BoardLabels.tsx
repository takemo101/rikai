// ワンクリックのラベル（F73 を、フレームへ移した変種：F78・BD2）：「わかった」「わからない」と、「このフレーム全体にコメント」。ボードのページの右のパネルの上に並ぶ。
// 押すと、**そのフレーム全体を指す普通のコメント**（`Anchor.board`・印なし・文は `BOARD_LABELS` の定数・未送信）が、1 クリックで作られる（入力欄を開かない）。**「わかった」は、作ったあと、続けて「解決」にする**（履歴に残り、AI は `userMarked: 'resolved'` で受ける。返信は要らない）。
// もう一度押すと、未送信なら削除（F60 の「元に戻す」つき）・送信済み・AI が返信したあとは、押せない（`aria-disabled`・理由は `title`）。同じフレーム（同じ画像）の同じラベルは、2 つ作らない：画面は、押した状態（`labelThreadOf`）と、押している間（in-flight）で防ぎ、サーバーも防ぐ（`comment` の冪等）。
// **`LABELS`（スライド）を流用しなかった理由**：文が「このスライド…」・位置が `Anchor.slide` 前提（`slideLogic.ts`）。使い回すのは、考え方（押した状態・取り消し・冪等）。押した状態は、色だけに頼らない：`aria-pressed`・枠・チェックの印。ラベル名は保存しない（文が本文）。
// F62 の「よく使う問い」（入力欄の下のチップ）とは別の部品：あちらは、欄に文を入れるだけ（送らない）。こちらは、スレッドを作る。
import { Check, CircleHelp, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BOARD_LABELS, type BoardLabelId } from '../../shared/board';
import { useMutations } from '../api/mutations';
import { frameAnchor, labelThreadOf, labelUndoable } from '../board/boardThreads';
import { COMMENT_TEXT } from '../board/commentText';
import { commentOnFrame } from '../board/frameComment';
import { deletedMessage } from '../lib/messages';
import type { View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import { useDocFor } from '../store/doc';
import { toast, useUi } from '../store/ui';
import { nextCardTid } from './UndoStrip';
import './boardPanel.css';

/** 押したあと、結果（取り直したスレッド）が届くまで、同じラベルを押せなくする最長の時間（ms） */
const BUSY_MAX_MS = 3000;

const ICON = { ok: Check, confused: CircleHelp } as const;

export function BoardLabels({ view }: { view: View }) {
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const cur = useBoardSel((s) => s.cur);
  const model = useDocFor(view);
  const { comment, resolve, delete: remove } = useMutations();
  const [busy, setBusy] = useState<ReadonlySet<BoardLabelId>>(new Set());
  const busyRef = useRef<Map<BoardLabelId, number>>(new Map());
  const at = board ? board.frames.findIndex((f) => f.id === cur) : -1;
  const frame = board?.frames[at];
  const can = view.isLatest && !view.readOnly && !!frame;

  const release = (id: BoardLabelId): void => {
    busyRef.current.delete(id);
    setBusy(new Set(busyRef.current.keys()));
  };
  // このフレームの、スレッド：付け先から導いたフレーム（`DocModel.boardAt`）。版を進めて、フレームの `id` が変わっても、付いてくる（題が同じ）。要確認（近いだけ）のものは、入らない
  const boardAt = model?.boardAt;
  const threads = view.topic.threads.filter(
    (t) => t.page === view.page && !!frame && boardAt?.get(t.id)?.frame === frame.id,
  );
  const image = frame?.image ?? '';
  const sig = BOARD_LABELS.map((l) => {
    const t = frame ? labelThreadOf(threads, l.id, image) : undefined;
    return t ? `${t.id}${t.resolved ? '!' : ''}` : '';
  }).join('|');
  // 結果が届いた（押した状態が変わった）：押せるようにする
  // biome-ignore lint/correctness/useExhaustiveDependencies: sig が、押した状態の変化
  useEffect(() => {
    if (busyRef.current.size) {
      for (const h of busyRef.current.values()) window.clearTimeout(h);
      busyRef.current.clear();
      setBusy(new Set());
    }
  }, [sig, cur]);

  if (!frame || !board) return null;

  const press = (id: BoardLabelId): void => {
    if (!can || busyRef.current.has(id)) return;
    const label = BOARD_LABELS.find((l) => l.id === id);
    if (!label) return;
    const pressed = labelThreadOf(threads, id, frame.image);
    if (pressed && !labelUndoable(pressed)) return; // 送信済み・返信あり：取り消さない
    const hold = window.setTimeout(() => release(id), BUSY_MAX_MS);
    busyRef.current.set(id, hold);
    setBusy(new Set(busyRef.current.keys()));
    const settle = (): void => window.clearTimeout(hold);
    if (pressed) {
      // もう一度押した：未送信なら、スレッドごと削除（F60：削除した場所に、「元に戻す」の帯）
      const card = document.querySelector<HTMLElement>(`#threads .thread[data-tid="${CSS.escape(pressed.id)}"]`);
      const place = {
        where: 'panel' as const,
        before: card ? nextCardTid(card) : null,
        beforeMsg: null,
        height: card?.getBoundingClientRect().height ?? 0,
      };
      const msg = pressed.messages[0];
      if (!msg) {
        settle();
        release(id);
        return;
      }
      void remove(
        { topic: view.slug, thread: pressed.id, msg: msg.id },
        {
          onOk: (r) => {
            const s = useUi.getState();
            s.showUndo(deletedMessage('comment', s.undoStrip !== null), {
              topic: view.slug,
              page: view.page,
              undo: r.undo,
              round: r.round,
              thread: pressed.id,
              msg: msg.id,
              ...place,
              focus: false,
            });
          },
        },
      ).then((r) => {
        if (!r) {
          settle();
          release(id);
        }
      });
      return;
    }
    void (async () => {
      const made = await comment({
        topic: view.slug,
        page: view.page,
        version: view.version,
        anchor: frameAnchor(frame, at + 1),
        text: label.text,
      });
      if (!made) {
        settle();
        release(id);
        return;
      }
      // 「わかった」：作ったあと、続けて解決にする（失敗して、未解決のまま残っても、無害：押した状態は、そのまま）
      if (id === 'ok') await resolve({ topic: view.slug, thread: made.thread, resolved: true });
      toast(COMMENT_TEXT.labelAdded(label.label));
    })();
  };

  return (
    <>
      <fieldset className="bdlabels" aria-label={COMMENT_TEXT.labelsLabel(at + 1)} data-bd-labels="">
        <legend>{COMMENT_TEXT.labelsLegend}</legend>
        {BOARD_LABELS.map((l) => {
          const t = labelThreadOf(threads, l.id, frame.image);
          const locked = !!t && !labelUndoable(t);
          const on = !!t;
          const Icon = ICON[l.id];
          const title = locked
            ? COMMENT_TEXT.labelSent
            : on
              ? `「${l.text}」（もう一度押すと、取り消します）`
              : `「${l.text}」というコメントを、1 クリックで作ります${l.id === 'ok' ? '（解決済みになります）' : ''}。まだ AI には送られません`;
          return (
            <button
              key={l.id}
              type="button"
              className={`bdlabel ${l.id}${on ? ' on' : ''}`}
              data-label={l.id}
              aria-pressed={on}
              aria-disabled={locked || busy.has(l.id) || !can ? true : undefined}
              title={title}
              onClick={() => press(l.id)}
            >
              <Icon aria-hidden="true" focusable="false" />
              {l.label}
            </button>
          );
        })}
      </fieldset>
      {can ? (
        <button
          type="button"
          className="ghost small bd-fcomment"
          data-act="frame-comment"
          title={COMMENT_TEXT.frameCommentTitle}
          onClick={() => commentOnFrame(board, frame.id)}
        >
          <MessageSquare aria-hidden="true" focusable="false" />
          {COMMENT_TEXT.frameComment}
        </button>
      ) : null}
    </>
  );
}

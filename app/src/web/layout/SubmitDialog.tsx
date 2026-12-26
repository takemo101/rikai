// 「AI に送る」のダイアログ（`#submitdlg`）。未送信の件数と、全体へのメモ（任意）。「AI に送る」で POST /api/submit → 「第N回として AI に送りました」。
// キャンセルしても、メモは残す。送信できたら、メモを空にする。
// ボードのコメント（F79）：フレームごとに、送る内容（印・コメントの文）と、**印と番号を重ねた画像（PNG）**のプレビューを出す（`board/draw/SendPreview.tsx`）。「AI に送る」で、ダイアログを開いたまま、見せた画像を `attach` でアップロードし、`submit` の `boards[]` に載せる。
// **画像を作れない**（読み込めない・巨大・canvas が使えない）フレームは、理由を出し、**成功に見える代用品にせず**、「この画像なしで送る」を選ぶまで、送れない。アップロードに失敗したら、送らない（ダイアログは開いたまま。成功した分は `assets/` に残る：参照されないだけ）。
import { Send } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { BOARD_FRAMES_MAX, readBoard } from '../../shared/board';
import { useMutations } from '../api/mutations';
import { type TopicState, topicKey, usePage } from '../api/queries';
import { queryClient } from '../api/queryClient';
import { DRAW_TEXT } from '../board/draw/drawText';
import { SendSummary, useSendImages } from '../board/draw/SendSummary';
import { sendKey, sendPlan } from '../board/draw/sendPlan';
import { uploadSendImages } from '../board/draw/sendUpload';
import type { PageStates } from '../board/video/frameStates';
import { lockedCountText, STATUS_TEXT, stateChangeLines } from '../board/video/statusText';
import { toast, useUi } from '../store/ui';
import { useModal } from './useModal';

export interface SubmitDialogProps {
  slug: string | null;
  /** 未送信のコメント・回答などの数 */
  unsent: number;
}

export function SubmitDialog({ slug, unsent }: SubmitDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = useUi((s) => s.dialog === 'submit');
  const [note, setNote] = useState('');
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const { submit, attach } = useMutations();
  useModal(ref, open);

  // 開いている間の、送るボードのコメント（開いている間は、書き込めない：モーダル）
  const groups = useMemo(
    () => (open && slug ? sendPlan(queryClient.getQueryData<TopicState>(topicKey(slug))?.threads ?? []) : []),
    [open, slug],
  );
  const states = useSendImages(slug ?? '', groups, open);
  const images = groups.flatMap((g) => g.images);
  const pending = images.some((i) => !skipped.has(sendKey(i)) && states.get(sendKey(i))?.status !== 'ok');
  // サーバーが受ける `boards[]` の上限（超えると 400）：先に知らせる
  const tooMany = images.filter((i) => !skipped.has(sendKey(i))).length > BOARD_FRAMES_MAX;
  const failed = images.some((i) => !skipped.has(sendKey(i)) && states.get(sendKey(i))?.status === 'err');

  const onClose = (e: React.SyntheticEvent<HTMLDialogElement>): void => {
    e.currentTarget.returnValue = '';
    setSkipped(new Set());
    useUi.getState().closeDialog();
  };

  const send = async (): Promise<void> => {
    if (!slug || sending || pending || tooMany) return;
    setSending(true);
    try {
      const boards = await uploadSendImages({ slug, images, skipped, attach });
      if (!boards) return;
      if (!ref.current?.open) return; // アップロード中に、キャンセル（Esc）で閉じられた：送らない
      ref.current.close(); // 閉じる（`onClose`）。以降の送信は、ダイアログを閉じたあと（失敗しても、閉じたまま：メモは残る）
      await submit(
        { topic: slug, note, ...(boards.length ? { boards } : {}) },
        {
          onOk: (r) => {
            setNote('');
            toast(`第${r.round}回として AI に送りました`);
          },
        },
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <dialog id="submitdlg" ref={ref} onClose={onClose}>
      <form method="dialog" onSubmit={(e) => e.preventDefault()}>
        <h3>
          <Send aria-hidden="true" focusable="false" />
          AI に送る
        </h3>
        <p id="submitdlg-summary">未送信のコメント・回答など {unsent} 件を AI に送ります。</p>
        {open && slug ? <StateSummary slug={slug} /> : null}
        {groups.length ? (
          <SendSummary
            slug={slug ?? ''}
            groups={groups}
            states={states}
            skipped={skipped}
            onSkip={(k, skip) =>
              setSkipped((s) => {
                const next = new Set(s);
                if (skip) next.add(k);
                else next.delete(k);
                return next;
              })
            }
          />
        ) : null}
        <label className="note-label">
          全体へのメモ（任意）
          <textarea
            id="submitdlg-note"
            rows={3}
            placeholder="特定の箇所に紐づかない伝言があれば"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {failed ? (
          <p className="bd-prev-err" role="alert">
            {DRAW_TEXT.sendBlocked}
          </p>
        ) : null}
        {tooMany ? (
          <p className="bd-prev-err" role="alert">
            {DRAW_TEXT.tooMany(BOARD_FRAMES_MAX)}
          </p>
        ) : null}
        <div className="dlg-actions">
          <button type="button" value="cancel" className="ghost" onClick={() => ref.current?.close()}>
            キャンセル
          </button>
          <button
            type="button"
            id="submitdlg-ok"
            value="ok"
            className="primary"
            disabled={sending || pending || tooMany}
            onClick={() => void send()}
          >
            <Send aria-hidden="true" focusable="false" />
            AI に送る
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** 動画ボードの、送る状態の変更（F85）の一覧と、固定中の件数。状態がなければ、何も出さない */
function StateSummary({ slug }: { slug: string }) {
  const topic = queryClient.getQueryData<TopicState>(topicKey(slug));
  const pages = Object.entries(topic?.frames ?? {});
  if (!topic || !pages.length) return null;
  const locked = pages.flatMap(([, states]) => Object.values(states)).filter((s) => s.status === 'adopted').length;
  return (
    <div className="vd-sendstates" data-vd-sendstates="">
      <ul aria-label={STATUS_TEXT.listLabel}>
        {pages.map(([page, states]) => (
          <PageStateChanges
            key={page}
            slug={slug}
            page={page}
            version={topic.meta.pages[page]?.versions ?? 0}
            states={states}
          />
        ))}
      </ul>
      {locked ? <p>{lockedCountText(locked)}</p> : null}
    </div>
  );
}

/** 1 ページ分の行（題・順番・テイクは、最新版のボードから） */
function PageStateChanges({
  slug,
  page,
  version,
  states,
}: {
  slug: string;
  page: string;
  version: number;
  states: PageStates;
}) {
  const source = usePage(slug, page, version).data;
  const board = source === undefined ? null : readBoard(source);
  return board ? stateChangeLines(board, states).map((l) => <li key={l.id}>{l.text}</li>) : null;
}

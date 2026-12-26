// スレッドのカード（`.thread`）：札・対象の引用・発言（古いやり取りは折りたたむ：F29）・返信の入力（選んでいないカードは、1 行に畳む：P5）・「解決」／「再開する」。
import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleDot,
  Clock,
  Hourglass,
  MessageCircleQuestion,
  Plus,
  RotateCcw,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { MARK_KIND_NAME } from '../../shared/boardMarks';
import { refMedia } from '../../shared/boardMedia';
import { isLegacyFromFrame } from '../../shared/htmlapp-bridge';
import type { Thread } from '../../shared/types';
import { useMutations } from '../api/mutations';
import { threadTone } from '../board/boardThreads';
import { COMMENT_TEXT, kindsText } from '../board/commentText';
import { TIME_TEXT, takePrefix, timeText } from '../board/video/commentText';
import { fpsOf } from '../board/video/timeAnchor';
import { isModEnter } from '../lib/keys';
import type { View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import { type DocModel, locKind } from '../store/doc';
import { replyImgKey } from '../store/slices/composer';
import { useUi } from '../store/ui';
import { BoardFollowChip, BoardFollowNote } from './BoardFollowNote';
import { caretAtEnd } from './caret';
import { FlowFollowChip, FlowFollowNote } from './FlowFollowNote';
import { FollowChip } from './FollowChip';
import { FollowNote } from './FollowNote';
import { followKind } from './follow';
import { AttachButton, ImageBar } from './ImageBar';
import { foldMessages, quoteOf, replyExpanded, threadStatus } from './logic';
import { MessageView } from './Message';
import { usePanel } from './panelContext';
import { Quote } from './Quote';
import { SlideFollowNote } from './SlideFollowNote';
import { isQuizThread, isSlideWide } from './slideLogic';
import { UndoStrip, useStripFor } from './UndoStrip';
import { useDraftImgs, useImageAttach } from './useImageAttach';
import { useSendGuard } from './useSendGuard';

interface Props {
  view: View;
  thread: Thread;
  /** 番号を押して、そのカードだけを見るとき：古いやり取りも、たたまない */
  full?: boolean;
  /** 本文の位置・番号・近似（見つかっているとき。別のページの古いものは、渡さない） */
  model: DocModel | null;
  /**
   * 折りたたみと、発言の「新着」の印（●）に使う、見たものの一覧。**パネルを描き直したときの値**：
   * カードを押して、見たことになっても、いま読んでいる発言が、すぐには、たたまれない。次に、パネルが描き直されるとき（切り替え・1 枚だけ見る・データの更新）に、反映される
   */
  seen: ReadonlySet<string>;
  /** 編集中のメッセージ ID（編集中の発言は、たたまない） */
  editing: string | null;
  /** 拡大表示のドックの中のカード（発言だけを消したときの「元に戻す」の帯は、削除ボタンのあった面のカードに出す） */
  dock?: boolean;
}

/** 札のアイコン（`threadStatus` のクラスごと） */
const STATUS_ICON = {
  ok: CircleCheck,
  draft: CircleDot,
  new: Sparkles,
  wait: Clock,
  yours: MessageCircleQuestion,
  aiwait: Hourglass,
} as const;

export function ThreadCard({ view, thread: t, full = false, model, seen, editing, dock = false }: Props) {
  const { focusThread } = usePanel();
  const active = useUi((s) => s.active === t.id);
  const linked = useUi((s) => s.linkedTid === t.id);
  // カードの縁の印は、見たらすぐ消える（折りたたみは、上の `seen`）
  const fresh = useUi((s) => t.messages.some((m) => m.author === 'ai' && !s.seen.has(m.id)));

  // 終了したトピックは、待ちの round が残っていても、AI は返信しない：「AI の返信待ち」の札を出さない
  const [stText, stCls] = threadStatus(t, view.readOnly ? [] : view.topic.meta.pending);
  const StatusIcon = STATUS_ICON[stCls];
  const loc = model?.locs.get(t.id);
  // 位置が「見つからない」と分かっているものだけ（まだ、本文を描いていないものは、印を出さない）。見つからない文は、近い文を探した結果（F70）で、要確認・孤児に分かれる。自動で付け替えた（moved）ものは、本文に位置がある
  const follow = model?.follow.get(t.id);
  // スライド表示（F73）：スライド全体を指すスレッド（ラベル・確認問題）の「見つからない」は、文の孤児ではなく、スライドの探し直しの結果（`SlideFollowNote`）で言う
  const slideWide = !!model?.slideOf && isSlideWide(t.anchor);
  // フローのカード・線を指すスレッド（F77）：「見つからない」は、文の孤児ではなく、フローの探し直しの結果（`FlowFollowNote`）で言う
  const flowFollow = model?.flowFollow?.get(t.id);
  const flowWide = !!model?.flowAt && !!t.anchor?.flow;
  // ボードのフレームを指すスレッド（F78）：「見つからない」・画像が新しくなった知らせは、文の孤児ではなく、ボードの探し直しの結果（`BoardFollowNote`）で言う
  const board = t.anchor?.board;
  const boardWide = !!model?.boardAt && !!board;
  const boardFollow = model?.boardFollow?.get(t.id);
  const boardAt = model?.boardAt?.get(t.id);
  const fkind =
    slideWide || flowWide || boardWide
      ? null
      : followKind(t, view.version, loc ? locKind(loc) !== 'none' : undefined, follow);
  const slideAt = model?.slideOf?.get(t.id); // 0 始まり。スライド表示のときだけ
  const slideFollow = model?.slideFollow?.get(t.id);
  const showSlide = useUi((s) => s.slideFilter === 'all');
  const future = t.version > view.version;
  const num = model?.nums.get(t.id);
  const approx = model?.approx.get(t.id);
  const marks = board?.marks ?? [];
  const markedBoard = marks.length > 0;
  // 動画の時刻（F83）：素材の fps は、付け先のフレームの素材（前の版を含む）から
  const boardFrame = useBoardSel((s) =>
    s.key === view.key && board ? s.board?.frames.find((f) => f.id === (boardAt?.frame ?? board.frame.id)) : undefined,
  );
  const media = board ? refMedia(board.frame) : '';
  const when = board?.at ? timeText(board.at, fpsOf(boardFrame, media)) : null;
  // ボードのコメントの「対象」の行は、`quoteOf` が手がかりから出す（AI のスレッドは、ラベルを持たない）。印の種類は、札（`bd-kinds`）
  const quoteText = quoteOf(t);

  const cls = ['thread', stCls, active && 'active', fresh && 'fresh', linked && 'linked'].filter(Boolean).join(' ');
  const segments = foldMessages(t, { full, seen, editing });
  // `data-from-frame`（左の線）：**`frameMeta` の有無で決める**（本文の見出しの行には、頼らない：資料の本文の `<div>枠から：p</div>` や、利用者が本文に「【枠から】」と書いたコメントに、付かない）。
  // `frameMeta` を持たない旧い形のコメント（0.25.x まで：本文に見出しと JSON）だけ、錨の形＋最初の発言の見出しの行で判定する。
  // 見出しの行に「枠から」の札は、出さない（引用の行「枠から：button」と、情報の行「要素を選びました（…）」で足りる：P5）
  const first = t.messages[0];
  const fromFrame =
    t.messages.some((m) => m.author === 'user' && m.frameMeta) ||
    (!!t.anchor && isLegacyFromFrame(t.anchor, first?.author === 'user' ? (first.text ?? '') : ''));

  // 発言だけを消した（スレッドは残る）：消した発言の場所に、「元に戻す」の帯（F60）。次にあった発言の前へ（なければ、末尾）
  const strip = useStripFor(dock ? 'dock' : 'panel');
  const nodes: ReactNode[] = segments.map((s) =>
    s.kind === 'msg' ? (
      <MessageView key={s.m.id} view={view} thread={t} m={s.m} seen={seen} />
    ) : (
      <Older key={s.key} id={s.key} count={s.items.length}>
        {s.items.map((m) => (
          <MessageView key={m.id} view={view} thread={t} m={m} seen={seen} />
        ))}
      </Older>
    ),
  );
  if (strip && strip.thread === t.id && !t.messages.some((m) => m.id === strip.msg)) {
    const next = strip.beforeMsg;
    const at = next
      ? segments.findIndex((s) => (s.kind === 'msg' ? s.m.id === next : s.items.some((m) => m.id === next)))
      : -1;
    nodes.splice(at < 0 ? nodes.length : at, 0, <UndoStrip key={`undo-${strip.id}`} strip={strip} inCard />);
  }

  return (
    <div className={cls} data-tid={t.id} {...(fromFrame ? { 'data-from-frame': '' } : {})}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 既存の DOM（見出しの押下は、マウスの近道。キーボードは、カード内のボタン） */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 同上 */}
      <div className="th-head" onClick={() => focusThread(t.id, true)}>
        {num !== undefined ? (
          <span
            className={`no${t.resolved ? ' resolved' : board ? ` ${threadTone(t)}` : ''}`}
            title={
              board?.at
                ? TIME_TEXT.badge
                : board
                  ? '画像の上の、同じ番号の印のコメントです'
                  : '本文の、同じ番号の印の所へのコメントです'
            }
          >
            {String(num)}
          </span>
        ) : null}
        {board && num === undefined && t.origin === 'ai' ? (
          <span
            className={`no ai${t.resolved ? ' resolved' : ''}`}
            data-bd-q=""
            title="AI が、このフレームについて出した質問・コメントです"
          >
            ？
          </span>
        ) : null}
        {board ? (
          <span className="chip small bd-kinds" data-bd-kinds="">
            {markedBoard
              ? kindsText(
                  marks.map((m) => m.kind),
                  MARK_KIND_NAME,
                )
              : board.at
                ? board.at.to === undefined
                  ? TIME_TEXT.time
                  : TIME_TEXT.range
                : COMMENT_TEXT.whole}
          </span>
        ) : null}
        {slideAt !== undefined && showSlide ? (
          <span className="chip small slchip" title="このコメントのスライド（押すと、そのスライドへ移ります）">
            {slideAt + 1} 枚目
          </span>
        ) : null}
        {model?.slideOf && isQuizThread(t) ? (
          <span className="chip yours small quizchip" title="AI が、このスライドについて出した質問です">
            <MessageCircleQuestion aria-hidden="true" focusable="false" />
            ？確認問題
          </span>
        ) : null}
        {stCls === 'wait' ? null : (
          <span className={`chip ${stCls} small`}>
            <StatusIcon aria-hidden="true" focusable="false" />
            {stText}
          </span>
        )}
        {t.version === view.version ? null : <span className="chip small">v{t.version}</span>}
        {fkind === 'orphan' ? <FollowChip state="orphan">修正で文が変わりました</FollowChip> : null}
        {fkind === 'review' ? <FollowChip state="review">要確認</FollowChip> : null}
        {fkind === 'moved' ? <FollowChip state="moved">文が少し変わりました</FollowChip> : null}
        {flowFollow ? <FlowFollowChip follow={flowFollow} /> : null}
        {board ? (
          <BoardFollowChip
            at={boardAt}
            follow={boardFollow}
            marked={markedBoard}
            video={board.frame.video !== undefined}
          />
        ) : null}
        {approx ? (
          <span className="chip warn small">
            <TriangleAlert aria-hidden="true" focusable="false" />
            {approx === 'similar' ? '近い内容のブロックに表示' : '同じ位置のブロックに表示'}
          </span>
        ) : null}
        {future ? <span className="chip small">後の版のコメント</span> : null}
        <Quote anchor={t.anchor} text={quoteText} />
        {when ? (
          <div className="vd-when" data-bd-when="">
            {board?.frame.take ? `${takePrefix(board.frame.take)}　` : ''}
            {when}
          </div>
        ) : null}
      </div>
      <FollowNote view={view} thread={t} kind={fkind} follow={follow} dock={dock} />
      {slideFollow ? <SlideFollowNote follow={slideFollow} /> : null}
      {flowFollow ? <FlowFollowNote follow={flowFollow} /> : null}
      {board && (boardAt || boardFollow) ? (
        <BoardFollowNote
          at={boardAt}
          follow={boardFollow}
          marked={markedBoard}
          video={board.frame.video !== undefined}
          take={board.frame.take}
        />
      ) : null}
      {nodes}
      {view.readOnly ? null : <ThreadFoot view={view} thread={t} />}
    </div>
  );
}

/** 「これまでのやり取り（N 件）」。開いた状態は、ストア（`olderOpen`）：描き直しても、画面の更新を挟んでも、開いたまま */
function Older({ id, count, children }: { id: string; count: number; children: ReactNode }) {
  const open = useUi((s) => s.olderOpen.has(id));
  const setOlderOpen = useUi((s) => s.setOlderOpen);
  return (
    <details className="older" open={open} onToggle={(e) => setOlderOpen(id, e.currentTarget.open)}>
      <summary>
        <ChevronRight aria-hidden="true" focusable="false" />
        {`これまでのやり取り（${count} 件）`}
      </summary>
      {children}
    </details>
  );
}

/** 返信の入力と、解決・再開 */
function ThreadFoot({ view, thread: t }: { view: View; thread: Thread }) {
  const slug = view.slug;
  const key = replyImgKey(t.id);
  const draft = useUi((s) => s.drafts.reply[t.id] ?? '');
  const active = useUi((s) => s.active === t.id);
  const uploading = useUi((s) => (s.uploadingBy[key] ?? 0) > 0);
  const setReplyDraft = useUi((s) => s.setReplyDraft);
  const setRowOpen = useUi((s) => s.setRowOpen);
  const settleReplySend = useUi((s) => s.settleReplySend);
  const { reply, resolve } = useMutations();
  const imgs = useDraftImgs(key);
  const { handlers } = useImageAttach(key, slug);
  const guard = useSendGuard();

  const sendReply = (): Promise<void> =>
    guard({ draft, imgCount: imgs.length }, async (text) => {
      const images = [...imgs];
      const sent = { text: draft, imgs: images }; // 送った分（保存できたとき、書きかけから、この分だけを取り除く：送っている間に足した分は、残す）
      await reply({ topic: slug, thread: t.id, text, images }, { onOk: () => settleReplySend(t.id, sent) });
    });

  if (t.resolved) {
    return (
      <div className="th-foot">
        <button
          type="button"
          className="ghost small"
          onClick={() =>
            void resolve({ topic: slug, thread: t.id, resolved: false }, { onOk: () => setRowOpen(t.id, false) })
          }
        >
          <RotateCcw aria-hidden="true" focusable="false" />
          再開する
        </button>
      </div>
    );
  }
  // 選んでいないカードの返信欄は、1 行（「返信…」）に畳む。欄は、畳んでも DOM にある（Tab・スクリーンリーダーで届く・書きかけは、そのまま）。
  // 欄にフォーカスしたら、そのカードを選ぶ（→ 開く。押す手間は、増えない。ボタンを押している間に、畳まれない）
  const open = replyExpanded({ active, draft, imgs: imgs.length, uploading });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: フォーカスが入ったら、カードを選ぶだけ（操作の入口は、中の欄・ボタン）
    <div
      className={open ? 'th-foot' : 'th-foot fold'}
      onFocus={() => {
        if (useUi.getState().active !== t.id) useUi.getState().setActive(t.id);
      }}
    >
      <textarea
        className={open ? undefined : 'fold'}
        rows={open ? 3 : 1}
        ref={caretAtEnd}
        data-key={key}
        aria-label="返信・追加の質問"
        placeholder={open ? '返信・追加の質問（⌘/Ctrl+Enter で追加。画像は、貼り付け・ドラッグでも）' : '返信…'}
        value={draft}
        onChange={(e) => setReplyDraft(t.id, e.target.value)}
        onKeyDown={(e) => {
          if (isModEnter(e.nativeEvent)) {
            e.preventDefault();
            void sendReply();
          }
        }}
        {...handlers}
      />
      {open ? <ImageBar imgKey={key} slug={slug} /> : null}
      {open ? (
        <div className="row">
          <AttachButton imgKey={key} slug={slug} />
          <button
            type="button"
            className="primary small"
            title="返信を、下書きに追加します（⌘/Ctrl＋Enter）。まだ AI には送られません（「AI に送る」で送ります）"
            onClick={() => void sendReply()}
          >
            <Plus aria-hidden="true" focusable="false" />
            追加
          </button>
          <button
            type="button"
            className="ghost small"
            title="理解できたら、解決にします"
            onClick={() =>
              void resolve({ topic: slug, thread: t.id, resolved: true }, { onOk: () => setRowOpen(t.id, false) })
            }
          >
            <Check aria-hidden="true" focusable="false" />
            解決
          </button>
        </div>
      ) : null}
    </div>
  );
}

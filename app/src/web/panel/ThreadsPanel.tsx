// 右のパネル（`<aside id="threads">`）：見出し・切り替え（未解決・解決済み・すべて）・固定の上部・新しいコメントの入力欄・スレッドのカード・解決済みの 1 行・
// 番号で 1 枚だけ見る（solo）。拡大表示（`#lightbox`）も、ここが出す。
// 描き直しても、入力欄のフォーカス・選択範囲・パネルのスクロールは、そのまま：カードは、キーで、同じ DOM を使い回す。
// 入力欄が、並びの中で動いても、React が、フォーカスと選択範囲を、戻す。スクロールの位置は、ここ（useKeepScroll）が、戻す。

import { ArrowLeft, ChevronRight } from 'lucide-react';
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import type { AgentView } from '../../shared/agent';
import type { Thread } from '../../shared/types';
import { useMutations } from '../api/mutations';
import { type TopicState, topicKey } from '../api/queries';
import { queryClient } from '../api/queryClient';
import { SendPreview } from '../board/draw/SendPreview';
import { gotoComment } from '../board/video/gotoComment';
import { CommentClosed, useTimePlaceholder } from '../board/video/TimePlaceholder';
import { ChatPanel } from '../chat/ChatPanel';
import { PanelTabs } from '../chat/PanelTabs';
import type { ThreadsPanelProps } from '../contracts';
import { ZoomModal } from '../focus/ZoomModal';
import { noteMouseDown, zoomOnCardClick } from '../focus/zoomOpen';
import { gotoSlide } from '../htmlpage/slideGoto';
import { ComposerPopover } from '../interact/ComposerPopover';
import { ThreadPopover } from '../interact/ThreadPopover';
import { trunc } from '../lib/dom';
import { isBoardPage, isFlowPage, type View } from '../lib/view';
import { scrollToLoc } from '../overlay/locs';
import { type DocModel, docOrder, locEl, locOrder, useDoc, useDocFor } from '../store/doc';
import { composerPopoverOn } from '../store/slices/stage';
import { deckReady, useSlides } from '../store/slides';
import { type Tab, useUi } from '../store/ui';
import { BoardLabels } from './BoardLabels';
import { Composer } from './Composer';
import { LinksToggle } from './LinksToggle';
import { LostDraft } from './LostDraft';
import { composerSlot, composerSlotAt, lastSpeech, quoteOf } from './logic';
import { MarksToggle } from './MarksToggle';
import { type PanelActions, PanelContext, usePanel } from './panelContext';
import { SlideLabels } from './SlideLabels';
import { isQuizThread } from './slideLogic';
import { ThreadCard } from './ThreadCard';
import { useThreadScope } from './threadScope';
import { UndoStrip, useStripFor } from './UndoStrip';
import { preventFileDropOutside } from './useImageAttach';

export function ThreadsPanel({ view, agent }: ThreadsPanelProps & { agent?: AgentView | null | undefined }) {
  const panelRef = useRef<HTMLElement>(null);
  // 画面の AI の機能がないときは、タブを出さない（コメントだけ）
  const panelTab = useUi((s) => s.panelTab);
  const chatting = !!agent && panelTab === 'chat';
  // 「AI に聞く」の間、コメントは隠すだけ（`chat.css`）。欄のスクロール位置は、覚えて、戻す
  const commentsTop = useRef(0);
  useLayoutEffect(() => {
    if (!chatting && panelRef.current) panelRef.current.scrollTop = commentsTop.current;
  }, [chatting]);
  const [scrollReq, setScrollReq] = useState<{ tid: string; until: number } | null>(null);

  useEffect(preventFileDropOutside, []);

  // 見つけたカードを、パネルの見える所へ。カードが、まだ描かれていない（取り直したスレッドが、届く前）なら、描き直すたびに、探す（一定の時間だけ）
  useEffect(() => {
    if (!scrollReq) return;
    if (Date.now() > scrollReq.until) {
      setScrollReq(null);
      return;
    }
    const card = [...(panelRef.current?.querySelectorAll<HTMLElement>('.thread[data-tid]') ?? [])].find(
      (c) => c.dataset.tid === scrollReq.tid,
    );
    if (!card) return;
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setScrollReq(null);
  });

  // 本文から選ばれた（番号・強調を押した：呼ぶ側は、ストアの focusThread だけ）ときも、カードを、見える所へ。
  // 連番で見る：選んでいるものを、もう一度選んでも、戻す。カードの見出しを押したときは、動かすのは、本文：カードは、動かさない
  const focusSeq = useUi((s) => s.focusSeq);
  const docFocus = useRef<{ tid: string; at: number } | null>(null);
  useEffect(() => {
    const active = useUi.getState().active;
    if (!active || focusSeq === 0) return;
    const d = docFocus.current;
    if (d && d.tid === active && Date.now() - d.at < 1000) return;
    setScrollReq({ tid: active, until: Date.now() + 3000 });
  }, [focusSeq]);

  const slug = view?.slug ?? null;
  const viewRef = useRef(view);
  viewRef.current = view;
  const { frameState } = useMutations();
  const focusThread = useCallback(
    (tid: string, scrollDoc: boolean): void => {
      // 操作のあとの取り直しが済んだ、いちばん新しいスレッドから（props の view は、描き直しの前のもの）
      const fresh = slug ? queryClient.getQueryData<TopicState>(topicKey(slug)) : undefined;
      const t = fresh?.threads.find((x) => x.id === tid);
      const ui = useUi.getState();
      if (scrollDoc) docFocus.current = { tid, at: Date.now() };
      if (t) ui.focusThread(t);
      else ui.setActive(tid);
      if (scrollDoc) {
        // スライド表示：カードの位置が別のスライドにあるとき、先にそのスライドへ移る（`goto` → `slide-state` → 測り直し：`htmlpage/slideGoto.ts`）。本文は、スクロールしない（舞台は、窓に収まる）
        const model = useDoc.getState().model;
        const at = model?.slideOf?.get(tid);
        if (at !== undefined) void gotoSlide(at);
        else scrollToLoc(model?.locs.get(tid));
        // 動画の時刻のあるコメント：その素材（テイク・版）とコマへ移る
        if (t && viewRef.current) gotoComment(viewRef.current, t, frameState);
      } else setScrollReq({ tid, until: Date.now() + 3000 });
    },
    [slug, frameState],
  );

  // コメントを追加した：追加したカードが、画面に届いたときに、入力欄を閉じて、カードを選ぶ。
  // 入力欄が、送ったものでなくなっていれば（別のトピック・ページへ移った・やめた・通信中に開き直した）、何もしない：いまの画面の、選択・タブ・1 枚だけ見る状態を、変えない
  const [, rerender] = useState(0);
  const added = useRef<{ tid: string; composerId: number } | null>(null);
  const finishAdd = useCallback(
    (tid: string): void => {
      const a = added.current;
      if (a?.tid !== tid) return;
      added.current = null;
      const s = useUi.getState();
      if (s.composer?.id !== a.composerId) return;
      s.closeDrainedComposer(); // 送っている間・届くまでに、続けて書いた分が残っていれば、閉じない
      s.closeSolo(); // 1 枚だけ見ていても、足したコメントが見えるように、一覧へ戻す
      if (s.tab === 'done') s.setTab('live');
      focusThread(tid, false);
    },
    [focusThread],
  );
  const actions = useMemo<PanelActions>(
    () => ({
      focusThread,
      afterComment: (tid, composerId) => {
        added.current = { tid, composerId };
        rerender((n) => n + 1);
        setTimeout(() => finishAdd(tid), 4000); // カードが、届かなくても（取り直しの失敗・遅れ）、入力欄は、閉じる
      },
    }),
    [focusThread, finishAdd],
  );
  const arrived = added.current !== null && !!view?.topic.threads.some((t) => t.id === added.current?.tid);
  useLayoutEffect(() => {
    if (arrived && added.current) finishAdd(added.current.tid);
  });

  return (
    <PanelContext.Provider value={actions}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: サムネイルの画像の押下を、パネル全体で受ける（画像は、押す前提のマウス操作） */}
      <aside
        id="threads"
        className={chatting ? 'chatting' : undefined}
        ref={panelRef}
        aria-label={chatting ? 'AI に聞く' : 'コメント'}
        onClick={zoomOnCardClick}
        onMouseDown={noteMouseDown}
        onScroll={(e) => {
          if (!chatting && e.target === e.currentTarget) commentsTop.current = e.currentTarget.scrollTop;
        }}
      >
        {agent ? (
          <PanelTabs open={view?.topic.threads.filter((t) => t.page === view.page && !t.resolved).length ?? 0} />
        ) : null}
        {view ? <Threads view={view} panelRef={panelRef} /> : null}
        {chatting ? <ChatPanel view={view} agent={agent} /> : null}
      </aside>
      <ZoomModal />
      {/* 最大表示（F74）の浮かぶカード：右の欄が畳まれている間の、入力欄・スレッド。同じ `PanelContext`（追加したあとの処理は、このパネルのもの） */}
      {view ? <ComposerPopover view={view} /> : null}
      {view ? <ThreadPopover view={view} /> : null}
    </PanelContext.Provider>
  );
}

// ---- スクロールの位置を戻す（描き直しの前後） ----

/**
 * 描くとき（DOM が、まだ前のまま）に、パネルのスクロールの位置を覚え、描いたあとに戻す。
 * カードを組み替える途中で、ブラウザが、レイアウトを計算すると（中身が、一時的に、短くなる）、位置が、0 などに詰められて、戻らないため。
 * 戻すのは、変わっていたときだけ（スムーズなスクロールの途中を、止めない）。フォーカスと選択範囲は、React が、戻す
 */
function useKeepScroll(ref: RefObject<HTMLElement | null>): void {
  const kept = useRef(0);
  if (ref.current) kept.current = ref.current.scrollTop;
  useLayoutEffect(() => {
    const panel = ref.current;
    if (panel && panel.scrollTop !== kept.current) panel.scrollTop = kept.current;
  });
}

// ---- パネルの中身 ----

// memo：選んだ・カードへ動かす（ThreadsPanel の状態）だけでは、描き直さない（見たものの一覧は、描き直すときの値のまま）
const Threads = memo(function Threads({ view, panelRef }: { view: View; panelRef: RefObject<HTMLElement | null> }) {
  useKeepScroll(panelRef);
  const model = useDocFor(view);
  const tab = useUi((s) => s.tab);
  const soloId = useUi((s) => s.solo);
  const composer = useUi((s) => s.composer);
  const popoverOn = useUi((s) => composerPopoverOn(s)); // 最大表示の浮かぶ入力カードを出している間は、ここに出さない（入力欄は、1 つだけ）
  const rowOpen = useUi((s) => s.rowOpen);
  const setTab = useUi((s) => s.setTab);
  const closeSolo = useUi((s) => s.closeSolo);
  const editing = useUi((s) => s.editing);
  // スライド表示（F73）：スライドの一覧が、この版のものとして届いているときだけ
  const deck = useSlides((s) => deckReady(s, view.key));
  const isFlow = isFlowPage(view);
  const isBoard = isBoardPage(view);
  // 見たものの一覧は、ここで読む（購読しない）：見たことになっても、パネルは、描き直さない。描き直すときの値を、カードに渡す
  const seen = useUi.getState().seen;

  const everyThread = view.topic.threads.filter((t) => t.page === view.page);
  // コメントの範囲（スライド・フロー・ボードのいまの軸：`threadScope.tsx`）
  const scope = useThreadScope(view, model, everyThread);
  const list = scope.list;
  const order = (a: Thread, b: Thread): number => docOrder(model, a.id, b.id);
  // 確認問題（未回答の質問）は、上に（スライド表示：答えの入力は、「このスライド」の先頭）
  const quizFirst = (a: Thread, b: Thread): number =>
    deck ? Number(isQuizThread(b)) - Number(isQuizThread(a)) || order(a, b) : order(a, b);
  const live = list.filter((t) => !t.resolved).sort(quizFirst);
  const done = list.filter((t) => t.resolved).sort(order);

  // 別のページ・版へ移った：1 枚だけ見ている状態を解く（その間は、一覧として描く）
  const solo = soloId ? everyThread.find((t) => t.id === soloId) : undefined;
  useEffect(() => {
    if (soloId && !solo) closeSolo();
  }, [soloId, solo, closeSolo]);

  const pending = model?.pending ?? null;
  // 動画の詳細（F83）：入力欄は常に一覧の先頭に出す。開いていなければ、表示のコマに追従する欄（同じ部品・同じ DOM）
  const time = useTimePlaceholder(view);
  // 終了したトピック（閲覧専用：F54）には、入力欄を出さない（開きかけだったものも）
  const openNode =
    composer && !view.readOnly && !popoverOn ? (
      <Composer key="composer" view={view} composer={composer} pending={pending} />
    ) : null;
  const lead = time.inDetail
    ? (openNode ??
      (time.idle ? (
        <Composer key="composer" view={view} composer={time.idle} pending={null} idle />
      ) : time.closed ? (
        <CommentClosed key="closed" />
      ) : null))
    : null;
  const composerNode = time.inDetail ? null : openNode;
  const num = (t: Thread): number | undefined => model?.nums.get(t.id);

  const top: ReactNode[] = [
    <div className="side-h panel-h" key="h">
      コメント
      <span className="panel-h-tools">
        <MarksToggle id="marks-toggle" />
        {isFlow || isBoard ? null : <LinksToggle id="links-toggle" />}
      </span>
    </div>,
  ];
  top.push(<LostDraft key="lost" />);
  if (deck && !view.readOnly) top.push(<SlideLabels key="slabels" view={view} />);
  top.push(scope.hint);
  if (isBoard && !view.readOnly)
    top.push(<SendPreview key="bdsend" view={view} />, <BoardLabels key="bdlabels" view={view} />);
  top.push(scope.tabs);
  const body: ReactNode[] = [];

  // スレッドごと消した（F60）：消したカードの場所に、「元に戻す」の帯。次にあったカードの前へ（そのカードが、いまの切り替えにないときは、一覧の末尾・解決済みだけの切り替えでは、先頭）
  const undo = useStripFor('panel');
  const stripNode =
    undo && undo.topic === view.slug && undo.page === view.page && !list.some((t) => t.id === undo.thread) ? (
      <UndoStrip key={`undo-${undo.id}`} strip={undo} />
    ) : null;
  let stripPlaced = false;
  const stripBefore = (tid: string): void => {
    if (!stripNode || stripPlaced || undo?.before !== tid) return;
    body.push(stripNode);
    stripPlaced = true;
  };

  if (solo) {
    // 本文の番号を押した：そのカードだけを、古いやり取りもたたまずに見せる
    const n = num(solo);
    top.push(
      <div className="solobar" key="solo">
        <button type="button" className="link" onClick={closeSolo}>
          <ArrowLeft aria-hidden="true" focusable="false" />
          すべてのコメントに戻る
        </button>
        <span className="hint">{n !== undefined ? `${n} 番のコメントだけを表示中` : 'このコメントだけを表示中'}</span>
      </div>,
    );
    if (lead) body.push(lead);
    if (composerNode) body.push(composerNode);
    body.push(<ThreadCard key={solo.id} view={view} thread={solo} full model={model} seen={seen} editing={editing} />);
  } else {
    if (lead) body.push(lead);
    if (!list.length && !composerNode && scope.on && everyThread.length && scope.emptyScoped)
      body.push(
        <div className="empty" key="empty-scoped">
          <p>{scope.emptyScoped[0]}</p>
          <p>{scope.emptyScoped[1]}</p>
        </div>,
      );
    else if (!list.length && !composerNode)
      body.push(
        view.readOnly ? (
          <div className="empty" key="empty">
            <p>このページには、コメントがありません。</p>
          </div>
        ) : (
          <div className="empty" key="empty">
            {scope.emptyAll}
          </div>
        ),
      );
    if (list.length) {
      const tabs: [Tab, string, number][] = [
        ['live', '未解決', live.length],
        ['done', '解決済み', done.length],
        ['all', 'すべて', list.length],
      ];
      top.push(
        <div className="tabs" role="tablist" key="tabs">
          {tabs.map(([k, label, n]) => (
            <button
              type="button"
              role="tab"
              className={`tab${tab === k ? ' on' : ''}`}
              aria-selected={tab === k}
              key={k}
              onClick={() => setTab(k)}
            >
              {label}
              <span className="n">{String(n)}</span>
            </button>
          ))}
        </div>,
      );
    }
    const showLive = tab !== 'done';
    const showDone = tab !== 'live';
    // 入力欄は、対象の位置の順に、スレッドの間へ入れる（いつも一番上、にしない）。進行中を出さない切り替えのときは、一番上
    const slot =
      model?.pendingAt === undefined
        ? composerSlot(live, !!composerNode, pending, (tid) => locEl(model?.locs.get(tid)))
        : composerSlotAt(live, !!composerNode, model.pendingAt, (tid) => locOrder(model?.locs.get(tid)));
    if (showLive) {
      live.forEach((t, i) => {
        if (i === slot && composerNode) body.push(composerNode);
        stripBefore(t.id);
        body.push(<ThreadCard key={t.id} view={view} thread={t} model={model} seen={seen} editing={editing} />);
      });
      if (composerNode && slot >= live.length) body.push(composerNode);
      if (stripNode && !stripPlaced) {
        body.push(stripNode);
        stripPlaced = true;
      }
      if (!live.length && list.length && tab === 'live')
        body.push(
          <div className="empty" key="empty-live">
            未解決のコメントは、ありません。
          </div>,
        );
    } else if (composerNode) body.push(composerNode);
    if (showDone) {
      for (const t of done) {
        stripBefore(t.id);
        body.push(
          rowOpen.has(t.id) ? (
            <OpenRow key={t.id} view={view} thread={t} model={model} seen={seen} editing={editing} />
          ) : (
            <DoneRow key={t.id} thread={t} num={num(t)} />
          ),
        );
      }
      if (!done.length && tab === 'done')
        body.push(
          <div className="empty" key="empty-done">
            解決済みのコメントは、ありません。
          </div>,
        );
    }
  }

  if (stripNode && !stripPlaced && !solo) body.unshift(stripNode); // 未解決を出さない切り替え（解決済み）・コメントが 1 件もなくなった：先頭に
  return (
    <>
      <div className="panel-top">{top}</div>
      {body}
    </>
  );
});

/** 解決済みを、開いて見せる（「一覧の 1 行に戻す」つき） */
function OpenRow({
  view,
  thread,
  model,
  seen,
  editing,
}: {
  view: View;
  thread: Thread;
  model: DocModel | null;
  seen: ReadonlySet<string>;
  editing: string | null;
}) {
  const setRowOpen = useUi((s) => s.setRowOpen);
  return (
    <div className="rowopen">
      <ThreadCard view={view} thread={thread} model={model} seen={seen} editing={editing} />
      <button type="button" className="link" onClick={() => setRowOpen(thread.id, false)}>
        一覧の 1 行に戻す
      </button>
    </div>
  );
}

/** 解決済みのスレッドは、1 行（番号・対象・最後の発言のはじめ）で見せる。押すと、カードが開く */
function DoneRow({ thread: t, num }: { thread: Thread; num: number | undefined }) {
  const setRowOpen = useUi((s) => s.setRowOpen);
  const { focusThread } = usePanel();
  return (
    <button
      type="button"
      className="donerow"
      data-tid={t.id}
      title="押すと、このコメントが開きます"
      onClick={() => {
        // 開いて、描いてから、選ぶ（見たことにする）：開いた直後の発言に、「新着」の印が、残る
        flushSync(() => setRowOpen(t.id, true));
        focusThread(t.id, false);
      }}
    >
      {num !== undefined ? <span className="no resolved">{String(num)}</span> : null}
      <span className="dr-q">{trunc(quoteOf(t), 30)}</span>
      <span className="dr-last">{lastSpeech(t)}</span>
      <ChevronRight aria-hidden="true" focusable="false" />
    </button>
  );
}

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
import type { Thread } from '../../shared/types';
import { type TopicState, topicKey } from '../api/queries';
import { queryClient } from '../api/queryClient';
import { refLabel, scopeToFrame } from '../board/boardThreads';
import { COMMENT_TEXT } from '../board/commentText';
import { SendPreview } from '../board/draw/SendPreview';
import type { ThreadsPanelProps } from '../contracts';
import { scopeToFlow } from '../flow/flowThreads';
import { ZoomModal } from '../focus/ZoomModal';
import { noteMouseDown, zoomOnCardClick } from '../focus/zoomOpen';
import { gotoSlide } from '../htmlpage/slideGoto';
import { ComposerPopover } from '../interact/ComposerPopover';
import { ThreadPopover } from '../interact/ThreadPopover';
import { trunc } from '../lib/dom';
import { isBoardPage, isFlowPage, type View } from '../lib/view';
import { scrollToLoc } from '../overlay/locs';
import { useBoardSel } from '../store/boardSel';
import { type DocModel, docOrder, locEl, locOrder, useDoc, useDocFor } from '../store/doc';
import { useFlowSel } from '../store/flowSel';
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
import { ScopeTabs } from './ScopeTabs';
import { SlideLabels } from './SlideLabels';
import { isQuizThread, scopeToSlide } from './slideLogic';
import { ThreadCard } from './ThreadCard';
import { UndoStrip, useStripFor } from './UndoStrip';
import { preventFileDropOutside } from './useImageAttach';

/** コメントがまだないときの案内：要点は 2 行（文を選ぶ・ブロックにマウスを置く）。ほかの付け方（範囲）は、畳む */
const EMPTY_HINT = '本文の文を選ぶと「コメント」が出ます。';
const EMPTY_HINT_BLOCK = '図や表は、マウスを置くと出る「コメント」から。';
/** スライド表示のときの案内（文を選ぶ・ワンクリックのラベル）。「ブロックにマウスを置く」は、枠の中のスライドには、ない */
const EMPTY_HINT_SLIDE = 'スライドの文を選ぶと「コメント」が出ます。';
const EMPTY_HINT_SLIDE_LABEL = '上のボタンで、このスライド全体へのコメントを、1 クリックで作れます。';
/** フローのページのときの案内（カード・線を選ぶ）。「文を選ぶ」「ブロックにマウスを置く」「範囲を選ぶ」は、フローには、ない */
const EMPTY_HINT_FLOW = 'カードか線を選んで、「コメント」を押してください。';
const EMPTY_HINT_MORE = '右下の「範囲を選ぶ」から、本文の好きな範囲を、ドラッグで選んでも、コメントできます。';
// ボードのページのときの案内は、`board/commentText.ts`（`COMMENT_TEXT.emptyHint`）。「文を選ぶ」「ブロックにマウスを置く」「範囲を選ぶ」は、ボードには、ない

export function ThreadsPanel({ view }: ThreadsPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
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
      } else setScrollReq({ tid, until: Date.now() + 3000 });
    },
    [slug],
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
      <aside id="threads" ref={panelRef} aria-label="コメント" onClick={zoomOnCardClick} onMouseDown={noteMouseDown}>
        {view ? <Threads view={view} panelRef={panelRef} /> : null}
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
  // スライド表示（F73）：「このスライド｜すべて」。**スライドの一覧が、この版のものとして届いている**ときだけ
  const deck = useSlides((s) => deckReady(s, view.key));
  const curSlide = useSlides((s) => s.cur);
  const slideFilter = useUi((s) => s.slideFilter);
  const setSlideFilter = useUi((s) => s.setSlideFilter);
  // フローのページ（F77）：「選んだもの｜すべて」。選んだもの＝選んでいるカード・線のコメント（付け先が決まったもの：`DocModel.flowAt`）。選んでいなければ、すべて
  const isFlow = isFlowPage(view);
  const flowFilter = useFlowSel((s) => s.filter);
  const setFlowFilter = useFlowSel((s) => s.setFilter);
  const flowSel = useFlowSel((s) => s.sel);
  // ボードのページ（F78）：「このフレーム｜すべて」。このフレーム＝いま選んでいるフレームのコメント（付け先が決まったもの：`DocModel.boardAt`）
  const isBoard = isBoardPage(view);
  const boardFilter = useBoardSel((s) => s.filter);
  const setBoardFilter = useBoardSel((s) => s.setFilter);
  const boardCur = useBoardSel((s) => (s.key === view.key ? s.cur : null));
  const boardFrames = useBoardSel((s) => (s.key === view.key ? (s.board?.frames ?? null) : null));
  // 見たものの一覧は、ここで読む（購読しない）：見たことになっても、パネルは、描き直さない。描き直すときの値を、カードに渡す
  const seen = useUi.getState().seen;

  const everyThread = view.topic.threads.filter((t) => t.page === view.page);
  // 「このスライド」：いまのスライドの、コメント（位置から導く：`DocModel.slideOf`。位置が決まらないものは、「すべて」にだけ出る）。位置づけが済む前（`slideOf` なし）は、絞らない
  const slideOf = model?.slideOf;
  const thisSlide = deck && slideFilter === 'this' && !!slideOf;
  const flowAt = model?.flowAt;
  const thisFlow = isFlow && flowFilter === 'sel' && !!flowAt && !!flowSel;
  const boardAt = model?.boardAt;
  const thisBoard = isBoard && boardFilter === 'frame' && !!boardAt && !!boardCur;
  const list = thisSlide
    ? scopeToSlide(everyThread, slideOf, curSlide)
    : thisFlow
      ? scopeToFlow(everyThread, flowAt, flowSel)
      : thisBoard
        ? scopeToFrame(everyThread, boardAt, boardCur)
        : everyThread;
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
  // 終了したトピック（閲覧専用：F54）には、入力欄を出さない（開きかけだったものも）
  const composerNode =
    composer && !view.readOnly && !popoverOn ? (
      <Composer key="composer" view={view} composer={composer} pending={pending} />
    ) : null;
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
  if (isBoard && boardFrames) {
    const at = boardFrames.findIndex((f) => f.id === boardCur);
    const f = boardFrames[at];
    top.push(
      <div className="bdscope" key="bdscope" data-bd-scope="">
        {boardFilter === 'frame' && f ? (
          <>
            フレーム {at + 1}
            <b>「{trunc(f.title, 24)}」</b>
          </>
        ) : (
          COMMENT_TEXT.scopeAllHint
        )}
      </div>,
    );
    if (!view.readOnly) top.push(<SendPreview key="bdsend" view={view} />, <BoardLabels key="bdlabels" view={view} />);
  }
  if (deck && everyThread.length)
    top.push(
      <ScopeTabs
        key="slfilter"
        label="コメントの範囲"
        dataAttr="data-slfilter"
        current={slideFilter}
        onPick={setSlideFilter}
        tabs={[
          { key: 'this', label: 'このスライド', count: scopeToSlide(everyThread, slideOf, curSlide).length },
          { key: 'all', label: 'すべて', count: everyThread.length },
        ]}
      />,
    );
  if (isBoard && everyThread.length)
    top.push(
      <ScopeTabs
        key="bdfilter"
        label={COMMENT_TEXT.scopeLabel}
        dataAttr="data-bdfilter"
        current={boardFilter}
        onPick={setBoardFilter}
        tabs={[
          {
            key: 'frame',
            label: COMMENT_TEXT.scopeFrame,
            count: scopeToFrame(everyThread, boardAt, boardCur).length,
            title: COMMENT_TEXT.scopeFrameTitle,
          },
          { key: 'all', label: COMMENT_TEXT.scopeAll, count: everyThread.length },
        ]}
      />,
    );
  if (isFlow && everyThread.length)
    top.push(
      <ScopeTabs
        key="flfilter"
        label="コメントの範囲"
        dataAttr="data-flfilter"
        current={flowFilter}
        onPick={setFlowFilter}
        tabs={[
          {
            key: 'sel',
            label: '選んだもの',
            count: scopeToFlow(everyThread, flowAt, flowSel).length,
            title: '選んでいるカード・線のコメントだけ（選んでいなければ、すべて）',
          },
          { key: 'all', label: 'すべて', count: everyThread.length },
        ]}
      />,
    );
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
    if (composerNode) body.push(composerNode);
    body.push(<ThreadCard key={solo.id} view={view} thread={solo} full model={model} seen={seen} editing={editing} />);
  } else {
    if (!list.length && !composerNode && thisSlide && everyThread.length)
      body.push(
        <div className="empty" key="empty-slide">
          <p>このスライドには、コメントがありません。</p>
          <p>「すべて」で、ほかのスライドのコメントを見られます。</p>
        </div>,
      );
    else if (!list.length && !composerNode && thisBoard && everyThread.length)
      body.push(
        <div className="empty" key="empty-board">
          <p>{COMMENT_TEXT.emptyFrame}</p>
          <p>{COMMENT_TEXT.emptyFrameMore}</p>
        </div>,
      );
    else if (!list.length && !composerNode && thisFlow && everyThread.length)
      body.push(
        <div className="empty" key="empty-flow">
          <p>選んだカード・線には、コメントがありません。</p>
          <p>「すべて」で、ほかのカード・線のコメントを見られます。</p>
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
            {isBoard ? (
              <>
                <p>{COMMENT_TEXT.emptyHint}</p>
                <p>{COMMENT_TEXT.emptyHintLabel}</p>
              </>
            ) : isFlow ? (
              <p>{EMPTY_HINT_FLOW}</p>
            ) : (
              <>
                <p>{deck ? EMPTY_HINT_SLIDE : EMPTY_HINT}</p>
                <p>{deck ? EMPTY_HINT_SLIDE_LABEL : EMPTY_HINT_BLOCK}</p>
                <details className="empty-more">
                  <summary>ほかの付け方</summary>
                  <p>{EMPTY_HINT_MORE}</p>
                </details>
              </>
            )}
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
      <span className="dr-q">{trunc(quoteOf(t) || (t.anchor?.board ? refLabel(t.anchor.board) : ''), 30)}</span>
      <span className="dr-last">{lastSpeech(t)}</span>
      <ChevronRight aria-hidden="true" focusable="false" />
    </button>
  );
}

// コメントの一覧の「範囲」（絞り込み）：スライド（F73：「このスライド｜すべて」）・フロー（F77：「選んだもの｜すべて」）・ボード（F78：「このフレーム｜すべて」）。ページの種類は排他なので、いまの軸は 1 つだけ。
// `Threads`（`ThreadsPanel.tsx`）は、ここが返す「いまの軸」だけを見る：絞った一覧・範囲のタブ・「絞って 0 件」と「そもそも無い」の案内。軸ごとの中身（`scopeTo*` の呼び出しと文）は、ここに集める。
// ストアは、軸によらず全部読む（フックの数を、ページの種類で変えない）。
import type { ReactNode } from 'react';
import type { Thread } from '../../shared/types';
import { scopeToFrame } from '../board/boardThreads';
import { COMMENT_TEXT } from '../board/commentText';
import { scopeToFlow } from '../flow/flowThreads';
import { trunc } from '../lib/dom';
import { isBoardPage, isFlowPage, type View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import type { DocModel } from '../store/doc';
import { useFlowSel } from '../store/flowSel';
import { deckReady, useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { ScopeTabs } from './ScopeTabs';
import { scopeToSlide } from './slideLogic';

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

export interface ThreadScope {
  /** 範囲を絞っている（「このスライド」「選んだもの」「このフレーム」） */
  on: boolean;
  /** 絞ったあとの一覧（絞っていなければ、このページのすべて） */
  list: readonly Thread[];
  /** 範囲のタブ（コメントが 1 件もなければ null） */
  tabs: ReactNode;
  /** 範囲を示す帯（ボードだけ：どのフレームを見ているか） */
  hint: ReactNode;
  /** 絞って 0 件のときの案内（2 行）。範囲を持たないページの種類では null */
  emptyScoped: [string, string] | null;
  /** コメントが 1 件もないとき（閲覧専用でない）の案内 */
  emptyAll: ReactNode;
}

export function useThreadScope(view: View, model: DocModel | null, everyThread: readonly Thread[]): ThreadScope {
  // スライド：スライドの一覧が、この版のものとして届いているときだけ
  const deck = useSlides((s) => deckReady(s, view.key));
  const curSlide = useSlides((s) => s.cur);
  const slideFilter = useUi((s) => s.slideFilter);
  const setSlideFilter = useUi((s) => s.setSlideFilter);
  // フロー：選んだもの＝選んでいるカード・線のコメント（付け先が決まったもの：`DocModel.flowAt`）。選んでいなければ、すべて
  const isFlow = isFlowPage(view);
  const flowFilter = useFlowSel((s) => s.filter);
  const setFlowFilter = useFlowSel((s) => s.setFilter);
  const flowSel = useFlowSel((s) => s.sel);
  // ボード：このフレーム＝いま選んでいるフレームのコメント（付け先が決まったもの：`DocModel.boardAt`）
  const isBoard = isBoardPage(view);
  const boardFilter = useBoardSel((s) => s.filter);
  const setBoardFilter = useBoardSel((s) => s.setFilter);
  const boardCur = useBoardSel((s) => (s.key === view.key ? s.cur : null));
  const boardFrames = useBoardSel((s) => (s.key === view.key ? (s.board?.frames ?? null) : null));

  const hasAny = everyThread.length > 0;

  if (deck) {
    // 「このスライド」：いまのスライドの、コメント（位置から導く：`DocModel.slideOf`。位置が決まらないものは、「すべて」にだけ出る）。位置づけが済む前（`slideOf` なし）は、絞らない
    const slideOf = model?.slideOf;
    const on = slideFilter === 'this' && !!slideOf;
    return {
      on,
      list: on ? scopeToSlide(everyThread, slideOf, curSlide) : everyThread,
      tabs: hasAny ? (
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
        />
      ) : null,
      hint: null,
      emptyScoped: ['このスライドには、コメントがありません。', '「すべて」で、ほかのスライドのコメントを見られます。'],
      emptyAll: (
        <>
          <p>{EMPTY_HINT_SLIDE}</p>
          <p>{EMPTY_HINT_SLIDE_LABEL}</p>
          <EmptyMore />
        </>
      ),
    };
  }

  if (isBoard) {
    const boardAt = model?.boardAt;
    const on = boardFilter === 'frame' && !!boardAt && !!boardCur;
    const at = boardFrames ? boardFrames.findIndex((f) => f.id === boardCur) : -1;
    const f = boardFrames?.[at];
    return {
      on,
      list: on ? scopeToFrame(everyThread, boardAt, boardCur) : everyThread,
      tabs: hasAny ? (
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
        />
      ) : null,
      hint: boardFrames ? (
        <div className="bdscope" key="bdscope" data-bd-scope="">
          {boardFilter === 'frame' && f ? (
            <>
              フレーム {at + 1}
              <b>「{trunc(f.title, 24)}」</b>
            </>
          ) : (
            COMMENT_TEXT.scopeAllHint
          )}
        </div>
      ) : null,
      emptyScoped: [COMMENT_TEXT.emptyFrame, COMMENT_TEXT.emptyFrameMore],
      emptyAll: (
        <>
          <p>{COMMENT_TEXT.emptyHint}</p>
          <p>{COMMENT_TEXT.emptyHintLabel}</p>
        </>
      ),
    };
  }

  if (isFlow) {
    const flowAt = model?.flowAt;
    const on = flowFilter === 'sel' && !!flowAt && !!flowSel;
    return {
      on,
      list: on ? scopeToFlow(everyThread, flowAt, flowSel) : everyThread,
      tabs: hasAny ? (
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
        />
      ) : null,
      hint: null,
      emptyScoped: [
        '選んだカード・線には、コメントがありません。',
        '「すべて」で、ほかのカード・線のコメントを見られます。',
      ],
      emptyAll: <p>{EMPTY_HINT_FLOW}</p>,
    };
  }

  return {
    on: false,
    list: everyThread,
    tabs: null,
    hint: null,
    emptyScoped: null,
    emptyAll: (
      <>
        <p>{EMPTY_HINT}</p>
        <p>{EMPTY_HINT_BLOCK}</p>
        <EmptyMore />
      </>
    ),
  };
}

/** 「ほかの付け方」（範囲を選ぶ）の折りたたみ。本文のあるページ（スライドを含む）の案内の末尾 */
function EmptyMore(): ReactNode {
  return (
    <details className="empty-more">
      <summary>ほかの付け方</summary>
      <p>{EMPTY_HINT_MORE}</p>
    </details>
  );
}

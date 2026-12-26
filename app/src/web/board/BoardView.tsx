// ボードのページの本文（F78）：`<article id="article" class="board">`。保存した原本の文字（`usePage` が返す：`serializeBoard` と同じ）から、検査済みの `Board` を読み（`readBoard`）、view（グリッド・ストリップ・フォーカス・比較。動画ボード〔F82〕は、グリッド・詳細・比較・通し再生）に描く。
// **隔離の枠は使わない**：ボードは、検査済みの**データ**で、HTML・CSS・JS ではない。題・説明・メモは、React の文字として出す（`innerHTML`・`dangerouslySetInnerHTML` を使わない）。AI の文字から、CSS・属性・セレクターを作らない。画像は、`/asset/…`（既存の画像配信：`assets/` の中だけ）。
// 描いているボード（検査済み）は、`store/boardSel.ts` へ渡す（左のフレーム一覧が読む）。ページごとに、作り直す（`App.tsx` が `key` で）：版が進むときは、作り直さず、状態を保つ。
// 描いているボードを外すのは、アンマウントのとき、**自分のページが、まだ入っているときだけ**（`boardSel.retract`）。← →（前・次のフレーム）は、ここで結ぶ（`boardNav.ts`）。
// 比較は、前のページの版を取らない（`asset.hist`）：`usePage` は、いまの版だけ。
// コメント：`useBoardComments` が、`DocModel`（位置・番号・フレームごとの札）を書き、札・印の表を返す。各 view へ渡す。コメントを開く（`pickThread`）：右のパネルのカードを選ぶ・最大表示では、その場の浮かぶカード。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { readBoard } from '../../shared/board';
import { isVideoBoard } from '../../shared/boardMedia';
import type { ArticleProps } from '../contracts';
import { BOARD_TEXT } from '../lib/boardText';
import { useBoardDraw } from '../store/boardDraw';
import { useBoardSel } from '../store/boardSel';
import { useUi } from '../store/ui';
import { BoardBar } from './BoardBar';
import { BoardCompare } from './BoardCompare';
import { BoardGrid } from './BoardGrid';
import { BoardStage } from './BoardStage';
import { leaveMarkComposer } from './boardEsc';
import { useBoardKeys } from './boardNav';
import { useBoardComments } from './useBoardComments';
import { pageStates } from './video/frameStates';
import { PlayThrough } from './video/PlayThrough';
import { totalText } from './video/playerText';
import { useVideoKeys } from './video/videoKeys';

export function BoardView({ view, markdown }: Pick<ArticleProps, 'view' | 'markdown'>) {
  const board = useMemo(() => readBoard(markdown), [markdown]);
  const page = `${view.slug}/${view.page}`;
  const root = useRef<HTMLElement>(null);
  const { frames, entries } = useBoardComments(view, root);
  const canComment = view.isLatest && !view.readOnly;
  const viewRef = useRef(view);
  viewRef.current = view;
  // コメントを開く：右のパネルのカードを選ぶ（最大表示では、右の欄が畳まれているので、その場の浮かぶカードで）
  const pickThread = useCallback((tid: string): void => {
    const t = viewRef.current.topic.threads.find((x) => x.id === tid);
    if (!t) return;
    const ui = useUi.getState();
    ui.focusThread(t);
    ui.openPop(t.id); // 最大表示でなければ、何もしない（`openPop` が見る）
  }, []);
  // 描くのは、左の一覧と同じボードを、ストアへ渡したあと（描く前に入れる）
  const shown = useBoardSel((s) => s.key === view.key);
  const mode = useBoardSel((s) => s.view);
  useBoardKeys(!!board);
  useVideoKeys();
  const video = !!board && isVideoBoard(board);
  const states = pageStates(view.topic.frames, view.page);
  const cur = useBoardSel((s) => s.cur);
  const hasBoard = !!board;

  // 書き込み（F79）：書き込みの view の間だけ、印のある入力欄を、浮かぶカードで出す（`ui.drawView`）。view・フレームを離れたら、組の印のある入力欄は、空なら捨て、書きかけがあれば、カードだけを閉じる（右のパネルに残る）。道具は、選択に戻す
  useEffect(() => {
    const ui = useUi.getState();
    ui.setDrawView(mode === 'draw' && hasBoard);
    const c = ui.composer;
    const ref = c?.anchor.board;
    if (c && ref?.marks?.length && !(mode === 'draw' && cur === ref.frame.id)) leaveMarkComposer(ui);
    if (mode !== 'draw') useBoardDraw.getState().setTool('select');
    return () => useUi.getState().setDrawView(false);
  }, [mode, cur, hasBoard]);

  useLayoutEffect(() => {
    if (board) useBoardSel.getState().publish(page, view.key, board);
  }, [board, page, view.key]);
  useEffect(() => () => useBoardSel.getState().retract(page), [page]);

  let body: React.ReactNode = null;
  if (!board) body = <p className="bd-msg">{BOARD_TEXT.brokenFile}</p>;
  else if (shown)
    body = (
      <>
        <BoardBar count={board.frames.length} total={video ? totalText(board, states) : null} />
        {mode === 'grid' ? (
          <BoardGrid
            slug={view.slug}
            board={board}
            states={states}
            marks={frames}
            canComment={canComment}
            onPickThread={pickThread}
          />
        ) : mode === 'compare' ? (
          <BoardCompare
            view={view}
            page={page}
            board={board}
            states={states}
            entries={entries}
            onPickThread={pickThread}
          />
        ) : mode === 'play' ? (
          <PlayThrough view={view} board={board} states={states} />
        ) : (
          <BoardStage
            key={video ? 'video' : 'image'}
            view={view}
            video={video}
            states={states}
            slug={view.slug}
            page={page}
            board={board}
            mode={mode}
            marks={frames}
            entries={entries}
            onPickThread={pickThread}
            pageName={view.page}
            threads={view.topic.threads}
            drawState={view.readOnly ? 'readOnly' : view.isLatest ? 'ok' : 'old'}
          />
        )}
      </>
    );

  return (
    <article id="article" ref={root} className="board" data-view={board ? mode : undefined}>
      {body}
    </article>
  );
}

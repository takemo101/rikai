// ボードのページの本文（F78）：`<article id="article" class="board">`。保存した原本の文字（`usePage` が返す：`serializeBoard` と同じ）から、検査済みの `Board` を読み（`readBoard`）、view（グリッド・ストリップ・フォーカス・比較）に描く。
// **隔離の枠は使わない**：ボードは、検査済みの**データ**で、HTML・CSS・JS ではない。題・説明・メモは、React の文字として出す（`innerHTML`・`dangerouslySetInnerHTML` を使わない）。AI の文字から、CSS・属性・セレクターを作らない。画像は、`/asset/…`（既存の画像配信：`assets/` の中だけ）。
// 描いているボード（検査済み）は、`store/boardSel.ts` へ渡す（左のフレーム一覧が読む）。ページごとに、作り直す（`App.tsx` が `key` で）：版が進むときは、作り直さず、状態を保つ。
// 描いているボードを外すのは、アンマウントのとき、**自分のページが、まだ入っているときだけ**（`boardSel.retract`）。← →（前・次のフレーム）は、ここで結ぶ（`boardNav.ts`）。
// 比較は、前のページの版を取らない（`asset.hist`）：`usePage` は、いまの版だけ。
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { readBoard } from '../../shared/board';
import type { ArticleProps } from '../contracts';
import { BOARD_TEXT } from '../lib/boardText';
import { useBoardSel } from '../store/boardSel';
import { BoardBar } from './BoardBar';
import { BoardCompare } from './BoardCompare';
import { BoardGrid } from './BoardGrid';
import { BoardStage } from './BoardStage';
import { useBoardKeys } from './boardNav';

export function BoardView({ view, markdown }: Pick<ArticleProps, 'view' | 'markdown'>) {
  const board = useMemo(() => readBoard(markdown), [markdown]);
  const page = `${view.slug}/${view.page}`;
  // 描くのは、左の一覧と同じボードを、ストアへ渡したあと（描く前に入れる）
  const shown = useBoardSel((s) => s.key === view.key);
  const mode = useBoardSel((s) => s.view);
  useBoardKeys(!!board);

  useLayoutEffect(() => {
    if (board) useBoardSel.getState().publish(page, view.key, board);
  }, [board, page, view.key]);
  useEffect(() => () => useBoardSel.getState().retract(page), [page]);

  let body: React.ReactNode = null;
  if (!board) body = <p className="bd-msg">{BOARD_TEXT.brokenFile}</p>;
  else if (shown)
    body = (
      <>
        <BoardBar count={board.frames.length} />
        {mode === 'grid' ? (
          <BoardGrid slug={view.slug} board={board} />
        ) : mode === 'compare' ? (
          <BoardCompare slug={view.slug} page={page} board={board} />
        ) : (
          <BoardStage slug={view.slug} page={page} board={board} mode={mode} />
        )}
      </>
    );

  return (
    <article id="article" className="board" data-view={board ? mode : undefined}>
      {body}
    </article>
  );
}

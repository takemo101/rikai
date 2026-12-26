// 左のフレーム一覧（F78）：ボードのページで、「見出し」（`Outline`）の位置に出る（フローの `CardList` と同じ置き場）。1 フレーム 1 行：縮小図（遅延読み込み）・番号の丸・題。押す（Enter）＝そのフレームを選ぶ（グリッドなら、見える所へ寄せる）。
// **キーボード**：Tab の止まりは 1 つ（`stopIndex`）・↑↓・Home・End でフレームの間（`useRovingRows.ts`・`frameNav.ts`）。部品の中の移動で、グローバルなショートカットではない。
// 順は、原本（AI が書いた順）。選んでいるフレーム・描いているボードは、`store/boardSel.ts`（本文の側と、このストアでつなぐ：本文の `board/` は、この部品を import しない）。
// 行の縮小図の上に、未解決のコメントの数の丸（未送信＝琥珀・送信済み＝青・解決済み＝灰）と「わからない」の札（`board/FrameBadge.tsx`。数は、`DocModel.boardFrames`〔`board/useBoardComments.ts` が書く〕から）。

import { useEffect } from 'react';
import { isVideoBoard, shownSlot } from '../../shared/boardMedia';
import { frameStatus } from '../board/boardStatus';
import { ListMark, ListState } from '../board/FrameBadge';
import { pageStates, stateOf } from '../board/video/frameStates';
import { FRAME_STATUS_TEXT } from '../board/video/statusText';
import { MediaThumb } from '../board/video/VideoThumb';
import { ASPECT_CLASS } from '../lib/boardNames';
import { BOARD_TEXT, frameName, revText, revTitle } from '../lib/boardText';
import type { View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import { useDocFor } from '../store/doc';
import { useUi } from '../store/ui';
import { SectionHead } from './SectionHead';
import { useRovingRows } from './useRovingRows';

export function FrameList({ view }: { view: View }) {
  const shown = useBoardSel((s) => s.key === view.key);
  const board = useBoardSel((s) => s.board);
  const cur = useBoardSel((s) => s.cur);
  const marks = useDocFor(view)?.boardFrames;
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  const selected = board ? board.frames.findIndex((f) => f.id === cur) : -1;
  const {
    navRef: nav,
    onKeyDown,
    onBlur,
    itemProps,
  } = useRovingRows({
    itemSel: '.bd-item',
    count: board?.frames.length ?? 0,
    selected,
  });

  // いまのフレームの行が、一覧の外にあれば、見える所へ（足りない分だけ：動きなし）
  // biome-ignore lint/correctness/useExhaustiveDependencies: nav は ref（`useRovingRows` が返す）
  useEffect(() => {
    if (!cur || !shown) return;
    for (const el of nav.current?.querySelectorAll<HTMLElement>('.bd-item') ?? [])
      if (el.dataset.frame === cur) el.scrollIntoView?.({ block: 'nearest' });
  }, [cur, shown]);

  if (!shown || !board || board.frames.length === 0) return null;
  const frames = board.frames;
  const states = pageStates(view.topic.frames, view.page);
  const video = isVideoBoard(board);

  return (
    <nav ref={nav} className="toc bd-list" aria-label={BOARD_TEXT.listLabel} onKeyDown={onKeyDown} onBlur={onBlur}>
      <SectionHead foldKey="tocFolded" label={BOARD_TEXT.listHead} count={frames.length} />
      <ul hidden={folded}>
        {frames.map((f, i) => {
          const here = i === selected;
          const state = stateOf(states, f.id);
          const slot = shownSlot(f, state);
          const status = video ? (state?.status ?? 'review') : null;
          const rev = slot.asset?.rev ?? 1;
          const open = marks?.get(f.id)?.open ?? 0;
          return (
            <li key={f.id} className={here ? 'toc-row cur' : 'toc-row'}>
              <button
                type="button"
                className="toc-item bd-item"
                data-lv="0"
                data-frame={f.id}
                data-status={frameStatus(marks?.get(f.id))}
                title={`${i + 1}. ${f.title}`}
                {...itemProps(i)}
                aria-current={here ? 'true' : undefined}
                aria-label={`${frameName(i + 1, f.title)}${status ? `（${FRAME_STATUS_TEXT[status]}）` : ''}${open ? `（未解決のコメント ${open} 件）` : ''}`}
                onClick={() => {
                  useBoardSel.getState().select(f.id, { reveal: true });
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、選んだら、しまう
                }}
              >
                <span className={`bd-lthumb ${ASPECT_CLASS[board.aspect]}`}>
                  <MediaThumb slug={view.slug} slot={slot} alt="" />
                  <span className="bd-no s" aria-hidden="true">
                    {i + 1}
                  </span>
                  <ListMark mark={marks?.get(f.id)} />
                  {rev > 1 ? (
                    <span className="bd-rev" title={revTitle(rev)} aria-hidden="true">
                      {revText(rev)}
                    </span>
                  ) : null}
                </span>
                <span className="t">
                  {f.title}
                  {status ? <ListState status={status} /> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

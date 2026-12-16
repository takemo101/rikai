// 左のフレーム一覧（F78）：ボードのページで、「見出し」（`Outline`）の位置に出る（フローの `CardList` と同じ置き場）。1 フレーム 1 行：縮小図（遅延読み込み）・番号の丸・題。押す（Enter）＝そのフレームを選ぶ（グリッドなら、見える所へ寄せる）。
// **キーボード**：Tab の止まりは 1 つ（`stopIndex`）・↑↓・Home・End でフレームの間（`frameNav.ts`）。部品の中の移動で、グローバルなショートカットではない。
// 順は、原本（AI が書いた順）。選んでいるフレーム・描いているボードは、`store/boardSel.ts`（本文の側と、このストアでつなぐ：本文の `board/` は、この部品を import しない）。
// 行の縮小図の上に、未解決のコメントの数の丸（未送信＝琥珀・送信済み＝青・解決済み＝灰）と「わからない」の札（BD2：`board/FrameBadge.tsx`。数は、`DocModel.boardFrames`〔`board/useBoardComments.ts` が書く〕から）。
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { frameStatus } from '../board/boardStatus';
import { ListMark } from '../board/FrameBadge';
import { FrameImage } from '../board/FrameImage';
import { assetSrcOfRef } from '../lib/assetUrl';
import { ASPECT_CLASS } from '../lib/boardNames';
import { BOARD_TEXT, frameName, revText } from '../lib/boardText';
import type { View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import { useDocFor } from '../store/doc';
import { useUi } from '../store/ui';
import { stopIndex } from './cardNav';
import { nextFrameIndex } from './frameNav';
import { SectionHead } from './SectionHead';

export function FrameList({ view }: { view: View }) {
  const shown = useBoardSel((s) => s.key === view.key);
  const board = useBoardSel((s) => s.board);
  const cur = useBoardSel((s) => s.cur);
  const marks = useDocFor(view)?.boardFrames;
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  const nav = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState<number | null>(null); // 一覧の中で、焦点のある項目（外にあるとき null）

  // いまのフレームの行が、一覧の外にあれば、見える所へ（足りない分だけ：動きなし）
  useEffect(() => {
    if (!cur || !shown) return;
    for (const el of nav.current?.querySelectorAll<HTMLElement>('.bd-item') ?? [])
      if (el.dataset.frame === cur) el.scrollIntoView?.({ block: 'nearest' });
  }, [cur, shown]);

  if (!shown || !board || board.frames.length === 0) return null;
  const frames = board.frames;
  const selected = frames.findIndex((f) => f.id === cur);
  const stop = stopIndex(focused, selected, frames.length);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const items = [...(nav.current?.querySelectorAll<HTMLElement>('.bd-item') ?? [])];
    const here = document.activeElement;
    const at = here instanceof HTMLElement ? items.indexOf(here) : -1;
    if (at < 0) return;
    const next = nextFrameIndex(e.nativeEvent, at, items.length);
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <nav
      ref={nav}
      className="toc bd-list"
      aria-label={BOARD_TEXT.listLabel}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); // 一覧の外へ出た
      }}
    >
      <SectionHead foldKey="tocFolded" label={BOARD_TEXT.listHead} count={frames.length} />
      <ul hidden={folded}>
        {frames.map((f, i) => {
          const here = i === selected;
          const rev = f.asset?.rev ?? 1;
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
                tabIndex={i === stop ? 0 : -1}
                aria-current={here ? 'true' : undefined}
                aria-label={`${frameName(i + 1, f.title)}${open ? `（未解決のコメント ${open} 件）` : ''}`}
                onFocus={() => setFocused(i)}
                onClick={() => {
                  useBoardSel.getState().select(f.id, { reveal: true });
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、選んだら、しまう
                }}
              >
                <span className={`bd-lthumb ${ASPECT_CLASS[board.aspect]}`}>
                  <FrameImage src={assetSrcOfRef(view.slug, f.image)} name={f.image} alt="" size={null} lazy quiet />
                  <span className="bd-no s" aria-hidden="true">
                    {i + 1}
                  </span>
                  <ListMark mark={marks?.get(f.id)} />
                  {rev > 1 ? (
                    <span className="bd-rev" title={`画像の版：${revText(rev)}`} aria-hidden="true">
                      {revText(rev)}
                    </span>
                  ) : null}
                </span>
                <span className="t">{f.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

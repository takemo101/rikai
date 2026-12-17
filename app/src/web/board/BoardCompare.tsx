// 比較（F78）：**そのフレームの、画像の版 2 つ**（既定：左＝1 つ前〔`asset.hist[0]`〕・右＝いまの画像）を、**重ねて**（仕切りを動かす：`clip-path: inset()`・アニメーションなし）または**並べて**見比べる（広い窓は左右・狭い窓〔≤760px〕は上下）。
// **前の画像は、ページの前の版を取らずに、`asset.hist` から**出す（画像の版は、ページの版と別：設計書 §2.4）。画像の版が 1 つのフレームは、「前の画像がありません」（← → は効く）。
// 仕切り：画像の上のつまみ（ドラッグ）と、操作帯の `input[type=range]`（キーボード：矢印で動かす。**フォーカスがスライダーにあるとき、← → は仕切りを動かし、フレームを移さない**：`boardNav`）。位置は、フレームごとに覚える（既定 50%）。
// 拡大縮小・移動は、2 枚が連動する（同じ世界の座標）。画像の版は、左右を、それぞれ選べる。コメントの印（BD2：読むだけ）は、選んだ画像と同じ名前の印だけを、その画像の上に描く（`BoardMarkLayer`：前の画像の上には、前の画像への印）。BD3 の描く層は、現在の画像の側（右）だけ。
import { Columns2, SquareSplitHorizontal } from 'lucide-react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { type ReactNode, useRef } from 'react';
import type { Board, BoardFrame } from '../../shared/board';
import { assetSrcOfRef } from '../lib/assetUrl';
import { BOARD_TEXT, revText } from '../lib/boardText';
import { cmpOf, posOf, useBoardSel } from '../store/boardSel';
import { BoardControls } from './BoardControls';
import { BoardMarkLayer } from './BoardMarkLayer';
import type { MarkEntry } from './boardThreads';
import { clipOf, compareNat, dividerAt, type Pic, pairOf, picsOf, SIDE_GAP } from './compareMath';
import { FrameCaption } from './FrameCaption';
import { FrameImage } from './FrameImage';
import { useMatchMedia } from './useMatchMedia';
import { useStageViewport } from './useStageViewport';
import { natOfFrame } from './viewport';

/** 並べる比較を、上下にする窓の幅（px 以下） */
const STACK_MAX_WIDTH = 760;

export function BoardCompare({
  slug,
  page,
  board,
  entries,
  onPickThread,
}: {
  slug: string;
  page: string;
  board: Board;
  /** フレームごとの、画像の上に描くコメントの印 */
  entries: ReadonlyMap<string, MarkEntry[]>;
  /** コメントを開く（右のパネルのカードを選ぶ・最大表示では、その場の浮かぶカード） */
  onPickThread: (tid: string) => void;
}) {
  const cur = useBoardSel((s) => s.cur);
  const cmp = useBoardSel((s) => s.cmp);
  const mode = useBoardSel((s) => s.cmpMode);
  const posMap = useBoardSel((s) => s.pos);
  const stacked = useMatchMedia(`(max-width: ${STACK_MAX_WIDTH}px)`);
  const i = Math.max(
    0,
    board.frames.findIndex((f) => f.id === cur),
  );
  const frame = board.frames[i] as BoardFrame; // ボードは、1 つ以上のフレームを持つ（検査済み）
  const pics = picsOf(frame);
  const pair = pairOf(pics, cmpOf(cmp, frame.id));
  const n = board.frames.length;
  const pos = posOf(posMap, frame.id);

  // 画像 1 枚の大きさ：右（いまの画像側）の大きさ。画像の大きさは、左右で、ふつう同じ。違えば、枠の中に収めて見せる（`object-fit: contain`）
  const one = pair?.right.w && pair.right.h ? { w: pair.right.w, h: pair.right.h } : natOfFrame(frame, board.aspect);
  const nat = compareNat(one, mode, stacked);
  const vpt = useStageViewport({
    nat,
    resetKey: `${frame.id}|${pair?.left.image ?? ''}|${pair?.right.image ?? ''}|${mode}|${stacked}`,
    page,
  });
  const step = (dir: 'prev' | 'next'): void => useBoardSel.getState().step(dir);
  const drag = useRef<number | null>(null);

  const onDividerDown = (e: ReactPointerEvent): void => {
    if (e.button !== 0) return;
    e.stopPropagation(); // 窓の移動（ドラッグ）にしない
    drag.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    move(e.clientX);
  };
  const move = (clientX: number): void => {
    const r = vpt.world.current?.getBoundingClientRect();
    if (r) useBoardSel.getState().setPos(frame.id, dividerAt(clientX, r));
  };
  const onDividerMove = (e: ReactPointerEvent): void => {
    if (drag.current === e.pointerId) move(e.clientX);
  };
  const onDividerUp = (e: ReactPointerEvent): void => {
    if (drag.current !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const layer = (p: Pic): ReactNode => (
    <>
      <FrameImage
        src={assetSrcOfRef(slug, p.image)}
        name={p.image}
        alt={`${frame.title}（${revText(p.rev ?? 1)}）`}
        size={p.w && p.h ? { w: p.w, h: p.h } : null}
      />
      <BoardMarkLayer
        entries={entries.get(frame.id)}
        image={p.image}
        size={p.w && p.h ? { w: p.w, h: p.h } : one}
        frame={one}
        onPick={onPickThread}
      />
    </>
  );
  const tag = (p: Pic, side: 'l' | 'r'): ReactNode => (
    <span className={`bd-vtag ${side}`}>
      {revText(p.rev ?? 1)}
      {p.current ? <span className="x">（最新）</span> : null}
    </span>
  );

  let inner: ReactNode;
  if (!pair) {
    const to = board.frames.find((f) => picsOf(f).length > 1);
    inner = (
      <div className="bd-emptymsg">
        <p>
          <b>{BOARD_TEXT.cmpNone}</b>
        </p>
        <p>{BOARD_TEXT.cmpNoneHint}</p>
        {to ? (
          <button type="button" className="ghost small" onClick={() => useBoardSel.getState().select(to.id)}>
            {BOARD_TEXT.cmpGoto}
          </button>
        ) : null}
      </div>
    );
  } else if (mode === 'slider') {
    const { left, right } = pair;
    inner = (
      <div
        ref={vpt.world}
        className="bd-world bd-cmp"
        data-cmp="slider"
        data-frame={frame.id}
        style={{ width: nat.w, height: nat.h }}
      >
        <div className="bd-layer">{layer(right)}</div>
        <div className="bd-layer top" style={{ clipPath: clipOf(pos) }} data-layer="left">
          {layer(left)}
        </div>
        {tag(left, 'l')}
        {tag(right, 'r')}
        <div
          className="bd-div"
          data-divider=""
          style={{ left: `${pos * 100}%` }}
          onPointerDown={onDividerDown}
          onPointerMove={onDividerMove}
          onPointerUp={onDividerUp}
          onPointerCancel={onDividerUp}
        >
          <span className="grip" aria-hidden="true">
            <SquareSplitHorizontal />
          </span>
        </div>
      </div>
    );
  } else {
    const { left, right } = pair;
    inner = (
      <div
        ref={vpt.world}
        className="bd-world bd-cmp"
        data-cmp="side"
        data-frame={frame.id}
        style={{ width: nat.w, height: nat.h }}
      >
        <div className="bd-pane" data-pane="left" style={{ width: one.w, height: one.h }}>
          {layer(left)}
          {tag(left, 'l')}
        </div>
        <div
          className="bd-pane"
          data-pane="right"
          style={{ width: one.w, height: one.h, ...(stacked ? { top: one.h + SIDE_GAP } : { left: one.w + SIDE_GAP }) }}
        >
          {layer(right)}
          {tag(right, 'l')}
        </div>
      </div>
    );
  }

  const options = () =>
    [...pics].reverse().map((p) => (
      <option key={p.image} value={p.rev ?? 1}>
        {revText(p.rev ?? 1)}
        {p.current ? '（最新）' : ''}
      </option>
    ));

  return (
    <div className="bd-stage bd-compare" data-mode="compare">
      {/* biome-ignore lint/a11y/useSemanticElements: 画像の窓（ドラッグで移動・ホイールで拡大縮小・ダブルクリックで全体 ↔ 等倍）。名前を持つ入れ物（`fieldset` は、枠線・余白の、既定の見た目を持つ）。キーボードは、操作帯のボタン・スライダー・← → */}
      <div
        ref={vpt.vp}
        className={pair ? 'bd-vp' : 'bd-vp bd-empty'}
        role="group"
        aria-label={BOARD_TEXT.compareLabel}
        data-zoomed="false"
        {...vpt.handlers}
      >
        {inner}
      </div>
      <BoardControls
        i={i}
        n={n}
        pct={vpt.pct}
        onZoomIn={vpt.zoomIn}
        onZoomOut={vpt.zoomOut}
        onFit={vpt.fit}
        onPrev={() => step('prev')}
        onNext={() => step('next')}
        onJump={(f) => {
          const to = board.frames[Math.min(n - 1, Math.max(0, Math.floor(f * n)))];
          if (to) useBoardSel.getState().select(to.id);
        }}
      >
        {pair ? (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: 操作帯の中の、ボタンの組（fieldset は、枠線・余白の、既定の見た目を持つ） */}
            <span className="bd-vseg" role="group" aria-label={BOARD_TEXT.cmpMode}>
              <button
                type="button"
                className="iconbtn"
                aria-pressed={mode === 'slider'}
                title={BOARD_TEXT.cmpSlider}
                aria-label={BOARD_TEXT.cmpSlider}
                onClick={() => useBoardSel.getState().setCmpMode('slider')}
              >
                <SquareSplitHorizontal aria-hidden="true" focusable="false" />
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-pressed={mode === 'side'}
                title={BOARD_TEXT.cmpSide}
                aria-label={BOARD_TEXT.cmpSide}
                onClick={() => useBoardSel.getState().setCmpMode('side')}
              >
                <Columns2 aria-hidden="true" focusable="false" />
              </button>
            </span>
            <select
              className="bd-sel"
              aria-label={BOARD_TEXT.cmpLeft}
              value={pair.left.rev ?? 1}
              onChange={(e) => useBoardSel.getState().setCmp(frame.id, 'left', Number(e.target.value))}
            >
              {options()}
            </select>
            <select
              className="bd-sel"
              aria-label={BOARD_TEXT.cmpRight}
              value={pair.right.rev ?? 1}
              onChange={(e) => useBoardSel.getState().setCmp(frame.id, 'right', Number(e.target.value))}
            >
              {options()}
            </select>
            {mode === 'slider' ? (
              <input
                type="range"
                className="bd-range"
                min={0}
                max={100}
                step={1}
                value={Math.round(pos * 100)}
                aria-label={BOARD_TEXT.cmpDivider}
                onChange={(e) => useBoardSel.getState().setPos(frame.id, Number(e.target.value) / 100)}
              />
            ) : null}
          </>
        ) : null}
      </BoardControls>
      <FrameCaption frame={frame} n={i + 1} rev={null} compare />
    </div>
  );
}

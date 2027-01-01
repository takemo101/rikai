// ストリップ・フォーカス（書き込み）の舞台（F78）：窓（`.bd-vp`）に、大きな 1 枚（`.bd-world`：`transform` だけで動く）・その下に操作帯（◀ ▶・進み具合・画像の版・拡大縮小）・解説欄・（ストリップだけ）フィルムの帯。
// **ストリップとフォーカスは、同じ部品**（同じ場所に描く：切り替えても、拡大縮小・移動の姿勢を保つ）。フォーカス（`mode='draw'`）だけ、道具の帯と描く層を足す。
// 拡大縮小・移動は、`useStageViewport`（純粋な計算：`viewport.ts`・`lib/zoom.ts`）。フレームを移ると、全体に戻る。画像の版（`v1`・`v2`）は、`asset.hist` から（`compareMath.picsOf`）：ストリップ・フォーカスで、前の画像も見られる。
// 画像の上（`.bd-world` の中。`FrameImage` の次）に、印の層：コメントの印・番号の丸（読むだけ：`BoardMarkLayer`）・その次に、書き込みの描く層（道具・描いている線：`BoardDrawLayer`）。
// 書き込み（`mode='draw'`）：窓の上に、道具の帯（`BoardToolbar`）。道具が「選択」以外のとき、窓のドラッグ移動・ダブルクリックは止める（描く：`useStageViewport` の `drag`）。**描けるのは、いまの画像・最新版・開いているトピックだけ**（過去の画像・終了したトピックでは、帯を無効にして理由を出す）。丸・印は、`--fz`・`--fr`（`useStageViewport`）で、画面の上で一定の大きさにする。
// 見せている画像（`pic`：いまの画像か、前の画像〔v1〕）と同じ名前のコメントの印だけを描く（`BoardMarkLayer`）：前の画像を選ぶと、前の画像への印が出る。フレームのコメントの札は、窓の右上（押すと、最初のコメントを開く）。

import { useMemo, useState } from 'react';
import type { Board } from '../../shared/board';
import type { Thread } from '../../shared/types';
import { assetSrcOfRef } from '../lib/assetUrl';
import { BOARD_TEXT, revTitle } from '../lib/boardText';
import { useBoardDraw } from '../store/boardDraw';
import { useBoardSel, useCurFrame, verOf } from '../store/boardSel';
import type { BoardFrameMark } from '../store/doc';
import { useUi } from '../store/ui';
import { BoardControls } from './BoardControls';
import { BoardMarkLayer } from './BoardMarkLayer';
import { BoardStrip } from './BoardStrip';
import type { FrameChange } from './boardChanges';
import { frameRef } from './boardRef';
import type { MarkEntry } from './boardThreads';
import { jumpIndex, type Pic, picOf, picRevText, picsOf } from './compareMath';
import { BoardDrawLayer } from './draw/BoardDrawLayer';
import { BoardToolbar } from './draw/BoardToolbar';
import { DRAW_TEXT } from './draw/drawText';
import { FrameBadge } from './FrameBadge';
import { FrameCaption } from './FrameCaption';
import { FrameImage } from './FrameImage';
import { RegionButton, RegionShot } from './RegionShot';
import { useStageViewport } from './useStageViewport';
import { natOfFrame } from './viewport';

export function BoardStage({
  slug,
  page,
  board,
  mode,
  marks,
  entries,
  onPickThread,
  changes,
  ask,
  pageName,
  threads,
  drawState,
}: {
  /** 変更を重ねているときの、コマごとの印 */
  changes?: ReadonlyMap<string, FrameChange> | undefined;
  ask: ((ref: string) => void) | null;
  slug: string;
  /** `slug/page`（姿勢の覚え） */
  page: string;
  board: Board;
  mode: 'strip' | 'draw';
  /** フレームごとのコメントの札 */
  marks: ReadonlyMap<string, BoardFrameMark>;
  /** フレームごとの、画像の上に描くコメントの印 */
  entries: ReadonlyMap<string, MarkEntry[]>;
  /** コメントを開く（右のパネルのカードを選ぶ・最大表示では、その場の浮かぶカード） */
  onPickThread: (tid: string) => void;
  /** ページの名前（`view.page`：印の付け先・上限の数え方） */
  pageName: string;
  /** トピックの、すべてのスレッド（印の数の上限・消しゴムの対象） */
  threads: readonly Thread[];
  /** 書き込める状態か：`ok`＝書ける・`readOnly`＝終了したトピック・`old`＝最新版でない */
  drawState: 'ok' | 'readOnly' | 'old';
}) {
  const cur = useBoardSel((s) => s.cur);
  const ver = useBoardSel((s) => s.ver);
  const pending = useUi((s) => s.composer?.anchor.board?.frame.id === cur);
  const { i, frame, n } = useCurFrame(board);
  const pics = picsOf(frame);
  const pic: Pic = picOf(pics, verOf(ver, frame.id));
  const nat = pic.w && pic.h ? { w: pic.w, h: pic.h } : natOfFrame(frame, board.aspect);
  const tool = useBoardDraw((s) => s.tool);
  const drawing = mode === 'draw';
  const blocked =
    drawState === 'readOnly'
      ? DRAW_TEXT.cannotRead
      : drawState === 'old'
        ? DRAW_TEXT.cannotLatest
        : pic.current
          ? null
          : DRAW_TEXT.cannotOlder;
  const ctx = useMemo(
    () => ({ page: pageName, frame, n: i + 1, image: frame.image, threads }),
    [pageName, frame, i, threads],
  );
  const vpt = useStageViewport({
    nat,
    resetKey: `${frame.id}|${pic.image}`,
    page,
    drag: !(drawing && !blocked && tool !== 'select'),
  });
  const step = (dir: 'prev' | 'next'): void => useBoardSel.getState().step(dir);
  // 「範囲を選ぶ」：選んでいるコマ（移ると解ける）。ストリップは、書き込みの表示に切り替える（印の入力欄は、そこでしか開いていられない）
  const picKey = `${frame.id}|${pic.image}`;
  const [regionKey, setRegionKey] = useState<string | null>(null);
  const selecting = regionKey === picKey && !blocked;
  const toggleRegion = (): void => {
    if (selecting) {
      setRegionKey(null);
      return;
    }
    useBoardDraw.getState().setTool('select');
    if (!drawing) useBoardSel.getState().open(frame.id, 'draw');
    setRegionKey(picKey);
  };
  const region = !blocked ? <RegionButton selecting={selecting} onClick={toggleRegion} /> : null;

  return (
    <div className="bd-stage" data-mode={mode}>
      {drawing ? (
        <BoardToolbar slug={slug} ctx={ctx} entries={entries.get(frame.id)} blocked={blocked} region={region} />
      ) : null}
      {/* biome-ignore lint/a11y/useSemanticElements: 画像の窓（ドラッグで移動・ホイールで拡大縮小・ダブルクリックで全体 ↔ 等倍）。名前を持つ入れ物（`fieldset` は、枠線・余白の、既定の見た目を持つ）。キーボードは、操作帯のボタンと ← → */}
      <div
        ref={vpt.vp}
        className="bd-vp"
        role="group"
        aria-label={BOARD_TEXT.stageLabel}
        data-zoomed="false"
        {...vpt.handlers}
      >
        <div
          ref={vpt.world}
          className={pending ? 'bd-world pending' : 'bd-world'}
          data-frame={frame.id}
          style={{ width: nat.w, height: nat.h }}
        >
          <FrameImage
            src={assetSrcOfRef(slug, pic.image)}
            name={pic.image}
            alt={frame.title}
            size={pic.w && pic.h ? { w: pic.w, h: pic.h } : null}
          />
          <BoardMarkLayer entries={entries.get(frame.id)} image={pic.image} size={nat} onPick={onPickThread} />
          {drawing && !blocked ? (
            <BoardDrawLayer slug={slug} ctx={ctx} nat={nat} entries={entries.get(frame.id)} />
          ) : null}
        </div>
        <FrameBadge mark={marks.get(frame.id)} onOpen={onPickThread} />
        {selecting ? <RegionShot key={picKey} world={vpt.world} ctx={ctx} onDone={() => setRegionKey(null)} /> : null}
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
          const to = board.frames[jumpIndex(f, n)];
          if (to) useBoardSel.getState().select(to.id);
        }}
      >
        {pics.length > 1 ? (
          // biome-ignore lint/a11y/useSemanticElements: 操作帯の中の、ボタンの組（fieldset は、枠線・余白の、既定の見た目を持つ）
          <span className="bd-vseg" role="group" aria-label={BOARD_TEXT.versions}>
            {[...pics].reverse().map((p) => (
              <button
                type="button"
                key={p.image}
                aria-pressed={p.image === pic.image}
                title={`${revTitle(p.rev ?? 1)}${p.current ? '（最新）' : ''}`}
                onClick={() => useBoardSel.getState().setVer(frame.id, p.current ? null : p.rev)}
              >
                {picRevText(p)}
              </button>
            ))}
          </span>
        ) : null}
        {drawing ? null : region}
      </BoardControls>
      <FrameCaption
        frame={frame}
        n={i + 1}
        rev={pics.length > 1 ? (pic.rev ?? 1) : null}
        vp={vpt.vp}
        diff={changes?.get(frame.id)}
        onAsk={ask ? () => ask(frameRef(board, frame.id) as string) : undefined}
      />
      {mode === 'strip' ? <BoardStrip slug={slug} board={board} marks={marks} /> : null}
    </div>
  );
}

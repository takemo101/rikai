// テイク・版の 2 つ並べ比較（F86）：動画を見せているフレームの比較。テイクがあれば A と B（各テイクの現在の版）・無ければ版（`hist`：静止画も混ざる）の左右の選び（`boardSel.cmp`：画像の比較と同じ）。
// 再生は `useDeck` の 2 本同期（消音・コマは左の動画の fps・尺は長いほう）。静止画の版は、動画と並べて、そのまま見せる。
// 読むだけ：印は、止まっていて、その素材が印のコマのときだけ出す。コメント・書き込みは詳細で。「採用」は `frameState`（`status: adopted`）。
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { type CSSProperties, useRef } from 'react';
import type { Board, BoardFrame } from '../../../shared/board';
import { shownSlot, slotsOf } from '../../../shared/boardMedia';
import type { FrameState, Thread } from '../../../shared/types';
import { useMutations } from '../../api/mutations';
import { assetSrcOfRef } from '../../lib/assetUrl';
import { BOARD_TEXT, posText } from '../../lib/boardText';
import type { View } from '../../lib/view';
import { cmpOf, useBoardSel } from '../../store/boardSel';
import { toast } from '../../store/ui';
import { useVideoSel, videoScope } from '../../store/videoSel';
import { BoardMarkLayer } from '../BoardMarkLayer';
import type { MarkEntry } from '../boardThreads';
import { type Pic, pairOf, picRevText, picsOf } from '../compareMath';
import { FrameCaption } from '../FrameCaption';
import { FrameImage } from '../FrameImage';
import { natOfFrame } from '../viewport';
import { adoptedToast, COMPARE_TEXT, gotoText } from './compareText';
import { takeText } from './playerText';
import { Timeline } from './Timeline';
import { Transport } from './Transport';
import { comaTime, type DeckClip, useDeck } from './useDeck';
import { VideoFrame } from './VideoFrame';

export interface VideoCompareProps {
  view: View;
  board: Board;
  frame: BoardFrame;
  /** 位置（0 から）・フレームの数 */
  i: number;
  n: number;
  state: FrameState | undefined;
  /** フレームごとの、画像の上に描くコメントの印 */
  entries: ReadonlyMap<string, MarkEntry[]>;
  onPickThread: (tid: string) => void;
}

/** 並べる 1 つ */
interface Side {
  /** 見出し（テイクの名前・版） */
  label: string;
  pic: Pic;
  /** 動画で、素材の情報（fps・コマ数）があるときだけ */
  media: { w: number; h: number; fps: number; frames: number } | null;
  /** テイクの id（テイクの比較だけ） */
  take?: string;
}

const sideOf = (label: string, pic: Pic, take?: string): Side => ({
  label,
  pic,
  take,
  media:
    pic.video?.fps && pic.video.frames && pic.w && pic.h
      ? { fps: pic.video.fps, frames: pic.video.frames, w: pic.w, h: pic.h }
      : null,
});

const versionLabel = (p: Pic): string =>
  `${picRevText(p)}${p.video ? '' : `（${COMPARE_TEXT.still}）`}${p.current ? '（最新）' : ''}`;

/** 比べる相手があるシーンか */
const comparable = (frame: BoardFrame): boolean => !!frame.takes || picsOf(frame).length > 1;

export function VideoCompare({ view, board, frame, i, n, state, entries, onPickThread }: VideoCompareProps) {
  const cmp = useBoardSel((s) => s.cmp);
  const scope = videoScope(`${view.slug}/${view.page}`, frame.id);
  const locked = state?.status === 'adopted';
  const shown = shownSlot(frame, state);
  // 版の一覧は、状態を見ない（採用が前の版でも、いまの版と比べられる）
  const pics = picsOf(frame);
  const pair = frame.takes ? null : pairOf(pics, cmpOf(cmp, frame.id));
  const sides: Side[] = frame.takes
    ? slotsOf(frame).map((s) => {
        // 採用が、このテイクの前の版なら、その版を出す
        const slot = locked && s.take === shown.take ? shown : s;
        const a = slot.asset;
        return sideOf(
          takeText(s.take as string),
          {
            image: slot.name,
            rev: a?.rev ?? null,
            w: a?.w ?? null,
            h: a?.h ?? null,
            current: slot === s,
            video: { fps: a?.fps, frames: a?.frames },
          },
          s.take,
        );
      })
    : pair
      ? [sideOf(versionLabel(pair.left), pair.left), sideOf(versionLabel(pair.right), pair.right)]
      : [];

  const left = useRef<HTMLVideoElement>(null);
  const right = useRef<HTMLVideoElement>(null);
  const clips: DeckClip[] = sides.flatMap((s, k) =>
    s.media
      ? [
          {
            ref: k === 0 ? left : right,
            src: assetSrcOfRef(view.slug, s.pic.image),
            fps: s.media.fps,
            frames: s.media.frames,
          },
        ]
      : [],
  );
  useDeck({ scope, clips, silent: true });
  // 帯と時刻は、左の動画の fps・長いほうの尺（`useDeck` と同じ数え方）
  const fps = clips[0]?.fps;
  const total = fps ? Math.max(...clips.map((c) => Math.round((c.frames / c.fps) * fps))) : 0;

  const screen = useRef<HTMLDivElement>(null);
  const { frameState } = useMutations();
  const writable = view.isLatest && !view.readOnly;
  const adopt = (side: Side): void => {
    useVideoSel.getState().pause();
    void frameState(
      {
        topic: view.slug,
        page: view.page,
        version: view.version,
        frame: frame.id,
        status: 'adopted',
        ...(side.take === undefined ? { media: side.pic.image } : { take: side.take }),
      },
      { onOk: () => toast(adoptedToast(side.label)) },
    );
  };
  const select = (id: string): void => useBoardSel.getState().select(id);
  const step = (dir: 'prev' | 'next'): void => useBoardSel.getState().step(dir);
  const fallback = natOfFrame(frame, board.aspect);

  return (
    <div className="bd-stage vd-compare" data-mode="compare">
      <div className="vd-cmp-head">
        <b>
          {i + 1}. {frame.title}
        </b>
        <span className="bd-chip" data-chip="status">
          {COMPARE_TEXT.statuses[state?.status ?? 'review']}
        </span>
      </div>
      {locked ? (
        <div className="vd-cmp-lock">
          <Lock aria-hidden="true" focusable="false" />
          {COMPARE_TEXT.locked}
        </div>
      ) : null}
      {sides.length ? (
        <div ref={screen} className="vd-screen">
          {/* biome-ignore lint/a11y/useSemanticElements: 2 つ並べる窓（名前を持つ入れ物） */}
          <div className="vd-cmp-box" role="group" aria-label={COMPARE_TEXT.label}>
            <div className="vd-panes">
              {sides.map((s, k) => {
                const using = s.pic.image === shown.name && (s.take === undefined || s.take === shown.take);
                const nat = s.pic.w && s.pic.h ? { w: s.pic.w, h: s.pic.h } : fallback;
                return (
                  <div
                    className={locked && using ? 'vd-pane adopted' : 'vd-pane'}
                    // biome-ignore lint/suspicious/noArrayIndexKey: 左右の 2 つは、位置が意味
                    key={k}
                    data-pane={k === 0 ? 'left' : 'right'}
                    data-media={s.pic.image}
                  >
                    <div className="vd-pane-head">
                      {pair ? (
                        <select
                          className="bd-sel"
                          aria-label={k === 0 ? BOARD_TEXT.cmpLeft : BOARD_TEXT.cmpRight}
                          value={s.pic.rev ?? 1}
                          onChange={(e) =>
                            useBoardSel.getState().setCmp(frame.id, k === 0 ? 'left' : 'right', Number(e.target.value))
                          }
                        >
                          {[...pics].reverse().map((p) => (
                            <option key={p.image} value={p.rev ?? 1}>
                              {versionLabel(p)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <b>{s.label}</b>
                      )}
                      {using ? (
                        <span className={locked ? 'bd-chip acc' : 'bd-chip'} data-chip="using">
                          {locked ? COMPARE_TEXT.adopted : COMPARE_TEXT.inUse}
                        </span>
                      ) : null}
                    </div>
                    <div className="vd-pane-vp">
                      <div
                        className="vd-pane-world"
                        style={{ aspectRatio: `${nat.w} / ${nat.h}`, '--ar': nat.w / nat.h } as CSSProperties}
                      >
                        {s.pic.video ? (
                          <VideoFrame
                            videoRef={k === 0 ? left : right}
                            src={assetSrcOfRef(view.slug, s.pic.image)}
                            name={s.pic.image}
                            alt={`${frame.title}（${s.label}）`}
                            expect={s.media}
                          />
                        ) : (
                          <FrameImage
                            src={assetSrcOfRef(view.slug, s.pic.image)}
                            name={s.pic.image}
                            alt={`${frame.title}（${s.label}）`}
                            size={s.pic.w && s.pic.h ? nat : null}
                          />
                        )}
                        <PaneMarks
                          entries={entries.get(frame.id)}
                          threads={view.topic.threads}
                          image={s.pic.image}
                          size={nat}
                          video={s.media}
                          fps={fps}
                          onPick={onPickThread}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      className="primary small vd-adopt"
                      disabled={locked || !writable}
                      onClick={() => adopt(s)}
                    >
                      {s.take === undefined ? COMPARE_TEXT.adoptVersion : COMPARE_TEXT.adoptTake}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          {fps ? (
            <>
              <Timeline
                readOnly
                frames={total}
                fps={fps}
                ctx={{
                  frameId: frame.id,
                  media: (sides[0] as Side).pic.image,
                  pageName: view.page,
                  threads: view.topic.threads,
                  onPickThread,
                }}
              />
              <Transport frames={total} fps={fps} screen={screen} silent />
            </>
          ) : null}
        </div>
      ) : (
        <div className="bd-emptymsg">
          <p>
            <b>{COMPARE_TEXT.none}</b>
          </p>
          {board.frames.map((f, k) =>
            comparable(f) ? (
              <button type="button" className="ghost small" key={f.id} onClick={() => select(f.id)}>
                {gotoText(k + 1)}
              </button>
            ) : null,
          )}
        </div>
      )}
      <div className="bd-controls" role="toolbar" aria-label={BOARD_TEXT.controlsLabel}>
        <button
          type="button"
          className="iconbtn"
          title={BOARD_TEXT.prev}
          aria-label={BOARD_TEXT.prev}
          disabled={i <= 0}
          onClick={() => step('prev')}
        >
          <ChevronLeft aria-hidden="true" focusable="false" />
        </button>
        <span className="bd-pos" data-pos="">
          {posText(i, n)}
        </span>
        <button
          type="button"
          className="iconbtn"
          title={BOARD_TEXT.next}
          aria-label={BOARD_TEXT.next}
          disabled={i >= n - 1}
          onClick={() => step('next')}
        >
          <ChevronRight aria-hidden="true" focusable="false" />
        </button>
      </div>
      <FrameCaption frame={frame} n={i + 1} rev={null} compare={!!frame.change} vp={screen} />
    </div>
  );
}

/** 素材の上の、コメントの印（読むだけ）：静止画はいつでも・動画は、止まっていて、その素材が印のコマのときだけ */
function PaneMarks({
  entries,
  threads,
  image,
  size,
  video,
  fps,
  onPick,
}: {
  entries: readonly MarkEntry[] | undefined;
  threads: readonly Thread[];
  image: string;
  size: { w: number; h: number };
  video: Side['media'];
  /** 表示中のコマを数える fps（左の動画） */
  fps: number | undefined;
  onPick: (tid: string) => void;
}) {
  // 再生中は -1（どのコマの印とも合わない）。このペインの動画のコマ番号に直す（短い動画は最後のコマで止まる）
  const coma = useVideoSel((s) =>
    !video || !fps
      ? null
      : s.playing
        ? -1
        : Math.floor(comaTime((s.frame + 0.5) / fps, video.fps, video.frames) * video.fps),
  );
  const list =
    coma === null
      ? entries
      : entries?.filter((e) => {
          const at = threads.find((t) => t.id === e.tid)?.anchor?.board?.at;
          return !!at && (at.mark ?? at.from) === coma;
        });
  return <BoardMarkLayer entries={list} image={image} size={size} onPick={onPick} />;
}

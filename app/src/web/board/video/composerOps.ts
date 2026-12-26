// 時刻と区間（F83）の、ストアをまたぐ操作：詳細の画面がいま見せているもの（`videoDetail`）・入力欄を開く・区間を置く／外す・空の欄を閉じる・タイムラインのドラッグを戻す。
// **区間の値は `ui.composer.anchor.board.at` だけが持つ**（二重に持たない）。
import type { Board, BoardFrame } from '../../../shared/board';
import { hasMarks } from '../../../shared/boardMarks';
import { isVideoBoard, refMedia } from '../../../shared/boardMedia';
import type { FrameState } from '../../../shared/types';
import type { View } from '../../lib/view';
import { useBoardSel, verOf } from '../../store/boardSel';
import { useUi } from '../../store/ui';
import { useVideoSel, videoScope } from '../../store/videoSel';
import { picOf, picsOf } from '../compareMath';
import { pageStates, stateOf } from './frameStates';
import { canAttach, timeAnchor, withoutRange, withRange } from './timeAnchor';

export interface VideoDetail {
  mode: string;
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  state: FrameState | undefined;
  /** 表示中の素材の名前（版の選びを含む） */
  media: string;
  video: boolean;
  fps: number | undefined;
  /** 表示中の素材に、コメントを付けられるか */
  canComment: boolean;
}

/** 動画ボードの、いまのフレーム（画像ボード・ボードがないときは null） */
export function detailOf(
  board: Board | null,
  mode: string,
  cur: string | null,
  ver: Record<string, number>,
  view: View,
): VideoDetail | null {
  if (!board || !isVideoBoard(board)) return null;
  const i = Math.max(
    0,
    board.frames.findIndex((f) => f.id === cur),
  );
  const frame = board.frames[i];
  if (!frame) return null;
  const state = stateOf(pageStates(view.topic.frames, view.page), frame.id);
  const pic = picOf(picsOf(frame, state), state?.status === 'adopted' ? null : verOf(ver, frame.id));
  return {
    mode,
    frame,
    n: i + 1,
    state,
    media: pic.image,
    video: !!pic.video,
    fps: pic.video?.fps,
    canComment: pic.current && canAttach(frame, pic.image),
  };
}

/** `detailOf` の、いま（描き直しを購読しない） */
export function detailNow(view: View): VideoDetail | null {
  const s = useBoardSel.getState();
  return detailOf(s.key === view.key ? s.board : null, s.view, s.cur, s.ver, view);
}

export function useVideoDetail(view: View): VideoDetail | null {
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const mode = useBoardSel((s) => s.view);
  const cur = useBoardSel((s) => s.cur);
  const ver = useBoardSel((s) => s.ver);
  return detailOf(board, mode, cur, ver, view);
}

/** 一時停止して、いまのコマ（動画）か素材（静止画）への入力欄を開く。付けられないときは false */
export function openTimeComposer(view: View, noFocus = false): boolean {
  const d = detailNow(view);
  if (!d?.canComment) return false;
  useVideoSel.getState().pause();
  const { scope, frame } = useVideoSel.getState();
  // 再生の位置の持ち主が違えば（まだ再生がなければ）、先頭のコマ
  const at =
    d.video && d.fps ? { from: scope === videoScope(`${view.slug}/${view.page}`, d.frame.id) ? frame : 0 } : undefined;
  return useUi.getState().startComposer(timeAnchor(d.frame, d.n, d.state, at), undefined, noFocus);
}

/** 区間を置く：同じフレーム・素材の欄があれば `at` だけを差し替え、なければ（フォーカスを移さず）開く */
export function setRange(view: View, from: number, to: number): void {
  const d = detailNow(view);
  if (!d?.canComment) return;
  const ui = useUi.getState();
  const c = ui.composer;
  const ref = c?.anchor.board;
  if (c && ref && ref.frame.id === d.frame.id && refMedia(ref.frame) === d.media) {
    const at = withRange(ref.at, from, to, !!ref.marks?.length);
    ui.setComposerAnchor(c.id, { ...c.anchor, board: { ...ref, at } });
  } else ui.startComposer(timeAnchor(d.frame, d.n, d.state, { from, to }), undefined, true);
}

/** いまの入力欄を覚える：返り値を呼ぶと、戻す（タイムラインのドラッグの取り消し。書きかけの文は残す） */
export function saveComposer(): () => void {
  const before = useUi.getState().composer;
  return () => {
    const ui = useUi.getState();
    if (!before) ui.dropComposerTarget();
    else if (ui.composer?.id === before.id) ui.setComposerAnchor(before.id, before.anchor);
    else ui.startComposer(before.anchor, before.frameMeta, true);
  };
}

/** 時刻の欄で、文・画像・区間・印が何もない（閉じてよい） */
export function isDrained(s: ReturnType<typeof useUi.getState>): boolean {
  const ref = s.composer?.anchor.board;
  return (
    !!ref?.at &&
    ref.at.to === undefined &&
    !hasMarks(s.composer?.anchor) &&
    !s.drafts.composer.trim() &&
    !(s.drafts.imgs.composer ?? []).length &&
    !s.uploadingBy.composer
  );
}

export function closeIfDrained(): void {
  const s = useUi.getState();
  if (isDrained(s)) s.closeComposer();
}

/** 入力欄の区間を外す（文も印もなければ、閉じる）。区間がなければ false */
export function clearRange(): boolean {
  const ui = useUi.getState();
  const c = ui.composer;
  const ref = c?.anchor.board;
  if (!c || ref?.at?.to === undefined) return false;
  const at = withoutRange(ref.at, !!ref.marks?.length);
  ui.setComposerAnchor(c.id, { ...c.anchor, board: { ...ref, at } });
  closeIfDrained();
  return true;
}

let cancelDrag: (() => void) | null = null;

/** タイムラインが、区間のドラッグ中の「元に戻す」を登録する（終わったら null） */
export function setTimelineCancel(fn: (() => void) | null): void {
  cancelDrag = fn;
}

/** Esc：区間のドラッグ中なら、元に戻して true */
export function cancelTimelineDrag(): boolean {
  const fn = cancelDrag;
  cancelDrag = null;
  fn?.();
  return !!fn;
}

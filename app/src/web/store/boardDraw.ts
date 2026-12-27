// ボードの書き込み（F79）の、画面の状態の置き場（Zustand）：道具・色・太さ・「元に戻す／やり直す」の履歴。**書き込みは、このファイルの関数だけ**（`boardSel.ts` と同じ流儀）。
// 描いた印は、**入力欄の対象（`ui.composer.anchor.board.marks`）が持つ**（組＝1 つのコメントになる印）：描くたびに、入力欄を開く（開いていれば、足す）。保存は、「コメントする」「印だけ」「前の印にまとめる」で、サーバーへ（`board/draw/MarkComposer.tsx`）。
// 「元に戻す／やり直す」は、**コメントにする前の組**だけ（コメントにしたあとは、`UndoStrip`〔削除の取り消し〕・消しゴム）：履歴は、組の印の配列のスナップショット（上限 60）。組を空に戻すと、入力欄を閉じる（書きかけの文は、残す）。
// 組に足せる上限は、`board/draw/tools.ts` の `limitOf`（サーバーと同じ定数）。読むのは `board/` の純粋な計算（向き：store → board。`board/` は値で `store/boardDraw` を読むが、循環しない）。**付箋ピンの文は、組の中の印が持つ**（`text`）：入力カードの欄で入れる（空のままは、送れない）。
import { create } from 'zustand';
import type { BoardFrame } from '../../shared/board';
import { markFrameOf, refMedia } from '../../shared/boardMedia';
import type { BoardMark, BoardMarkColor, BoardMarkWidth, FrameState, Thread } from '../../shared/types';
import { type DrawTool, groupOf, type LimitReason, limitOf, markCountOnFrame, marksAnchor } from '../board/draw/tools';
import { withRange } from '../board/video/timeAnchor';
import { COMPOSER_IMG_KEY } from './slices/composer';
import { useUi } from './ui';

/** 履歴の長さの上限 */
export const HISTORY_MAX = 60;

/** 描いているフレーム（画像の名前つき：印の付け先の鍵） */
export interface FrameCtx {
  /** ページの名前（`view.page`） */
  page: string;
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  /** 描いている画像の名前（いまの画像） */
  image: string;
  /** トピックの、すべてのスレッド（印の数の上限を数える） */
  threads: readonly Thread[];
  /** このフレームの、人の状態（テイク） */
  state?: FrameState | undefined;
  /** 動画を描いている */
  video?: boolean;
  /** 動画の、描くコマ（一時停止中の表示のコマ）。再生中・画像は undefined */
  coma?: number | undefined;
}

interface History {
  /** 履歴が属する入力欄（`composer.id`）。組が空に戻って、入力欄を閉じたあとは null（やり直すと、開き直す） */
  cid: number | null;
  /** 履歴が属するフレーム・画像・コマ（`page\0frame\0image\0coma`） */
  key: string | null;
  undo: BoardMark[][];
  redo: BoardMark[][];
}

const NO_HISTORY: History = { cid: null, key: null, undo: [], redo: [] };

interface BoardDrawStore {
  tool: DrawTool;
  color: BoardMarkColor;
  width: BoardMarkWidth;
  hist: History;
  setTool: (tool: DrawTool) => void;
  setColor: (color: BoardMarkColor) => void;
  setWidth: (width: BoardMarkWidth) => void;
}

export const useBoardDraw = create<BoardDrawStore>()((set) => ({
  tool: 'select',
  color: 'red',
  width: 2,
  hist: NO_HISTORY,
  setTool: (tool) => set((s) => (s.tool === tool ? s : { tool })),
  setColor: (color) => set({ color }),
  setWidth: (width) => set({ width }),
}));

export const frameKeyOf = (ctx: Pick<FrameCtx, 'page' | 'image' | 'coma'> & { frame: { id: string } }): string =>
  `${ctx.page}\0${ctx.frame.id}\0${ctx.image}\0${ctx.coma ?? ''}`;

// ---- 描いている最中（線）の取り消し ----

let cancelHook: (() => void) | null = null;

/** 描く層が、描き始めたときに登録する（Esc が、その線を捨てる）。`null`：描き終えた */
export function setDragHook(cancel: (() => void) | null): void {
  cancelHook = cancel;
}

/** 描いている最中なら、その線を捨てて true（Esc の最初の段） */
export function cancelDragging(): boolean {
  if (!cancelHook) return false;
  const cancel = cancelHook;
  setDragHook(null);
  cancel();
  return true;
}

// ---- 組（入力欄の印）の読み書き ----

/** いまの入力欄の、このフレーム・画像（動画はコマ）の組（なければ、空） */
export function draftOf(ctx: FrameCtx): readonly BoardMark[] {
  return groupOf(useUi.getState().composer?.anchor, ctx.frame.id, ctx.image, ctx.coma) ?? [];
}

/** 同じ素材の、別のコマに、書きかけの印があれば、そのコマ（なければ undefined） */
export function otherDraftComa(ctx: FrameCtx): number | undefined {
  const ref = useUi.getState().composer?.anchor.board;
  if (!ref?.marks?.length || ref.frame.id !== ctx.frame.id || refMedia(ref.frame) !== ctx.image) return undefined;
  const coma = markFrameOf(ref.at);
  return coma === ctx.coma ? undefined : coma;
}

function setHist(patch: Partial<History>): void {
  useBoardDraw.setState((s) => ({ hist: { ...s.hist, ...patch } }));
}

/**
 * 組の印を置き換える。空なら、入力欄の対象を閉じる（書きかけの文は残す。区間があれば、区間の欄として残す）。入力欄がなければ、開く。開けなければ false。
 * 動画は、同じ素材の欄の区間を引き継ぎ、印のコマを `at.mark` に持つ
 */
function writeDraft(ctx: FrameCtx, marks: readonly BoardMark[]): boolean {
  const ui = useUi.getState();
  const c = ui.composer;
  const mine = groupOf(c?.anchor, ctx.frame.id, ctx.image, ctx.coma);
  const ref = c?.anchor.board;
  const prev = ref && ref.frame.id === ctx.frame.id && refMedia(ref.frame) === ctx.image ? ref.at : undefined;
  if (marks.length === 0) {
    if (!c || !mine || !ref) return true;
    // 印がなくなった：切り抜きも外す（次の対象に、前の切り抜きが付かないように）
    for (const name of c.cropImgs ?? []) ui.removeDraftImg(COMPOSER_IMG_KEY, name);
    if (prev?.to === undefined) ui.dropComposerTarget();
    else {
      const a = marksAnchor(ctx.frame, ctx.n, [], ctx.state);
      ui.setComposerAnchor(c.id, { ...a, board: { frame: ref.frame, at: { from: prev.from, to: prev.to } } });
    }
    return true;
  }
  let at: ReturnType<typeof withRange> | undefined;
  if (ctx.coma !== undefined)
    at = prev?.to === undefined ? { from: ctx.coma } : withRange({ from: ctx.coma }, prev.from, prev.to, true);
  const anchor = marksAnchor(ctx.frame, ctx.n, marks, ctx.state, at);
  if (c && mine) {
    ui.setComposerAnchor(c.id, anchor);
    return true;
  }
  return ui.startComposer(anchor);
}

const compId = (): number | null => useUi.getState().composer?.id ?? null;

/**
 * 描いた印を、組に足す（入力欄がなければ、開く）。上限を超えるものは、足さず、理由を返す（画面が、描けないことを示す）。入力欄を開けなかった（最新版でない・終了したトピック：トースト済み）なら `'blocked'`。足せたら null
 */
export function addDraftMark(ctx: FrameCtx, mark: BoardMark): LimitReason | 'blocked' | null {
  const group = draftOf(ctx);
  const lim = limitOf(group, mark, markCountOnFrame(ctx.threads, ctx.page, ctx.frame.id, ctx.image, ctx.coma));
  if (lim) return lim;
  const key = frameKeyOf(ctx);
  const before = compId();
  const opened = before !== null && group.length > 0;
  if (!writeDraft(ctx, [...group, mark])) return 'blocked';
  const cid = compId();
  const h = useBoardDraw.getState().hist;
  if (opened && h.cid === before && h.key === key)
    setHist({ undo: [...h.undo, [...group]].slice(-HISTORY_MAX), redo: [] });
  else setHist({ cid, key, undo: [[...group]], redo: [] });
  return null;
}

/** 組から、添字の印を消す（消しゴム）。履歴に残る */
export function eraseDraft(ctx: FrameCtx, indexes: ReadonlySet<number>): void {
  const group = draftOf(ctx);
  if (!group.length || !indexes.size) return;
  const rest = group.filter((_, i) => !indexes.has(i));
  const key = frameKeyOf(ctx);
  const h = useBoardDraw.getState().hist;
  const cid = compId();
  const own = h.cid === cid && h.key === key;
  const undo = [...(own ? h.undo : []), [...group]].slice(-HISTORY_MAX);
  writeDraft(ctx, rest);
  setHist({ cid: rest.length ? cid : compId(), key, undo: rest.length || compId() !== null ? undo : [], redo: [] });
}

/** 付箋ピン（組の `index` 番目）の文。履歴には残さない（文字の入力） */
export function setPinText(ctx: FrameCtx, index: number, text: string): void {
  const group = draftOf(ctx);
  const m = group[index];
  if (m?.kind !== 'pin') return;
  writeDraft(
    ctx,
    group.map((x, i) => (i === index ? { ...x, text } : x)),
  );
}

/** 「元に戻す」ができるか：いまの組が、履歴の入力欄のもので、戻す先がある */
export function canUndo(h: History, cid: number | null, key: string): boolean {
  return cid !== null && h.cid === cid && h.key === key && h.undo.length > 0;
}

/** 「やり直す」ができるか：同じフレーム・画像で、やり直す先がある（入力欄が閉じていても、開き直す） */
export function canRedo(h: History, cid: number | null, key: string): boolean {
  return h.key === key && h.redo.length > 0 && (cid === null || h.cid === cid);
}

export function undoDraft(ctx: FrameCtx): void {
  const h = useBoardDraw.getState().hist;
  const cid = compId();
  const key = frameKeyOf(ctx);
  if (!canUndo(h, cid, key)) return;
  const group = draftOf(ctx);
  const prev = h.undo[h.undo.length - 1] ?? [];
  const undo = h.undo.slice(0, -1);
  const redo = [...h.redo, [...group]];
  writeDraft(ctx, prev);
  setHist({ cid: prev.length ? cid : compId(), key, undo, redo });
}

export function redoDraft(ctx: FrameCtx): void {
  const h = useBoardDraw.getState().hist;
  const cid = compId();
  const key = frameKeyOf(ctx);
  if (!canRedo(h, cid, key)) return;
  const group = draftOf(ctx);
  const next = h.redo[h.redo.length - 1] ?? [];
  const redo = h.redo.slice(0, -1);
  if (!writeDraft(ctx, next)) return;
  setHist({ cid: compId(), key, undo: [...(cid === null ? [] : h.undo), [...group]].slice(-HISTORY_MAX), redo });
}

/** 試験用：道具と履歴を、初期値に戻す */
export function resetBoardDraw(): void {
  cancelHook = null;
  useBoardDraw.setState({ tool: 'select', color: 'red', width: 2, hist: NO_HISTORY });
}

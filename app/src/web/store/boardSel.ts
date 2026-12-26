// ボードのページ（F78）の、画面の状態の置き場（Zustand）：描いているボード（検査済み）・いまのフレーム（`cur`）・view・前の view（Esc で戻る先）・左の一覧から「見える所へ」と頼まれたフレーム（`reveal`）・比較の選び・仕切りの位置・ストリップで見せる画像の版・ページごとの覚え（メモリ：保存しない）。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：**書き込みは、このファイルの関数だけ**（外から `setState` で書かない：`reveal` の連番を、1 か所で保つ）。読むのは、本文（`board/`）・左の一覧（`layout/FrameList`）。
// 左の一覧は、本文の純粋な計算（`board/`）を読む：向きは 1 方向（`board/` は `layout/`・`panel/` を import しない）。このストアは `board/` の純粋な計算（型・`compareMath`）を読む（向き：store → board。`board/` は値で `store/boardDraw` を読むが、循環しない）。このストアが、状態をつなぐ（`flowSel.ts` と同じ）。
// 書き込みの状態（道具・色・太さ・元に戻す／やり直す）は、別のストア（`store/boardDraw.ts`）。右のパネルの絞り込み（`filter`）はここ。選んでいるコメント・印は、`ui.active`（既存：Markdown・フローと同じ）。
// **覚え**（`slug/page` ごと・メモリ）：view・いまのフレーム・比べ方・選びを、別のページへ移って戻ったときに戻す。保存しない（再読み込みで、グリッドに戻る）。
import { create } from 'zustand';
import type { Board, BoardFrame } from '../../shared/board';
import { isVideoBoard } from '../../shared/boardMedia';
import type { PairSel } from '../board/compareMath';
import { DIVIDER_DEFAULT } from '../board/compareMath';
import { type BoardView, viewFor } from '../lib/boardNames';

/** 比べ方：`slider`＝重ねて、仕切りを動かす・`side`＝並べる */
export type CompareMode = 'slider' | 'side';
/** Esc で戻る先になる view */
export type BackView = 'grid' | 'strip';
/** 右のパネルの絞り込み（ボードのページ）：`frame`＝いま選んでいるフレームのコメントだけ・`all`＝すべてのフレーム。未解決・解決済み・すべて（`tab`）とは、直交する。タブの間だけ覚える（保存しない） */
export type BoardFilter = 'frame' | 'all';

/** ページごとの覚え（`slug/page`。メモリだけ）。ストアの外：変えても、画面を描き直さない */
interface PageMemory {
  view: BoardView;
  prevView: BackView;
  cur: string | null;
  cmpMode: CompareMode;
  pos: Record<string, number>;
  ver: Record<string, number>;
  cmp: Record<string, PairSel>;
}

const fresh = (): PageMemory => ({
  view: 'grid',
  prevView: 'grid',
  cur: null,
  cmpMode: 'slider',
  pos: {},
  ver: {},
  cmp: {},
});

const memory = new Map<string, PageMemory>();
const recall = (page: string): PageMemory => memory.get(page) ?? fresh();
const remember = (page: string, patch: Partial<PageMemory>): void => {
  memory.set(page, { ...recall(page), ...patch });
};

/** 舞台の姿勢の覚え（拡大縮小・移動：`Pose`）。どの中身のものか（`for`：フレームの `id`・画像の名前）も覚える：違う中身には、使わない */
export interface PoseMemory {
  for: string;
  scale: number;
  x: number;
  y: number;
}
const poses = new Map<string, PoseMemory>();
export const recallPose = (page: string): PoseMemory | null => poses.get(page) ?? null;
export const rememberPose = (page: string, pose: PoseMemory): void => {
  poses.set(page, pose);
};

interface BoardStore {
  /** 描いているボードの、ページ（`slug/page`）・版（`slug/page/version`）・検査済みのボード。描いていなければ null */
  page: string | null;
  key: string | null;
  board: Board | null;
  /** いまのフレームの `id`（ボードがあるとき、いつも、いまの版にあるもの） */
  cur: string | null;
  view: BoardView;
  /** 書き込み（フォーカス）・比較・通し再生に入る前の view（グリッドかストリップ）：Esc で戻る先 */
  prevView: BackView;
  /** 左の一覧・操作帯から選んだフレーム：グリッドが、見える所へ寄せる。`n` は、選びが `null` に戻っても、進み続ける（処理済みの連番と、取り違えない） */
  reveal: { id: string; n: number } | null;
  cmpMode: CompareMode;
  /** 仕切りの位置（フレームの `id` → 0〜1。なければ中央） */
  pos: Record<string, number>;
  /** ストリップ・フォーカスで見せる画像の版（フレームの `id` → `rev`。なければ、いまの画像） */
  ver: Record<string, number>;
  /** 比較の左右の版（フレームの `id` → 選び。なければ既定） */
  cmp: Record<string, PairSel>;
  /** 右のパネルの絞り込み（`BoardFilter`）。既定は、このフレーム */
  filter: BoardFilter;
  setFilter: (filter: BoardFilter) => void;
  /** 描いているボードを入れる（描く前に）。別のページなら、そのページの覚えを戻す。同じページの版が変わったときは、状態を保つ（いまのフレームがなくなったら、先頭へ） */
  publish: (page: string, key: string, board: Board) => void;
  /** 描いているボードを外す（アンマウントのとき：自分のページが、まだ入っているときだけ） */
  retract: (page: string) => void;
  /** フレームを選ぶ。`reveal`：グリッドを、そのフレームの見える所へ寄せる（左の一覧・操作帯から） */
  select: (id: string, opts?: { reveal?: boolean }) => void;
  /** 前・次のフレーム（端では、何もしない） */
  step: (dir: 'prev' | 'next') => void;
  setView: (view: BoardView) => void;
  /** フレームを選び、view を替える（グリッドのカードの「書き込み」・ダブルクリック） */
  open: (id: string, view: BoardView) => void;
  setCmpMode: (mode: CompareMode) => void;
  setPos: (id: string, pos: number) => void;
  /** ストリップ・フォーカスで見せる画像の版を選ぶ（`null`：いまの画像） */
  setVer: (id: string, rev: number | null) => void;
  setCmp: (id: string, side: 'left' | 'right', rev: number) => void;
  /** 画像の版の比較を開く：そのフレームで、左＝`from`（コメントを付けた画像の版）・右＝いまの画像（「v1 と v2 を比べる」：`board/BoardJump.tsx`） */
  compare: (id: string, from: number) => void;
}

const EMPTY = {
  page: null,
  key: null,
  board: null,
  cur: null,
  view: 'grid' as BoardView,
  prevView: 'grid' as BackView,
  reveal: null,
  cmpMode: 'slider' as CompareMode,
  pos: {},
  ver: {},
  cmp: {},
};

/** `reveal` の連番：選びが `null` に戻っても、進み続ける（グリッドが「処理済みの連番」と取り違えて、寄せないことを防ぐ） */
let revealSeq = 0;

const hasFrame = (board: Board, id: string | null): id is string => !!id && board.frames.some((f) => f.id === id);

export const useBoardSel = create<BoardStore>()((set, get) => {
  /** ストアを更新し、同じ内容を、そのページの覚えに書く */
  const commit = (patch: Partial<PageMemory> & { reveal?: BoardStore['reveal'] }): void => {
    const { reveal, ...mem } = patch;
    set(reveal === undefined ? mem : { ...mem, reveal });
    const page = get().page;
    if (page && Object.keys(mem).length) remember(page, mem);
  };

  return {
    ...EMPTY,
    publish: (page, key, board) => {
      const s = get();
      const first = board.frames[0]?.id ?? null;
      const video = isVideoBoard(board);
      if (s.page !== page) {
        const m = recall(page);
        set({
          page,
          key,
          board,
          cur: hasFrame(board, m.cur) ? m.cur : first,
          view: viewFor(video, m.view),
          prevView: viewFor(video, m.prevView) === 'grid' ? 'grid' : m.prevView,
          reveal: null,
          cmpMode: m.cmpMode,
          pos: m.pos,
          ver: m.ver,
          cmp: m.cmp,
        });
        return;
      }
      // `cur` は、いまの版の `board` にあるものだけ：`subscribe` が、古い `board` に `cur` がない状態を見ないよう、1 回の `set` で書く
      const cur = hasFrame(board, s.cur) ? s.cur : first;
      const view = viewFor(video, s.view);
      const prevView = viewFor(video, s.prevView) === s.prevView ? s.prevView : 'grid';
      remember(page, { cur, view, prevView });
      set({ cur, key, board, view, prevView });
    },
    retract: (page) => {
      if (get().page === page) set(EMPTY);
    },
    select: (id, opts) => {
      const { board } = get();
      if (!board || !hasFrame(board, id)) return;
      commit({ cur: id, ...(opts?.reveal ? { reveal: { id, n: ++revealSeq } } : {}) });
    },
    step: (dir) => {
      const { board, cur } = get();
      if (!board) return;
      const i = board.frames.findIndex((f) => f.id === cur);
      const next = board.frames[i + (dir === 'next' ? 1 : -1)];
      if (i >= 0 && next) get().select(next.id, { reveal: true });
    },
    setView: (view) => {
      const s = get();
      if (view === s.view) return;
      // 書き込み・比較に入るとき、いまの view（グリッド・ストリップ）を、Esc で戻る先に覚える
      const back =
        (view === 'draw' || view === 'compare' || view === 'play') && (s.view === 'grid' || s.view === 'strip');
      commit({ view, ...(back ? { prevView: s.view as BackView } : {}) });
    },
    open: (id, view) => {
      get().select(id);
      get().setView(view);
    },
    setCmpMode: (cmpMode) => commit({ cmpMode }),
    setPos: (id, pos) => commit({ pos: { ...get().pos, [id]: pos } }),
    setVer: (id, rev) => {
      const ver = { ...get().ver };
      if (rev === null) delete ver[id];
      else ver[id] = rev;
      commit({ ver });
    },
    setCmp: (id, side, rev) => {
      const s = get();
      commit({ cmp: { ...s.cmp, [id]: { ...cmpOf(s.cmp, id), [side]: rev } } });
    },
    compare: (id, from) => {
      const s = get();
      if (!s.board || !hasFrame(s.board, id)) return;
      commit({ cmp: { ...s.cmp, [id]: { left: from, right: null } } });
      get().open(id, 'compare');
    },
    filter: 'frame',
    setFilter: (filter) => set((s) => (s.filter === filter ? s : { filter })),
  };
});

/**
 * フレームの `id` を鍵にした素のオブジェクトの読み取り：**自分のキーだけ**（`constructor`・`toString`・`valueOf`・`hasOwnProperty` は、`BOARD_ID` を通る `id`：`pos.constructor` が `Object` の関数になり、
 * 仕切りの位置が NaN になる）。書くときは、`{ ...rec, [id]: v }`（計算キー：自分のキー）。読むのは、必ずここを通す
 */
const ownOf = <T>(rec: Readonly<Record<string, T>>, id: string): T | undefined =>
  Object.hasOwn(rec, id) ? rec[id] : undefined;

/** 仕切りの位置（なければ中央） */
export const posOf = (pos: Record<string, number>, id: string): number => ownOf(pos, id) ?? DIVIDER_DEFAULT;
/** ストリップ・フォーカスで見せる画像の版（`rev`。なければ undefined：いまの画像） */
export const verOf = (ver: Record<string, number>, id: string): number | undefined => ownOf(ver, id);
/** 比較の左右の選び（なければ undefined：既定） */
export const cmpOf = (cmp: Record<string, PairSel>, id: string): PairSel | undefined => ownOf(cmp, id);

/** 試験用：ストアと覚えを空にする */
export const resetBoardSel = (): void => {
  memory.clear();
  poses.clear();
  revealSeq = 0;
  useBoardSel.setState({ ...EMPTY, filter: 'frame' });
};

/** いまのフレーム：添字・フレーム・数。`cur` がボードになければ（まだ入っていない）先頭。ボードは、1 つ以上のフレームを持つ（検査済み） */
export function useCurFrame(board: Board): { i: number; frame: BoardFrame; n: number } {
  const cur = useBoardSel((s) => s.cur);
  const i = Math.max(
    0,
    board.frames.findIndex((f) => f.id === cur),
  );
  return { i, frame: board.frames[i] as BoardFrame, n: board.frames.length };
}

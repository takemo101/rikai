// ボードのコメント（F78・BD2）の、純粋な計算（React・ストア・DOM に触れない）：スレッド（`anchor.board`）の付け先（フレーム）を、いまの版のボードから探し（`locateBoard`：保存しない。表示のたびに求め直す）、
// ・フレームごとの札（未解決・未送信・解決済み・あなたの番・「わからない」「わかった」・AI の質問）・番号（`boardNo`）・画像の上に描く印の一覧・右のパネルの絞り込み・ワンクリックのラベルの押した状態・コメントの対象（`Anchor`）を作る。
// 画面（`useBoardComments.ts`・`FrameBadge.tsx`・`BoardMarkLayer.tsx`・`layout/FrameList.tsx`・`panel/ThreadsPanel.tsx`・`panel/BoardLabels.tsx`）は、ここを通す。**フローの `flow/flowThreads.ts`・スライドの `panel/slideLogic.ts` と同じ位置づけ**（`board/` は `layout/`・`panel/` を import しない：向きは 1 方向）。
// **印の付け先の鍵は、画像の名前**（`anchor.board.frame.image`）：いまの画像（`image: 'same'`）の印だけを、その画像の上に描く。新しい画像が出たあとの古い画像の印（`older`）は、新しい画像の上には描かない（「v1 への印」として、右のパネルに出す）。

import {
  BOARD_REF_TITLE_MAX,
  type Board,
  type BoardFrame,
  type BoardLabelId,
  boardLabelOfText,
  boardNo,
  locateBoard,
} from '../../shared/board';
import { hasMarks } from '../../shared/boardMarks';
import { awaitsAnswer } from '../../shared/fresh';
import type { Anchor, BoardMark, BoardRef, Thread } from '../../shared/types';
import type { BoardAtView, BoardFollowView, BoardFrameMark } from '../store/doc';

/** 1 つのフレームの中の順の刻み：`order`＝フレームの位置 × 10 万＋スレッドの作った順（右のパネルの並び・入力欄の位置） */
export const ORDER_STEP = 100_000;

/** 付け先の探し直しの結果（スレッド 1 件） */
export interface ThreadBoardAt {
  at: BoardAtView | null;
  follow: BoardFollowView | null;
  /** ボードの中の順（付け先が決まらなければ null） */
  order: number | null;
}

const cut = (s: string, n: number): string => {
  const cs = Array.from(s);
  return cs.length <= n ? s : `${cs.slice(0, n - 1).join('')}…`;
};

const seqOf = (id: string): number => {
  const m = /^t(\d+)$/.exec(id);
  return m ? Number(m[1]) : ORDER_STEP - 2;
};

/** フレームの中の、スレッドの順（作った順） */
export const orderOf = (index: number, tid: string): number =>
  index * ORDER_STEP + Math.min(seqOf(tid), ORDER_STEP - 2);

/** 入力中の対象の順：そのフレームの、既存のスレッドの後ろ */
export const pendingOrderOf = (index: number): number => index * ORDER_STEP + ORDER_STEP - 1;

/** 保存した手がかり（`anchor.board.frame`）の文言：題。なければ `id` */
export const wasOf = (ref: BoardRef): string => ref.frame.title || ref.frame.id;

/** 「フレーム 3：通知の許可」（入力欄・カードの「対象」の行・`aria-label`） */
export const frameLabel = (n: number, title: string): string => `フレーム ${n}：${title}`;

/** 保存した位置の、カードの「対象」の行：手がかりから（AI のスレッドは、ラベルを持たない）。位置（`n`）・題がなければ `id` */
export function refLabel(ref: BoardRef): string {
  const { id, n, title } = ref.frame;
  return n && title ? frameLabel(n, title) : `フレーム：${title || id}`;
}

/**
 * このページ・この版までのスレッドの、付け先を探す（Map のキーは、スレッドの ID）。対象は、`anchor.board` を持つ、このページのスレッド（後の版のものは、入れない：`ThreadCard` の「後の版のコメント」）。
 * `at`：見つかった（`found`：`same`・`older`）・付け替えた（`moved`）先。`follow`：`moved`・`review`・`orphan` のとき（見つかったものは、`null`）。
 */
export function locateThreads(
  threads: readonly Thread[],
  page: string,
  version: number,
  board: Board,
): Map<string, ThreadBoardAt> {
  const out = new Map<string, ThreadBoardAt>();
  const frameAt = (i: number): { f: BoardFrame; n: number } | null => {
    const f = board.frames[i];
    return f ? { f, n: i + 1 } : null;
  };
  for (const t of threads) {
    const ref = t.anchor?.board;
    if (!ref || t.page !== page || t.version > version) continue;
    const loc = locateBoard(ref.frame, board);
    const hit = loc.state === 'orphan' ? null : frameAt(loc.index);
    if ((loc.state === 'same' || loc.state === 'older' || loc.state === 'moved') && hit) {
      const at: BoardAtView = {
        frame: hit.f.id,
        index: loc.index,
        image: loc.image ?? 'same',
        rev: loc.rev ?? null,
      };
      out.set(t.id, {
        at,
        follow:
          loc.state === 'moved'
            ? { state: 'moved', was: wasOf(ref), candidates: [{ id: hit.f.id, n: hit.n, title: hit.f.title }] }
            : null,
        order: orderOf(loc.index, t.id),
      });
    } else {
      const candidates = loc.candidates.flatMap((i) => {
        const c = frameAt(i);
        return c ? [{ id: c.f.id, n: c.n, title: c.f.title }] : [];
      });
      out.set(t.id, {
        at: null,
        follow: {
          state: loc.state === 'review' && candidates.length ? 'review' : 'orphan',
          was: wasOf(ref),
          candidates: loc.state === 'review' ? candidates : [],
        },
        order: null,
      });
    }
  }
  return out;
}

/** この印（入力中の対象）の、いまの版での付け先（`same`・`older`・`moved`）。見つからなければ null。`image`：付けた画像が、いまの画像と同じか */
export function frameTargetOf(
  ref: BoardRef,
  board: Board,
): { id: string; index: number; image: 'same' | 'older'; order: number } | null {
  const loc = locateBoard(ref.frame, board);
  if (loc.state === 'review' || loc.state === 'orphan') return null;
  const f = board.frames[loc.index];
  return f ? { id: f.id, index: loc.index, image: loc.image ?? 'same', order: pendingOrderOf(loc.index) } : null;
}

// ---- スレッドの種類・状態 ----

/** フレーム全体を指す位置（ラベル・全体へのコメント）：`board` があり、印（`marks`）がなく、文・要素・範囲を持たない（`server/actions.ts` の `isFrameWide` と同じ） */
export const isFrameWide = (a: Anchor | null | undefined): boolean =>
  !!a?.board && !a.board.marks?.length && !a.quote && !a.sel && !a.rect;

const hasUnsent = (t: Pick<Thread, 'messages'>): boolean => t.messages.some((m) => m.author === 'user' && !m.sent);

/** そのスレッドが、ワンクリックのラベルを押して作ったものか（人が作った・フレーム全体を指す・最初の発言が、ラベルの文）。ラベルなら、その `id` */
export function labelOf(t: Pick<Thread, 'origin' | 'anchor' | 'messages'>): BoardLabelId | null {
  const m = t.messages[0];
  if (t.origin !== 'user' || !isFrameWide(t.anchor) || m?.author !== 'user') return null;
  return boardLabelOfText(m.text);
}

/** AI の、未回答の質問があるか（AI 起点・未解決・回答のない質問がある） */
export const isAsking = (t: Pick<Thread, 'origin' | 'resolved' | 'messages'>): boolean =>
  t.origin === 'ai' && !t.resolved && t.messages.some((m) => awaitsAnswer(t as Thread, m));

/** 状態の色（色だけにしない：数・文字・`aria-label` を添える）：未送信＝琥珀・送信済み（AI の返信待ち・返信あり）＝青・解決済み＝灰 */
export type Tone = 'unsent' | 'sent' | 'done';

export const threadTone = (t: Pick<Thread, 'resolved' | 'messages'>): Tone =>
  t.resolved ? 'done' : hasUnsent(t) ? 'unsent' : 'sent';

/** フレームの札の色：未解決があれば、未送信を含むとき琥珀・それ以外は青／未解決がなく、解決済みだけなら灰。コメントがなければ null */
export const frameTone = (m: Pick<BoardFrameMark, 'open' | 'unsent' | 'done'> | undefined): Tone | null =>
  !m ? null : m.open > 0 ? (m.unsent > 0 ? 'unsent' : 'sent') : m.done > 0 ? 'done' : null;

// ---- フレームごとの札 ----

/**
 * フレームごとの札（`BoardFrameMark`）。`yours`：そのスレッドが、あなたの番か（呼ぶ側が、`isYourTurn` を渡す）。スレッドの並びは、渡された順（最初に開くスレッドが決まる）。
 * **「わかった」のラベル（解決済み）は、コメントの数に入れない**（`ok` の印だけ）。ラベル・`ok`・`confused` は、**いまの画像のものだけ**（新しい画像が出たあとの、古い画像へのラベルは、数えない）
 */
export function marksOf(
  threads: readonly Thread[],
  located: ReadonlyMap<string, ThreadBoardAt>,
  yours: (t: Thread) => boolean,
): Map<string, BoardFrameMark> {
  const out = new Map<string, BoardFrameMark>();
  for (const t of threads) {
    const at = located.get(t.id)?.at;
    if (!at) continue;
    const m = out.get(at.frame) ?? {
      open: 0,
      unsent: 0,
      done: 0,
      yours: false,
      first: t.id,
      confused: false,
      ok: false,
      ask: false,
    };
    out.set(at.frame, m);
    const label = at.image === 'same' ? labelOf(t) : null;
    if (t.resolved) {
      if (label === 'ok') {
        m.ok = true;
        continue;
      }
      m.done++;
      continue;
    }
    if (m.open === 0 && m.done > 0) m.first = t.id; // 未解決があれば、そちらを先に開く
    m.open++;
    if (hasUnsent(t)) m.unsent++;
    if (yours(t)) m.yours = true;
    if (label === 'confused') m.confused = true;
    if (isAsking(t)) m.ask = true;
  }
  return out;
}

// ---- 番号・画像の上の印 ----

/** 画像の上に描く、コメント 1 件ぶんの印（読むだけの層：`BoardMarkLayer`）。`image`：付けた画像の名前（その画像の上にだけ描く）・`no`：番号（AI のスレッドは null：「？」）・`kind`：最初の印の種類 */
export interface MarkEntry {
  tid: string;
  frame: string;
  image: string;
  no: number | null;
  tone: Tone;
  yours: boolean;
  marks: readonly BoardMark[];
}

/** 画像の上に描くコメントの印の一覧（フレームの `id` ごと）：印のあるスレッドだけ。付け先が決まらないものは入らない */
export function entriesOf(
  threads: readonly Thread[],
  located: ReadonlyMap<string, ThreadBoardAt>,
  page: string,
  yours: (t: Thread) => boolean,
): Map<string, MarkEntry[]> {
  const out = new Map<string, MarkEntry[]>();
  for (const t of threads) {
    const at = located.get(t.id)?.at;
    const ref = t.anchor?.board;
    if (!at || !ref || !hasMarks(t.anchor)) continue;
    const list = out.get(at.frame) ?? [];
    list.push({
      tid: t.id,
      frame: at.frame,
      image: ref.frame.image,
      no: boardNo(threads, page, ref.frame.id, t.id),
      tone: threadTone(t),
      yours: yours(t),
      marks: ref.marks ?? [],
    });
    out.set(at.frame, list);
  }
  return out;
}

// ---- 右のパネルの絞り込み・左の一覧 ----

/** 右のパネルの「このフレーム」：いまのフレームの、コメント（付け先が決まったもの）。まだ探していないとき・フレームがないときは、すべて。一覧とタブの件数が、同じものを使う */
export const scopeToFrame = <T extends Pick<Thread, 'id'>>(
  threads: readonly T[],
  boardAt: ReadonlyMap<string, BoardAtView> | undefined,
  cur: string | null,
): readonly T[] => {
  if (!boardAt || !cur) return threads;
  return threads.filter((t) => boardAt.get(t.id)?.frame === cur);
};

// ---- ワンクリックのラベル ----

/**
 * ラベル `id` を押して作ったスレッド（押した状態）：**そのフレームの・いまの画像の**・フレーム全体を指す・人が作った・最初の発言が、ラベルの文のもの。呼ぶ側は、**そのフレームの**スレッドだけを渡す（付け先から導く：`boardAt`）。
 * 「わからない」は、**未解決のものだけ**（解決したら外れる：もう一度押すと、新しいスレッドを作る）・「わかった」は、**解決済みでもよい**（作ってすぐ解決にする）。文の一致で決める（直して文が変わったものは、ラベルではない）
 */
export function labelThreadOf(threadsOfFrame: readonly Thread[], id: BoardLabelId, image: string): Thread | undefined {
  return threadsOfFrame.find(
    (t) => labelOf(t) === id && t.anchor?.board?.frame.image === image && (id === 'ok' || !t.resolved),
  );
}

/** 取り消せるか：未送信で、返信もない（1 つの発言だけ）。送信済み・AI が返信したあとは、取り消さない（AI の返信が消える） */
export const labelUndoable = (t: Pick<Thread, 'messages'>): boolean =>
  t.messages.length === 1 && t.messages[0]?.author === 'user' && !t.messages[0].sent;

// ---- コメントの対象（`Anchor`） ----

/**
 * フレーム全体を指すコメントの対象（印なし）。位置は、`board.frame.id`・`image`（いまの画像）。`label`：入力欄・カードの「対象」の行に出る。
 * サーバーは、手がかり（`n`・`title`・`rev`）を、最新のボードの値で付け直す（`boardAnchorOf`）。ここで付けるのは、画面の「対象」の行のため
 */
export function frameAnchor(frame: Pick<BoardFrame, 'id' | 'image' | 'title' | 'asset'>, n: number): Anchor {
  return {
    blockId: '',
    blockHash: '',
    blockTag: 'figure',
    blockText: frame.title.slice(0, 200),
    quote: '',
    prefix: '',
    suffix: '',
    label: cut(frameLabel(n, frame.title), 120),
    board: {
      frame: {
        id: frame.id,
        image: frame.image,
        n,
        title: cut(frame.title, BOARD_REF_TITLE_MAX),
        ...(frame.asset ? { rev: frame.asset.rev } : {}),
      },
    },
  };
}

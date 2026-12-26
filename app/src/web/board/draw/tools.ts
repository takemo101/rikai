// 書き込みの道具（F79）の、純粋な部分：座標の正規化（ポインター → 画像の 0〜1）・ジェスチャー → 印・上限・入力欄の対象（`Anchor`）。DOM・React・ストアに触れない。
// **座標の正規化**：画像の表示の箱（`getBoundingClientRect`：拡大縮小・移動・窓の大きさを含めた、いまの箱）に対する比率。同じ画像の同じ点は、拡大・移動・窓の大きさを変えても、同じ座標（4 桁）になる。画像の外は、0〜1 に丸める。
// **上限**（サーバーの検査と同じ定数：`shared/boardMarks.ts`）：1 コメントに印 12・点 256・ペン 64 点・同じ `(page, フレーム, 画像)` に人の印 60。超えるものは、画面が、作らない（サーバーは、400 にする）。

import { BOARD_REF_TITLE_MAX, threadSeq } from '../../../shared/board';
import {
  hasMarks,
  MARK_KIND_NAME,
  MARK_MIN,
  MARKS_PER_COMMENT,
  MARKS_PER_FRAME,
  markBBox,
  POINTS_PER_COMMENT,
  PRESSURE_FLAT,
} from '../../../shared/boardMarks';
import { markFrameOf, refMedia } from '../../../shared/boardMedia';
import type {
  Anchor,
  BoardAt,
  BoardMark,
  BoardMarkColor,
  BoardMarkKind,
  BoardMarkWidth,
  FrameState,
  Thread,
} from '../../../shared/types';
import { type Box, clamp, r4 } from '../../lib/geom';
import { CLICK_SLOP } from '../../lib/zoom';
import { frameAnchor } from '../boardThreads';
import { kindsText } from '../commentText';
import { evenlyIndexes, simplifyPen, simplifyPenPressure } from './simplify';

// ---- 道具 ----

/** 道具の帯の道具（選択・5 つの印・消しゴム） */
export const DRAW_TOOLS = ['select', 'pen', 'arrow', 'rect', 'ellipse', 'pin', 'eraser'] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];
/** 印を作る道具 */
export type MarkTool = BoardMarkKind;

// ---- 座標 ----

const unit = (v: number): number => r4(clamp(v, 0, 1));

/** 画面の点を、画像の 0〜1（4 桁・画像の外は丸める）へ。箱が 0 ならば null（まだ測れていない） */
export function toNorm(clientX: number, clientY: number, box: Box): [number, number] | null {
  if (!(box.width > 0) || !(box.height > 0)) return null;
  const x = (clientX - box.left) / box.width;
  const y = (clientY - box.top) / box.height;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [unit(x), unit(y)];
}

/** 2 点の間を、`step`（正規化の幅の単位）ごとに刻む（消しゴムが、速く動いても、飛ばさない）。終点を含む・始点は含まない */
export function sampleSegment(
  a: readonly [number, number],
  b: readonly [number, number],
  step: number,
  aspect: number,
): [number, number][] {
  const len = Math.hypot(b[0] - a[0], (b[1] - a[1]) * aspect);
  const n = step > 0 ? Math.max(1, Math.ceil(len / step)) : 1;
  return Array.from({ length: n }, (_, i): [number, number] => {
    const t = (i + 1) / n;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  });
}

// ---- ジェスチャー → 印 ----

interface Gesture {
  tool: MarkTool;
  /** 画像の 0〜1 の、生の点（ペン：すべて・ほか：始点と、いまの点） */
  pts: readonly (readonly [number, number])[];
  color: BoardMarkColor;
  width: BoardMarkWidth;
  /** 画像の縦横比（`H / W`） */
  aspect: number;
  /** ペンだけ：`pts` と同じ長さの筆圧（`pressuresOf` を通したもの。筆圧のない入力は、渡さない） */
  pressures?: readonly number[];
  /** 画面の上で、動いた範囲（長い辺・px）。`CLICK_SLOP` 以下は、誤クリック（付箋ピンは、押すだけで置く：見ない） */
  travel: number;
}

/**
 * ジェスチャーを、印にする。小さすぎる（誤クリック・点）ものは null：画面でも、`MARK_MIN`（画像の 0.4%）と、`CLICK_SLOP`（画面の 4px）で断る。
 * ペンは、離したとき 1 回、間引く（64 点以下）。付箋ピンは、文を持たない（`text: ''`）：入力欄で、文を入れる（空のままは、送れない）
 */
export function markFromGesture(g: Gesture): BoardMark | null {
  const first = g.pts[0];
  const last = g.pts[g.pts.length - 1];
  if (!first || !last) return null;
  const base = { color: g.color, width: g.width } as const;
  if (g.tool === 'pin') return { kind: 'pin', ...base, points: [[first[0], first[1]]], text: '' };
  if (g.travel <= CLICK_SLOP) return null;
  let points: [number, number][];
  let pressures: number[] | undefined;
  if (g.tool === 'pen' && g.pressures && g.pressures.length === g.pts.length) {
    const s = simplifyPenPressure(g.pts, g.pressures, g.aspect, g.width);
    points = s.points;
    pressures = s.pressures;
  } else
    points =
      g.tool === 'pen'
        ? simplifyPen(g.pts, g.aspect)
        : [
            [first[0], first[1]],
            [last[0], last[1]],
          ];
  if (points.length < 2) return null;
  const [x0, y0, x1, y1] = markBBox({ points });
  if (Math.max(x1 - x0, y1 - y0) < MARK_MIN) return null;
  return { kind: g.tool, ...base, points, ...(pressures ? { pressures } : {}) };
}

// ---- 筆圧（F81） ----

/** 筆圧を 0〜1 に丸める（`NaN` は 0） */
export const clamp01 = (p: number): number => (p > 0 ? Math.min(p, 1) : 0);

/**
 * 保存する筆圧：ペンで、最大と最小の差が `PRESSURE_FLAT` 以上のときだけ。マウス・指・筆圧を送らないペン（0.5 や 0 に固定）は `undefined`
 * （＝キーを持たない印：保存も描画も、今と同じ）
 */
export function pressuresOf(pen: boolean, prs: readonly number[]): number[] | undefined {
  if (!pen || prs.length === 0) return undefined;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const p of prs) {
    lo = Math.min(lo, p);
    hi = Math.max(hi, p);
  }
  return hi - lo >= PRESSURE_FLAT ? [...prs] : undefined;
}

/** 描き中のプレビューの点の上限（筆圧つきの輪郭は大きい：長い線でも、1 フレームの `d` を抑える） */
export const PREVIEW_MAX = 512;

/** 点と筆圧を、同じ添字で、等間隔に `max` 点まで減らす（始点・終点を残す。純粋） */
export function previewPoints(
  pts: readonly (readonly [number, number])[],
  prs: readonly number[],
  max: number = PREVIEW_MAX,
): { points: [number, number][]; pressures: number[] } {
  const idx = evenlyIndexes(pts.length, max);
  return {
    points: idx.map((i) => [(pts[i] as readonly [number, number])[0], (pts[i] as readonly [number, number])[1]]),
    pressures: idx.map((i) => prs[i] as number),
  };
}

// ---- ポインターの調停 ----

export type Arbitration = 'start' | 'discard' | 'ignore' | 'replace';

/**
 * いまの線（`current`）があるとき、新しい `pointerdown`（`incoming`：`pointerType`）をどうするか。
 * ペンの線の間の指は無視（パーム）・指やマウスの線の間のペンは、その線を捨てて始める・ほかは、いまの線を捨てる（2 つ目のポインター）
 */
export function arbitrate(current: { pen: boolean } | null, incoming: string): Arbitration {
  if (!current) return 'start';
  if (current.pen) return incoming === 'touch' ? 'ignore' : 'discard';
  return incoming === 'pen' ? 'replace' : 'discard';
}

// ---- 上限 ----

/** 同じ `(page, フレーム, 素材, 印のコマ)` に、すでにある、人の印の数（全コメントの合計：サーバーの `boardAnchorOf` と同じ数え方。`coma` は動画だけ） */
export function markCountOnFrame(
  threads: readonly Thread[],
  page: string,
  frameId: string,
  image: string,
  coma?: number,
): number {
  let n = 0;
  for (const t of threads) {
    const ref = t.anchor?.board;
    if (
      t.page === page &&
      t.origin === 'user' &&
      ref?.frame.id === frameId &&
      refMedia(ref.frame) === image &&
      markFrameOf(ref.at) === coma
    )
      n += ref.marks?.length ?? 0;
  }
  return n;
}

export type LimitReason = 'perComment' | 'points' | 'perFrame';

const pointsOf = (marks: readonly BoardMark[]): number => marks.reduce((n, m) => n + m.points.length, 0);

/** 1 コメントの上限（印 12・点 256）を、`count` 個・`points` 点が超えるか。超えるなら、その理由（印の数が先） */
const overComment = (count: number, points: number): 'perComment' | 'points' | null =>
  count > MARKS_PER_COMMENT ? 'perComment' : points > POINTS_PER_COMMENT ? 'points' : null;

/** 印 `add` を、いまの組 `group` に足せるか。足せなければ、理由（画面が、描けないことを示す）。`onFrame`：すでにあるほかのコメントの印の数（`markCountOnFrame`。組の分は含まない） */
export function limitOf(group: readonly BoardMark[], add: BoardMark, onFrame: number): LimitReason | null {
  const over = overComment(group.length + 1, pointsOf(group) + add.points.length);
  if (over) return over;
  if (onFrame + group.length + 1 > MARKS_PER_FRAME) return 'perFrame';
  return null;
}

// ---- まとめる ----

/** 消せるコメントか（消しゴム）・まとめる先か：人が作った・すべての発言が、自分の未送信のもの（サーバーの `marks` と同じ条件） */
export const ownUnsent = (t: Pick<Thread, 'origin' | 'messages'>): boolean =>
  t.origin === 'user' && t.messages.every((m) => m.author === 'user' && !m.sent);

/** まとめる先：同じフレーム・同じ画像（動画は同じコマ）の、人が作った・すべての発言が未送信・印のある、いちばん新しいコメント（なければ null） */
export function mergeTarget(
  threads: readonly Thread[],
  page: string,
  frameId: string,
  image: string,
  coma?: number,
): Thread | null {
  let best: Thread | null = null;
  for (const t of threads) {
    const ref = t.anchor?.board;
    if (
      t.page !== page ||
      !ownUnsent(t) ||
      !hasMarks(t.anchor) ||
      ref?.frame.id !== frameId ||
      refMedia(ref.frame) !== image ||
      markFrameOf(ref.at) !== coma
    )
      continue;
    if (!best || (threadSeq(t.id) ?? 0) > (threadSeq(best.id) ?? 0)) best = t;
  }
  return best;
}

/** まとめられるか：足したあとの印が、1 コメントの上限（12・点 256）に収まる */
export const canMerge = (prev: readonly BoardMark[], add: readonly BoardMark[]): boolean =>
  !overComment(prev.length + add.length, pointsOf(prev) + pointsOf(add));

// ---- 入力欄の対象 ----

const cut = (s: string, n: number): string => {
  const cs = Array.from(s);
  return cs.length <= n ? s : `${cs.slice(0, n - 1).join('')}…`;
};

/**
 * 印のあるコメントの入力欄の対象（`Anchor`）：フレーム全体の対象（`frameAnchor`）に、`board.marks` を足し、`label` を「フレーム 3・四角：題」にする。
 * サーバーは、手がかり（`n`・`title`・`rev`）を、最新のボードの値で付け直す。ここで付けるのは、画面の「対象」の行・入力欄の位置のため
 */
export function marksAnchor(
  frame: Parameters<typeof frameAnchor>[0],
  n: number,
  marks: readonly BoardMark[],
  state?: FrameState,
  at?: BoardAt,
): Anchor {
  const a = frameAnchor(frame, n, state);
  const board = a.board;
  if (!board) return a;
  const kinds = kindsText(
    marks.map((m) => m.kind),
    MARK_KIND_NAME,
  );
  return {
    ...a,
    label: cut(`フレーム ${n}${kinds ? `・${kinds}` : ''}：${frame.title}`, 120),
    board: {
      ...board,
      frame: { ...board.frame, title: cut(frame.title, BOARD_REF_TITLE_MAX) },
      ...(at ? { at } : {}),
      marks: [...marks],
    },
  };
}

/** 入力欄の組の印（`composer.anchor.board.marks`）が、このフレーム・この画像（動画はこのコマ）のものか。そうなら、その印。違えば null */
export function groupOf(
  anchor: Anchor | null | undefined,
  frameId: string,
  image: string,
  coma?: number,
): readonly BoardMark[] | null {
  const ref = anchor?.board;
  if (!ref?.marks?.length || ref.frame.id !== frameId || refMedia(ref.frame) !== image || markFrameOf(ref.at) !== coma)
    return null;
  return ref.marks;
}

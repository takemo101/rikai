// 書き込みの道具（F79）の、純粋な部分：座標の正規化（ポインター → 画像の 0〜1）・ジェスチャー → 印・上限・当たり判定（消しゴム）・入力欄の対象（`Anchor`）。DOM・React・ストアに触れない。
// **座標の正規化**：画像の表示の箱（`getBoundingClientRect`：拡大縮小・移動・窓の大きさを含めた、いまの箱）に対する比率。同じ画像の同じ点は、拡大・移動・窓の大きさを変えても、同じ座標（4 桁）になる。画像の外は、0〜1 に丸める。
// **上限**（サーバーの検査と同じ定数：`shared/boardMarks.ts`）：1 コメントに印 12・点 256・ペン 64 点・同じ `(page, フレーム, 画像)` に人の印 60。超えるものは、画面が、作らない（サーバーは、400 にする）。
import { BOARD_REF_TITLE_MAX } from '../../../shared/board';
import {
  MARK_KIND_NAME,
  MARK_MIN,
  MARK_WIDTH_RATIO,
  MARKS_PER_COMMENT,
  MARKS_PER_FRAME,
  markBBox,
  POINTS_PER_COMMENT,
} from '../../../shared/boardMarks';
import type { Anchor, BoardMark, BoardMarkColor, BoardMarkKind, BoardMarkWidth, Thread } from '../../../shared/types';
import { CLICK_SLOP } from '../../lib/zoom';
import { frameAnchor } from '../boardThreads';
import { kindsText } from '../commentText';
import { simplifyPen } from './simplify';

// ---- 道具 ----

/** 道具の帯の道具（選択・5 つの印・消しゴム） */
export const DRAW_TOOLS = ['select', 'pen', 'arrow', 'rect', 'ellipse', 'pin', 'eraser'] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];
/** 印を作る道具 */
export type MarkTool = BoardMarkKind;

export const isMarkTool = (t: DrawTool): t is MarkTool => t !== 'select' && t !== 'eraser';

// ---- 座標 ----

export interface ClientBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const DIGITS = 10000;
const unit = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * DIGITS) / DIGITS;

/** 画面の点を、画像の 0〜1（4 桁・画像の外は丸める）へ。箱が 0 ならば null（まだ測れていない） */
export function toNorm(clientX: number, clientY: number, box: ClientBox): [number, number] | null {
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

export interface Gesture {
  tool: MarkTool;
  /** 画像の 0〜1 の、生の点（ペン：すべて・ほか：始点と、いまの点） */
  pts: readonly (readonly [number, number])[];
  color: BoardMarkColor;
  width: BoardMarkWidth;
  /** 画像の縦横比（`H / W`） */
  aspect: number;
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
  const points: [number, number][] =
    g.tool === 'pen'
      ? simplifyPen(g.pts, g.aspect)
      : [
          [first[0], first[1]],
          [last[0], last[1]],
        ];
  if (points.length < 2) return null;
  const [x0, y0, x1, y1] = markBBox({ points });
  if (Math.max(x1 - x0, y1 - y0) < MARK_MIN) return null;
  return { kind: g.tool, ...base, points };
}

// ---- 上限 ----

/** 同じ `(page, フレーム, 画像)` に、すでにある、人の印の数（全コメントの合計：サーバーの `boardAnchorOf` と同じ数え方） */
export function markCountOnFrame(threads: readonly Thread[], page: string, frameId: string, image: string): number {
  let n = 0;
  for (const t of threads) {
    const ref = t.anchor?.board;
    if (t.page === page && t.origin === 'user' && ref?.frame.id === frameId && ref.frame.image === image)
      n += ref.marks?.length ?? 0;
  }
  return n;
}

export type LimitReason = 'perComment' | 'points' | 'perFrame';

/** 印 `add` を、いまの組 `group` に足せるか。足せなければ、理由（画面が、描けないことを示す）。`onFrame`：すでにあるほかのコメントの印の数（`markCountOnFrame`。組の分は含まない） */
export function limitOf(group: readonly BoardMark[], add: BoardMark, onFrame: number): LimitReason | null {
  if (group.length + 1 > MARKS_PER_COMMENT) return 'perComment';
  if (group.reduce((n, m) => n + m.points.length, 0) + add.points.length > POINTS_PER_COMMENT) return 'points';
  if (onFrame + group.length + 1 > MARKS_PER_FRAME) return 'perFrame';
  return null;
}

// ---- 当たり判定（消しゴム） ----

type Pt = readonly [number, number];

/** 点 `p` から、線分 `a`-`b` までの距離（y は `aspect` で、幅の単位にそろえる） */
function segDist(p: Pt, a: Pt, b: Pt, aspect: number): number {
  const px = p[0] - a[0];
  const py = (p[1] - a[1]) * aspect;
  const dx = b[0] - a[0];
  const dy = (b[1] - a[1]) * aspect;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
  return Math.hypot(px - t * dx, py - t * dy);
}

const polyDist = (p: Pt, pts: readonly Pt[], aspect: number): number => {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, segDist(p, pts[i] as Pt, pts[i + 1] as Pt, aspect));
  return best;
};

const ELLIPSE_STEPS = 48;
/** 付箋ピンの、押せる半径（画像の幅に対する比率） */
const PIN_HIT = 0.014;

/** 点 `p`（正規化）から、印の線までの距離（画像の幅の単位）。付箋ピンは、点までの距離 */
export function markDistance(mark: BoardMark, p: Pt, aspect: number): number {
  const a = mark.points[0];
  const b = mark.points[1];
  if (!a) return Number.POSITIVE_INFINITY;
  switch (mark.kind) {
    case 'pen':
      return mark.points.length === 1 ? segDist(p, a, a, aspect) : polyDist(p, mark.points, aspect);
    case 'arrow':
      return b ? segDist(p, a, b, aspect) : Number.POSITIVE_INFINITY;
    case 'rect': {
      if (!b) return Number.POSITIVE_INFINITY;
      const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      const ring: Pt[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ];
      return polyDist(p, ring, aspect);
    }
    case 'ellipse': {
      if (!b) return Number.POSITIVE_INFINITY;
      const cx = (a[0] + b[0]) / 2;
      const cy = (a[1] + b[1]) / 2;
      const rx = Math.abs(b[0] - a[0]) / 2;
      const ry = Math.abs(b[1] - a[1]) / 2;
      const ring: Pt[] = Array.from({ length: ELLIPSE_STEPS + 1 }, (_, i): Pt => {
        const t = (i / ELLIPSE_STEPS) * Math.PI * 2;
        return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
      });
      return polyDist(p, ring, aspect);
    }
    case 'pin':
      return Math.max(0, Math.hypot(p[0] - a[0], (p[1] - a[1]) * aspect) - PIN_HIT);
  }
}

/** 点 `p` が、印に当たるか：線までの距離が、`tol`（画像の幅の単位：画面の約 10px）と、線の太さの半分を足した範囲に入る */
export const hitMark = (mark: BoardMark, p: Pt, tol: number, aspect: number): boolean =>
  markDistance(mark, p, aspect) <= tol + MARK_WIDTH_RATIO[mark.width] / 2;

/** 印の配列のうち、点 `p` に当たるものの添字 */
export function hitIndexes(marks: readonly BoardMark[], p: Pt, tol: number, aspect: number): number[] {
  const out: number[] = [];
  marks.forEach((m, i) => {
    if (hitMark(m, p, tol, aspect)) out.push(i);
  });
  return out;
}

// ---- 入力欄の対象 ----

const cut = (s: string, n: number): string => {
  const cs = Array.from(s);
  return cs.length <= n ? s : `${cs.slice(0, n - 1).join('')}…`;
};

/**
 * 印のあるコメントの入力欄の対象（`Anchor`）：フレーム全体の対象（`frameAnchor`）に、`board.marks` を足し、`label` を「フレーム 3・四角：題」にする。
 * サーバーは、手がかり（`n`・`title`・`rev`）を、最新のボードの値で付け直す。ここで付けるのは、画面の「対象」の行・入力欄の位置のため
 */
export function marksAnchor(frame: Parameters<typeof frameAnchor>[0], n: number, marks: readonly BoardMark[]): Anchor {
  const a = frameAnchor(frame, n);
  const board = a.board;
  if (!board) return a;
  const kinds = kindsText(
    marks.map((m) => m.kind),
    MARK_KIND_NAME,
  );
  return {
    ...a,
    label: cut(`フレーム ${n}${kinds ? `・${kinds}` : ''}：${frame.title}`, 120),
    board: { ...board, frame: { ...board.frame, title: cut(frame.title, BOARD_REF_TITLE_MAX) }, marks: [...marks] },
  };
}

/** 入力欄の組の印（`composer.anchor.board.marks`）が、このフレーム・この画像のものか。そうなら、その印。違えば null */
export function groupOf(
  anchor: Anchor | null | undefined,
  frameId: string,
  image: string,
): readonly BoardMark[] | null {
  const ref = anchor?.board;
  if (!ref?.marks?.length || ref.frame.id !== frameId || ref.frame.image !== image) return null;
  return ref.marks;
}

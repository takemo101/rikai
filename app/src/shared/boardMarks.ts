// ボードの書き込みの印（F79）の契約：種類・色・太さの表・上限・検査（`normMarks`）・外接（`markBBox`）・位置の言葉（`markAt`）・AI が読む形（`feedbackMark`）。
// **純粋・依存なし**（DOM・Node の API に触れない。サーバー・画面・試験が共有する）。
//
// 印は、コメントの位置（`Anchor.board.marks`）にデータとして保存する。座標は、**画像の左上 (0,0)・右下 (1,1) の正規化の座標**（4 桁）：窓・拡大・`aspect` に依らない。
// **境界（`comment`・`marks`・`apply`）で、`normMarks` が一度だけ検査し、新しい配列・新しいオブジェクトを作る**（内側・画面は、再検証しない）。何度かけても同じ（べき等）。
// 色・太さは、**固定の語**：AI の文字・画面の値から、CSS・属性を作らない（下の表から引く。画面も、送る画像の合成も、同じ表）。
// **用語**：ここの「印」は、書き込みの印（モックの言葉）。F56 の「印を隠す」の印（番号の丸）とは別（docs は、書き分ける）。

import { flat, isObj } from './frame-check';
import { cpLength, own, RAW_FACTOR, shownKey } from './norm';
import { reveal } from './reveal';
import type { BoardMark, BoardMarkColor, BoardMarkKind, BoardMarkWidth, FeedbackMark } from './types';

// ---- 表・上限 ----

export const MARK_KINDS = ['pen', 'arrow', 'rect', 'ellipse', 'pin'] as const satisfies readonly BoardMarkKind[];
export const MARK_COLORS = ['red', 'blue', 'green', 'black'] as const satisfies readonly BoardMarkColor[];
export const MARK_WIDTHS = [1, 2, 3] as const satisfies readonly BoardMarkWidth[];

/** 色の値（画面の SVG・送る画像の合成が、同じ表から引く） */
export const MARK_COLOR_VALUE: Readonly<Record<BoardMarkColor, string>> = {
  red: '#dc2626',
  blue: '#2563eb',
  green: '#16a34a',
  black: '#18181b',
};
/** 線の太さ：画像の幅に対する比率（細・中・太） */
export const MARK_WIDTH_RATIO: Readonly<Record<BoardMarkWidth, number>> = { 1: 0.004, 2: 0.0075, 3: 0.013 };
/** 画面の言葉（右のパネル・`aria-label`・送る画像の説明） */
export const MARK_KIND_NAME: Readonly<Record<BoardMarkKind, string>> = {
  pen: 'ペン',
  arrow: '矢印',
  rect: '四角',
  ellipse: '丸',
  pin: '付箋ピン',
};

/** 1 つのコメントの、印の数・点の合計の上限 */
export const MARKS_PER_COMMENT = 12;
export const POINTS_PER_COMMENT = 256;
/** ペン 1 本の点の数（間引いたあと）の上限・下限 */
export const PEN_POINTS_MAX = 64;
export const PEN_POINTS_MIN = 2;
/** 同じ `(page, frame.id, image)` に付けられる、人の印の合計の上限（全コメントの合計：`comment`・`marks` が、ロックの下で数える） */
export const MARKS_PER_FRAME = 60;
/** AI が付ける印は、1 コメントに 4 つまで・ペンは使えない（付箋ピンで、「ここ」と指せる） */
export const AI_MARKS_MAX = 4;
/** 付箋ピンの文の長さ（コードポイント） */
export const PIN_TEXT_MAX = 80;
/** 矢印・四角・丸・ペンの外接の、長い辺の下限（画像に対する比率）。未満は、誤クリックとして作らない（画面も、同じ値で断る） */
export const MARK_MIN = 0.004;
/** 座標の桁（4 桁） */
const DIGITS = 10000;
/** 筆圧の桁（小数 2 桁） */
const PRESSURE_DIGITS = 100;
/** 筆圧 p（0〜1）→ 基準の太さに掛ける倍率：0.3 + 1.4p。p = 0.5 で 1（筆圧を送らないペンの 0.5 固定でも、今の太さになる） */
export const PRESSURE_SCALE_MIN = 0.3;
export const PRESSURE_SCALE_MAX = 1.7;
export const pressureScale = (p: number): number => PRESSURE_SCALE_MIN + (PRESSURE_SCALE_MAX - PRESSURE_SCALE_MIN) * p;
/** 筆圧の最大と最小の差がこれ未満の線は「筆圧なし」（入力側が `pressures` を持たせない判断に使う。サーバーは落とさない） */
export const PRESSURE_FLAT = 0.02;
/** `feedbackMark` が、ペンの要約に出す点の数（最大） */
export const PEN_PATH_POINTS = 8;

const POINTS_OF: Readonly<Record<Exclude<BoardMarkKind, 'pen'>, number>> = { arrow: 2, rect: 2, ellipse: 2, pin: 1 };
const MARK_KEYS = ['kind', 'color', 'width', 'points', 'pressures', 'text'] as const;
// ---- 検査（境界で一度だけ） ----

/** 0〜1 に丸め（範囲外は端へ）、4 桁にする。有限の数だけを渡す */
const unit = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * DIGITS) / DIGITS;

/** 点 1 つ：`[x, y]`（有限の数 2 つ。文字列・NaN・Infinity は不可）。範囲外の有限の数は、0〜1 に丸める */
function pointOf(raw: unknown): [number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const [x, y] = raw as unknown[];
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [unit(x), unit(y)];
}

/** 印 1 つの外接 `[x0, y0, x1, y1]` */
export function markBBox(mark: Pick<BoardMark, 'points'>): [number, number, number, number] {
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  for (const [x, y] of mark.points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/**
 * 印 1 つの検査。誤りは `errs` に積み、null。`ai`：AI が付ける印（ペンは不可）。
 * 種類ごとの点の数：`pen`＝2〜64・`arrow`・`rect`・`ellipse`＝2・`pin`＝1（`text` が必須：1〜80 字・`flat(reveal())`）。`text` は `pin` だけ
 */
function normMark(raw: unknown, w: string, errs: string[], ai: boolean): BoardMark | null {
  if (!isObj(raw)) {
    errs.push(`${w} はオブジェクトで指定してください`);
    return null;
  }
  const before = errs.length;
  for (const k of Object.keys(raw))
    if (!(MARK_KEYS as readonly string[]).includes(k)) {
      errs.push(`${w}.${shownKey(k)} は使えません（使えるキー：${MARK_KEYS.join('・')}）`);
    }
  const kind = own(raw, 'kind');
  if (typeof kind !== 'string' || !(MARK_KINDS as readonly string[]).includes(kind)) {
    errs.push(`${w}.kind は ${MARK_KINDS.join(' / ')} のどれか`);
    return null;
  }
  const k = kind as BoardMarkKind;
  if (ai && k === 'pen') errs.push(`${w}.kind は、AI が付ける印には pen を使えません（pin・arrow・rect・ellipse）`);

  const rawColor = own(raw, 'color');
  let color: BoardMarkColor = 'red';
  if (rawColor != null) {
    if (typeof rawColor === 'string' && (MARK_COLORS as readonly string[]).includes(rawColor))
      color = rawColor as BoardMarkColor;
    else errs.push(`${w}.color は ${MARK_COLORS.join(' / ')} のどれか`);
  }
  const rawWidth = own(raw, 'width');
  let width: BoardMarkWidth = 2;
  if (rawWidth != null) {
    if (typeof rawWidth === 'number' && (MARK_WIDTHS as readonly number[]).includes(rawWidth))
      width = rawWidth as BoardMarkWidth;
    else errs.push(`${w}.width は ${MARK_WIDTHS.join(' / ')} のどれか`);
  }

  const rawPoints = own(raw, 'points');
  const [lo, hi] = k === 'pen' ? [PEN_POINTS_MIN, PEN_POINTS_MAX] : [POINTS_OF[k], POINTS_OF[k]];
  const points: [number, number][] = [];
  if (!Array.isArray(rawPoints)) errs.push(`${w}.points は配列で指定してください`);
  else if (rawPoints.length < lo || rawPoints.length > hi)
    errs.push(`${w}.points は ${lo === hi ? `${lo} 点` : `${lo}〜${hi} 点`}（${MARK_KIND_NAME[k]}）`);
  else
    rawPoints.forEach((p, i) => {
      const pt = pointOf(p);
      if (pt) points.push(pt);
      else errs.push(`${w}.points[${i}] は [x, y]（有限の数 2 つ。0〜1：画像の左上が (0,0)）`);
    });

  // pressures：pen だけ・points（元の配列）と同じ長さ・有限の数（0〜1 に丸め、小数 2 桁）
  let pressures: number[] | undefined;
  const rawPressures = own(raw, 'pressures');
  if (rawPressures != null) {
    if (k !== 'pen') errs.push(`${w}.pressures は pen だけに付けられます`);
    else if (
      !Array.isArray(rawPressures) ||
      !Array.isArray(rawPoints) ||
      rawPressures.length !== rawPoints.length ||
      !rawPressures.every((p) => typeof p === 'number' && Number.isFinite(p))
    )
      errs.push(`${w}.pressures は points と同じ長さの数の配列（各 0〜1）`);
    else
      pressures = (rawPressures as number[]).map(
        (p) => Math.round(Math.min(1, Math.max(0, p)) * PRESSURE_DIGITS) / PRESSURE_DIGITS,
      );
  }

  let text: string | undefined;
  const rawText = own(raw, 'text');
  if (k === 'pin') {
    if (typeof rawText !== 'string') errs.push(`${w}.text が必要です（付箋ピンの文：1〜${PIN_TEXT_MAX} 字）`);
    else if (rawText.length > PIN_TEXT_MAX * RAW_FACTOR) errs.push(`${w}.text は ${PIN_TEXT_MAX} 字まで`);
    else {
      const s = flat(reveal(rawText));
      if (!s) errs.push(`${w}.text が空（付箋ピンの文は必須です）`);
      else if (cpLength(s) > PIN_TEXT_MAX) errs.push(`${w}.text は ${PIN_TEXT_MAX} 字まで`);
      else text = s;
    }
  } else if (rawText != null) errs.push(`${w}.text は pin だけに付けられます`);

  if (errs.length > before) return null;
  if (k !== 'pin') {
    const [x0, y0, x1, y1] = markBBox({ points });
    if (Math.max(x1 - x0, y1 - y0) < MARK_MIN)
      errs.push(`${w} が小さすぎます（画像の ${MARK_MIN * 100}% 以上の大きさが要ります）`);
  }
  if (errs.length > before) return null;
  return {
    kind: k,
    color,
    width,
    points,
    ...(pressures ? { pressures } : {}),
    ...(text !== undefined ? { text } : {}),
  };
}

/** `normMarks` の設定。`ai`：AI が付ける印（4 つまで・ペンは不可） */
export interface NormMarksOptions {
  ai?: boolean;
}

/**
 * 印の配列（コメントの位置の一部・`marks` API の本体）の検査と整形。`w`：誤りの文言の頭（`anchor.board.marks`）。**すべての誤りを `errs` に集める**（呼ぶ側が、まとめて 400 にする）。
 * なければ（null・undefined）空の配列。誤りがあれば null（新しい配列・オブジェクトを返す：入力を、そのまま保たない）。誤りの文言は、位置と規則だけ（ピンの文などの値を入れない）。
 * 検査：配列（巨大な配列は、中身を回す前に断る）・1 コメントに 12 まで（AI は 4）・点の合計 256 まで・種類ごとの点の数（ペンは 2〜64）・座標は有限の数（0〜1 に丸める・4 桁）・
 * 色・太さは固定の語・ピンの文（必須・1〜80 字・見える形）・小さすぎる印（外接の長い辺が `MARK_MIN` 未満）・未知のキー
 */
export function normMarks(raw: unknown, w: string, errs: string[], opts: NormMarksOptions = {}): BoardMark[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    errs.push(`${w} は配列で指定してください`);
    return null;
  }
  const ai = opts.ai === true;
  const max = ai ? AI_MARKS_MAX : MARKS_PER_COMMENT;
  if (raw.length > max) {
    errs.push(`${w} は ${max} 個まで${ai ? '（AI が付ける印）' : ''}`);
    return null;
  }
  const before = errs.length;
  const marks: BoardMark[] = [];
  raw.forEach((m, i) => {
    const mark = normMark(m, `${w}[${i}]`, errs, ai);
    if (mark) marks.push(mark);
  });
  if (errs.length > before) return null;
  const points = marks.reduce((n, m) => n + m.points.length, 0);
  if (points > POINTS_PER_COMMENT) {
    errs.push(`${w} の点の合計は ${POINTS_PER_COMMENT} 点まで`);
    return null;
  }
  return marks;
}

/** 位置（`Anchor`・`RoundAnchor` の形）が、書き込みの印を持つか。印があれば、本文が空でも、コメントになる */
export const hasMarks = (a: { board?: { marks?: readonly unknown[] } } | null | undefined): boolean =>
  (a?.board?.marks?.length ?? 0) > 0;

// ---- 位置の言葉・AI が読む形 ----

/** 画像を 3×3 に分けたときの、`bbox` の中心の位置の言葉（左上・上・右上・左・中央・右・左下・下・右下） */
const AT = [
  ['左上', '上', '右上'],
  ['左', '中央', '右'],
  ['左下', '下', '右下'],
] as const;

export function markAt(bbox: readonly [number, number, number, number]): string {
  const cell = (v: number): 0 | 1 | 2 => (v < 1 / 3 ? 0 : v < 2 / 3 ? 1 : 2);
  return AT[cell((bbox[1] + bbox[3]) / 2)][cell((bbox[0] + bbox[2]) / 2)];
}

/** ペンの点を、等間隔（添字）に、`PEN_PATH_POINTS` 点まで取る（それ以下なら、すべて） */
export function penPath(points: readonly [number, number][]): [number, number][] {
  if (points.length <= PEN_PATH_POINTS) return points.map(([x, y]) => [x, y]);
  return Array.from({ length: PEN_PATH_POINTS }, (_, i) => {
    const p = points[Math.round((i * (points.length - 1)) / (PEN_PATH_POINTS - 1))] as [number, number];
    return [p[0], p[1]];
  });
}

/**
 * AI が読む形（`poll`・`pull` の出力にだけ使う。保存しない）：`bbox`・`at` を足す。**ペンは、`points` を出さず**（最大 64 点：長い）、`pointsCount`・`path` を出す。
 * キーの順：`kind,color,width,points|pointsCount,path,text,bbox,at`
 */
export function feedbackMark(m: BoardMark): FeedbackMark {
  const bbox = markBBox(m);
  return {
    kind: m.kind,
    color: m.color,
    width: m.width,
    ...(m.kind === 'pen' ? { pointsCount: m.points.length, path: penPath(m.points) } : { points: m.points }),
    ...(m.text !== undefined ? { text: m.text } : {}),
    bbox,
    at: markAt(bbox),
  };
}

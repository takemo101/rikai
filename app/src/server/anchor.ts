// アンカー（コメントの範囲）の整形：外から来た値を、境界で一度だけ、型のある形にする（文字数を切る・範囲を丸める）。
import { ANCHOR_CONTEXT_MAX, ANCHOR_LABEL_MAX, ANCHOR_QUOTE_MAX } from '../shared/anchor';
import { BOARD_ID, BOARD_REF_TITLE_MAX, boardImageName, imageNameError } from '../shared/board';
import { normMarks } from '../shared/boardMarks';
import { FLOW_ID, FLOW_LABEL_MAX, FLOW_REF_TITLE_MAX, isEdgeRefId } from '../shared/flow';
import { flat, int } from '../shared/frame-check';
import { normSel, reveal, shownLength } from '../shared/reveal';
import { SLIDE_ID, SLIDE_TITLE_MAX } from '../shared/slides';
import type { Anchor, BoardFrameRef, BoardMark, BoardRef, FlowRef, Rect, SlideRef } from '../shared/types';
import { str } from './util';

type Loose = Record<string, unknown>;

// 本文の、範囲（左上にあるブロック〔画像・図があれば、その最初の画像・図〕の大きさに対する比率。左上が原点）。
// 範囲は、その基準の外へ出てよい（複数のブロックにまたがる・小さな画像を含む段落の、広い範囲）ので、左上は −100〜100・幅と高さは 1000 まで。
// 4 桁に丸める。数でない・小さすぎる（0.05% 未満。縦に長いブロックの中の、1 行の範囲を残すため、低くしてある）なら、範囲なし
export function normRect(r: unknown): Rect | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Loose;
  const raw = [o.x, o.y, o.w, o.h].map(Number);
  if (!raw.every(Number.isFinite)) return null;
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v * 10000) / 10000));
  const w = c(raw[2], 0, 1000);
  const h = c(raw[3], 0, 1000);
  return w < 0.0005 || h < 0.0005 ? null : { x: c(raw[0], -100, 100), y: c(raw[1], -100, 100), w, h };
}

const own = (o: object, k: string): unknown => (Object.hasOwn(o, k) ? (o as Loose)[k] : undefined);

/**
 * スライド全体を指す印（`Anchor.slide`：F73）の整形：`id`（`SLIDE_ID` の形。なければ、`slide` ごと持たない）・`n`（1〜999 の整数。ほかは省く）・`title`（見える形・空白は 1 つに整える・
 * `SLIDE_TITLE_MAX` 字〔`\uXXXX` は 1 字〕まで。長すぎる・空は省く：切らない＝何度かけても同じ）。自分の持つキーだけを読む。AI の `threads[].anchor.slide` は、`{ id }` だけでよい
 */
export function normSlide(v: unknown): SlideRef | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const id = own(v, 'id');
  if (typeof id !== 'string' || !SLIDE_ID.test(id)) return null;
  const n = own(v, 'n');
  const rawTitle = own(v, 'title');
  const title = typeof rawTitle === 'string' && rawTitle.length <= SLIDE_TITLE_MAX * 10 ? flat(reveal(rawTitle)) : '';
  return {
    id,
    ...(typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 999 ? { n } : {}),
    ...(title && shownLength(title) <= SLIDE_TITLE_MAX ? { title } : {}),
  };
}

/** 手がかりの文字（見える形・空白は 1 つに整える・`max` 字〔`\uXXXX` は 1 字〕まで。長すぎる・空は省く：切らない＝何度かけても同じ） */
const hint = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max * 10) return '';
  const s = flat(reveal(v));
  return s && shownLength(s) <= max ? s : '';
};

/**
 * フローのカード・線を指す印（`Anchor.flow`：F77）の整形：`kind`（`card`・`edge`）と `id`（カード：`FLOW_ID`・線：`FLOW_ID` か導いた ID `from>to[#n]`）が、そろわなければ、`flow` ごと持たない。
 * 手がかり：カードの `title`（`FLOW_REF_TITLE_MAX` 字まで）・線の `from`・`to`（`FLOW_ID`）・`label`（`FLOW_LABEL_MAX` 字まで）。種類に合わない手がかりは省く。自分の持つキーだけを読む。AI の `threads[].anchor.flow` は、`{ kind, id }` だけでよい
 */
export function normFlowRef(v: unknown): FlowRef | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const kind = own(v, 'kind');
  const id = own(v, 'id');
  if (kind !== 'card' && kind !== 'edge') return null;
  if (typeof id !== 'string' || !(kind === 'card' ? FLOW_ID.test(id) : isEdgeRefId(id))) return null;
  if (kind === 'card') {
    const title = hint(own(v, 'title'), FLOW_REF_TITLE_MAX);
    return { kind, id, ...(title ? { title } : {}) };
  }
  const from = own(v, 'from');
  const to = own(v, 'to');
  const label = hint(own(v, 'label'), FLOW_LABEL_MAX);
  return {
    kind,
    id,
    ...(typeof from === 'string' && FLOW_ID.test(from) ? { from } : {}),
    ...(typeof to === 'string' && FLOW_ID.test(to) ? { to } : {}),
    ...(label ? { label } : {}),
  };
}

/** ボードの位置（`anchor.board`）の誤りの集め先：`errs`（呼ぶ側が、まとめて 400）・`w`＝文言の頭（`anchor.board`・`threads[0].anchor.board`）。なければ（`ctx` なし）、誤りは、`board` ごと持たない */
export interface BoardCtx {
  errs: string[];
  w: string;
}

/** ボードの位置は、要素・範囲・スライド・フローの位置と、一緒に持てない（`Anchor.rect` は使わない：印の外接は、`marks` から求める）。文（`quote` ほか）は、画面の経路が `quote: ''` を送るので、断らず、保存するときに捨てる（`NO_TEXT`） */
const BOARD_EXCLUSIVE = ['rect', 'sel', 'slide', 'flow'] as const;

/** ボードの位置を持つ `Anchor` の、文の欄：空。`where`・ラベルの重複（`isFrameWide`）は、`board` だけを見る（文は、効かない）ので、文が残ると、保存する形が 2 つになる */
const NO_TEXT = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '' };

/** `anchor` にボードの位置を付ける（文の欄は空にする：`normAnchor` が、`board` を持つ位置にするのと同じ） */
export function setBoardRef(anchor: Anchor, ref: BoardRef): void {
  Object.assign(anchor, NO_TEXT);
  anchor.board = ref;
}

/**
 * ボードのフレームを指す印（`Anchor.board`：F78・F79）の整形（画面からのコメント）：`frame`（`id`＝`BOARD_ID`・`image`＝`assets/` の中の画像の名前〔必須〕。手がかり：`n`・`title`・`rev`）と、`marks`（`normMarks`）。
 * 誤りは `ctx.errs` に積む（`ctx` がなければ、積まず、null）。手がかりは、保存するとき、サーバーが、最新のボードの値で付け直す（`boardRefOf`）
 */
function normBoardRef(v: unknown, ctx?: BoardCtx): BoardRef | null {
  const errs = ctx?.errs ?? [];
  const w = ctx?.w ?? 'anchor.board';
  const before = errs.length;
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    errs.push(`${w} はオブジェクトで指定してください`);
    return null;
  }
  const rawFrame = own(v, 'frame');
  const id = rawFrame && typeof rawFrame === 'object' ? own(rawFrame, 'id') : undefined;
  const rawImage = rawFrame && typeof rawFrame === 'object' ? own(rawFrame, 'image') : undefined;
  const image = boardImageName(rawImage);
  if (typeof id !== 'string' || !BOARD_ID.test(id)) errs.push(`${w}.frame.id が不正です（ボードのフレームの id）`);
  if (image === null)
    errs.push(
      typeof rawImage === 'string' && rawImage.includes('%')
        ? `${w}.frame.image が不正です: ${imageNameError(rawImage)}`
        : `${w}.frame.image が不正です（assets/ の中の、画像の名前）`,
    );
  const marks = normMarks(own(v, 'marks'), `${w}.marks`, errs);
  if (errs.length > before || typeof id !== 'string' || image === null || !marks) return null;
  const f = rawFrame as object;
  const n = int(own(f, 'n'), 1, 999);
  const rev = int(own(f, 'rev'), 1, 9999);
  const title = hint(own(f, 'title'), BOARD_REF_TITLE_MAX);
  const frame: BoardFrameRef = {
    id,
    image,
    ...(n !== null ? { n } : {}),
    ...(title ? { title } : {}),
    ...(rev !== null ? { rev } : {}),
  };
  return { frame, ...(marks.length ? { marks } : {}) };
}

/**
 * AI の `threads[].anchor.board`（`{ frame: { id }, marks? }`）の整形：フレームの `id` と、印（`normMarks`：4 つまで・ペンなし）だけを取る（`image`・手がかりは、`apply` が、最新のボードから付ける：`boardRefOf`）。
 * 未知のキーは、断る。誤りは `errs` に積む（なければ null）
 */
export function normBoardAnchor(v: unknown, w: string, errs: string[]): { id: string; marks: BoardMark[] } | null {
  const before = errs.length;
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    errs.push(`${w} はオブジェクトで指定してください`);
    return null;
  }
  for (const k of Object.keys(v))
    if (k !== 'frame' && k !== 'marks')
      errs.push(`${w}.${flat(reveal(k)).slice(0, 40)} は使えません（使えるキー：frame・marks）`);
  const frame = own(v, 'frame');
  const id = frame && typeof frame === 'object' && !Array.isArray(frame) ? own(frame, 'id') : undefined;
  if (typeof id !== 'string' || !BOARD_ID.test(id)) errs.push(`${w}.frame.id が不正です（ボードのフレームの id）`);
  const marks = normMarks(own(v, 'marks'), `${w}.marks`, errs, { ai: true });
  return errs.length > before || typeof id !== 'string' || !marks ? null : { id, marks };
}

/** ボードの位置と一緒に持てない位置（`BOARD_EXCLUSIVE`）を、持っているか：持っていれば、その名前 */
export const boardConflict = (o: Loose): string | null => {
  if (o.board == null) return null;
  return BOARD_EXCLUSIVE.find((k) => o[k] != null) ?? null;
};

/** `ctx`：ボードの位置（`anchor.board`）の誤りの集め先（画面からのコメント。なければ、誤りのボードの位置は、持たない）。AI の `threads[].anchor`（`apply`）は、`board` を除いて渡す（`normBoardAnchor` が別に検査する） */
export function normAnchor(a: unknown, ctx?: BoardCtx): Anchor | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Loose;
  const conflict = boardConflict(o);
  if (conflict && ctx) ctx.errs.push(`${ctx.w} と anchor.${conflict} は、同時に指定できません`);
  const board = o.board != null ? normBoardRef(o.board, ctx) : null;
  const rect = board ? null : normRect(o.rect);
  const sel = board ? '' : normSel(o.sel);
  const slide = board ? null : normSlide(o.slide);
  const flow = board ? null : normFlowRef(o.flow);
  return {
    ...(board
      ? NO_TEXT
      : {
          blockId: str(o.blockId, 40),
          blockHash: str(o.blockHash, 40),
          blockTag: str(o.blockTag, 16),
          blockText: str(o.blockText, 200),
          quote: str(o.quote, ANCHOR_QUOTE_MAX),
          prefix: str(o.prefix, ANCHOR_CONTEXT_MAX),
          suffix: str(o.suffix, ANCHOR_CONTEXT_MAX),
        }),
    label: str(o.label, ANCHOR_LABEL_MAX),
    ...(rect ? { rect } : {}),
    ...(sel ? { sel } : {}),
    ...(slide ? { slide } : {}),
    ...(flow ? { flow } : {}),
    ...(board ? { board } : {}),
  };
}

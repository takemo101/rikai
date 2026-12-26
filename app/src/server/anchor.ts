// アンカー（コメントの範囲）の整形：外から来た値を、境界で一度だけ、型のある形にする（文字数を切る・範囲を丸める）。
import { ANCHOR_CONTEXT_MAX, ANCHOR_LABEL_MAX, ANCHOR_QUOTE_MAX } from '../shared/anchor';
import {
  BOARD_ID,
  BOARD_REF_TITLE_MAX,
  BOARD_TAKE_ID,
  BOARD_VIDEO_MAX_FRAMES,
  boardImageName,
  boardVideoName,
  imageNameError,
} from '../shared/board';
import { normMarks } from '../shared/boardMarks';
import { FLOW_ID, FLOW_LABEL_MAX, FLOW_REF_TITLE_MAX, isEdgeRefId } from '../shared/flow';
import { flat, int, isObj } from '../shared/frame-check';
import { normSel, reveal, shownLength } from '../shared/reveal';
import { SLIDE_ID, SLIDE_TITLE_MAX } from '../shared/slides';
import type { Anchor, BoardAt, BoardFrameRef, BoardMark, BoardRef, FlowRef, Rect, SlideRef } from '../shared/types';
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
 * 動画の時刻（`Anchor.board.at`：F83）の整形（形だけ。素材の種類・コマ数との照合は、`boardRules` の `atProblem`）：コマ番号は 0 始まりの整数・`to` は `from` より後。
 * `mark`（印のコマ。なければ `from`）は「印があり、`to` があり、`from` と違う」ときだけ持つ。指定なしは undefined・誤りは `errs` に積んで null
 */
function normAt(v: unknown, marked: boolean, w: string, errs: string[]): BoardAt | null | undefined {
  if (v == null) return undefined;
  const o = isObj(v) ? v : {};
  const frameNo = (k: string) => int(own(o, k), 0, BOARD_VIDEO_MAX_FRAMES - 1);
  const from = frameNo('from');
  const to = own(o, 'to') == null ? undefined : frameNo('to');
  const mark = own(o, 'mark') == null ? undefined : frameNo('mark');
  if (
    from === null ||
    to === null ||
    mark === null ||
    (to !== undefined && to <= from) ||
    // 区間がないのに、`from` と違う印のコマ：どちらのコマか決められない
    (marked && to === undefined && mark !== undefined && mark !== from)
  ) {
    errs.push(
      `${w} が不正です（{ from, to?, mark? }。コマ番号は 0 始まりの整数・to は from より後・mark は区間があるときだけ）`,
    );
    return null;
  }
  return {
    from,
    ...(to !== undefined ? { to } : {}),
    ...(marked && mark !== undefined && mark !== from ? { mark } : {}),
  };
}

/**
 * ボードのフレームを指す印（`Anchor.board`：F78・F79）の整形（画面からのコメント）：`frame`（`id`＝`BOARD_ID`・素材は `image` か `video` の**どちらか 1 つ**〔`assets/` の中の名前〕・`take`〔動画のテイクだけ〕。
 * 手がかり：`n`・`title`・`rev`）と、`at`（動画の時刻：`normAt`）・`marks`（`normMarks`）。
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
  const f = isObj(rawFrame) ? rawFrame : {};
  const id = own(f, 'id');
  const rawImage = own(f, 'image');
  const rawVideo = own(f, 'video');
  const take = own(f, 'take');
  if (typeof id !== 'string' || !BOARD_ID.test(id)) errs.push(`${w}.frame.id が不正です（ボードのフレームの id）`);
  let media: { image: string } | { video: string } | null = null;
  if (rawImage != null && rawVideo != null)
    errs.push(`${w}.frame は、image か video の、どちらか 1 つだけを指定してください`);
  else if (rawVideo != null) {
    const video = boardVideoName(rawVideo);
    if (video === null) errs.push(`${w}.frame.video が不正です（assets/ の中の、動画の名前）`);
    else media = { video };
  } else {
    const image = boardImageName(rawImage);
    if (image !== null) media = { image };
    else
      errs.push(
        typeof rawImage === 'string' && rawImage.includes('%')
          ? `${w}.frame.image が不正です: ${imageNameError(rawImage)}`
          : `${w}.frame.image が不正です（assets/ の中の、画像の名前）`,
      );
  }
  if (take != null && !(typeof take === 'string' && BOARD_TAKE_ID.test(take) && rawVideo != null))
    errs.push(`${w}.frame.take が不正です（動画の、テイクの id）`);
  const marks = normMarks(own(v, 'marks'), `${w}.marks`, errs);
  const at = normAt(own(v, 'at'), !!marks?.length, `${w}.at`, errs);
  if (errs.length > before || typeof id !== 'string' || media === null || !marks) return null;
  const n = int(own(f, 'n'), 1, 999);
  const rev = int(own(f, 'rev'), 1, 9999);
  const title = hint(own(f, 'title'), BOARD_REF_TITLE_MAX);
  const frame: BoardFrameRef = {
    id,
    ...media,
    ...(typeof take === 'string' ? { take } : {}),
    ...(n !== null ? { n } : {}),
    ...(title ? { title } : {}),
    ...(rev !== null ? { rev } : {}),
  };
  return { frame, ...(at ? { at } : {}), ...(marks.length ? { marks } : {}) };
}

/**
 * AI の `threads[].anchor.board`（`{ frame: { id, take? }, at?, marks? }`）の整形：フレームの `id`・テイクと、時刻（`normAt`）・印（`normMarks`：4 つまで・ペンなし）だけを取る（素材・手がかりは、`apply` が、最新のボードから付ける：`boardRefOf`）。
 * 未知のキーは、断る。誤りは `errs` に積む（なければ null）
 */
export function normBoardAnchor(
  v: unknown,
  w: string,
  errs: string[],
): { id: string; take?: string; at?: BoardAt; marks: BoardMark[] } | null {
  const before = errs.length;
  if (!isObj(v)) {
    errs.push(`${w} はオブジェクトで指定してください`);
    return null;
  }
  const unknownKeys = (o: object, path: string, keys: readonly string[]) => {
    for (const k of Object.keys(o))
      if (!keys.includes(k))
        errs.push(`${path}.${flat(reveal(k)).slice(0, 40)} は使えません（使えるキー：${keys.join('・')}）`);
  };
  unknownKeys(v, w, ['frame', 'at', 'marks']);
  const frame = own(v, 'frame');
  const id = isObj(frame) ? own(frame, 'id') : undefined;
  const take = isObj(frame) ? own(frame, 'take') : undefined;
  if (typeof id !== 'string' || !BOARD_ID.test(id)) errs.push(`${w}.frame.id が不正です（ボードのフレームの id）`);
  if (take != null && !(typeof take === 'string' && BOARD_TAKE_ID.test(take)))
    errs.push(`${w}.frame.take が不正です（テイクの id）`);
  const marks = normMarks(own(v, 'marks'), `${w}.marks`, errs, { ai: true });
  const rawAt = own(v, 'at');
  if (isObj(rawAt)) unknownKeys(rawAt, `${w}.at`, ['from', 'to', 'mark']);
  const at = normAt(rawAt, !!marks?.length, `${w}.at`, errs);
  if (errs.length > before || typeof id !== 'string' || !marks) return null;
  return { id, ...(typeof take === 'string' ? { take } : {}), ...(at ? { at } : {}), marks };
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

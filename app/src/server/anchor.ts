// アンカー（コメントの範囲）の整形：外から来た値を、境界で一度だけ、型のある形にする（文字数を切る・範囲を丸める）。
import { ANCHOR_CONTEXT_MAX, ANCHOR_LABEL_MAX, ANCHOR_QUOTE_MAX } from '../shared/anchor';
import { FLOW_ID, FLOW_LABEL_MAX, FLOW_REF_TITLE_MAX, isEdgeRefId } from '../shared/flow';
import { flat } from '../shared/frame-check';
import { normSel, reveal, shownLength } from '../shared/reveal';
import { SLIDE_ID, SLIDE_TITLE_MAX } from '../shared/slides';
import type { Anchor, FlowRef, Rect, SlideRef } from '../shared/types';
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

export function normAnchor(a: unknown): Anchor | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Loose;
  const rect = normRect(o.rect);
  const sel = normSel(o.sel);
  const slide = normSlide(o.slide);
  const flow = normFlowRef(o.flow);
  return {
    blockId: str(o.blockId, 40),
    blockHash: str(o.blockHash, 40),
    blockTag: str(o.blockTag, 16),
    blockText: str(o.blockText, 200),
    quote: str(o.quote, ANCHOR_QUOTE_MAX),
    prefix: str(o.prefix, ANCHOR_CONTEXT_MAX),
    suffix: str(o.suffix, ANCHOR_CONTEXT_MAX),
    label: str(o.label, ANCHOR_LABEL_MAX),
    ...(rect ? { rect } : {}),
    ...(sel ? { sel } : {}),
    ...(slide ? { slide } : {}),
    ...(flow ? { flow } : {}),
  };
}

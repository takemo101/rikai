// スライドのあるページ（F73。`?deck=1` で作った枠）の「橋」の契約：枠 → 画面のメッセージ（`slides`・`slide-state`・`slide-thumb`・`nav`・`key`）の検査。DOM に触れない純粋な関数だけ。
// 流儀は `htmlpage-bridge.ts`（F72）と同じ：枠の中のコードは**非信頼**で、形・長さ・数の範囲・整合を確かめてから使い、余分なキー・型違い・上限超えは全体を捨てる（null）。
import { exactKeys, fin, flat, has, int, isObj } from './frame-check';
import { PNG_DATA_URL, REQ_ID } from './htmlapp-bridge';
import { arrayOf, HASH, type PageDoc, REV_MAX, strMax } from './htmlpage-bridge';
import { reveal } from './reveal';
import { SLIDE_H, SLIDE_W } from './slide-stage';
import {
  SLIDE_ID,
  SLIDE_NOTE_MAX,
  SLIDE_RUN_CHARS,
  SLIDE_RUNS_CHARS,
  SLIDE_RUNS_MAX,
  SLIDE_THUMB_SIZES,
  SLIDE_TITLE_MAX,
  SLIDES_MAX,
  type SlideItem,
  type SlideRun,
  type SlidesInfo,
  type SlideThumbSize,
} from './slides';

const SLIDES_KEYS = ['__rikai', 'type', 'rev', 'items'] as const;
const SLIDE_ITEM_KEYS = ['id', 'title', 'note', 'hash'] as const;
const STATE_KEYS = ['__rikai', 'type', 'rev', 'cur'] as const;
const THUMB_KEYS = ['__rikai', 'type', 'id', 'slide', 'png'] as const;
/** `full-text` への応答：`runs`（文字の実行：`png` が null なら null）が加わる */
const THUMB_TEXT_KEYS = [...THUMB_KEYS, 'runs'] as const;
const RUN_KEYS = ['t', 'x', 'y', 'w', 'h', 'fs', 'fw', 'it', 'c', 'ff', 'al', 'ul', 'ls'] as const;
const RUN_COLOR = /^#[0-9a-fA-F]{6}$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字・行区切り・双方向の制御を除くのが目的
const RUN_TEXT_BAD = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
// `test` に使うので、`g` を付けない（`g` つきの `test` は `lastIndex` を持ち、呼ぶたびに結果が変わる）。文字クラスは `RUN_TEXT_BAD` と同じ
const RUN_FONT_BAD = new RegExp(RUN_TEXT_BAD.source);
const RUN_FONT_MAX = 64;
/** 文字の実行の `x`・`y` が、舞台（`SLIDE_W`×`SLIDE_H`）の外へはみ出してよい幅 */
const RUN_MARGIN = 200;

/**
 * 枠のメッセージの `rev`（整数・0 以上）だけを読む（自分の持つキーだけ。ほかは見ない。検査ではない）。**`slides`・`slide-state` が、`page-doc` より先に届いた**とき（`rev` が、親の持つ `PageDoc.rev` より大きい）に、
 * 呼ぶ側が「1 つだけ覚えて、`page-doc` が追いついてから、`parseSlides` に渡す」ために使う。形が違えば null
 */
export function peekRev(data: unknown): number | null {
  return isObj(data) && has.call(data, 'rev') ? int(data.rev, 0, REV_MAX) : null;
}

/**
 * `{ __rikai: 1, type: 'slides', rev, items }` の検査（スライドの一覧）。`rev`：整数・**親の持つ `doc.rev` と同じ**（違えば null。先に届いたものを覚えるのは、呼ぶ側：`peekRev`）。
 * `items`（`SLIDES_MAX` まで。要素を読む前に断る。0 枚も可）の要素：`{ id, title, note, hash }`・`id` は `SLIDE_ID` の形で**重ならない**・`title`（`SLIDE_TITLE_MAX` まで）・`note`（`SLIDE_NOTE_MAX` まで）は、
 * `reveal` 済み（`title` は空白も整える）・`hash` は `[0-9a-z]` の 1〜16 字。`doc` の各ブロックの `slide` が、`items` の範囲の内側（整合しない一覧は、全体を捨てる）。
 * 余分なキー・欠けたキー・型違い・小数・NaN・上限超えは、全体を捨てる。返すのは、新しく作ったオブジェクト
 */
export function parseSlides(data: unknown, doc: Pick<PageDoc, 'rev' | 'blocks'>): SlidesInfo | null {
  if (!isObj(data) || !exactKeys(data, SLIDES_KEYS) || data.__rikai !== 1 || data.type !== 'slides') return null;
  if (data.rev !== doc.rev) return null;
  const list = arrayOf(data.items, SLIDES_MAX);
  if (!list) return null;
  const items: SlideItem[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!isObj(it) || !exactKeys(it, SLIDE_ITEM_KEYS)) return null;
    const { id, hash } = it;
    const title = strMax(it.title, SLIDE_TITLE_MAX);
    const note = strMax(it.note, SLIDE_NOTE_MAX);
    if (typeof id !== 'string' || !SLIDE_ID.test(id) || ids.has(id)) return null;
    if (typeof hash !== 'string' || !HASH.test(hash)) return null;
    if (title === null || note === null) return null;
    ids.add(id);
    items.push({ id, title: flat(reveal(title)), note: reveal(note), hash });
  }
  for (const b of doc.blocks) if (b.slide !== undefined && b.slide >= items.length) return null;
  return { rev: doc.rev, items };
}

/**
 * `{ __rikai: 1, type: 'slide-state', rev, cur }` の検査（現在の位置：スライドの番号だけ。変わったときだけ届く）。`rev` は `slides.rev` と同じ・`cur` は `[0, 枚数)` の整数。
 * 表示を変えるだけの値（コメント・保存・外への操作に使わない）。返すのは `{ rev, cur }`
 */
export function parseSlideState(data: unknown, slides: SlidesInfo): { rev: number; cur: number } | null {
  if (!isObj(data) || !exactKeys(data, STATE_KEYS) || data.__rikai !== 1 || data.type !== 'slide-state') return null;
  if (data.rev !== slides.rev) return null;
  const cur = int(data.cur, 0, slides.items.length - 1);
  return cur === null ? null : { rev: slides.rev, cur };
}

/**
 * `{ __rikai: 1, type: 'slide-thumb', id, slide, png }` の検査（`thumb-req` への応答）。`id` は、親が出した要求の印（`expectId`）と同じで、`snapshotId` の形・`slide` は `[0, 枚数)`・
 * `png` は、`data:image/png;base64,` の PNG（長さは、**要求した `size` の上限**〔`SLIDE_THUMB_SIZES`：`thumb` は 120,000 字・`full-text` は 6 MB〕まで。`full-text` の応答には、`runs`（`parseSlideRuns`）が付く）か、null（撮れなかった）。
 * 応答は、`size` を持たない：親は、自分が出した要求の `size` で検査する（枠が、別の大きさを名乗れない）。「1 回だけ」・要求した `slide` との一致・画像として読めるか・寸法（`decodesWithinLimit`）は、呼ぶ側が見る
 */
export function parseSlideThumb(
  data: unknown,
  expectId: string,
  slides: SlidesInfo,
  size: SlideThumbSize,
): { id: string; slide: number; png: string | null; runs?: SlideRun[] | null } | null {
  const text = size === 'full-text';
  if (
    !isObj(data) ||
    !exactKeys(data, text ? THUMB_TEXT_KEYS : THUMB_KEYS) ||
    data.__rikai !== 1 ||
    data.type !== 'slide-thumb'
  )
    return null;
  const { id, png } = data;
  if (typeof id !== 'string' || !REQ_ID.test(id) || id !== expectId) return null;
  const slide = int(data.slide, 0, slides.items.length - 1);
  if (slide === null) return null;
  if (png === null)
    return text ? (data.runs === null ? { id, slide, png: null, runs: null } : null) : { id, slide, png: null };
  if (typeof png !== 'string' || png.length > SLIDE_THUMB_SIZES[size].chars || !PNG_DATA_URL.test(png)) return null;
  if (!text) return { id, slide, png };
  const runs = parseSlideRuns(data.runs);
  return runs ? { id, slide, png, runs } : null;
}

/**
 * 文字の実行（`slide-thumb` の `runs`：`full-text` への応答）の検査：**表示上の 1 行ごと**の配列（`SLIDE_RUNS_MAX` 行まで・合計 `SLIDE_RUNS_CHARS` 字まで。要素を読む前に断る）。枠（資料の JS）が偽造しうる値なので、
 * 各行を、**過不足のないキー**（`SlideRun`）・型・**有限の数値の範囲**（`x`＝−200〜2120・`y`＝−200〜1280・`w`・`h`＝0〜2200・`fs`＝4〜400・`ls`＝−50〜200）・`fw`（100〜900 → 400｜700）・`c`（`#rrggbb` だけ・小文字にする）・
 * `ff`（64 字まで・制御文字なし）・`al`（`l`｜`c`｜`r`）・`it`・`ul`（真偽）で検査し、**新しいオブジェクト**を返す（余分なキー・欠けたキー・型違い・NaN・無限・上限超えは、全体を捨てる）。
 * `t`（1 行 `SLIDE_RUN_CHARS` 字まで）は、空白を 1 つに詰め、制御文字・行区切り・双方向の制御を除き、前後を削る：空になる行は、捨てる（失敗にはしない）。値は、1 度だけ読む
 */
export function parseSlideRuns(data: unknown): SlideRun[] | null {
  const list = arrayOf(data, SLIDE_RUNS_MAX);
  if (!list) return null;
  const out: SlideRun[] = [];
  let chars = 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!isObj(o) || !exactKeys(o, RUN_KEYS)) return null;
    const { t, x, y, w, h, fs, fw, it, c, ff, al, ul, ls } = o;
    if (typeof t !== 'string' || t.length > SLIDE_RUN_CHARS) return null;
    chars += t.length;
    if (chars > SLIDE_RUNS_CHARS) return null;
    const nx = fin(x, -RUN_MARGIN, SLIDE_W + RUN_MARGIN);
    const ny = fin(y, -RUN_MARGIN, SLIDE_H + RUN_MARGIN);
    const nw = fin(w, 0, 2200);
    const nh = fin(h, 0, 2200);
    const nfs = fin(fs, 4, 400);
    const nfw = fin(fw, 100, 900);
    const nls = fin(ls, -50, 200);
    if (nx === null || ny === null || nw === null || nh === null || nfs === null || nfw === null || nls === null)
      return null;
    if (typeof it !== 'boolean' || typeof ul !== 'boolean') return null;
    if (typeof c !== 'string' || !RUN_COLOR.test(c)) return null;
    if (typeof ff !== 'string' || ff.length > RUN_FONT_MAX || RUN_FONT_BAD.test(ff)) return null;
    if (al !== 'l' && al !== 'c' && al !== 'r') return null;
    const text = t.replace(/\s+/g, ' ').replace(RUN_TEXT_BAD, '').trim();
    if (!text) continue;
    out.push({
      t: text,
      x: r2(nx),
      y: r2(ny),
      w: r2(nw),
      h: r2(nh),
      fs: r2(nfs),
      fw: nfw >= 600 ? 700 : 400,
      it,
      c: c.toLowerCase(),
      ff,
      al,
      ul,
      ls: r2(nls),
    });
  }
  return out;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** `{ __rikai: 1, type: 'nav', dir }` の検査（タッチのスワイプ。`next`｜`prev`）。前後の計算は、親（`nextSlide`・`prevSlide`）。余分なキー・知らない値は null */
export function parseNav(data: unknown): 'next' | 'prev' | null {
  if (!isObj(data) || !exactKeys(data, ['__rikai', 'type', 'dir']) || data.__rikai !== 1 || data.type !== 'nav')
    return null;
  return data.dir === 'next' || data.dir === 'prev' ? data.dir : null;
}

/**
 * `{ __rikai: 1, type: 'key', key }` の検査（枠の中で押された ← →。`prev`＝←・`next`＝→）。前後の計算は、親（`move`：◀ ▶ と同じ）。余分なキー・知らない値は null。
 * 資料の JS が偽の `key` を送れても、できるのは「前へ・次へ」だけ。頻度・効かない場面の判定は、呼ぶ側（`htmlpage/pageSlides.ts`）
 */
export function parseKey(data: unknown): 'next' | 'prev' | null {
  if (!isObj(data) || !exactKeys(data, ['__rikai', 'type', 'key']) || data.__rikai !== 1 || data.type !== 'key')
    return null;
  return data.key === 'next' || data.key === 'prev' ? data.key : null;
}

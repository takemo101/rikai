// スライドモード（F73）の契約：型・上限・位置の計算・規約の検出・コメントの結び付け・理解の状態。**純粋・依存なし**（DOM・ストア・Node の API に触れない。画面・サーバー・橋の試験が共有する）。
// 枠の中の橋（`server/appframe-deck-bridge.ts`）が使う規則（`SLIDE_RULE`・上限）も、ここが正本：橋の文字列と、`hasDeck`（ソースの字句の検査）が、同じ数・同じ順を数える。
// 枠から来た値の検査（`parseSlides`・`parseSlideState`・`parseSlideThumb`・`parseNav`）は `htmlpage-bridge.ts`（S0 と同じ流儀）。ここは、検査済みの値だけを受ける。
//
// **位置**：現在のスライドの番号（0 始まり）だけ。スライドは、静止した 1 枚の絵：段階表示・動きはない。親が計算し（`nextSlide`・`prevSlide`）、`goto`（絶対の番号）で枠へ頼む。橋は、位置を計算しない。

import { SLIDE_H, SLIDE_W } from './slide-stage';
import type { SlideRef } from './types';

// ---- 上限・定数 ----

/** スライドの枚数の上限（超えた分は、数えない） */
export const SLIDES_MAX = 200;
/** 解説（`aside.notes`）の文字の上限・題の文字の上限（`Anchor.label` と同じ） */
export const SLIDE_NOTE_MAX = 2000;
export const SLIDE_TITLE_MAX = 120;
/** サムネイル（`slide-thumb` の `png`：`data:image/png;base64,…`）の長さの上限（文字数） */
export const SLIDE_THUMB_CHARS = 120_000;
/** フルサイズ（`thumb-req` の `size: 'full'`：PowerPoint の書き出し）の PNG の長さの上限（文字数）：6 MB の base64（PNG の本体で約 4.5 MB）。1920×1080 の、写真の多いスライドでも、収まる実測の余裕を見た値 */
export const SLIDE_FULL_CHARS = 6 * 1024 * 1024;
/** 受ける頻度の上限（1 秒あたり。`slide-state` は、変わったときだけ送られる）。`slides` は `PAGE_DOC_RATE` と同じ契機でしか送られない */
export const SLIDE_STATE_RATE = 16;
export const SLIDE_NAV_RATE = 4;
/**
 * 矢印キー（← →）：1 秒に受ける回数の上限（枠の `key`・画面の `keydown` の、どちらも。超えた分は、捨てる）・押しっぱなし（`repeat`）の間隔の下限（ms：1 回の押下で駆け抜けない）。
 * 効かない場所（標準を優先）：下の `SLIDE_KEY_TAGS` の要素・編集できる要素・`SLIDE_KEY_ROLES` の `role` を持つ要素に、フォーカスがあるとき。画面と枠の橋が、同じ表を使う
 */
export const SLIDE_KEY_RATE = 20;
export const SLIDE_KEY_REPEAT_MS = 200;
export const SLIDE_KEY_TAGS = ['input', 'textarea', 'select', 'video', 'audio'] as const;
export const SLIDE_KEY_ROLES = [
  'slider',
  'tab',
  'tablist',
  'radio',
  'radiogroup',
  'menu',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'listbox',
  'option',
  'combobox',
  'spinbutton',
  'textbox',
  'searchbox',
  'scrollbar',
  'separator',
  'tree',
  'treeitem',
  'grid',
  'gridcell',
] as const;
/** `goto` を送ってから、`slide-state` が来るまで待つ時間（ミリ秒。来なければ、親は何もしない） */
export const SLIDE_GOTO_WAIT_MS = 800;
/** ブロックの `slide`（スライドの外は −1）の範囲 */
export const SLIDE_OF_BLOCK_MIN = -1;
export const SLIDE_OF_BLOCK_MAX = SLIDES_MAX - 1;
/** スライドの安定した ID の形（`data-slide-id`・`id`・自動の `a-…`）。`Anchor.slide.id` も同じ */
export const SLIDE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
/** スライドの数え方（橋の文字列と、`hasDeck` が使う）：セレクター・入れ子は外側だけ・上限 */
export const SLIDE_RULE = { selector: 'section.slide', nested: 'outer', max: SLIDES_MAX } as const;
/** 「このページを、スライドとして扱う」最小の枚数（1 枚だけなら、スライドではない） */
export const DECK_MIN_SLIDES = 2;

// ---- 型 ----

/** 枠が送る、スライド 1 枚の情報（`parseSlides` の出力。検査済み・見える形） */
export interface SlideItem {
  /** 版をまたぐ安定した ID（`SLIDE_ID`）。1 つのページの中で重ならない */
  id: string;
  /** 題（見える形・空白は 1 つに整える。`SLIDE_TITLE_MAX` まで） */
  title: string;
  /** 解説（`aside.notes` の文字。見える形。`SLIDE_NOTE_MAX` まで。なければ空） */
  note: string;
  /** スライドの内容の目印（橋が、ブロックの `hash` から計算）。サムネイルのキャッシュの鍵・比べる画面の「変わった」の判定 */
  hash: string;
}

/** `slides`（検査済み）：どの文字の索引（`rev`）に対する一覧か */
export interface SlidesInfo {
  rev: number;
  items: SlideItem[];
}

// ---- 位置の計算 ----

const isIdx = (n: unknown, len: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < len;

/** ▶：次のスライドの番号。最後のスライド・範囲外・整数でない `cur`・枚数が正の整数でないときは null（何もしない） */
export function nextSlide(count: number, cur: number): number | null {
  return Number.isInteger(count) && isIdx(cur, count) && cur + 1 < count ? cur + 1 : null;
}

/** ◀：前のスライドの番号。最初のスライド・範囲外・整数でない `cur`・枚数が正の整数でないときは null（何もしない） */
export function prevSlide(count: number, cur: number): number | null {
  return Number.isInteger(count) && isIdx(cur, count) && cur > 0 ? cur - 1 : null;
}

// ---- 規約の検出（親が「スライドのあるページ」を決める） ----

/**
 * クエリ `?deck=` の検査：値が、ちょうど `['1']` のときだけ真（`parseMode` と同じ厳しさ。`['1','1']`・`['true']`・なし・空は、偽）。
 * 文書へ埋め込むのは、ここを通った真偽だけ（クエリの文字列を、そのまま入れない）
 */
export const parseDeck = (values: readonly string[] | undefined): boolean => values?.length === 1 && values[0] === '1';

const has = Object.prototype.hasOwnProperty;
const RAW_END = {
  script: /<\/script[\s/>]/gi,
  style: /<\/style[\s/>]/gi,
  textarea: /<\/textarea[\s/>]/gi,
  title: /<\/title[\s/>]/gi,
} as const;
const TEMPLATE_TAG = /<(\/?)template(?=[\s/>])/gi;
const WS = /[\s/]/;

/** 開始タグの、属性（名前は小文字・値はそのまま。同じ名前は、最初のもの）。`nameEnd`：タグ名の終わりの位置。終わりの位置（`>` の次）も返す。閉じていなければ、`end` は長さ */
function readTag(src: string, nameEnd: number): { attrs: Map<string, string>; end: number } {
  const attrs = new Map<string, string>();
  let p = nameEnd;
  const n = src.length;
  while (p < n) {
    while (p < n && WS.test(src[p] as string)) p++;
    if (p >= n) break;
    if (src[p] === '>') return { attrs, end: p + 1 };
    const ns = p;
    while (p < n && !WS.test(src[p] as string) && src[p] !== '=' && src[p] !== '>') p++;
    const name = src.slice(ns, p).toLowerCase();
    while (p < n && /\s/.test(src[p] as string)) p++;
    let value = '';
    if (src[p] === '=') {
      p++;
      while (p < n && /\s/.test(src[p] as string)) p++;
      const q = src[p];
      if (q === '"' || q === "'") {
        const close = src.indexOf(q, p + 1);
        const stop = close === -1 ? n : close;
        value = src.slice(p + 1, stop);
        p = close === -1 ? n : close + 1;
      } else {
        const vs = p;
        while (p < n && !/[\s>]/.test(src[p] as string)) p++;
        value = src.slice(vs, p);
      }
    }
    if (name && !attrs.has(name)) attrs.set(name, value);
  }
  return { attrs, end: n };
}

/**
 * ソースの字句の検査で、スライドの枚数（`SLIDE_RULE`：`section.slide`・入れ子は外側だけ・200 まで）と、`data-no-deck`（`<html>`・`<body>`）を数える。
 * **実行時に作られるもの・コメント・`script`・`style`・`textarea`・`title`・`template` の中は、数えない**。`hidden`・`display:none` のスライドは、数える（橋の `querySelectorAll` と同じ）。
 * `class` は、空白で区切った語に `slide` がある（大文字・小文字を区別する：セレクターと同じ）。タグ名・属性名は、大文字・小文字を区別しない
 */
export function scanDeck(source: string): { slides: number; noDeck: boolean } {
  let slides = 0;
  let noDeck = false;
  const stack: boolean[] = []; // 開いている `section`（真＝`section.slide`）
  let open = 0; // 開いている `section.slide` の数
  const n = source.length;
  let i = 0;
  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt === -1 || lt + 1 >= n) break;
    const c = source[lt + 1] as string;
    if (c === '!') {
      if (source.startsWith('<!--', lt)) {
        const close = source.indexOf('-->', lt + 4);
        i = close === -1 ? n : close + 3;
      } else {
        const close = source.indexOf('>', lt + 2);
        i = close === -1 ? n : close + 1;
      }
      continue;
    }
    if (c === '?') {
      const close = source.indexOf('>', lt + 2);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (c === '/') {
      const m = /^<\/([A-Za-z][^\s/>]*)/.exec(source.slice(lt, lt + 40));
      const close = source.indexOf('>', lt + 2);
      i = close === -1 ? n : close + 1;
      if (m && (m[1] as string).toLowerCase() === 'section' && stack.length > 0 && stack.pop()) open--;
      continue;
    }
    if (!/[A-Za-z]/.test(c)) {
      i = lt + 1;
      continue;
    }
    let ne = lt + 1;
    while (ne < n && !/[\s/>]/.test(source[ne] as string)) ne++;
    const name = source.slice(lt + 1, ne).toLowerCase();
    const { attrs, end } = readTag(source, ne);
    i = end;
    if (has.call(RAW_END, name)) {
      const re = RAW_END[name as keyof typeof RAW_END];
      re.lastIndex = end;
      const m = re.exec(source);
      if (!m) break;
      i = m.index; // 終了タグは、通常の走査で読む
    } else if (name === 'template') {
      let depth = 1;
      TEMPLATE_TAG.lastIndex = end;
      for (let m = TEMPLATE_TAG.exec(source); m; m = TEMPLATE_TAG.exec(source)) {
        depth += m[1] ? -1 : 1;
        if (depth === 0) break;
      }
      if (depth > 0) break;
      i = TEMPLATE_TAG.lastIndex;
      const close = source.indexOf('>', i);
      i = close === -1 ? n : close + 1;
    } else if (name === 'section') {
      const isSlide = (attrs.get('class') ?? '').split(/[\t\n\f\r ]+/).includes('slide');
      if (isSlide && open === 0 && slides < SLIDES_MAX) slides++;
      stack.push(isSlide);
      if (isSlide) open++;
    } else if ((name === 'html' || name === 'body') && attrs.has('data-no-deck')) noDeck = true;
  }
  return { slides, noDeck };
}

/** このソース（HTML のページの最新版）が、「スライドのあるページ」か：スライドが 2 枚以上で、`data-no-deck` がない。**ソースの字句の検査**（実行時に作られた `section.slide` は、数えない） */
export function hasDeck(source: string): boolean {
  const d = scanDeck(source);
  return d.slides >= DECK_MIN_SLIDES && !d.noDeck;
}

// ---- コメントと文字の索引 ----

/** ブロックの並びのうち、この関数が読む部分（`PageDoc` が、そのまま渡せる） */
export interface SlideBlocks {
  blocks: ReadonlyArray<{ s: number; e: number; slide?: number }>;
}

/** 代替テキスト（PowerPoint の書き出し）に使う、スライドの本文の文字の上限（文字数）。長い本文は、これで切る（親が覚える量を、枚数 × この値に収める） */
export const SLIDE_BODY_MAX = 300;

/** 空白（改行・連続）を、1 つの空白に整える */
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * 各スライドの本文の文字（見える形・空白は 1 つに整える・`SLIDE_BODY_MAX` まで）。スライドの範囲＝そのスライドに属するブロック（`slide`）の、最初の始まりから最後の終わりまで（入れ子のブロックを、二重に数えない）。
 * **解説（`aside.notes`）の文字は、除く**（隠れた文字も索引に入るので、範囲に含まれる：`note` と同じ文字が見つかれば、その 1 か所を除く）。ブロックのないスライドは、空。
 * 切れ目がサロゲートペアの途中なら、その 1 字を落とす
 */
export function slideBodyTexts(
  doc: SlideBlocks & { text: string },
  items: ReadonlyArray<Pick<SlideItem, 'note'>>,
): string[] {
  const lo = items.map(() => Number.POSITIVE_INFINITY);
  const hi = items.map(() => -1);
  for (const b of doc.blocks) {
    const k = b.slide;
    if (k === undefined || k < 0 || k >= items.length) continue;
    if (b.s < (lo[k] as number)) lo[k] = b.s;
    if (b.e > (hi[k] as number)) hi[k] = b.e;
  }
  return items.map((it, k) => {
    if ((hi[k] as number) < 0) return '';
    let t = squash(doc.text.slice(lo[k] as number, hi[k] as number));
    const note = squash(it.note);
    if (note) {
      const at = t.indexOf(note);
      if (at >= 0) t = squash(`${t.slice(0, at)} ${t.slice(at + note.length)}`);
    }
    if (t.length <= SLIDE_BODY_MAX) return t;
    const cut = t.slice(0, SLIDE_BODY_MAX);
    return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
  });
}

/**
 * 文字の位置（見える形）が属するスライド（0 始まり）。スライドの外・ブロックのない位置・deck でない文書は −1。
 * ブロックの探し方は `web/htmlpage/pageModel.ts` の `blockIndexAt` と同じ（始まりが `offset` 以下で最後のもののうち、`offset` を含むもの＝入れ子は、いちばん内側）
 */
export function slideOfOffset(doc: SlideBlocks, offset: number): number {
  const bs = doc.blocks;
  let lo = 0;
  let hi = bs.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((bs[mid]?.s ?? 0) <= offset) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  for (; k >= 0; k--) if ((bs[k]?.e ?? 0) > offset) return bs[k]?.slide ?? -1;
  return -1;
}

/** `locateSlide` の結果：`found`（`id` が、ちょうど 1 つ一致）・`moved`（`id` は無いが、題が、ちょうど 1 つ一致：自動で付け替えて見せてよい）・`review`（近いものはあるが、確かめる）・`orphan`（見つからない）。`index`：`orphan` は −1。`candidates`：近いスライドの番号（3 つまで。`review`・`orphan` のとき） */
export interface SlideLoc {
  state: 'found' | 'moved' | 'review' | 'orphan';
  index: number;
  candidates: number[];
}

/** `review` にする、題の近さ（0〜1）の下限 */
export const SLIDE_NEAR = 0.6;
const CANDIDATES_MAX = 3;

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
const bigrams = (s: string): Map<string, number> => {
  const m = new Map<string, number>();
  for (let i = 0; i + 1 < s.length; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
};
/** 題の近さ：2 文字の連なりの Dice 係数（0〜1）。どちらかが空なら 0・同じなら 1・1 文字だけのものは、同じときだけ 1 */
export function titleNear(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const gx = bigrams(x);
  const gy = bigrams(y);
  let hit = 0;
  for (const [g, c] of gx) hit += Math.min(c, gy.get(g) ?? 0);
  return (2 * hit) / (x.length - 1 + (y.length - 1));
}

/**
 * スライド全体を指すコメント（ラベル・確認問題）の位置を、いまの版の `slides` から探す（保存しない。表示のたびに計算：F70 と同じ）。
 * ①`id` が一致（1 つ）→ `found` ②なければ、題が一致（1 つだけ）→ `moved`（`id` を変えた・自動の ID が変わった）③なければ、`n` の位置のスライドの題が近い（`SLIDE_NEAR` 以上）、
 * または、題が近いスライドがあれば `review`（候補は、近い順に 3 つまで。`index` は最も近いもの）④なければ `orphan`。
 * 設計は、③を「`n` が一致し、`hash` の近さが 0.6 以上」としたが、保存した `slide` は `hash` を持たない（`{id, n, title}`）ので、題の近さで代える
 */
export function locateSlide(ref: SlideRef, items: ReadonlyArray<Pick<SlideItem, 'id' | 'title'>>): SlideLoc {
  const ids: number[] = [];
  items.forEach((it, i) => {
    if (it.id === ref.id) ids.push(i);
  });
  if (ids.length === 1) return { state: 'found', index: ids[0] as number, candidates: [] };
  const title = typeof ref.title === 'string' ? norm(ref.title) : '';
  if (title) {
    const same: number[] = [];
    items.forEach((it, i) => {
      if (norm(it.title) === title) same.push(i);
    });
    if (same.length === 1) return { state: 'moved', index: same[0] as number, candidates: [] };
  }
  const near: Array<{ i: number; score: number }> = [];
  if (title) {
    items.forEach((it, i) => {
      const score = titleNear(title, it.title);
      if (score >= SLIDE_NEAR) near.push({ i, score });
    });
  }
  near.sort((a, b) => b.score - a.score || a.i - b.i);
  const candidates = near.slice(0, CANDIDATES_MAX).map((x) => x.i);
  const at = typeof ref.n === 'number' && Number.isInteger(ref.n) ? ref.n - 1 : -1;
  if (candidates.length > 0) {
    const byPos = candidates.includes(at) ? at : (candidates[0] as number);
    return { state: 'review', index: byPos, candidates };
  }
  return { state: 'orphan', index: -1, candidates: [] };
}

// ---- ラベル（ワンクリック）と理解の状態 ----

/**
 * ワンクリックのラベル（利用者の指定の 4 つ）：`text` が、コメントの本文そのもの（AI が、そのまま読める。ラベル名は保存しない：F62 と同じ流儀）。
 * `example`・`deeper` の文は、`web/panel/logic.ts` の `QUICK_LABELS`（例で・深掘りして）の文と同じ（試験で、食い違いを見張る）
 */
export const LABELS = [
  { id: 'confused', label: 'わからない', text: 'このスライドが、わかりません' },
  { id: 'example', label: '例がほしい', text: '具体例で説明してください' },
  { id: 'deeper', label: 'もっと詳しく', text: 'もっと深掘りして説明してください' },
  { id: 'skip', label: '飛ばしてよい', text: 'このスライドは、飛ばしてかまいません' },
] as const;
export type LabelId = (typeof LABELS)[number]['id'];

/** 本文が、ラベルの文と同じ（全体が一致）なら、そのラベル */
export const labelOfText = (text: string | undefined): LabelId | null =>
  LABELS.find((l) => l.text === text)?.id ?? null;

/** スレッドの、この関数が読む部分（`Thread` が、そのまま渡せる） */
export interface SlideThreadLike {
  resolved: boolean;
  origin: 'user' | 'ai';
  messages: ReadonlyArray<{ author: 'user' | 'ai'; text?: string }>;
}

/**
 * このスレッドが、「このラベルを押して作った」ものか（押した状態の見分け）：人が作った（`origin: 'user'`）・未解決・メッセージが 1 つだけ・本文が、ラベルの文と同じ。
 * 呼ぶ側は、同じスライド（`anchor.slide.id`）のスレッドだけを渡す。直して文が変わったもの・返信があるものは、ラベルではない
 */
export const isLabelThread = (t: SlideThreadLike, id: LabelId): boolean =>
  t.origin === 'user' &&
  !t.resolved &&
  t.messages.length === 1 &&
  t.messages[0]?.author === 'user' &&
  labelOfText(t.messages[0]?.text) === id;

/** 理解の状態：`confused`（未解決の「わからない」がある）＞ `open`（未解決のコメントがある）＞ `done`（コメントがあり、すべて解決）＞ `none`（コメントなし） */
export type SlideStatus = 'confused' | 'open' | 'done' | 'none';

/**
 * そのスライドのスレッド（呼ぶ側が、同じスライドのものだけを渡す）から、理解の状態を求める。「わからない」は、人が作った・未解決の・最初の発言がその文のもの
 * （AI が返信したあとも、解決するまで、わからないままにする）。**あなたの番**（`isYourTurn`）は、別の印で、ここでは扱わない
 */
export function slideStatus(threads: readonly SlideThreadLike[]): SlideStatus {
  if (threads.length === 0) return 'none';
  let open = false;
  for (const t of threads) {
    if (t.resolved) continue;
    open = true;
    if (t.origin === 'user' && labelOfText(t.messages[0]?.text) === 'confused') return 'confused';
  }
  return open ? 'open' : 'done';
}

// ---- サムネイル（SL5：枠に撮らせる縮小図）----

/** サムネイル（`slide-thumb` の `png`）の大きさ（px）。枠は、1920×1080 を、この大きさに縮めて、PNG にする */
export const SLIDE_THUMB_W = 480;
export const SLIDE_THUMB_H = 270;
/** `thumb-req` を出してから、`slide-thumb` を待つ時間（ms）。超えたら、そのスライドは「題と番号のカード」に戻す（撮れたことにしない） */
export const SLIDE_THUMB_MS = 2000;
/** フルサイズを待つ時間（ms：1 枚ごと）。超えたら、そのスライドは撮れなかったことにして、PowerPoint の保存を失敗させる */
export const SLIDE_FULL_MS = 10_000;

/**
 * `thumb-req` の `size`（許す値は、この 3 つだけ）：`thumb`＝480×270（左の一覧・概観の縮小図）・`full`＝1920×1080（PowerPoint の書き出しの 1 枚）・`full-text`＝`full` ＋ 文字の実行（`runs`：画像は、文字を透明にして撮る）。
 * 応答の PNG の寸法（`w`×`h`）と、長さの上限（`chars`）。枠は、この表から作る（橋の文字列に埋め込む）。親は、要求した `size` の表で、応答を検査する
 */
export const SLIDE_THUMB_SIZES = {
  thumb: { w: SLIDE_THUMB_W, h: SLIDE_THUMB_H, chars: SLIDE_THUMB_CHARS },
  full: { w: SLIDE_W, h: SLIDE_H, chars: SLIDE_FULL_CHARS },
  /** フルサイズ＋文字の実行（`runs`）：PowerPoint の「文字を編集できる」方式（試験的）。画像は、文字を透明にして撮る。応答の `slide-thumb` に `runs` が付く */
  'full-text': { w: SLIDE_W, h: SLIDE_H, chars: SLIDE_FULL_CHARS },
} as const;
export type SlideThumbSize = keyof typeof SLIDE_THUMB_SIZES;

/**
 * 「文字を編集できる」PowerPoint（`size: 'full-text'`）の、文字の実行 1 つ＝**表示上の 1 行**（枠が、`Range.getClientRects()` から作る。親は `parseSlideRuns` で検査する：非信頼）。
 * 座標は、1920×1080 の舞台（左上が原点・px）。`t` は、その行の文字（空白は 1 つに詰め、前後は削る）。`fs`＝font-size（px）・`fw`＝太さ（400｜700）・`c`＝`#rrggbb`・
 * `ff`＝書体の名前（先頭の、総称でない名前。なければ、総称の目印 `monospace`｜`serif`・どれもなければ ''）・`al`＝揃え（`l`｜`c`｜`r`）・`ls`＝letter-spacing（px）
 */
export interface SlideRun {
  t: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fs: number;
  fw: 400 | 700;
  it: boolean;
  c: string;
  ff: string;
  al: 'l' | 'c' | 'r';
  ul: boolean;
  ls: number;
}
/** 1 枚のスライドの文字の実行の上限：行の数・1 行の文字数・合計の文字数（枠が諦める上限も、親が受ける上限も、同じ） */
export const SLIDE_RUNS_MAX = 800;
export const SLIDE_RUN_CHARS = 300;
export const SLIDE_RUNS_CHARS = 60_000;

/** `capture` の結果：撮れた PNG（検査・寸法の確認済み）か、撮れなかった理由。`runs`：`full-text` で頼んだときだけ付く（検査済み）。`unavailable`＝枠が撮れなかったと答えた（要素が多すぎる・撮影に失敗）・`timeout`＝時間切れ・`invalid`＝検査に落ちた（形・上限・別のスライド・読めない・寸法が違う）・
 * `changed`＝撮っている間に、スライドの内容・外観が変わった・`closed`＝枠が作り直された・閉じた・`aborted`＝呼ぶ側が中止した */
export type CaptureResult =
  | { ok: true; png: string; runs?: SlideRun[] }
  | { ok: false; reason: 'unavailable' | 'timeout' | 'invalid' | 'changed' | 'closed' | 'aborted' };

/** 1 枚のスライドの要素の数の上限：超えたスライドは、撮らない（カードのまま）。計算済みスタイルの複製は、要素に比例して重い（実測：1500 個で、同期の読み取りが約 0.3〜1 秒） */
export const SLIDE_THUMB_NODES = 1500;
/** 親が覚えておく縮小図の数の上限（メモリだけ。超えたら、古いものから捨てる） */
export const SLIDE_THUMB_CACHE = 240;

/** 縮小図のキャッシュの鍵：版・外観・スライドの内容の目印（`hash`）・ID。内容（`hash`）が変われば、鍵が変わり、撮り直す。外観・版が違えば、別の絵 */
export const thumbKey = (viewKey: string, mode: string, item: Pick<SlideItem, 'id' | 'hash'>): string =>
  `${viewKey}|${mode}|${item.id}|${item.hash}`;

// ---- 版の比較（SL5）：左右のスライドの対応づけ ----

/** 左右の対応づけの 1 行：`l`・`r`＝それぞれの版でのスライドの位置（なければ null） */
export interface SlideDiffRow {
  id: string;
  l: number | null;
  r: number | null;
  /** `added`＝右にだけ・`removed`＝左にだけ・`changed`＝`hash` が違う・`moved`＝`id`・`hash` が同じで、並びの順が違う・`same` */
  kind: 'same' | 'changed' | 'moved' | 'added' | 'removed';
  /** `changed` のうち、並びの順も変わったもの（印は `changed`。移動も伝える） */
  moved: boolean;
}

export interface SlideDiff {
  rows: SlideDiffRow[];
  counts: { same: number; changed: number; moved: number; added: number; removed: number };
}

/** 最長の増加部分列に入る添字の集合（共通のスライドのうち、並びの順を保っているもの。`n ≤ SLIDES_MAX`） */
function stableSet(seq: readonly number[]): Set<number> {
  const n = seq.length;
  const best: number[] = new Array(n).fill(1);
  const prev: number[] = new Array(n).fill(-1);
  let end = -1;
  let len = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if ((seq[j] as number) < (seq[i] as number) && (best[j] as number) + 1 > (best[i] as number)) {
        best[i] = (best[j] as number) + 1;
        prev[i] = j;
      }
    }
    if ((best[i] as number) > len) {
      len = best[i] as number;
      end = i;
    }
  }
  const out = new Set<number>();
  for (let i = end; i >= 0; i = prev[i] as number) out.add(i);
  return out;
}

/**
 * 左右の版のスライドの一覧（`id`・`hash`）を、`id` で対応づける（純粋）。**`hash` は、枠の橋が出した値をそのまま比べる**（親は、再計算しない）。
 * 行の並び：右の並びの順。左にだけあるスライド（削除）は、左で直前にあった行の、すぐあとに入れる（なければ、先頭）。
 * **移動**：両方にあり、`hash` が同じで、共通のスライドの並びの順（最長増加部分列）に入らないもの（先頭へ 1 枚入れても、残りは、動いたことにならない）
 */
export function diffSlides(
  left: ReadonlyArray<Pick<SlideItem, 'id' | 'hash'>>,
  right: ReadonlyArray<Pick<SlideItem, 'id' | 'hash'>>,
): SlideDiff {
  const lIdx = new Map<string, number>();
  left.forEach((it, i) => {
    if (!lIdx.has(it.id)) lIdx.set(it.id, i);
  });
  const rIdx = new Map<string, number>();
  right.forEach((it, i) => {
    if (!rIdx.has(it.id)) rIdx.set(it.id, i);
  });
  // 共通のスライドを、左の並びの順に並べ、右での位置の列にする：増加している部分が、動いていない
  const common = left.filter((it, i) => lIdx.get(it.id) === i && rIdx.has(it.id));
  const stable = stableSet(common.map((it) => rIdx.get(it.id) as number));
  const movedIds = new Set<string>();
  common.forEach((it, i) => {
    if (!stable.has(i)) movedIds.add(it.id);
  });
  const rows: SlideDiffRow[] = [];
  const counts = { same: 0, changed: 0, moved: 0, added: 0, removed: 0 };
  const pushRemoved = (li: number): void => {
    const it = left[li] as Pick<SlideItem, 'id' | 'hash'>;
    rows.push({ id: it.id, l: li, r: null, kind: 'removed', moved: false });
    counts.removed++;
  };
  // 左にだけあるスライド（削除）を、左で直前にあった「共通」の行の後ろへ：共通の行 → 続く削除の列
  const removedAfter = new Map<string, number[]>();
  let lead: number[] = [];
  let last: string | null = null;
  left.forEach((it, i) => {
    if (lIdx.get(it.id) !== i) return;
    if (rIdx.has(it.id)) {
      last = it.id;
      return;
    }
    if (last === null) lead.push(i);
    else removedAfter.set(last, [...(removedAfter.get(last) ?? []), i]);
  });
  for (const li of lead) pushRemoved(li);
  lead = [];
  right.forEach((it, ri) => {
    if (rIdx.get(it.id) !== ri) return;
    const li = lIdx.get(it.id);
    if (li === undefined) {
      rows.push({ id: it.id, l: null, r: ri, kind: 'added', moved: false });
      counts.added++;
    } else {
      const hashSame = (left[li] as Pick<SlideItem, 'id' | 'hash'>).hash === it.hash;
      const moved = movedIds.has(it.id);
      const kind = !hashSame ? 'changed' : moved ? 'moved' : 'same';
      rows.push({ id: it.id, l: li, r: ri, kind, moved });
      counts[kind]++;
    }
    for (const rem of removedAfter.get(it.id) ?? []) pushRemoved(rem);
  });
  return { rows, counts };
}

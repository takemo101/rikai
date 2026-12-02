// 見出しの目次（左の一覧の下）の、純粋な部分：本文（`#article`）の H1〜H3 を、**ブラウザの DOM から**集める・節ごとのコメントの数・読んでいる見出しの判定。React・ストアには触れない（DOM は、引数で受ける）。
// 画面の部品は `Outline.tsx`。
import { contentText } from '../doc/render/blocks';

/**
 * 目次に出す見出し。本文（Markdown）の見出しも、完全な HTML のページの枠の中の見出しも、同じ型：位置は、`top()` で測る（画面の座標。測れない・見えないときは NaN）。
 * 画面の座標は、読むたびに測り直す（本文のスクロールで動く）：DOM の見出しは `getBoundingClientRect`・枠の見出しは、枠の座標の矩形を、画面の座標へ直す（`htmlpage/pageOutline.ts`）。
 */
export interface Heading {
  level: 1 | 2 | 3;
  /** 画面の文字（`textContent` 由来。HTML として解釈しない）。空白は 1 つにつめた */
  text: string;
  /** 見出しの上端（画面の座標）。測れない（枠が読み込み中・見出しが隠れている）ときは NaN */
  top(): number;
  /**
   * 枠の中の見出しだけ：枠が窓の高さに固定されている（`htmlpage/pageFit.ts`）とき、枠の中の文書を、`dy`（画面の px。正：下へ）だけスクロールして true。固定していなければ false（本文の容器をスクロールする）
   */
  scrollBy?(dy: number): boolean;
  /** 枠の中の見出しだけ：枠が窓の高さに固定されているか（固定のあいだ、読んでいる見出しは、見える範囲の真ん中の線で決める：スライドは、見出しが節の中ほどにある） */
  fitted?(): boolean;
}

/** 本文（DOM）の見出し。`el` は、本文の中の要素（描き直すと、別の要素になる：描くたびに、集め直す） */
export interface DomHeading extends Heading {
  el: HTMLElement;
}

/** 目次を出す見出しの数の下限（1 つ以下なら、節ごと出さない） */
export const MIN_HEADINGS = 2;

/**
 * 目次に入れない見出しの置き場：図（Mermaid・draw.io・数式）・実行できる枠・コードブロック・AI の返信の本体（`.msg`）・差分の箱。
 * これらの中の見出しに見える要素は、資料の見出しではない（`.msg` は、本文の外にあるが、`root` の取り違えに備えて除く）
 */
const NOT_HEADINGS = '.htmlapp, .mermaid-block, .drawio-block, .math-block, .math-out, pre, .msg, .diffbox';

/**
 * `root` の中の見出し（H1〜H3）を、本文の順に集める。入れ子の見出し（引用・リストの中）も拾う。
 * **除くもの**：`NOT_HEADINGS` の中・文字のない見出し（空の `<h2>` を、目次に空の行として出さない）。
 * 文字は `contentText`（描いた数式は、元の `$…$`）。コードブロックの `#` は、`<pre>` の中の文字なので、見出しにならない
 */
export function collectHeadings(root: ParentNode): DomHeading[] {
  const out: DomHeading[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('h1, h2, h3')) {
    if (el.closest(NOT_HEADINGS)) continue;
    const text = contentText(el).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    out.push({ el, level: Number(el.tagName[1]) as 1 | 2 | 3, text, top: () => el.getBoundingClientRect().top });
  }
  return out;
}

/** 字下げの段（0 から）：見出しの階層の、いちばん上を 0 にする（H1 のない資料では、H2 が 0 段・H3 が 1 段） */
export function indentOf(headings: readonly Pick<Heading, 'level'>[]): number[] {
  const top = Math.min(...headings.map((h) => h.level));
  return headings.map((h) => h.level - top);
}

export interface SectionCount {
  /** 節の中のコメント（スレッド）の ID（未解決。本文の順：同じ位置のものは、渡された順） */
  ids: string[];
  /** そのうち、あなたの番のもの（同じ順） */
  yoursIds: string[];
}

/** 本文の順に並べる比較（同じ要素は 0。含む要素は、含まれる要素の前） */
const byDocument = (a: { el: Element }, b: { el: Element }): number => {
  if (a.el === b.el) return 0;
  return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
};

/** コメント 1 件を、見出し `i` の節と、それを含む上の階層の見出し（手前に向かって、階層が下がるごと）に、数える */
function credit(
  counts: SectionCount[],
  headings: readonly { level: number }[],
  i: number,
  it: { id: string; yours: boolean },
): void {
  let level = Infinity;
  for (let k = i; k >= 0; k--) {
    const c = counts[k];
    const lv = headings[k]?.level ?? 0;
    if (!c || lv >= level) continue;
    level = lv;
    c.ids.push(it.id);
    if (it.yours) c.yoursIds.push(it.id);
  }
}

/**
 * 見出しごとの、節のコメント。節は、その見出しから、次の同じ階層以上の見出しの手前まで（下の階層の見出しの節を、含む）。
 * コメントは、対象の要素（`el`）より前の、最後の見出し（見出しの中・見出しそのものを含む）の節に入る。最初の見出しより前のものは、どの節にも入らない。
 * `headings` は、本文の順であること。`items`：未解決のコメント 1 つにつき 1 件（`yours`：あなたの番）。節の中の ID は、本文の順（目次の件数の札を押して、順に巡るため）
 */
export function sectionCounts(
  headings: readonly { el: Element; level: number }[],
  items: readonly { id: string; el: Element; yours: boolean }[],
): SectionCount[] {
  const counts: SectionCount[] = headings.map(() => ({ ids: [], yoursIds: [] }));
  for (const it of [...items].sort(byDocument)) {
    let i = headings.length - 1;
    while (i >= 0) {
      const h = headings[i]?.el;
      if (
        h &&
        (h === it.el || h.contains(it.el) || h.compareDocumentPosition(it.el) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
        break;
      i--;
    }
    credit(counts, headings, i, it);
  }
  return counts;
}

/**
 * `sectionCounts` の、完全な HTML のページ版：要素の代わりに、**文字の索引のオフセット**（`at`。見出しは `PageHeading.s`・コメントは `ThreadLoc.order`。どちらも、枠の文字の索引〔見える形〕の位置）で、本文の順を決める。
 * コメントは、`at` が、自分以下で最大の見出しの節に入る（見出しの始まりの位置のコメントは、その見出しの節）。`headings` は、`at` の小さい順であること。同じ位置のコメントは、渡された順
 */
export function sectionCountsAt(
  headings: readonly { at: number; level: number }[],
  items: readonly { id: string; at: number; yours: boolean }[],
): SectionCount[] {
  const counts: SectionCount[] = headings.map(() => ({ ids: [], yoursIds: [] }));
  // 安定した並べ替え（同じ位置は、渡された順）
  const sorted = items.map((it, k) => ({ it, k })).sort((a, b) => a.it.at - b.it.at || a.k - b.k);
  for (const { it } of sorted) {
    let i = headings.length - 1;
    while (i >= 0 && (headings[i]?.at ?? Infinity) > it.at) i--;
    credit(counts, headings, i, it);
  }
  return counts;
}

/**
 * 件数の札を押したときに選ぶスレッド：`active`（いま選んでいるスレッド）が、`ids` の中にあれば、その次（最後なら先頭へ戻る：巡る）・なければ、先頭。`ids` が空なら null。
 * 「あなたの番」の札は、選ぶ（カードを見る）と、見たことになって、`ids` から外れる：外れたあとは、`active` が `ids` にないので、先頭（＝次のあなたの番）になる
 */
export function cycleNext(ids: readonly string[], active: string | null): string | null {
  if (!ids.length) return null;
  const i = active ? ids.indexOf(active) : -1;
  return ids[(i + 1) % ids.length] ?? null;
}

/** 題の比較用の形：全角半角をそろえ（NFKC）・大文字小文字・空白・記号を無視する */
const fold = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');

/** 2 つの題が同じか（`fold` で比べる。記号だけで、空になる題は、同じとしない） */
export function sameTitle(a: string, b: string): boolean {
  const x = fold(a);
  return x !== '' && x === fold(b);
}

/**
 * 目次の先頭が、`titles`（トピックの題・見ているページの題）のどれかと同じ題の H1 なら、それを省く。左の一覧では、トピック行・ページ行が、すでに同じ題を出している（3 行が同じ題にならない）。
 * 先頭だけを見る（2 番目以降の H1 は、資料の見出しなので、残す）。省いたあとの節の数え方・字下げは、残った見出しだけで決まる
 */
export function dropTitleHeading<T extends Heading>(
  headings: readonly T[],
  titles: readonly (string | undefined)[],
): T[] {
  const first = headings[0];
  const same = first?.level === 1 && titles.some((t) => t !== undefined && sameTitle(first.text, t));
  return same ? headings.slice(1) : [...headings];
}

/**
 * 読んでいる見出しの番号（なければ -1）。`tops`：各見出しの上端（画面の座標。本文の順）・`line`：読んでいる位置の線（本文の容器の上端の少し下）。
 * 線より上にある、最後の見出し。`bottom`（本文のいちばん下までスクロールしたときだけ、容器の下端を渡す）：その中に上端が入る、最後の見出し
 * （最後の節が短く、線まで上がれないとき、最後の見出しを、読んでいる見出しにする）
 */
export function activeHeading(tops: readonly number[], line: number, bottom: number | null): number {
  let at = -1;
  tops.forEach((top, i) => {
    if (top <= line) at = i;
  });
  if (bottom !== null) for (let i = tops.length - 1; i > at; i--) if ((tops[i] ?? Infinity) < bottom) return i;
  return at;
}

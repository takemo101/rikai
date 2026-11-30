// HTML の書き出し：左サイドバーの目次（見出しメニュー）の、中身を決める部分（F71）。画面の目次（F61：`layout/outlineHeadings.ts`）と、**同じ集め方・同じ規則**を使う：
//   見出しは H1〜H3（図・実行できる枠・コードブロック・差分の箱の中は、対象外）・文字は `contentText`・字下げは、いちばん上の階層を 0 に（`indentOf`）・
//   先頭が、資料の題と同じ H1 なら省く（サイドバーの上の題が、それを言う：`dropTitleHeading`）・省いたあとの数が 2 つ未満なら、サイドバーを出さない（`MIN_HEADINGS`）。折りたたみは、しない（画面の目次と同じ判断）。
// 見出しへの移動は、ふつうのリンク（`<a href="#h-3">`）：スクリプトが動かなくても、移れる。
//
// ## 見出しの `id`：`h-<番号>`（ASCII だけ）
//   日本語の見出しを、そのまま `id` にする案（HTML5 は、空白以外なら許す）は採らない：(1) URL のハッシュで、パーセントエンコードの有無が揺れる（コピーした URL・手で打った URL・ブラウザごとの扱い）
//   (2) 同じ見出し・記号だけの見出し・長い見出しの、衝突と連番の規則が要る (3) 文字が `id` に入るので、`CSS.escape` なしの `querySelector` が壊れうる。
//   `h-<番号>`（集めた見出しの、本文の順の 1 から）は、いつも安全で、衝突せず、同じ資料からは、同じ `id` になる。見出しの文字をハッシュに出したいときのための読みやすさは、捨てる。
//   本文の別の要素が、同じ `id`（`h-3`・`rk-…`）を持っていたら、その `id` を外す（資料に、生の HTML で書かれた `id` が、リンクの行き先を奪わない）。
import { collectHeadings, dropTitleHeading, indentOf, MIN_HEADINGS } from '../../layout/outlineHeadings';

/** サイドバーの項目 */
export interface TocItem {
  /** 本文の見出しの `id`（`h-<番号>`） */
  id: string;
  /** 見出しの文字（`textContent` 由来。HTML として解釈しない） */
  text: string;
  /** 字下げの段（0 から。いちばん上の階層が 0） */
  level: number;
}

/** 本文の見出しの `id` の形（ここが付ける）。ほかの要素が持つ同じ形の `id` は、外す */
const OWN_ID = /^(?:h-\d+|rk-.+)$/;

/**
 * `article`（描いて、仕上げた本文）の見出しから、サイドバーの項目を作る。サイドバーを出さないとき（題を省いた残りが 2 つ未満）は、空：このとき、本文は、何も変えない。
 * 出すときは、集めた見出し（題の H1 を含む）に `id` を付ける（`article` を、その場で書き換える）。`title`：資料の題
 */
export function prepareToc(article: HTMLElement, title: string): TocItem[] {
  const all = collectHeadings(article);
  const shown = dropTitleHeading(all, [title]);
  if (shown.length < MIN_HEADINGS) return [];
  const mine = new Set<Element>(all.map((h) => h.el));
  for (const el of article.querySelectorAll('[id]')) if (!mine.has(el) && OWN_ID.test(el.id)) el.removeAttribute('id');
  all.forEach((h, i) => {
    h.el.id = `h-${i + 1}`;
  });
  const indent = indentOf(shown);
  return shown.map((h, i) => ({ id: h.el.id, text: h.text, level: indent[i] as number }));
}

// 本文の容器（`#docscroll`）の上端を覆う、固定のバー（完全な HTML のページの `.pagebar`：F72）。バーは、スクロールしても、容器の上端に張りついている：覆われた所は、見えない・押せない。
// 本文を**動かす**処理（カードを押す・目次の見出しを押す・「本文で見る」）と、「見える範囲」を決める処理（関連の線・入力欄の入口）は、ここを通して、覆われる高さを読む（動かした先が、バーの下に隠れない）。
// 高さの持ち主は、CSS の `--pagebar-h`（`htmlapp/htmlapp.css`）：バーの `height`。ここは、バーの実際の高さ（`offsetHeight`）を読む（DOM が事実）。Markdown のページ・バーのない容器は 0（従来どおり）。
import type { Box } from './geom';

/** 動かした先で、バーの下端から、見せたい物の上端までの、あき（px）：バーの下辺の線の 1px（上の余白 `--doc-pad-t` のほうが深ければ、その下端：Markdown のページ・広い窓の 32px） */
export const COVER_GAP = 1;

/** 容器の上端を覆う、固定のバーの高さ（px）。バーがなければ 0 */
export function coverTop(scroller: HTMLElement): number {
  return scroller.querySelector<HTMLElement>(':scope > #article > .pagebar')?.offsetHeight ?? 0;
}

/**
 * 見せたい物の上端を、容器の上端から `inset`（px）の位置へ持ってくる、スクロールの量（正：下へ）。
 * `top`：物の上端（画面の座標）・`scrollerTop`：容器の上端（同）
 */
export const alignDelta = (top: number, scrollerTop: number, inset: number): number => top - (scrollerTop + inset);

/**
 * 物の中央を、容器の**見える範囲**（上端のバーの下〜下端）の中央へ持ってくる、スクロールの量（正：下へ）。
 * `r`：物の矩形（画面の座標）・`s`：容器の箱（画面の座標。高さは、見えている高さ `clientHeight`）・`cover`：上端を覆う高さ
 */
export const centerDelta = (r: Pick<Box, 'top' | 'height'>, s: Pick<Box, 'top' | 'height'>, cover: number): number =>
  r.top + r.height / 2 - (s.top + cover + (s.height - cover) / 2);

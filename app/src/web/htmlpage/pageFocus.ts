// 枠の中の要素へ、Tab・Shift+Tab でフォーカスが移ったとき、固定の上のバー（`.pagebar`）の下に隠れない：ブラウザは、フォーカスした要素を、容器（`#docscroll`）の見える範囲へ動かす。
// 動かす先の上端は、容器の上端（バーは、そこに張りついて、覆う）。上へ戻ったとき、要素の上のバーの高さ分が、バーの下に入る（実測：高さ 100px のリンクの上端 31px が隠れた）。
// 直し：枠にフォーカスがある間だけ、バーの高さを、容器の `scroll-padding-top` にする（容器の見える範囲の上端が、バーの下になる）。**常には付けない**：バーのボタンへ Tab で移るとき、
// ボタン（張りついたまま）が「余白の中」にあり、本文を動かしても余白から出ないので、最大で 400px 以上跳ねる（実測：427px）。
// フォーカスが枠へ移ると、この画面の窓に `blur` が届く（`document.activeElement` が枠）。枠のイベントでは、届かない（`iframe` に `focus`・`blur` が出ない：実測）。この画面の要素へ戻れば（`focusin`）、外す。
import { coverTop } from '../lib/docCover';

/** `iframe` にフォーカスがある間、`scroller` の上端の余白にバーの高さを付ける。外す関数を返す（外すとき、余白も戻す） */
export function padWhileFramed(iframe: HTMLIFrameElement, scroller: HTMLElement): () => void {
  const unpad = (): void => {
    scroller.style.removeProperty('scroll-padding-top');
  };
  const onBlur = (): void => {
    if (document.activeElement === iframe) scroller.style.setProperty('scroll-padding-top', `${coverTop(scroller)}px`);
  };
  const onFocusIn = (e: FocusEvent): void => {
    if (e.target !== iframe) unpad();
  };
  window.addEventListener('blur', onBlur);
  document.addEventListener('focusin', onFocusIn);
  return () => {
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('focusin', onFocusIn);
    unpad();
  };
}

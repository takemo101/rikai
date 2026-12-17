// 浮かぶカード（`.max-pop`：入力欄・スレッド。最大表示（F74）と、ボードの書き込みの表示で出る）の、置き方と閉じ方の共通の部品。
// 置く：対象の箱（`popoverTarget.ts`）の近くに（`geometry.ts` の `popoverPosition`：窓の中に収める・下にはみ出すとき上向き）。カードは `position: fixed`：出してから大きさを測り、`left`・`top` を直接書く。
//   測り直す契機：描き直し（対象の箱は、本文の変化で変わる）・窓の大きさ・本文のスクロール・カード自身の大きさ（下書きが伸びる）。1 フレームに 1 回にまとめる。対象が見つからないときは、窓の中央の、上寄り。
// 閉じる：カードの外を押す（カードの中・小さな帯・取っ手・重なる欄は、外ではない）。Esc は `lib/escape.ts`（段の順序は 1 か所）。
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { POPOVER_MARGIN, popoverPosition } from './geometry';
import type { Spot } from './popoverTarget';

/** 対象が見つからないとき：窓の中央の、上から 15% の高さ */
const FALLBACK_TOP = 0.15;

/**
 * `ref` のカードを、`spot()` の近くへ置く。`spot` は、描くたびに作り直されてよい（最新のものを使う）。
 * `place` を返す（呼ぶ側が、任意の時点で測り直せる）
 */
export function useFloatPlace(ref: RefObject<HTMLElement | null>, spot: () => Spot | null): () => void {
  const latest = useRef(spot);
  latest.current = spot;
  const frame = useRef(0);

  const place = useCallback((): void => {
    const el = ref.current;
    if (!el) return;
    const win = { width: window.innerWidth, height: window.innerHeight };
    const card = { width: el.offsetWidth, height: el.offsetHeight };
    const s = latest.current();
    const p = s
      ? popoverPosition(s, card, win)
      : {
          left: Math.max(POPOVER_MARGIN, (win.width - card.width) / 2),
          top: Math.max(POPOVER_MARGIN, win.height * FALLBACK_TOP),
          placement: 'below' as const,
        };
    el.style.left = `${Math.round(p.left)}px`;
    el.style.top = `${Math.round(p.top)}px`;
    el.dataset.placement = p.placement;
  }, [ref]);

  // 描くたびに（対象の箱・カードの中身が変わりうる）。DOM が確定してから測る（描画の前に置く：ちらつかない）
  useLayoutEffect(place);

  useEffect(() => {
    const again = (): void => {
      if (frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        place();
      });
    };
    const ro = new ResizeObserver(again);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', again);
    document.addEventListener('scroll', again, { capture: true, passive: true }); // 本文（`#docscroll`）・カードの中のスクロール：スクロールは、バブリングしないので、捕捉で
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', again);
      document.removeEventListener('scroll', again, { capture: true });
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [ref, place]);

  return place;
}

/** カードの外（カード・小さな帯・取っ手・重なる欄の、どれの中でもない）を押したら、`close` する。`active` が偽の間は、何も付けない */
export function useOutsideClose(active: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest('.max-pop, .max-bar, .max-handle, #side, #threads')) return;
      latest.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [active]);
}

// 完全な HTML のページの枠（iframe）1 つの、画面側の窓口（`PageFrameRef`：`store/doc.ts`）。**枠の座標 ⇄ 画面の座標の変換（縮小率）・固定中か・スクロール**を、ここ 1 か所に集める
// （`pageComments.ts`・`pageFit.ts`・`pageAids.ts`・`overlay/locs.ts`・`layout/Outline.tsx` が、それぞれ計算しない）。位置（`DocModel.locs` の `'frame'`）は、この窓口を持つ。
import type { PageToFrame } from '../../shared/htmlpage-bridge';
import { centerDelta, coverTop } from '../lib/docCover';
import type { PageFrameRef } from '../store/doc';

/** 固定している間、枠に付ける印（`data-fit`）。目次・カード・候補へのスクロールが、枠の中で動くか（`fitted`）を決める */
export const FIT_ATTR = 'data-fit';

/** 画面 → 枠のメッセージ（`PageToFrame`）から、`__rikai` を除いたもの（`postToFrame` が付ける） */
export type FrameMessage = PageToFrame extends infer M
  ? M extends { __rikai: 1 }
    ? Omit<M, '__rikai'>
    : never
  : never;

/** 枠へ送る。オリジンは、指定できない（枠は `sandbox` で、オリジンが null）。中身は、数・列挙値・親が決めた `tid` だけ */
export function postToFrame(iframe: HTMLIFrameElement, msg: FrameMessage): void {
  iframe.contentWindow?.postMessage({ __rikai: 1, ...msg }, '*');
}

/**
 * 枠の縮小率：`getBoundingClientRect` の幅 ÷ `offsetWidth`（幅の切り替えの縮小・ブラウザのズームを吸収）。測れない（幅 0・枠が隠れている）ときは 1。
 * 枠の座標の長さ × 縮小率 ＝ 画面の長さ
 */
export function measuredFrameScale(iframe: HTMLIFrameElement, box: DOMRect = iframe.getBoundingClientRect()): number {
  return (iframe.offsetWidth ? box.width / iframe.offsetWidth : 1) || 1;
}

export function makeFrameRef(iframe: HTMLIFrameElement): PageFrameRef {
  const fitted = (): boolean => iframe.hasAttribute(FIT_ATTR);
  const scrollBy = (dy: number, smooth: boolean): boolean => {
    if (!fitted() || !Number.isFinite(dy)) return false;
    postToFrame(iframe, { type: 'scroll', dy: dy / measuredFrameScale(iframe), smooth }); // 枠の中の座標は、画面の座標の 1 / 縮小率
    return true;
  };
  return {
    iframe,
    toScreen(r) {
      const b = iframe.getBoundingClientRect();
      const k = measuredFrameScale(iframe, b);
      return new DOMRect(b.left + r.x * k, b.top + r.y * k, r.w * k, r.h * k);
    },
    toFrame(b) {
      const ib = iframe.getBoundingClientRect();
      const k = measuredFrameScale(iframe, ib);
      return { x: (b.left - ib.left) / k, y: (b.top - ib.top) / k, w: b.width / k, h: b.height / k };
    },
    fitted,
    scrollBy,
    scrollToCenter(r) {
      if (fitted()) {
        // 枠が、窓の高さに固定されている（`pageFit.ts`）：本文は、スクロールしない。枠の中の文書を、枠の見える範囲の真ん中へ
        const ib = iframe.getBoundingClientRect();
        scrollBy(r.top + r.height / 2 - (ib.top + ib.height / 2), true);
        return;
      }
      // 本文の容器の、見える範囲（上端の固定のバーの下〜下端）の真ん中へ（本文の `followPreview.ts` の `scrollIntoView({ block: 'center' })` と同じ）
      const scroller = iframe.closest<HTMLElement>('#docscroll');
      if (!scroller) return;
      const box = scroller.getBoundingClientRect();
      scroller.scrollBy({
        top: centerDelta(r, { top: box.top, height: scroller.clientHeight }, coverTop(scroller)),
        behavior: 'smooth',
      });
    },
  };
}

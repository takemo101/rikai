import { useMemo } from 'react';
import { hasDeck } from '../../shared/deck-scan';
import { isHtmlPage, type View } from '../lib/view';

/**
 * 見ているページが「スライドのあるページ」（deck）か：完全な HTML のページで、本文が届いていて、ソースの字句の検査（`hasDeck`）が真。
 * 枠（`PageFrame.tsx`）が deck になる条件と同じ検査なので、枠が届く前から決まる：「HTML のソースを保存」を隠す・「PDF で保存」を出す判断が、枠の到着に左右されない
 */
export function useDeckPage(view: View | null, text: string | undefined): boolean {
  const html = !!view && isHtmlPage(view);
  return useMemo(() => html && text !== undefined && hasDeck(text), [html, text]);
}

import { useLayoutEffect, useState } from 'react';
import { type DeckBox, type DeckMetrics, measureDeck, observeDeck } from '../lib/deckLayout';

/** 本文の領域（スライドの解説欄：`SlideNotes.tsx`／ボードの説明欄：`board/useCapHeight.ts`）の寸法を、変わるたびに測り直す（描く前）。測れなければ（`deck` がない・レイアウトのない環境）null */
export function useDeckMetrics(deck: DeckBox | undefined): DeckMetrics | null {
  const [m, setM] = useState<DeckMetrics | null>(null);
  useLayoutEffect(() => {
    if (!deck) return;
    const update = (): void => {
      const next = measureDeck(deck);
      setM((prev) =>
        prev && next && prev.total === next.total && prev.other === next.other && prev.notes === next.notes
          ? prev
          : next,
      );
    };
    update();
    return observeDeck(deck, update);
  }, [deck]);
  return m;
}

// ボードの説明欄（`FrameCaption.tsx`）の高さ：保存した高さ（`ui.boardCapH`：px。なければ null＝CSS の高さのまま）を、いまの範囲に収めた値と、仕切りに渡す値（いまの高さ・範囲）を返す。
// 範囲は、**舞台（`.bd-stage`）の高さ**と、画像の窓・説明欄を除いた高さ（操作帯・フィルムの帯・道具の帯）から決まる（`lib/boardCapHeight.ts`：スライドの解説欄と同じ式）。寸法は、スライドの解説欄と同じ測り方（`layout/useDeckMetrics.ts`：`lib/deckLayout.ts`）：`host`＝舞台・`stage`＝画像の窓（`.bd-vp`）・`notes`＝説明欄。
// 測れない（レイアウトのない環境）ときは、高さを決めない（CSS のまま）・仕切りも出さない。
import { type RefObject, useLayoutEffect, useState } from 'react';
import { useDeckMetrics } from '../layout/useDeckMetrics';
import { boardCapBounds, boardCapPx } from '../lib/boardCapHeight';
import type { DeckBox } from '../lib/deckLayout';
import { useUi } from '../store/ui';

export interface CapHeight {
  /** 説明欄に、固定で与える高さ（px）。保存がなければ（または測れなければ）null */
  height: number | null;
  /** 仕切り：いまの高さ・範囲。測れなければ null（仕切りを出さない） */
  resizer: { px: number; min: number; max: number } | null;
}

/** `vp`：画像の窓（`.bd-vp`）・`cap`：説明欄（`.bd-cap`）。説明欄の親が、舞台（`.bd-stage`） */
export function useCapHeight(vp: RefObject<HTMLElement | null>, cap: RefObject<HTMLElement | null>): CapHeight {
  const stored = useUi((s) => s.ui.boardCapH);
  const [box, setBox] = useState<DeckBox | undefined>(undefined);
  // 2 つの要素は、作り直さない（フレームを移っても、同じ要素）：描いたあと 1 回だけ、測る箱を作る
  useLayoutEffect(() => {
    const notes = cap.current;
    const stage = vp.current;
    const host = notes?.parentElement;
    if (host && stage && notes) setBox({ host, stage, notes });
  }, [vp, cap]);
  const m = useDeckMetrics(box);
  if (!m) return { height: null, resizer: null };
  const { min, max } = boardCapBounds(m.total, m.other);
  const height = boardCapPx(stored, m.total, m.other);
  return { height, resizer: { px: height ?? m.notes, min, max } };
}

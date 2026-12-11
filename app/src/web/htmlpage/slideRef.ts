// スライド表示（F73）で作るコメントに、**作った時点のスライド**（`Anchor.slide`）を付ける：文・要素・範囲・ラベルのどれも。AI への手がかり（`poll`・`pull` の `anchor.slide`）と、位置が決まらないとき（孤児）の手がかり。
// いまのスライドは、保存した値ではなく、**位置から導く**（`DocModel.slideOf`）。通常の表示で作ったコメントには、付けない（位置は、`quote`・`sel` で決まる）。
// 文字の索引（ブロックの `slide`）を持つのは、スライド表示の枠の土台（`pageComments.ts`）：ここへ、ブロックの `id` → スライドを返す関数を、登録する（枠が 1 つだけ：枠を消すとき外す）。
import type { PageDoc } from '../../shared/htmlpage-bridge';
import type { SlideItem } from '../../shared/slides';
import type { Anchor, SlideRef } from '../../shared/types';

type Stamp = (blockId: string) => SlideRef | undefined;

let stamp: Stamp | null = null;

/** スライド表示の枠の土台が、登録する。返す関数：`blockId` のブロックが属するスライド（なければ undefined）。戻り値の関数で、登録を外す */
export function registerSlideStamp(fn: Stamp): () => void {
  stamp = fn;
  return () => {
    if (stamp === fn) stamp = null;
  };
}

/** `blockId` のブロックが属するスライドの印（`{id, n, title}`）。ブロック・スライドが見つからなければ undefined */
export function slideRefOf(
  doc: Pick<PageDoc, 'blocks'>,
  items: ReadonlyArray<Pick<SlideItem, 'id' | 'title'>>,
  blockId: string,
): SlideRef | undefined {
  if (!blockId) return undefined;
  const i = doc.blocks.find((b) => b.id === blockId)?.slide;
  const it = i !== undefined && i >= 0 ? items[i] : undefined;
  return it ? { id: it.id, n: (i as number) + 1, title: it.title } : undefined;
}

/** コメントの対象に、いまのスライドを足す（すでに `slide` があるもの・スライド表示でないときは、そのまま） */
export function stampSlide(anchor: Anchor): Anchor {
  if (anchor.slide || !stamp) return anchor;
  const slide = stamp(anchor.blockId);
  return slide ? { ...anchor, slide } : anchor;
}

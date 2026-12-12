// スライド表示（F73）の、舞台まわりの小さな部品を、命令的な島（`PageFrame.tsx`）に載せる：操作帯（`layout/DeckBar.tsx`）・解説欄（`layout/SlideNotes.tsx`）。
// 本文は命令的な島：要素は `PageFrame` が作って本文に置き、中身（React の根）は、ここが載せる（`mountPageBar` と同じ流儀）。枠を外す（`releaseApps`）と、根も外れる（React の描画の最中に外さないよう、あとで）。
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppFrame } from '../htmlapp/frameRegistry';

export function mountDeckPart(host: HTMLElement, frame: AppFrame, node: ReactNode): void {
  const root = createRoot(host);
  root.render(node);
  frame.onRelease(() => queueMicrotask(() => root.unmount()));
}

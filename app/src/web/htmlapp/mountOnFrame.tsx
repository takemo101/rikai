// 命令的な島（本文の枠まわり：`htmlpage/PageFrame.tsx`・`htmlapp/apps.ts`）に、小さな React の根を載せる共通の部品：操作帯・解説欄・ツールバー・上のバー。
// 要素は島が作って本文に置き、中身（React の根）は、ここが載せる。**枠を外す（`releaseApps`）と、根も外れる**：React の描画の最中に外さないよう、あとで（`queueMicrotask`）。外したあとの `render` は、何もしない。
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppFrame } from './frameRegistry';

export interface FrameRoot {
  /** 描き直す（枠を外したあとは、何もしない） */
  render(node: ReactNode): void;
}

export function mountOnFrame(host: HTMLElement, frame: AppFrame, node: ReactNode): FrameRoot {
  const root = createRoot(host);
  let mounted = true;
  root.render(node);
  frame.onRelease(() =>
    queueMicrotask(() => {
      mounted = false;
      root.unmount();
    }),
  );
  return {
    render(next) {
      if (mounted) root.render(next);
    },
  };
}

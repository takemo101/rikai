// 完全な HTML のページの、コメントの土台を、React の部品（`PageFrame`）につなぐ薄い部品：枠を作ったとき `attach`（枠 1 つぶんの `createPageComments`）・このページのスレッド・版を、毎回、最新で渡す。
// 状態・位づけ・枠とのやり取りは `pageComments.ts`（React の外）。
import { useEffect, useRef } from 'react';
import type { PageDoc } from '../../shared/htmlpage-bridge';
import type { Thread } from '../../shared/types';
import type { View } from '../lib/view';
import { createPageComments, type PageComments, type PageCommentsView } from './pageComments';

export interface PageCommentsHandle {
  /** 枠（`iframe`）と、本文の島（`#article`）に、コメントの土台をつなぐ。返す値の `dispose` で外す（枠を消すとき）。`deck`：スライド表示の枠（`?deck=1`）・`onDoc`：検査済みの `page-doc` の受け手 */
  attach(
    iframe: HTMLIFrameElement,
    art: HTMLElement,
    opts?: { deck?: boolean; onDoc?: (next: PageDoc) => void },
  ): PageComments;
}

const viewOf = (view: View): PageCommentsView => ({
  key: view.key,
  version: view.version,
  threads: view.topic.threads.filter((t) => t.page === view.page),
});

/** このページのスレッドの、位置づけに効く部分（id・版・位置・解決）。メッセージの増減（ポーリングの度）では、変わらない */
const sigOf = (v: PageCommentsView): string =>
  JSON.stringify([v.key, v.version, v.threads.map((t: Thread) => [t.id, t.version, t.resolved, t.anchor])]);

export function usePageComments(view: View): PageCommentsHandle {
  const current = useRef<PageComments | null>(null);
  const latest = useRef(viewOf(view));
  latest.current = viewOf(view);
  const sig = sigOf(latest.current);

  // 入力（スレッド・版）が変わった：枠が、いまあれば、渡す。枠を作った直後は、`attach` が最初の値を渡す
  // biome-ignore lint/correctness/useExhaustiveDependencies: sig が、位置づけに効く入力の変化（view は毎回作り直される）
  useEffect(() => {
    current.current?.setView(latest.current);
  }, [sig]);

  return {
    attach(iframe, art, opts) {
      const c = createPageComments(iframe, art, opts);
      current.current = c;
      c.setView(latest.current);
      const dispose = c.dispose;
      return {
        ...c,
        dispose() {
          if (current.current === c) current.current = null;
          dispose();
        },
      };
    },
  };
}

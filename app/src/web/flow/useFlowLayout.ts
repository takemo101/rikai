// フローの配置を求める（F77）：**配置の部品（dagre を含む `layout.ts`）は、フローを開いたときに、はじめて読む**（動的 import：KaTeX・Mermaid と同じ流儀。フローのないトピックでは、読まない）。
// 求め直すのは、**原本（`flow`）が変わったときだけ**（コメントの増減・選択・拡大縮小では、求めない）。
// **前に見せていた、同じページの配置**（メモリ：`slug/page` ごと）があれば、共通のカードの中央値のずれを引く（`layoutFlow` の `prev`：版が進んでも、全体が、ずれて見えない）。
// 新しい配置が届くまでは、前の配置を、そのまま見せる（ちらつかせない）。読み込み・配置が失敗したら、`error`。
import { useEffect, useState } from 'react';
import type { Flow } from '../../shared/flow';
import type { FlowLayout } from './laid';

/** ページ（`slug/page`）ごとの、最後に見せた配置（メモリ。保存しない） */
const lastLaid = new Map<string, FlowLayout>();

export function useFlowLayout(flow: Flow | null, page: string): { layout: FlowLayout | null; error: boolean } {
  const [state, setState] = useState<{ layout: FlowLayout | null; error: boolean }>({ layout: null, error: false });
  useEffect(() => {
    if (!flow) return;
    let live = true;
    import('./layout')
      .then(({ layoutFlow }) => {
        if (!live) return;
        const next = layoutFlow(flow, lastLaid.get(page) ?? null);
        lastLaid.set(page, next);
        setState({ layout: next, error: false });
      })
      .catch(() => {
        if (live) setState((s) => ({ ...s, error: true }));
      });
    return () => {
      live = false;
    };
  }, [flow, page]);
  return state;
}

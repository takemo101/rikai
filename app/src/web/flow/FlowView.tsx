// フローのページの本文（F77）：`<article id="article" class="flow">`。保存した原本の文字（`usePage` が返す：`serializeFlow` と同じ）から、検査済みの `Flow` を読み（`readFlow`）、配置し（`useFlowLayout`）、キャンバスに描く。
// **隔離の枠は使わない**：フローは、検査済みの**データ**で、HTML・CSS・JS ではない。カードの文字は、React の文字として出す（`innerHTML`・`dangerouslySetInnerHTML` を使わない）。AI の文字から、CSS・属性・セレクターを作らない。
// 描いているフロー（検査済み）は、`store/flowSel.ts` へ渡す（左のカード一覧が読む）。ページごとに、作り直す（`App.tsx` が `key` で）：版が進むときは、作り直さず、前の姿勢を保つ。
// **変更を重ねる**：`ui.showChanges` で、前の版（`vN-1`）の `Flow` も取り、**和のグラフ**（`diff.ts`）を配置して、`FlowCanvas` へ、`marks`（カード・線の `id` → 追加・削除・変更）を渡す。v1 には、前の版がない（出さない）。
// 左の一覧へ渡すのは、いつも**今の版のフロー**（削除したカードは、一覧に出さない：コメントの付け先は、今の版にある）。変えた項目の見出し・一覧（`FlowChanges`）は、上のバーの右端（`FlowCanvas` へ渡す：図の領域を取らない）。
// 描いているフロー（`store/flowSel.ts`）を外すのは、アンマウントのとき、**自分のページが、まだ入っているときだけ**（フローからフローへ移るとき、新しい方の登録が先で、古い方の片づけが後に走る）。
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { readFlow } from '../../shared/flow';
import { usePage } from '../api/queries';
import type { ArticleProps } from '../contracts';
import { useFlowSel } from '../store/flowSel';
import { useUi } from '../store/ui';
import { overlayFlows } from './diff';
import { FlowCanvas } from './FlowCanvas';
import { FlowChanges } from './FlowChanges';
import { useFlowLayout } from './useFlowLayout';

export function FlowView({ view, markdown }: Pick<ArticleProps, 'view' | 'markdown'>) {
  const flow = useMemo(() => readFlow(markdown), [markdown]);
  const page = `${view.slug}/${view.page}`;

  // 変更を重ねる：前の版を取り（v1 では取らない）、和のグラフを作る。前の版が届くまでは、今の版だけを見せる
  const showChanges = useUi((s) => s.showChanges) && view.version > 1;
  const prevQ = usePage(view.slug, view.page, showChanges ? view.version - 1 : 0);
  const prevText = showChanges ? prevQ.data : undefined;
  const prev = useMemo(() => (prevText === undefined ? null : readFlow(prevText)), [prevText]);
  const overlay = useMemo(() => (flow && prev ? overlayFlows(prev, flow) : null), [flow, prev]);
  const prevFailed = showChanges && (prevQ.isError || (prevText !== undefined && !prev));

  const { layout, error } = useFlowLayout(overlay?.flow ?? flow, page);

  // 描いているフロー：左の一覧へ（描く前に入れる）。外すのは、アンマウントのとき
  useLayoutEffect(() => {
    if (flow) useFlowSel.getState().publish(page, view.key, flow);
  }, [flow, page, view.key]);
  useEffect(() => () => useFlowSel.getState().retract(page), [page]);

  // 変更の見出し：上のバーの右端（図の領域を取らない）。前の版を読めなければ、案内
  const changes = overlay ? (
    <FlowChanges overlay={overlay} />
  ) : prevFailed ? (
    <p className="fch-note" role="alert">
      前の版を読み込めませんでした。変更の印は、出せません。
    </p>
  ) : null;

  let body: React.ReactNode;
  if (!flow) body = <p className="flow-msg">フローの版のファイルを読めません（壊れています）。</p>;
  else if (error) body = <p className="flow-msg">フローの配置を読み込めませんでした。ページを開き直してください。</p>;
  else if (!layout)
    body = (
      <p className="flow-msg" role="status">
        配置しています…
      </p>
    );
  else if (layout.cards.length === 0) body = <p className="flow-msg">カードがありません。</p>;
  else body = <FlowCanvas layout={layout} view={view} page={page} marks={overlay?.marks} changes={changes} />;

  return (
    <article id="article" className="flow">
      {body}
    </article>
  );
}

// フローのページ（F77）のコメントの土台：スレッドの付け先（カード・線）を、いまの版のフローから探し（`flowThreads.ts`）、位置（`DocModel.locs` の `'flow'`）を書く。
// **書くのは、Article（Markdown）・`htmlpage/pageComments.ts`（HTML のページ）に続く、3 つ目の `DocModel` の書き手**（`store/doc.ts` の説明）。パネル・入口・最大表示の浮かぶカードは、読むだけ。
// 位置は、`id` で決まる（文字の索引・矩形の測定は、ない）：キャンバスの上のカード・線の要素は、`FlowEls`（`Map<id, 要素>`：`id` を CSS のセレクターに埋めない）から引く。
// 版の追従：保存せず、表示のたびに `locateFlow` で探し直す（F70・`locateSlide` と同じ）。書きかけの入力欄の対象が、新しい版に残るかも、ここで確かめる（`verify`）。
import { useLayoutEffect, useMemo, useRef } from 'react';
import { isYourTurn } from '../lib/turn';
import type { View } from '../lib/view';
import {
  type BlockEl,
  type DocModel,
  type FlowAtView,
  type FlowFollowView,
  nextEpoch,
  type ThreadLoc,
  useDoc,
} from '../store/doc';
import { useFlowSel } from '../store/flowSel';
import { useUi } from '../store/ui';
import { type FlowKey, type FlowMark, flowTargetOf, locateThreads, marksOf } from './flowThreads';

/** キャンバスの上の、カード・線の要素（`id` → 要素）。ref に持つ：描き直さない。線は、札（あれば）を優先し、なければ、線の `g` */
export interface FlowEls {
  card: Map<string, BlockEl>;
  edge: Map<string, BlockEl>;
  edgeLabel: Map<string, BlockEl>;
}

export const newFlowEls = (): FlowEls => ({ card: new Map(), edge: new Map(), edgeLabel: new Map() });

export const elOf = (els: FlowEls, k: FlowKey): BlockEl | null =>
  k.kind === 'card' ? (els.card.get(k.id) ?? null) : (els.edgeLabel.get(k.id) ?? els.edge.get(k.id) ?? null);

const NO_MARKS: ReadonlyMap<string, FlowMark> = new Map();

export interface FlowComments {
  /** 付け先（`markKey`）ごとの印（番号の丸：`FlowMarks`） */
  marks: ReadonlyMap<string, FlowMark>;
  /** コメントを書いている対象（いまの版で見つかったカード・線）。なければ null */
  pending: FlowKey | null;
}

/** 描いているフローのコメント：印の表・入力中の対象を返し、`DocModel` を書く。`layout`：配置が変わったら（要素が作り直されたら）、位置を取り直す */
export function useFlowComments(layout: unknown, view: View, els: FlowEls): FlowComments {
  const flow = useFlowSel((s) => (s.key === view.key ? s.flow : null));
  const seen = useUi((s) => s.seen);
  const composerFlow = useUi((s) => s.composer?.anchor.flow ?? null);
  const composerVerify = useUi((s) => !!s.composer?.verify);
  const { threads } = view.topic;

  const here = useMemo(() => threads.filter((t) => t.page === view.page), [threads, view.page]);
  const located = useMemo(
    () => (flow ? locateThreads(here, view.page, view.version, flow) : null),
    [here, view.page, view.version, flow],
  );
  const marks = useMemo(
    () => (located ? marksOf(here, located, (t) => isYourTurn(t, seen)) : NO_MARKS),
    [here, located, seen],
  );

  const pending = useMemo(
    () => (flow && composerFlow ? (flowTargetOf(composerFlow, flow)?.key ?? null) : null),
    [flow, composerFlow],
  );

  const last = useRef<DocModel | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `layout` は、要素が作り直されたとき（配置が変わったとき）に、位置を取り直す契機
  useLayoutEffect(() => {
    if (!flow || !located) return;
    const locs = new Map<string, ThreadLoc>();
    const flowAt = new Map<string, FlowAtView>();
    const flowFollow = new Map<string, FlowFollowView>();
    for (const [tid, r] of located) {
      const el = r.at ? elOf(els, r.at) : null;
      if (r.at) flowAt.set(tid, r.at);
      if (r.follow) flowFollow.set(tid, r.follow);
      locs.set(
        tid,
        r.at && el && r.order !== null
          ? { kind: 'flow', target: r.at.kind, id: r.at.id, el, order: r.order }
          : { kind: 'none' },
      );
    }
    // 入力中の対象：新しい版でも、見つかるか（`found`・`moved`）。見つからない書きかけは、別の対象に付けず、「対象を失った下書き」へ
    const pend = composerFlow ? flowTargetOf(composerFlow, flow) : null;
    const model: DocModel = {
      epoch: nextEpoch(),
      key: view.key,
      blocks: [],
      locs,
      nums: new Map(),
      approx: new Map(),
      follow: new Map(),
      pending: null,
      pendingAt: pend ? pend.order : null,
      pendingFlow: pend ? elOf(els, pend.key) : null,
      diff: null,
      flowAt,
      flowFollow,
    };
    last.current = model;
    useDoc.getState().setModel(model);
    const ui = useUi.getState();
    const c = ui.composer;
    if (c?.verify) {
      if (pend) ui.confirmComposer(c.id);
      else ui.loseComposerDraft('新しい版でなくなりました');
    }
  }, [flow, located, layout, view.key, composerFlow, composerVerify, els]);

  // フローを離れた：自分の書いた DocModel を、残さない（ほかのページの本文が、すでに書き換えていれば、触らない）
  useLayoutEffect(
    () => () => {
      if (last.current && useDoc.getState().model === last.current) useDoc.getState().setModel(null);
    },
    [],
  );

  return { marks, pending };
}

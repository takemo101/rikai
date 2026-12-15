// フローのコメント（F77）の、純粋な計算（React・ストア・DOM に触れない）：スレッド（`anchor.flow`）の付け先を、いまの版のフローから探し（`locateFlow`：保存しない。表示のたびに求め直す）、
// ・付け先（カード・線）ごとの印（番号の丸）・右のパネルの絞り込み・左の一覧の件数・版の追従の知らせ（moved／要確認／位置なし）・コメントの対象（`Anchor`）を作る。
// 画面（`useFlowComments.ts`・`FlowMarks.tsx`・`FlowStrip.tsx`・`FlowModal.tsx`・`CardList.tsx`・`ThreadsPanel.tsx`）は、ここを通す。**スライドの `panel/slideLogic.ts` と同じ位置づけ**。
import { edgeIdsOf, FLOW_REF_TITLE_MAX, type Flow, type FlowCard, type FlowEdge, locateFlow } from '../../shared/flow';
import type { Anchor, FlowRef, Thread } from '../../shared/types';
import type { FlowAtView, FlowFollowView } from '../store/doc';

/** 付け先（カード・線）の指し方 */
export interface FlowKey {
  kind: 'card' | 'edge';
  id: string;
}

/** 付け先の探し直しの結果（スレッド 1 件） */
export interface ThreadFlowAt {
  at: FlowAtView | null;
  follow: FlowFollowView | null;
  /** フローの中の順（カード→線の順。付け先が決まらなければ null）：右のパネルの並び・入力欄の位置 */
  order: number | null;
}

const cut = (s: string, n: number): string => {
  const cs = Array.from(s);
  return cs.length <= n ? s : `${cs.slice(0, n - 1).join('')}…`;
};

/** 付け先の名前：カードは題・線は「始点の題 → 終点の題（ラベル）」 */
export function edgeName(flow: Pick<Flow, 'cards'>, e: Pick<FlowEdge, 'from' | 'to' | 'label'>): string {
  const t = (id: string): string => flow.cards.find((c) => c.id === id)?.title ?? id;
  return `${t(e.from)} → ${t(e.to)}${e.label ? `（${e.label}）` : ''}`;
}

/** 保存した手がかり（`anchor.flow`）の文言：カードは題・線は端点（と、ラベル）。手がかりがなければ、`id` */
function wasOf(ref: FlowRef): string {
  if (ref.kind === 'card') return ref.title || ref.id;
  if (ref.from && ref.to) return `${ref.from} → ${ref.to}${ref.label ? `（${ref.label}）` : ''}`;
  return ref.id;
}

/** `locateFlow` の添字から、そのカード・線の指し方・名前・順（線は、導いた ID）。範囲外は null */
export function flowKeyAt(
  flow: Flow,
  kind: 'card' | 'edge',
  index: number,
): { key: FlowKey; title: string; order: number } | null {
  if (kind === 'card') {
    const c = flow.cards[index];
    return c ? { key: { kind, id: c.id }, title: c.title, order: index } : null;
  }
  const e = flow.edges[index];
  const id = edgeIdsOf(flow.edges)[index];
  return e && id !== undefined
    ? { key: { kind, id }, title: edgeName(flow, e), order: flow.cards.length + index }
    : null;
}

/** この印（入力中の対象など）の、いまの版での付け先（`found`・`moved`）。見つからなければ null */
export function flowTargetOf(ref: FlowRef, flow: Flow): { key: FlowKey; order: number } | null {
  const loc = locateFlow(ref, flow);
  if (loc.state !== 'found' && loc.state !== 'moved') return null;
  const hit = flowKeyAt(flow, ref.kind, loc.index);
  return hit ? { key: hit.key, order: hit.order } : null;
}

/**
 * このページ・この版までのスレッドの、付け先を探す（Map のキーは、スレッドの ID）。対象は、`anchor.flow` を持つ、このページのスレッド（後の版のものは、入れない：`ThreadCard` の「後の版のコメント」）。
 * `at`：見つかった（`found`）・付け替えた（`moved`）先。`follow`：`moved`・`review`・`orphan` のとき（見つかったものは、`null`）。
 */
export function locateThreads(
  threads: readonly Thread[],
  page: string,
  version: number,
  flow: Flow,
): Map<string, ThreadFlowAt> {
  const out = new Map<string, ThreadFlowAt>();
  const keyAt = (kind: 'card' | 'edge', index: number) => flowKeyAt(flow, kind, index);
  for (const t of threads) {
    const ref = t.anchor?.flow;
    if (!ref || t.page !== page || t.version > version) continue;
    const loc = locateFlow(ref, flow);
    const hit = loc.state === 'orphan' ? null : keyAt(ref.kind, loc.index);
    if (loc.state === 'found' && hit) {
      out.set(t.id, { at: hit.key, follow: null, order: hit.order });
    } else if (loc.state === 'moved' && hit) {
      out.set(t.id, {
        at: hit.key,
        follow: { state: 'moved', kind: ref.kind, was: wasOf(ref), candidates: [{ ...hit.key, title: hit.title }] },
        order: hit.order,
      });
    } else {
      const candidates = loc.candidates.flatMap((i) => {
        const c = keyAt(ref.kind, i);
        return c ? [{ ...c.key, title: c.title }] : [];
      });
      out.set(t.id, {
        at: null,
        follow: {
          state: loc.state === 'review' && candidates.length ? 'review' : 'orphan',
          kind: ref.kind,
          was: wasOf(ref),
          candidates: loc.state === 'review' ? candidates : [],
        },
        order: null,
      });
    }
  }
  return out;
}

/** 付け先 1 つの印（番号の丸）：未解決の数・解決済みの数・あなたの番（青）か・最初に開くスレッド（未解決の最初・なければ、解決済みの最初） */
export interface FlowMark {
  open: number;
  done: number;
  yours: boolean;
  first: string;
}

/** 印の表のキー（カードと線で、`id` が同じでも、混ざらない） */
export const markKey = (k: FlowKey): string => `${k.kind}:${k.id}`;

/** 付け先ごとの印。`yours`：そのスレッドが、あなたの番か（呼ぶ側が、`isYourTurn` を渡す）。スレッドの並びは、渡された順（最初に開くスレッドが決まる） */
export function marksOf(
  threads: readonly Thread[],
  located: ReadonlyMap<string, ThreadFlowAt>,
  yours: (t: Thread) => boolean,
): Map<string, FlowMark> {
  const out = new Map<string, FlowMark>();
  for (const t of threads) {
    const at = located.get(t.id)?.at;
    if (!at) continue;
    const k = markKey(at);
    const m = out.get(k) ?? { open: 0, done: 0, yours: false, first: t.id };
    if (t.resolved) m.done++;
    else {
      if (m.open === 0 && m.done > 0) m.first = t.id; // 未解決があれば、そちらを先に開く
      m.open++;
      if (yours(t)) m.yours = true;
    }
    out.set(k, m);
  }
  return out;
}

/** 右のパネルの「選んだもの」：選んでいる付け先のスレッド（選んでいない・まだ探していないときは、すべて）。一覧とタブの件数が、同じものを使う */
export const scopeToFlow = <T extends Pick<Thread, 'id'>>(
  threads: readonly T[],
  flowAt: ReadonlyMap<string, FlowAtView> | undefined,
  sel: FlowKey | null,
): readonly T[] => {
  if (!flowAt || !sel) return threads;
  return threads.filter((t) => {
    const at = flowAt.get(t.id);
    return !!at && at.kind === sel.kind && at.id === sel.id;
  });
};

/** 左の一覧：カードごとの、未解決のコメントの数（付け先が、そのカードに決まったもの） */
export function openCountsByCard(
  located: ReadonlyMap<string, ThreadFlowAt>,
  threads: readonly Thread[],
): Map<string, number> {
  const n = new Map<string, number>();
  for (const t of threads) {
    const at = located.get(t.id)?.at;
    if (at?.kind === 'card' && !t.resolved) n.set(at.id, (n.get(at.id) ?? 0) + 1);
  }
  return n;
}

// ---- コメントの対象（`Anchor`） ----

const anchorOf = (label: string, flow: FlowRef): Anchor => ({
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label,
  flow,
});

/** カードを指すコメントの対象。文字の索引・範囲はない（位置は `flow.id`）。`label`：入力欄・カードの「対象」の行に出る */
export function cardAnchor(card: Pick<FlowCard, 'id' | 'title'>): Anchor {
  return anchorOf(`カード：${cut(card.title, 80)}`, {
    kind: 'card',
    id: card.id,
    title: cut(card.title, FLOW_REF_TITLE_MAX),
  });
}

/** 線を指すコメントの対象。`id` は、`LaidEdge.id`（書いた `id`・なければ導いた ID） */
export function edgeAnchor(
  id: string,
  edge: Pick<FlowEdge, 'from' | 'to' | 'label'>,
  flow: Pick<Flow, 'cards'>,
): Anchor {
  return anchorOf(`線：${cut(edgeName(flow, edge), 100)}`, {
    kind: 'edge',
    id,
    from: edge.from,
    to: edge.to,
    ...(edge.label ? { label: edge.label } : {}),
  });
}

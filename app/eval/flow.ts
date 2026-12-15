// SKILL.md の eval：フローのページ（`references/flow.md`）の採点。AI を呼ばない純粋関数だけ（ファイル・時刻に触れない）。
// AI が `apply` の `revisions[].flow`・`pages[].flow` に書いた**フローの JSON**を、検査済みの形（本物の `normFlow`）にして見る：実際の表示ではなく、規約を守っているかの近似。
// 形そのもの（`id` の形・一意・線の端点・座標のキー・未知のキー・上限・`page` の存在）は、本物の `cmdApply` が断る（通らなければ valid の軸が 0）：ここでは作り直さない。
// ここで見るのは、`apply` が強制しない、**書き方の規約**：カードの数・`decision` の線の `label`・孤立したカード・版をまたぐ `id` の保持・子ページの結び方。
// 上限・線の `id` の導き方は、本物（`src/shared/flow.ts`）を使う：書き写さない。
import { edgeIdsOf, type Flow, normFlow, readFlow } from '../src/shared/flow';

/** 1 つのフローのカードの数の目安（`flow.md`：7〜25 枚。多ければ、子ページ・別のフローに分ける） */
export const FLOW_GUIDE_MIN = 7;
export const FLOW_GUIDE_MAX = 25;

/** コメントが付いていたカード・線の `id`（`poll` の `items[].anchor.flow`。線は、導いた ID を含む） */
export interface CommentedFlow {
  cards: string[];
  edges: string[];
}

/** `apply` を通った JSON（オブジェクト）を、検査済みのフローにする（通らなければ null） */
export function parseFlow(raw: unknown): Flow | null {
  return normFlow(raw, 'flow', []);
}

/** 保存した版のファイルの文字（`vN.flow.json`）を、フローにする（読めなければ null） */
export const savedFlow = (text: string | undefined): Flow | null => (text ? readFlow(text) : null);

/** Markdown の欄に、フローの JSON を書いていないか（フローは `flow` で渡す）：`cards` を持つ JSON のオブジェクトで始まる */
export const looksLikeFlowJson = (markdown: string): boolean =>
  /^\s*(?:```[a-z]*\s*)?\{[\s\S]*?"cards"\s*:\s*\[/.test(markdown);

/** 線の `id`（導いたものを含む）ごとの、端点 */
const edgesWithIds = (flow: Flow): { id: string; from: string; to: string; label?: string }[] => {
  const ids = edgeIdsOf(flow.edges);
  return flow.edges.map((e, i) => ({
    id: ids[i] as string,
    from: e.from,
    to: e.to,
    ...(e.label ? { label: e.label } : {}),
  }));
};

/**
 * フロー 1 つの、規約の検査。`[通ったか, 落ちた理由]` の一覧（理由は、作り物の資料についての短い文）。
 * ①カードの数（7〜25 枚）②孤立したカードがない（どの線にもつながらない）③`decision` から出る線は 2 本以上で、すべてに `label` ④終わり（`end`）のカードがある
 */
export function flowChecks(flow: Flow): [boolean, string][] {
  const edges = edgesWithIds(flow);
  const touched = new Set(edges.flatMap((e) => [e.from, e.to]));
  const alone = flow.cards.filter((c) => !touched.has(c.id)).map((c) => c.id);
  const decisions = flow.cards.filter((c) => c.kind === 'decision');
  const lonely = decisions.filter((d) => edges.filter((e) => e.from === d.id).length < 2).map((d) => d.id);
  const unlabeled = decisions.flatMap((d) => edges.filter((e) => e.from === d.id && !e.label).map((e) => e.id));
  return [
    [
      flow.cards.length >= FLOW_GUIDE_MIN && flow.cards.length <= FLOW_GUIDE_MAX,
      `カードの数が、目安（${FLOW_GUIDE_MIN}〜${FLOW_GUIDE_MAX} 枚）から外れている（${flow.cards.length} 枚。多ければ、子ページ・別のフローに分ける）`,
    ],
    [alone.length === 0, `どの線にもつながらないカードがある（${alone.join('・')}）`],
    [lonely.length === 0, `decision（判断）から出る線が 1 本以下（${lonely.join('・')}）：判断は、2 つ以上に分かれる`],
    [unlabeled.length === 0, `decision（判断）から出る線に、label（選択肢の言葉）がない（${unlabeled.join('・')}）`],
    [flow.cards.some((c) => c.kind === 'end'), '終わり（kind: "end"）のカードがない'],
  ];
}

/**
 * 版を直したとき：①コメントのあったカード・線の `id` が、新しい版に残っているか ②コメントのなかったカードの `id` も、理由なく変えていないか（`before` の全部）。
 * 線は、導く ID（`a>b`）の変化を、つなぎ替えとして認める（コメントのなかった線は、見ない）。コメントのあった線は、端点を変えない（導く ID が変わる。`id` を書いた線なら、つなぎ替えても保たれる：`id` に `>` は書けない）
 */
export function flowIdChecks(before: Flow, after: Flow, commented: CommentedFlow): [boolean, string][] {
  const cards = new Set(after.cards.map((c) => c.id));
  const edges = new Set(edgesWithIds(after).map((e) => e.id));
  const lostCards = commented.cards.filter((id) => !cards.has(id));
  const lostEdges = commented.edges.filter((id) => !edges.has(id));
  const lostOthers = before.cards.map((c) => c.id).filter((id) => !commented.cards.includes(id) && !cards.has(id));
  return [
    [
      lostCards.length === 0,
      `コメントのあったカードの id を、変えた・消した（${lostCards.join('・')}）：コメントが外れる`,
    ],
    [
      lostEdges.length === 0,
      `コメントのあった線の id（端点）を、変えた・消した（${lostEdges.join('・')}）：コメントのあった線の端点は、変えない（つなぎ替えるなら、返信で理由を書く）`,
    ],
    [lostOthers.length === 0, `コメントのなかったカードの id も、変えた・消した（${lostOthers.join('・')}）`],
  ];
}

/** 子ページ 1 つ（`apply` の `pages[]`）の、検査に要る事実 */
export interface ChildPage {
  id: string;
  /** `parent`（省略は `root`） */
  parent: string;
  /** 種類：Markdown のページか（`markdown` を渡した） */
  markdown: boolean;
}

/**
 * フローのカードの子ページの検査（`page`・ストーリーボードの Markdown・`parent`）。`self`：このフローのページの ID。`created`：同じ `apply` で作ったページ。
 * ①コメントのあったカードが、作った子ページを `page` で指す ②カードが指す、作った子ページの `parent` は、フローのページ・種類は Markdown ③作った子ページ（`parent` がフローのページ）は、どれかのカードの `page` から開ける
 */
export function flowPageChecks(
  flow: Flow,
  self: string,
  created: readonly ChildPage[],
  commentedCards: readonly string[],
): [boolean, string][] {
  const made = new Map(created.map((p) => [p.id, p]));
  const linked = new Set(flow.cards.flatMap((c) => (c.page ? [c.page] : [])));
  const unlinked = commentedCards.filter((id) => {
    const page = flow.cards.find((c) => c.id === id)?.page;
    return !page || !made.has(page);
  });
  const children = [...linked].flatMap((id) => made.get(id) ?? []);
  const misplaced = children.filter((p) => p.parent !== self).map((p) => p.id);
  const notMarkdown = children.filter((p) => !p.markdown).map((p) => p.id);
  const orphans = created.filter((p) => p.parent === self && !linked.has(p.id)).map((p) => p.id);
  return [
    [
      unlinked.length === 0,
      `子ページを頼まれたカードが、作った子ページを page で指していない（${unlinked.join('・')}）`,
    ],
    [misplaced.length === 0, `子ページの parent が、フローのページでない（${misplaced.join('・')}）`],
    [notMarkdown.length === 0, `カードの子ページが、Markdown のストーリーボードでない（${notMarkdown.join('・')}）`],
    [orphans.length === 0, `どのカードの page からも開けない子ページがある（${orphans.join('・')}）`],
  ];
}

// フローのページ（`kind: 'flow'`）のコメントの位置の手がかり（`where`）：poll・pull の出力にだけ付ける。保存するデータは、変えない。
// コメントを付けた版の `vN.flow.json` の中で、付け先（カード・線）の、**行**を求める（AI が `vN.flow.json` を直すときの手がかり）。純粋（DOM・Node に触れない）。
//
// 保存した文字は、`serializeFlow` が作った決まった形（2 字下げ・キーの順・末尾の改行）：カード・線は、`cards`・`edges` の配列の中の、4 字下げの `{` から `}`（または `},`）まで。
// パーサーは作らず、この**行の規則**だけで求める。**嘘の位置は出さない**：文字が決まった形でない（手で書き換えた）・数が合わない・`id` の行が合わないなら、null（`where` を出さない）。
import { edgeIdsOf, type Flow } from './flow';
import type { FlowRef, Where } from './types';

/** 配列の中の、1 つの項目（オブジェクト）の行の範囲（1 始まり・開始と終了を含む） */
export type LineRange = [number, number];

/** `cards`・`edges` の各項目の行（保存した形の `vN.flow.json`）。配列の順 */
export interface FlowIndex {
  cards: LineRange[];
  edges: LineRange[];
  lines: string[];
}

/**
 * 保存した JSON の文字から、配列（`  "<キー>": [` の中）の各項目（4 字下げの `{` から `}`／`},`）の行を求める（1 回だけ走査）。`serializeFlow`・`serializeBoard` の書式（2 字下げ・4 字下げ）に依存する知識は、ここ 1 か所
 */
export function indexJsonItems<K extends string>(
  text: string,
  arrays: readonly K[],
): { items: Record<K, LineRange[]>; lines: string[] } {
  const lines = text.split('\n');
  const items = Object.fromEntries(arrays.map((k) => [k, [] as LineRange[]])) as Record<K, LineRange[]>;
  let into: LineRange[] | null = null;
  let start = 0;
  lines.forEach((line, i) => {
    const head = arrays.find((k) => line === `  "${k}": [`);
    if (head !== undefined) into = items[head];
    else if (line === '  ],' || line === '  ]') into = null;
    else if (into && line === '    {') start = i + 1;
    else if (into && (line === '    }' || line === '    },') && start > 0) {
      into.push([start, i + 1]);
      start = 0;
    }
  });
  return { items, lines };
}

/** 保存した文字から、カード・線の行を求める（1 回だけ走査） */
export function indexFlow(text: string): FlowIndex {
  const { items, lines } = indexJsonItems(text, ['cards', 'edges']);
  return { cards: items.cards, edges: items.edges, lines };
}

/**
 * 付け先（カード・線）の、`version` の `vN.flow.json` の行。`flow`：同じ文字を、`readFlow` で読んだもの（`id` から添字を引く）。
 * 見つからない・決められない（`id` がない・文字が決まった形でない）ときは、null
 */
export function whereOfFlow(text: string, flow: Flow, ref: FlowRef, version: number): Where | null {
  const idx = indexFlow(text);
  if (idx.cards.length !== flow.cards.length || idx.edges.length !== flow.edges.length) return null;
  let at: number;
  let range: LineRange | undefined;
  if (ref.kind === 'card') {
    at = flow.cards.findIndex((c) => c.id === ref.id);
    range = idx.cards[at];
    // 決まった形なら、項目の 2 行目は、`"id"`（キーの順の先頭）
    if (range && idx.lines[range[0]] !== `      "id": ${JSON.stringify(ref.id)},`) return null;
  } else {
    at = edgeIdsOf(flow.edges).indexOf(ref.id);
    range = idx.edges[at];
    const e = flow.edges[at];
    if (range && e && !idx.lines.slice(range[0], range[1]).includes(`      "from": ${JSON.stringify(e.from)},`))
      return null;
  }
  return range ? { headings: [], lines: [range[0], range[1]], version } : null;
}

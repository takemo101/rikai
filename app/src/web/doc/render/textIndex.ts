// 選択・引用の文字の索引：コメントの位置づけの契約。描画（`highlights.ts`）・選択（`interact/selection.ts`）・追従の表示（`panel/followPreview.ts`）が、同じ関数で文字を数える：両者の文字の並びが一致するから、位置が合う。
// `contentText`（`blocks.ts`：ハッシュ・差分用のブロックの同一性）とは、別の契約（こちらは画面で選べる文字だけ）。
import { DIAGRAM_SEL } from './blocks';

export interface TextIndex {
  /** 本文の文字（コメントの位置づけに使う） */
  text: string;
  nodes: { node: Text; start: number }[];
}

/**
 * 本文の文字と、各テキストノードの開始位置：**選択・引用の位置づけ**のための索引。実行できる枠・図・数式の置き場（`DIAGRAM_SEL`）・差分の箱・`.math-out`・`style`・`script` の文字は、コメントの対象の文字にしない（除く）。
 * `contentText`（ハッシュ・差分用）は、これらの文字を含むので、両者の文字列は、一致しない（契約の違いは、`contentText` に）
 */
export function textIndex(root: Node): TextIndex {
  const nodes: TextIndex['nodes'] = [];
  let text = '';
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || p.closest(`${DIAGRAM_SEL}, .math-out, .htmlapp, .diffbox, style, script`))
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    nodes.push({ node: n as Text, start: text.length });
    text += n.nodeValue ?? '';
  }
  return { text, nodes };
}

/** DOM の境界（ノード・オフセット）が、`TextIndex.text` の何文字目か */
export function boundaryOffset(idx: TextIndex, node: Node, off: number): number {
  if (node.nodeType === 3) {
    const e = idx.nodes.find((x) => x.node === node);
    if (e) return e.start + off;
  }
  const probe = document.createRange();
  probe.setStart(node, off);
  probe.collapse(true);
  for (const e of idx.nodes) {
    const r = document.createRange();
    r.setStart(e.node, 0);
    r.collapse(true);
    if (probe.compareBoundaryPoints(Range.START_TO_START, r) <= 0) return e.start;
  }
  return idx.text.length;
}

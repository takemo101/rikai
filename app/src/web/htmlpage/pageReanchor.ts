// 完全な HTML のページで、**版を進めたあとの、コメントの位置づけ**（S5b：設計書 §2.6・F70）の、純粋な部分（DOM にも、枠にも触れない）。
// 文字列のコメントは、Markdown の本文と同じ関数・同じ値（`layoutFrameThreads`：`locateQuote`。moved〔確信 0.9 以上〕・review〔0.6〜0.9〕・orphan）。ここは、**要素のコメント**と、**要確認の候補を、付け直し先にする**ところ。
// 要素のコメント（`Anchor.sel`・`blockId`・`blockHash`）の探し直し：
//   ① `sel`：枠が、**先に** `sel` を探す（1 つに決まれば、その要素そのもの。要素を選んだときの外枠は、ブロックでなく、選んだ要素）。親は、`sel` を位置に添えて渡すだけ。
//      ブロックの種類（`Anchor.blockTag`）は、**ブロックの**種類（選んだ要素の種類ではない：`text` を選んでも、ブロックは `svg`）なので、`sel` の要素とは照らさず、枠へ渡さない。
//   ② `sel` が決まらない（なくなった・曖昧）とき、枠は、ブロック（`blockId`）の矩形を使う。親が決めるブロックは、`locateBlock`（`blockHash` が同じ → 同じ種類で、内容が近い〔0.5 以上〕→ 同じ種類の、同じ位置）。
//   ③ ②でブロックが見つからなくても、`sel` の最後の要素が、**`id` を持つ**（`section#flow`・`figure#diagram`。AI が、節・図・カードに付ける、安定した名前）なら、枠に探させる（`probe`）：
//      親は、枠の要素の文字を知らないので、「文字が近い」は確かめられない。`id` は、要素の名前なので、それで同じ要素と見なす。`id` を持たない `sel`（`div.card:nth-of-type(2)`）は、別の要素にも当たりうるので、使わない。
//   ④ どれも見つからなければ、位置なし（カードは、「見つからない」）。
import type { BlockInfo } from '../../shared/anchor';
import { locateBlock } from '../../shared/anchor';
import type { PageBlock, PageDoc } from '../../shared/htmlpage-bridge';
import type { Anchor } from '../../shared/types';
import { CONTEXT, QUOTE_MAX } from '../interact/selection';
import type { Approx } from '../store/doc';
import type { FrameSpot } from './pageModel';

/** `sel`（枠の中の要素の selector）の最後の部分が、`id` を持つか（`tag#id`。橋の `selectorOf` は、`id` があれば、必ず `#id` を使う） */
export function stableSel(sel: string): boolean {
  const last = sel.split(' > ').pop() ?? '';
  return last.includes('#');
}

export interface ElementPlace {
  /** 位置。なければ null（見つからない） */
  spot: FrameSpot | null;
  /** 近い内容・同じ位置のブロックに付けた（本文の文字が変わった）とき */
  approx: Approx | null;
}

/**
 * 要素・ブロックのコメント（文でも範囲でもないアンカー）の位置。`infos`：`doc.blocks` の `BlockInfo`（`blockInfos`）。
 */
export function elementSpot(doc: PageDoc, infos: BlockInfo[], a: Anchor): ElementPlace {
  const sel = a.sel ? { sel: a.sel } : {};
  const found = locateBlock(infos, a);
  const b = found ? doc.blocks[found.index] : undefined;
  if (found && b) return { spot: { shape: 'block', id: b.id, ...sel, s: b.s }, approx: found.approx };
  if (a.sel && stableSel(a.sel)) {
    // 並びの手がかり（番号の順）：付けたときのブロックの番号が、この版にもあれば、その位置。なければ、文書の終わり
    const at = doc.blocks.find((x) => x.id === a.blockId)?.s ?? doc.text.length;
    return { spot: { shape: 'block', id: '', sel: a.sel, probe: true, s: at }, approx: null };
  }
  return { spot: null, approx: null };
}

/**
 * 文字の索引（見える形）の [start, end) を、文のアンカーにする（要確認の候補を選んだとき：「ここに付ける」）。選択から作る `anchorFromSelection`・`anchorFromOffsets` と、同じ形：
 * 前後の空白は除く・引用は `QUOTE_MAX` まで・前後の文脈は `CONTEXT` 字・始まりのブロックの `id`・`hash`。空なら null。`blockAt`：文字の位置を含む、いちばん内側のブロック
 */
export function anchorOfRange(
  doc: PageDoc,
  start: number,
  end: number,
  blockAt: (doc: PageDoc, c: number) => PageBlock | undefined,
): Anchor | null {
  const text = doc.text;
  let s = Math.max(0, start);
  let e = Math.min(text.length, end);
  while (s < e && /\s/.test(text.charAt(s))) s++;
  while (e > s && /\s/.test(text.charAt(e - 1))) e--;
  if (e - s > QUOTE_MAX) e = s + QUOTE_MAX;
  if (e <= s) return null;
  const b = blockAt(doc, s);
  return {
    blockId: b?.id ?? '',
    blockHash: b?.hash ?? '',
    blockTag: '',
    blockText: '',
    quote: text.slice(s, e),
    prefix: text.slice(Math.max(0, s - CONTEXT), s),
    suffix: text.slice(e, e + CONTEXT),
    label: '',
  };
}

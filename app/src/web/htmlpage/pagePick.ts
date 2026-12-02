// 完全な HTML のページで、利用者が「要素を選ぶ」で選んだ要素から、コメントの下書きを作る（F42・F45 の流儀。S2）。
// 受け口は、橋（`htmlapp/frameBridge.ts`）が、**選択モードのときだけ**開く（枠のコードが、利用者の操作なしに、下書きを作れない）。検査は `parsePagePick`（`shared/htmlpage-bridge.ts`）：
// `block`（選んだ要素に最も近いブロック）が、枠が送った文字の索引（`page-doc`）のブロックと合わないものは、捨てる。値は、枠から来た文字（非信頼）：下書き・UI では、文字として扱う。
import { EXCERPT } from '../../shared/anchor';
import { type PickInfo, pickLabel } from '../../shared/htmlapp-bridge';
import { type PageDoc, type PickBlock, parsePagePick } from '../../shared/htmlpage-bridge';
import { normSel } from '../../shared/reveal';
import type { Anchor } from '../../shared/types';
import { frameMetaOf } from '../htmlapp/frameMeta';
import { openComposer } from '../interact/compose';
import { toast } from '../store/ui';

/**
 * 要素のコメントの錨（`Anchor`）：ブロックは、枠の橋が決めたもの（`blockId`・`blockHash`・`blockTag`：親は決めない・再計算しない）。`sel`：要素の selector（`normSel` で整える：長すぎるものは持たない）。
 * `label`：`枠から：<tag>`（標準の要素名か `custom`。selector・文字は、入れない）。引用・前後の文脈は、持たない（文字列のコメントではない）。
 * ブロックがない要素（`block` が null：どのブロックにも入らない `body` など）は、ブロックの項目を空にして、選んだ要素の文字を `blockText` に持つ
 */
function pageAnchor(pick: PickInfo, block: PickBlock | null): Anchor {
  const sel = normSel(pick.selector);
  return {
    blockId: block?.id ?? '',
    blockHash: block?.hash ?? '',
    blockTag: block?.tag ?? '',
    blockText: (block?.text ?? pick.text).slice(0, EXCERPT),
    quote: '',
    prefix: '',
    suffix: '',
    label: pickLabel(pick),
    ...(sel ? { sel } : {}),
  };
}

/** 検査済みの `pick` から、入力欄を開く。入力欄は、空のまま（書きかけは、そのまま）。選んだ要素の情報は、下書きの `frameMeta`（本文には書かない）。開けたら true */
export function openPagePick(pick: PickInfo, stateJson: string | null, block: PickBlock | null): boolean {
  const r = frameMetaOf({ pick, stateJson });
  if (!r.ok) {
    toast(r.reason, true);
    return false;
  }
  return openComposer(pageAnchor(pick, block), r.meta) !== null;
}

/** 枠の `pagePick`（橋が渡す）：文字の索引（`PageComments.model()`：枠の `page-doc`）と照らして検査する。索引がまだ届いていないときは、捨てる（照らす相手がない） */
export function pagePickParser(docs: {
  model(): PageDoc | null;
}): (data: unknown) => { pick: PickInfo; block: PickBlock | null } | null {
  return (data) => {
    const model = docs.model();
    return model ? parsePagePick(data, model) : null;
  };
}

// フローのカード・線を指すスレッド（`anchor.flow`）の、位置の知らせ（F77：設計書 §2.5・§5.3）。版を進めて、カード・線の `id` が変わった・消えたとき、`locateFlow`（`id` → 題・端点 → 近さ）で探し直した結果：
// `moved`（題・端点が同じものに、自動で付け替えた）・`review`（近いカード・線がある：付け替えない。候補を見せる）・`orphan`（見つからない）。**保存しない**（表示のたびに求め直す：F70 の規則）。
// **「ここに付ける」（手動の付け直し）は出さない**（`reanchor` が、フローの位置を受けない：スライド全体を指すコメントと同じ）。候補を押すと、そのカード・線を選んで、画面の中央へ寄せる（見るだけ）。色だけに頼らず、文字で言う。
import { PencilLine, ScanSearch, TriangleAlert } from 'lucide-react';
import { trunc } from '../lib/dom';
import type { FlowFollowView } from '../store/doc';
import { useFlowSel } from '../store/flowSel';

const NOUN = { card: 'カード', edge: '線' } as const;

/** カードの見出しの札（`ThreadCard`）：色だけに頼らず、文字で言う */
export function FlowFollowChip({ follow }: { follow: FlowFollowView }) {
  if (follow.state === 'orphan')
    return (
      <span className="chip warn small">
        <TriangleAlert aria-hidden="true" focusable="false" />
        付け先が見つかりません
      </span>
    );
  if (follow.state === 'review')
    return (
      <span className="chip warn small">
        <ScanSearch aria-hidden="true" focusable="false" />
        要確認
      </span>
    );
  return (
    <span className="chip moved small">
      <PencilLine aria-hidden="true" focusable="false" />
      付け先が変わりました
    </span>
  );
}

export function FlowFollowNote({ follow }: { follow: FlowFollowView }) {
  const noun = NOUN[follow.kind];
  const was = `${noun}「${trunc(follow.was, 40)}」`;
  if (follow.state === 'moved') {
    const to = follow.candidates[0];
    return (
      <div className="follow-note moved" role="note" data-flow-follow="moved">
        <PencilLine aria-hidden="true" focusable="false" />
        <span className="fn-msg">
          {was}は、id が変わりましたが、{follow.kind === 'card' ? '題' : '端点'}が同じ
          {to ? `「${trunc(to.title, 40)}」` : `${noun}`}に付け替えました
        </span>
      </div>
    );
  }
  if (follow.state === 'review') {
    return (
      <div className="follow-note review" role="note" data-flow-follow="review">
        <ScanSearch aria-hidden="true" focusable="false" />
        <span className="fn-msg">
          {was}は見つかりません。近い{noun}があります（確かめてください）：
        </span>
        <ul>
          {follow.candidates.map((c) => (
            <li key={`${c.kind}:${c.id}`}>
              <button
                type="button"
                className="link"
                onClick={() => useFlowSel.getState().select({ kind: c.kind, id: c.id }, true)}
              >
                「{trunc(c.title, 40)}」を見る
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="follow-note orphan" role="note" data-flow-follow="orphan">
      <TriangleAlert aria-hidden="true" focusable="false" />
      <span className="fn-msg">
        {was}は、この版では見つかりません（削除されたか、id・{follow.kind === 'card' ? '題' : '端点'}
        が変わりました）。「すべて」のコメントとして残っています
      </span>
    </div>
  );
}

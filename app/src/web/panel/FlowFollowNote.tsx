// フローのカード・線を指すスレッド（`anchor.flow`）の、位置の知らせ（F77：設計書 §2.5・§5.3）。版を進めて、カード・線の `id` が変わった・消えたとき、`locateFlow`（`id` → 題・端点 → 近さ）で探し直した結果：
// `moved`（題・端点が同じものに、自動で付け替えた）・`review`（近いカード・線がある：付け替えない。候補を見せる）・`orphan`（見つからない）。**保存しない**（表示のたびに求め直す：F70 の規則）。
// **「ここに付ける」（手動の付け直し）は出さない**（`reanchor` が、フローの位置を受けない：スライド全体を指すコメントと同じ）。候補を押すと、そのカード・線を選んで、画面の中央へ寄せる（見るだけ）。色だけに頼らず、文字で言う。
import { trunc } from '../lib/dom';
import type { FlowFollowView } from '../store/doc';
import { useFlowSel } from '../store/flowSel';
import { FollowChip } from './FollowChip';
import { LocatedFollowNote } from './LocatedFollowNote';

const NOUN = { card: 'カード', edge: '線' } as const;

/** カードの見出しの札（`ThreadCard`）：色だけに頼らず、文字で言う */
export function FlowFollowChip({ follow }: { follow: FlowFollowView }) {
  const text = { orphan: '付け先が見つかりません', review: '要確認', moved: '付け先が変わりました' }[follow.state];
  return <FollowChip state={follow.state}>{text}</FollowChip>;
}

export function FlowFollowNote({ follow }: { follow: FlowFollowView }) {
  const noun = NOUN[follow.kind];
  const was = `${noun}「${trunc(follow.was, 40)}」`;
  const key = follow.kind === 'card' ? '題' : '端点';
  const to = follow.candidates[0];
  return (
    <LocatedFollowNote
      dataAttr="data-flow-follow"
      state={follow.state}
      moved={`${was}は、id が変わりましたが、${key}が同じ${to ? `「${trunc(to.title, 40)}」` : `${noun}`}に付け替えました`}
      review={`${was}は見つかりません。近い${noun}があります（確かめてください）：`}
      orphan={`${was}は、この版では見つかりません（削除されたか、id・${key}が変わりました）。「すべて」のコメントとして残っています`}
      candidates={follow.candidates.map((c) => ({
        key: `${c.kind}:${c.id}`,
        label: `「${trunc(c.title, 40)}」を見る`,
        onPick: () => useFlowSel.getState().select({ kind: c.kind, id: c.id }, true),
      }))}
    />
  );
}

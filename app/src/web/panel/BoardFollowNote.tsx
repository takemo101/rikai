// ボードのフレームを指すスレッド（`anchor.board`）の、位置の知らせ（F78：設計書 §3.7）。版を進めて、画像が新しくなった・フレームの `id` が変わった・消えたとき、`locateBoard`（`id` → 題 → 近い題）で探し直した結果：
// ・`older`：フレームはあるが、画像が新しくなった（コメント・印は、前の画像のもの：「v1 への印」。画像の上には描かない。前の画像が `asset.hist` にあれば、「v1 と v2 を比べる」へ）
// ・`moved`（題が同じ 1 つのフレームに、自動で付け替えた）・`review`（近い題のフレームがある：付け替えない。候補を見せる）・`orphan`（見つからない：「すべて」に残る）。
// **保存しない**（表示のたびに求め直す：F70 の規則）。**「ここに付ける」（手動の付け直し）は出さない**（`reanchor` が、ボードの位置を受けない）。候補を押すと、そのフレームを選ぶ（見るだけ）。色だけに頼らず、文字で言う。
import { BoardJump } from '../board/BoardJump';
import { COMMENT_TEXT } from '../board/commentText';
import { revText } from '../lib/boardText';
import { trunc } from '../lib/dom';
import { useBoardSel } from '../store/boardSel';
import type { BoardAtView, BoardFollowView } from '../store/doc';
import { FollowChip } from './FollowChip';
import { LocatedFollowNote } from './LocatedFollowNote';

/** カードの見出しの札：画像が新しくなった（「v1 への印」）・追従の状態（`moved`・`review`・`orphan`）。色だけに頼らず、文字で言う */
export function BoardFollowChip({
  at,
  follow,
  marked,
  video = false,
}: {
  at: BoardAtView | undefined;
  follow: BoardFollowView | undefined;
  /** 書き込みの印を持つ（なければ、フレーム全体へのコメント） */
  marked: boolean;
  /** 付けた素材が動画 */
  video?: boolean;
}) {
  const what = video ? '動画' : '画像';
  const text = follow
    ? { orphan: COMMENT_TEXT.orphanChip, review: COMMENT_TEXT.reviewChip, moved: COMMENT_TEXT.movedChip }[follow.state]
    : null;
  return (
    <>
      {at?.image === 'older' ? (
        <span className="chip small bdchip-older" data-bd-older="" title={COMMENT_TEXT.olderChipTitle}>
          {marked
            ? COMMENT_TEXT.olderChip(at.rev)
            : at.rev
              ? `${revText(at.rev)} へのコメント`
              : `前の${what}へのコメント`}
        </span>
      ) : null}
      {follow && text ? <FollowChip state={follow.state}>{text}</FollowChip> : null}
    </>
  );
}

export function BoardFollowNote({
  at,
  follow,
  marked,
  video = false,
  take,
}: {
  at: BoardAtView | undefined;
  follow: BoardFollowView | undefined;
  marked: boolean;
  video?: boolean;
  /** 付けた動画がテイクのもの */
  take?: string | undefined;
}) {
  // いまの画像の版（「v1 と v2 を比べる」の右）。付け先のフレーム（テイクなら、そのテイク）の、いまの `asset.rev`
  const now = useBoardSel((s) => {
    const f = at ? s.board?.frames.find((x) => x.id === at.frame) : undefined;
    return take ? f?.takes?.find((t) => t.id === take)?.asset?.rev : f?.asset?.rev;
  });
  const what = video ? '動画' : '画像';
  const older = at?.image === 'older';
  const was = follow ? `フレーム「${trunc(follow.was, 30)}」` : 'このフレーム';
  const to = follow?.candidates[0];
  return (
    <>
      {older && at ? (
        <div className="follow-note older" role="note" data-board-older="">
          <span className="fn-msg">
            {at.rev
              ? `${revText(at.rev)} ${marked ? 'への印' : `の${what}へのコメント`}です。${what}が新しくなったので、${marked ? `印は、いまの${what}の上には、出しません` : `いまの${what}とは、違うものを見ています`}。`
              : `前の${what}${marked ? 'への印' : 'へのコメント'}です（前の${what}は、比較に残っていません）。${marked ? `印は、いまの${what}の上には、出しません。` : ''}`}
          </span>
          {at.rev && now ? <BoardJump frame={at.frame} from={at.rev} to={now} /> : null}
        </div>
      ) : null}
      {follow ? (
        <LocatedFollowNote
          dataAttr="data-board-follow"
          state={follow.state}
          moved={`${was}は、id が変わりましたが、題が同じ${to ? `「${trunc(to.title, 40)}」` : 'フレーム'}に付け替えました`}
          review={`${was}は見つかりません。題が近いフレームがあります（確かめてください）：`}
          orphan={`${was}は、この版では見つかりません（削除されたか、id・題が変わりました）。「すべて」のコメントとして残っています`}
          candidates={follow.candidates.map((c) => ({
            key: c.id,
            label: `フレーム ${c.n}「${trunc(c.title, 40)}」を見る`,
            onPick: () => useBoardSel.getState().select(c.id, { reveal: true }),
          }))}
        />
      ) : null}
    </>
  );
}

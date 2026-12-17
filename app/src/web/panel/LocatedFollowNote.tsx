// 位置の知らせ（`div.follow-note`）の骨組み：状態ごとのアイコン・文（`span.fn-msg`）・`review` の候補の一覧。スライド（`SlideFollowNote`）・フロー（`FlowFollowNote`）が使う。文言は呼ぶ側。
// `flowFollow`・`boardFollow`：フロー・ボードの知らせに、e2e が選ぶ属性 `data-flow-follow`・`data-board-follow` を付ける。
import { FOLLOW_ICON, type FollowState } from './FollowChip';

export interface FollowCandidate {
  key: string;
  label: string;
  onPick: () => void;
}

export function LocatedFollowNote({
  state,
  moved,
  review,
  orphan,
  candidates,
  flowFollow,
  boardFollow,
}: {
  state: FollowState;
  moved: string;
  review: string;
  orphan: string;
  candidates: readonly FollowCandidate[];
  flowFollow?: boolean;
  boardFollow?: boolean;
}) {
  const Icon = FOLLOW_ICON[state];
  return (
    <div
      className={`follow-note ${state}`}
      role="note"
      {...(flowFollow ? { 'data-flow-follow': state } : {})}
      {...(boardFollow ? { 'data-board-follow': state } : {})}
    >
      <Icon aria-hidden="true" focusable="false" />
      <span className="fn-msg">{state === 'moved' ? moved : state === 'review' ? review : orphan}</span>
      {state === 'review' ? (
        <ul>
          {candidates.map((c) => (
            <li key={c.key}>
              <button type="button" className="link" onClick={c.onPick}>
                {c.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

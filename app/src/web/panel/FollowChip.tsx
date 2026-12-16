// 付け先の追従の札（カードの見出し）：状態（`moved`・`review`・`orphan`）から、アイコンと色（`chip warn`／`chip moved`）を 1 つの表で決める。文言は呼び出し側（文・スライド・フローで違う）。色だけに頼らず、文字で言う。
import { PencilLine, ScanSearch, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

export type FollowState = 'moved' | 'review' | 'orphan';

export const FOLLOW_ICON = { moved: PencilLine, review: ScanSearch, orphan: TriangleAlert } as const;
const CHIP = { moved: 'chip moved small', review: 'chip warn small', orphan: 'chip warn small' } as const;

export function FollowChip({ state, children }: { state: FollowState; children: ReactNode }) {
  const Icon = FOLLOW_ICON[state];
  return (
    <span className={CHIP[state]}>
      <Icon aria-hidden="true" focusable="false" />
      {children}
    </span>
  );
}

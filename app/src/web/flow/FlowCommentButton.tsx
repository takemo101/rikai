// 「コメント」ボタン（F77）：選んだカード・線に、コメントを付ける（既存の入力欄：`openComposer`。クイックラベルも、そのまま出る）。図の下の操作帯（`FlowStrip`：`fs-btn fs-comment`）と、詳細（`FlowModal`：`ghost`）が使う（見た目は、呼ぶ側が `className` で決める）。
// 最新版で、トピックが開いているときだけ（過去の版・終了したトピックには、出さない）。入力欄が、この対象で開いている間は、押された状態（`aria-pressed`）。位置は `anchor.flow`（`id`・手がかり）で決まる：文字の索引・範囲は、ない。
import { MessageSquarePlus } from 'lucide-react';
import type { Anchor } from '../../shared/types';
import { openComposer } from '../interact/compose';
import type { View } from '../lib/view';
import { useUi } from '../store/ui';

export function FlowCommentButton({
  view,
  anchor,
  onBefore,
  className,
}: {
  view: View;
  anchor: Anchor;
  /** 入力欄を開く前に（詳細を閉じる：閉じたときのフォーカスの戻りが、入力欄のフォーカスを奪わないよう、先に済ませる） */
  onBefore?: () => void;
  className: string;
}) {
  const on = useUi(
    (s) => s.composer?.anchor.flow?.kind === anchor.flow?.kind && s.composer?.anchor.flow?.id === anchor.flow?.id,
  );
  if (!view.isLatest || view.readOnly) return null;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      onClick={() => {
        onBefore?.();
        openComposer(anchor);
      }}
    >
      <MessageSquarePlus aria-hidden="true" focusable="false" />
      コメント
    </button>
  );
}

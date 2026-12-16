// 「v1 と v2 を比べる」（F78・BD2）：画像が新しくなったフレームの、コメントから、比較の view を、そのフレームで開く（左＝コメントを付けた画像の版・右＝いまの画像：`boardSel.compare`）。
// コメントを付けた画像が、`asset.hist` にあるとき（「v1 への印」）だけ出る。右のパネルのカード（`panel/BoardFollowNote.tsx`）が使う。ボタンの見た目は、アプリ共通の `link`。
import { Diff } from 'lucide-react';
import { useBoardSel } from '../store/boardSel';
import { revLabel } from './commentText';

export function BoardJump({ frame, from, to }: { frame: string; from: number; to: number }) {
  return (
    <button
      type="button"
      className="link bd-jump"
      data-bd-jump=""
      title="コメントを付けた画像と、いまの画像を、重ねて見比べます"
      onClick={() => useBoardSel.getState().compare(frame, from)}
    >
      <Diff aria-hidden="true" focusable="false" />
      {`${revLabel(from)} と ${revLabel(to)} を比べる`}
    </button>
  );
}

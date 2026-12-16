// 最大表示（F74）の、浮かぶ入力カード：右のコメント欄が畳まれているので、`ui.composer` が開いたら、選んだ場所（文・要素・範囲）の近くに、入力欄を出す。
// **`Composer` を、同じ状態（`ui.composer`）・同じ下書き（`drafts.composer`）・同じ `PanelContext` で載せる**（拡大表示のドック `focus/FocusDock.tsx` と同じ流儀）：右のパネルの入力欄は、このカードを出している間、出さない（入力欄は 1 つだけ）。
// 追加したあとの処理（入力欄を閉じる・追加したカードを選ぶ）は、右のパネルのもの（`PanelContext.afterComment`）。**追加したカードは、印を押すと、その場で読める**（自動では開かない）。
// 閉じる（Esc・外を押す・×）：**カードだけを閉じる**（入力欄・下書きは残る：右の欄・通常へ戻った画面に出る）。「やめる」は、入力欄の中のボタン（従来どおり、下書きを捨てる）。
// 置き場：`ThreadsPanel` の `PanelContext` の中（`PanelContext.Provider` の下）。拡大表示が開いている間は、出さない（入力欄は、ドックのもの）。
import { useRef } from 'react';
import type { View } from '../lib/view';
import { Composer } from '../panel/Composer';
import { useDocFor } from '../store/doc';
import { composerPopoverOn } from '../store/slices/stage';
import { type ComposerState, useUi } from '../store/ui';
import { FloatCard } from './PopoverCard';
import { composerSpot } from './popoverTarget';
import { useFloatPlace, useOutsideClose } from './useFloat';

export function ComposerPopover({ view }: { view: View }) {
  const composer = useUi((s) => s.composer);
  const on = useUi((s) => composerPopoverOn(s) && !view.readOnly);
  useOutsideClose(on, () => useUi.getState().hideComposerPopover());
  if (!on || !composer) return null;
  return <Card view={view} composer={composer} />;
}

function Card({ view, composer }: { view: View; composer: ComposerState }) {
  const mine = useDocFor(view);
  const ref = useRef<HTMLDivElement>(null);
  useFloatPlace(ref, () => composerSpot(mine, composer));

  return (
    <FloatCard
      kind="composer"
      label="新しいコメント"
      closeLabel="入力欄を閉じる（下書きは残ります）"
      closeTitle="入力欄を閉じる（下書きは残ります。通常の表示へ戻ると、右のコメント欄に出ます）"
      onClose={() => useUi.getState().hideComposerPopover()}
      innerRef={ref}
    >
      <Composer view={view} composer={composer} pending={mine?.pending ?? null} />
    </FloatCard>
  );
}

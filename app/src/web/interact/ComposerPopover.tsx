// 最大表示（F74）の、浮かぶ入力カード：右のコメント欄が畳まれているので、`ui.composer` が開いたら、選んだ場所（文・要素・範囲）の近くに、入力欄を出す。
// **`Composer` を、同じ状態（`ui.composer`）・同じ下書き（`drafts.composer`）・同じ `PanelContext` で載せる**（拡大表示のドック `focus/FocusDock.tsx` と同じ流儀）：右のパネルの入力欄は、このカードを出している間、出さない（入力欄は 1 つだけ）。
// 追加したあとの処理（入力欄を閉じる・追加したカードを選ぶ）は、右のパネルのもの（`PanelContext.afterComment`）。**追加したカードは、印を押すと、その場で読める**（自動では開かない）。
// 閉じる（Esc・外を押す・×）：**カードだけを閉じる**（入力欄・下書きは残る：右の欄・通常へ戻った画面に出る）。「やめる」は、入力欄の中のボタン（従来どおり、下書きを捨てる）。
// 置き場：`ThreadsPanel` の `PanelContext` の中（`PanelContext.Provider` の下）。拡大表示が開いている間は、出さない（入力欄は、ドックのもの）。
// ボードの書き込み（F79）：印のある入力欄は、最大表示でなくても、書き込みの view で、このカード（`MarkComposer`）に出す（`composerPopoverOn`）。位置は、印の外接（`popoverTarget.composerSpot`）。
import { useEffect, useRef } from 'react';
import { hasMarks } from '../../shared/boardMarks';
import { useOutsideClose } from '../lib/outside';
import type { View } from '../lib/view';
import { Composer } from '../panel/Composer';
import { MarkComposer } from '../panel/MarkComposer';
import { useBoardDraw } from '../store/boardDraw';
import { useDocFor } from '../store/doc';
import { composerPopoverOn } from '../store/slices/stage';
import { type ComposerState, useUi } from '../store/ui';
import { FloatCard } from './PopoverCard';
import { composerSpot } from './popoverTarget';
import { isInsideFloat, useFloatPlace } from './useFloat';

export function ComposerPopover({ view }: { view: View }) {
  const composer = useUi((s) => s.composer);
  const on = useUi((s) => composerPopoverOn(s) && !view.readOnly);
  // ボードの書き込み：道具が「選択」以外の間は、画像の上を押しても（続けて描く：同じコメントの組）、カードを閉じない
  const drawing = useBoardDraw((s) => s.tool !== 'select') && hasMarks(composer?.anchor);
  // 動画のタイムライン・操作帯（再生・区間の指定）は、入力中に使うので、押しても閉じない
  useOutsideClose(
    on && !drawing,
    () => useUi.getState().hideComposerPopover(),
    (t) => isInsideFloat(t) || !!t.closest('.vd-screen .vd-seekrow, .vd-screen .vd-controls'),
  );
  if (!on || !composer) return null;
  return <Card view={view} composer={composer} />;
}

function Card({ view, composer }: { view: View; composer: ComposerState }) {
  const mine = useDocFor(view);
  const ref = useRef<HTMLDivElement>(null);
  // 動画の時刻の欄は、タイムラインと操作帯を隠さないように、右上に置く（映像の下が帯なので、対象の下・上には置かない）
  const place = useFloatPlace(ref, () =>
    composer.anchor.board?.at && !hasMarks(composer.anchor)
      ? { left: window.innerWidth, top: 0, right: window.innerWidth, bottom: 0 }
      : composerSpot(mine, composer),
  );
  const marked = hasMarks(composer.anchor);
  // ボードの書き込み：印の置き場（画像）は、拡大縮小・移動で動く（`transform`）：カードを、印の近くに置き直す
  useEffect(() => {
    const world = mine?.pendingBoard;
    if (!marked || !world) return;
    const mo = new MutationObserver(() => place());
    mo.observe(world, { attributes: true, attributeFilter: ['style'] });
    return () => mo.disconnect();
  }, [marked, mine?.pendingBoard, place]);

  return (
    <FloatCard
      kind="composer"
      label="新しいコメント"
      closeLabel="入力欄を閉じる（下書きは残ります）"
      closeTitle="入力欄を閉じる（下書きは残ります。通常の表示へ戻ると、右のコメント欄に出ます）"
      onClose={() => useUi.getState().hideComposerPopover()}
      innerRef={ref}
    >
      {marked ? (
        <MarkComposer view={view} composer={composer} />
      ) : (
        <Composer view={view} composer={composer} pending={mine?.pending ?? null} />
      )}
    </FloatCard>
  );
}

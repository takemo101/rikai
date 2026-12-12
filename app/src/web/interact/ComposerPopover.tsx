// 最大表示（F74）の、浮かぶ入力カード：右のコメント欄が畳まれているので、`ui.composer` が開いたら、選んだ場所（文・要素・範囲）の近くに、入力欄を出す。
// **`Composer` を、同じ状態（`ui.composer`）・同じ下書き（`drafts.composer`）・同じ `PanelContext` で載せる**（拡大表示のドック `focus/FocusDock.tsx` と同じ流儀）：右のパネルの入力欄は、このカードを出している間、出さない（入力欄は 1 つだけ）。
// 追加したあとの処理（入力欄を閉じる・追加したカードを選ぶ）は、右のパネルのもの（`PanelContext.afterComment`）。**追加したカードは、印を押すと、その場で読める**（自動では開かない）。
// 閉じる（Esc・外を押す・×）：**カードだけを閉じる**（入力欄・下書きは残る：右の欄・通常へ戻った画面に出る）。「やめる」は、入力欄の中のボタン（従来どおり、下書きを捨てる）。
// 置き場：`ThreadsPanel` の `PanelContext` の中（`PanelContext.Provider` の下）。拡大表示が開いている間は、出さない（入力欄は、ドックのもの）。
import { X } from 'lucide-react';
import { useContext, useMemo, useRef } from 'react';
import type { View } from '../lib/view';
import { Composer } from '../panel/Composer';
import { type PanelActions, PanelContext } from '../panel/panelContext';
import { useDoc } from '../store/doc';
import { composerPopoverOn } from '../store/slices/stage';
import { type ComposerState, useUi } from '../store/ui';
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
  const model = useDoc((s) => s.model);
  const mine = model && model.key === view.key ? model : null;
  const parent = useContext(PanelContext);
  const ref = useRef<HTMLDivElement>(null);
  useFloatPlace(ref, () => composerSpot(mine, composer));

  // 追加したあとの処理は、右のパネルのもの。カードを押しても、本文（窓の後ろ）を動かさない：選ぶだけ
  const actions = useMemo<PanelActions>(
    () => ({
      focusThread: (tid) => useUi.getState().setActive(tid),
      afterComment: (tid, composerId) => parent?.afterComment(tid, composerId),
    }),
    [parent],
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: 浮かぶカード（`fieldset` は、枠線・余白の、既定の見た目を持つ）。名前を持つ、ボタンの組・入力欄の入れ物
    <div className="max-pop max-pop-composer" role="group" aria-label="新しいコメント" ref={ref}>
      <button
        type="button"
        className="iconbtn max-pop-x"
        aria-label="入力欄を閉じる（下書きは残ります）"
        title="入力欄を閉じる（下書きは残ります。通常の表示へ戻ると、右のコメント欄に出ます）"
        onClick={() => useUi.getState().hideComposerPopover()}
      >
        <X aria-hidden="true" focusable="false" />
      </button>
      <div className="max-pop-body">
        <PanelContext.Provider value={actions}>
          <Composer view={view} composer={composer} pending={mine?.pending ?? null} />
        </PanelContext.Provider>
      </div>
    </div>
  );
}

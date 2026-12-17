// 浮かぶカード（最大表示（F74）と、ボードの書き込みの表示で出る。入力欄：`ComposerPopover`・スレッド：`ThreadPopover`）が、同じに使う外枠（`FloatCard`）と操作（`useCardActions`）。カードごとの違いは、種類（`max-pop-composer`／`max-pop-thread`）・名前・中身だけ。
import { X } from 'lucide-react';
import { type ReactNode, type Ref, useContext, useMemo } from 'react';
import { type PanelActions, PanelContext } from '../panel/panelContext';
import { useUi } from '../store/ui';

/**
 * カードの中の部品（`Composer`・`ThreadCard`）が頼む操作：追加したあとの処理は、右のパネルのもの（`PanelContext.afterComment`）。
 * カードを押しても、本文（窓の後ろ）を動かさない：選ぶだけ（ここ〔浮かぶカード〕が、その場で読む場所）
 */
export function useCardActions(): PanelActions {
  const parent = useContext(PanelContext);
  return useMemo<PanelActions>(
    () => ({
      focusThread: (tid) => useUi.getState().setActive(tid),
      afterComment: (tid, composerId) => parent?.afterComment(tid, composerId),
    }),
    [parent],
  );
}

/**
 * 浮かぶカードの外枠：名前を持つ入れ物（`role="group"`）・閉じる `×`・本文（中身は `PanelContext`〔`useCardActions` の操作〕の下に置く）。
 * `closeLabel`：`×` の名前（`closeTitle` を省くと、`title` も同じ）・`tabIndex`：フォーカスを受けるカードだけ
 */
export function FloatCard({
  kind,
  label,
  closeLabel,
  closeTitle = closeLabel,
  onClose,
  innerRef,
  tabIndex,
  children,
}: {
  kind: 'composer' | 'thread';
  label: string;
  closeLabel: string;
  closeTitle?: string;
  onClose: () => void;
  innerRef: Ref<HTMLDivElement>;
  tabIndex?: number;
  children: ReactNode;
}) {
  const actions = useCardActions();
  return (
    // biome-ignore lint/a11y/useSemanticElements: 浮かぶカード（`fieldset` は、枠線・余白の、既定の見た目を持つ）。名前を持つ、入れ物
    <div className={`max-pop max-pop-${kind}`} role="group" aria-label={label} tabIndex={tabIndex} ref={innerRef}>
      <button type="button" className="iconbtn max-pop-x" aria-label={closeLabel} title={closeTitle} onClick={onClose}>
        <X aria-hidden="true" focusable="false" />
      </button>
      <div className="max-pop-body">
        <PanelContext.Provider value={actions}>{children}</PanelContext.Provider>
      </div>
    </div>
  );
}

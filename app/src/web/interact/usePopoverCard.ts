// 最大表示（F74）の浮かぶカード（入力欄：`ComposerPopover`・スレッド：`ThreadPopover`）が、同じに使う 2 つのフック。カードごとの違いは、描画（`max-pop-composer`／`max-pop-thread`）だけ。
import { useContext, useMemo } from 'react';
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

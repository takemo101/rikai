// 最大表示（F74）の浮かぶカード（入力欄：`ComposerPopover`・スレッド：`ThreadPopover`）が、同じに使う 2 つのフック。カードごとの違いは、描画（`max-pop-composer`／`max-pop-thread`）だけ。
import { useContext, useMemo } from 'react';
import type { View } from '../lib/view';
import { type PanelActions, PanelContext } from '../panel/panelContext';
import { type DocModel, useDoc } from '../store/doc';
import { useUi } from '../store/ui';

/** いまのページ・版の本文の model（別のページ・版のものが残っているときは null） */
export function useCardModel(view: View): DocModel | null {
  const model = useDoc((s) => s.model);
  return model && model.key === view.key ? model : null;
}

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

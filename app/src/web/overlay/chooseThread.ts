// スレッドを、本文の外（密度ストリップの目盛り・目次の件数の札）から選ぶ：本文の強調を押すのと同じ（1 枚だけ見る状態を解いて、カードを選ぶ）。対象は、画面の中央へ滑らかにスクロールする。
import type { Thread } from '../../shared/types';
import { locEl, useDoc } from '../store/doc';
import { useUi } from '../store/ui';

export function chooseThread(thread: Pick<Thread, 'id' | 'resolved' | 'messages'>): void {
  const ui = useUi.getState();
  if (ui.solo) ui.closeSolo();
  ui.focusThread(thread);
  locEl(useDoc.getState().model?.locs.get(thread.id))?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

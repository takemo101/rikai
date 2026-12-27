// 「AI に聞く」の入口（F93）：本文の選択・フローのカード／線・ボードのコマ。聞けるのは、画面の AI を確認していて、最新版の、開いているトピックだけ。
import { confirmedChoice } from '../agent/labels';
import { useAgent } from '../api/agent';
import type { View } from '../lib/view';
import { useUi } from '../store/ui';

/** 右の欄を「AI に聞く・この資料」にして、引用を入れる（最大表示では、右の欄を重ねて開く） */
export function askNow(slug: string, quote: string): void {
  const ui = useUi.getState();
  ui.askAbout(slug, quote);
  if (ui.max && ui.drawer !== 'panel') ui.toggleDrawer('panel');
}

/** 対象（カード・線・コマ）について聞く。聞けないときは null（入口を出さない） */
export function useAskAbout(view: View): ((ref: string) => void) | null {
  const { agent } = useAgent(view.slug);
  if (!agent || !confirmedChoice(agent) || !view.isLatest || view.readOnly) return null;
  return (ref) => askNow(view.slug, ref);
}

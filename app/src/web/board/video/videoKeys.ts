// 動画のキー（F82）：**Space ＝ 再生・停止、`,` `.` ＝ 1 コマ**。再生の部品がある（`videoSel.deck`）詳細（`draw`）と比較だけ。← → は前後のシーン（`boardNav.ts`）のまま。
// 効かない：修飾キー・変換中（IME）・ほかの処理が `preventDefault` 済み・入力欄・ダイアログ・拡大表示・浮かぶカード。`Space` は、舞台と操作帯の外のボタン・リンクにフォーカスがあるときは奪わない。
import { useEffect } from 'react';
import { openLayerPresent } from '../../lib/arrowKeys';
import { isImeKey } from '../../lib/keys';
import { useBoardSel } from '../../store/boardSel';
import { useUi } from '../../store/ui';
import { useVideoSel } from '../../store/videoSel';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .max-pop';
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="tab"]';

function blocked(): boolean {
  const view = useBoardSel.getState().view;
  if (view !== 'draw' && view !== 'compare') return true;
  const u = useUi.getState();
  if (u.overview || u.dialog !== null || u.compare !== null || u.lightbox !== null || u.pop !== null) return true;
  return openLayerPresent();
}

export function useVideoKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isImeKey(e)) return;
      if (e.key !== ' ' && e.key !== ',' && e.key !== '.') return;
      const deck = useVideoSel.getState().deck;
      const el = e.target instanceof Element ? e.target : null;
      if (!deck || el?.closest(TYPING) || blocked()) return;
      if (e.key === ' ' && el?.closest(PRESSABLE) && !el.closest('.vd-screen')) return;
      e.preventDefault();
      if (e.key !== ' ') deck.step(e.key === ',' ? -1 : 1);
      else if (!e.repeat) deck.toggle();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

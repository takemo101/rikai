// ボードの矢印キー（F78）：**← ＝ 前のフレーム・→ ＝ 次のフレーム**（ストリップ・フォーカス・比較のとき）。**ここが、ボードの新しいショートカットのすべて**（← → と Esc〔`boardEsc.ts`〕だけ）。`htmlpage/slideKeys.ts`（スライドの ← →）と同じ流儀（効かせない規則は `lib/arrowKeys.ts` の共通）。
// 効かない（標準を優先）：
//   ・**グリッド**（スクロールと取り違えるため）・ボードの外・ボードが 0 枚
//   ・入力欄・`textarea`・`select`・動画・音声・編集できる要素・`SLIDE_KEY_ROLES` の `role` を持つ要素（スライダー〔比較の仕切り：`input[type=range]`〕・タブ・メニュー・リスト…）にフォーカスがあるとき
//   ・ダイアログ・ポップオーバー・拡大表示（`lightbox`）・概観・比べる画面（F44）・入力欄（`composer`）が開いているとき・最大表示の浮かぶカードの中
//   ・修飾キー（Ctrl・Alt・⌘・Shift）つき・変換中（IME）・ほかの処理が `preventDefault` したあと・押しっぱなし（`repeat`）は 200ms に 1 回まで（`SLIDE_KEY_REPEAT_MS`）
import { useEffect } from 'react';
import { SLIDE_KEY_REPEAT_MS } from '../../shared/slides';
import { arrowDir, keyTargetBlocked, openLayerPresent } from '../lib/arrowKeys';
import type { BoardView } from '../lib/boardNames';
import { useBoardSel } from '../store/boardSel';
import { useUi } from '../store/ui';

/** ← → が効く view（グリッドは、効かない） */
export const NAV_VIEWS: readonly BoardView[] = ['strip', 'draw', 'compare'];

/** 画面の状態が、フレームを動かしてよいか（動かしてはいけない：ボードがない・グリッド・概観・ダイアログ・拡大表示・比べる画面・浮かぶスレッド・入力欄・開いている層） */
export function boardKeysBlocked(): boolean {
  const b = useBoardSel.getState();
  if (!b.board || !b.cur || b.board.frames.length === 0 || !NAV_VIEWS.includes(b.view)) return true;
  const u = useUi.getState();
  if (u.overview || u.dialog !== null || u.compare !== null || u.lightbox !== null || u.pop !== null) return true;
  if (u.composer !== null) return true; // 入力欄を開いている間は、← → は、文字の移動（モックの `!S.comp`）
  return openLayerPresent();
}

/** 画面の `keydown`（バブリング：入力欄・スライダーなど、ほかの部品が先に `preventDefault` したら、引く）で、← → を前・次のフレームにする。ボードのページを描いている間だけ */
export function useBoardKeys(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let last = Number.NEGATIVE_INFINITY;
    const onKey = (e: KeyboardEvent): void => {
      const dir = arrowDir(e);
      if (!dir || keyTargetBlocked(e.target) || keyTargetBlocked(document.activeElement) || boardKeysBlocked()) return;
      e.preventDefault(); // 横スクロールなどの標準は、ここでは起こさない（捨てる回も同じ）
      const now = Date.now();
      if (e.repeat && now - last < SLIDE_KEY_REPEAT_MS) return;
      last = now;
      useBoardSel.getState().step(dir);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}

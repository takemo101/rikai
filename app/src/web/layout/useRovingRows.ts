// 矢印キーで動く一覧（`Outline`・`CardList`・`FrameList`）の、DOM の部分：Tab の止まりは 1 つ（`stop`）・↑↓・Home・End で行から行へ・← →で行の中（項目 ↔ 札・リンク）。部品の中の移動で、グローバルなショートカットではない。
// 純粋な部分（どのキーを処理するか・次の位置）は `cardNav.ts`（書き出しのスクリプトが、その式を写す：そのまま残す）。
import { type FocusEvent, type KeyboardEvent, useRef, useState } from 'react';
import { isNavKey, nextInRow, nextRow, stopIndex } from './cardNav';

export function useRovingRows({
  itemSel,
  rowSel = itemSel,
  count,
  selected,
}: {
  /** 行ごとに 1 つの、Tab の止まりになる項目（行から行へ動くときの対象） */
  itemSel: string;
  /** 行の中の、項目・札・リンクの順（← → の対象）。なければ、項目だけ（行の中で動かない） */
  rowSel?: string;
  count: number;
  /** 選んでいる（読んでいる）行：焦点が一覧の外にあるときの、Tab の止まり。なければ -1 */
  selected: number;
}) {
  const navRef = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState<number | null>(null); // 一覧の中で、焦点のある行（外にあるとき null）
  const stop = stopIndex(focused, selected, count);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const kind = isNavKey(e.nativeEvent);
    if (!kind) return;
    const nav = navRef.current;
    const here = document.activeElement;
    const row = here instanceof HTMLElement && nav?.contains(here) ? here.closest('li') : null;
    const inRow = [...(row?.querySelectorAll<HTMLElement>(rowSel) ?? [])];
    if (kind === 'row') {
      const to = nextInRow(e.key, here instanceof HTMLElement ? inRow.indexOf(here) : -1, inRow.length);
      if (to === null) return;
      e.preventDefault();
      inRow[to]?.focus();
      return;
    }
    const items = [...(nav?.querySelectorAll<HTMLElement>(itemSel) ?? [])];
    const i = inRow[0] ? items.indexOf(inRow[0]) : -1; // 札・リンクに焦点があるときも、その行の項目から動く
    const next = i < 0 ? null : nextRow(e.key, i, items.length);
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return {
    navRef,
    stop,
    onKeyDown,
    onBlur: (e: FocusEvent<HTMLElement>): void => {
      if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); // 一覧の外へ出た
    },
    /** 行の項目：Tab の止まりは `stop` の行だけ */
    itemProps: (i: number) => ({ tabIndex: i === stop ? 0 : -1, onFocus: () => setFocused(i) }),
    /** 行の中の札・リンク：Tab の止まりにはしない（項目から ← → で動く）。焦点が来たら、その行を「焦点のある行」にする */
    linkProps: (i: number) => ({ tabIndex: -1, onFocus: () => setFocused(i) }),
  };
}

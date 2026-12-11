// 本文の選択・ブロックのホバー・範囲選択（契約：contracts.ts の InteractProps）。
// 出すもの：`#actbar`（入口のバー）・`#regbtn`（右下に浮かぶ「範囲を選ぶ」）・`#regsel`（範囲選択の枠。`#docscroll` の中）。
// ほかに：Esc の扱い・カードと本文の、お互いの光り（hoverLink）・範囲の枠の調整（F31）の購読。
import { useEffect, useState } from 'react';
import type { InteractProps } from '../contracts';
import { finishPageRegion } from '../htmlpage/pageRegion';
import { escapeStep } from '../lib/escape';
import type { Box } from '../lib/geom';
import { isHtmlPage } from '../lib/view';
import { regionAdjustTarget } from '../overlay/regionAdjust';
import { useSlides } from '../store/slides';
import { ActionBar } from './ActionBar';
import { subscribeRegionAdjust } from './adjust';
import { installHoverLink } from './hoverLink';
import { RegionSelect } from './RegionSelect';
import { finishRegion } from './region';
import { useRegionDeps } from './useRegionDeps';

export function Interact({ view, scrollRef }: InteractProps) {
  const deps = useRegionDeps(); // 画像の保存（トピックを変えない操作）。いつも、最新の attach を呼ぶ
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  useEffect(() => setScroller(scrollRef.current), [scrollRef]);
  // スライド表示（F73）のあいだは、コメントの入口を出さない（文・要素・範囲のコメントは、SL2）。通常の表示は、これまでどおり
  const deck = useSlides((s) => s.active && s.key === view?.key);
  const latest = !!view?.isLatest && !view.readOnly && !deck; // コメントの入口：最新版で、トピックが開いているとき
  const readOnly = !!view?.readOnly;
  const isPage = !!view && isHtmlPage(view); // 完全な HTML のページ：文・要素を選ぶ入口は、枠の橋（`htmlpage/`）が出す。範囲は、本文と同じ入口（`#regbtn`）で、基準のブロックと画像を、枠に問う（`htmlpage/pageRegion.ts`）

  const finish = (vr: Box): void => (isPage ? void finishPageRegion(vr, deps) : finishRegion(vr, deps));

  // 範囲の枠を、ドラッグで調整したとき（離したあと）：その範囲で、入力欄の対象と画像を、作り直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: finish は、deps・isPage だけで決まる（毎回作り直される）
  useEffect(() => subscribeRegionAdjust(regionAdjustTarget, finish), [deps, isPage]);

  useEffect(() => installHoverLink(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') escapeStep(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <ActionBar
        scroller={scroller}
        latest={latest}
        readOnly={readOnly}
        target={view ? { topic: view.slug, version: view.version } : null}
      />
      <RegionSelect scroller={scroller} enabled={latest} onFinish={finish} />
    </>
  );
}

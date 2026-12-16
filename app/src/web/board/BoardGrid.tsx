// グリッド（F78）：カードの格子（`auto-fill`・最小 240px：窓が広いほど列が増える。≤560px は 2 列・≤420px は 1 列）。**縦にスクロール**（本文の列は、スクロールしない：`.bd-scroll` が、ここだけスクロールする）。
// 画像は、遅延読み込み（`FrameImage` の `lazy`）・画面の外のカードは、描画を省く（`content-visibility: auto`）：100 フレームでも、読み込む画像は、見える範囲＋余白だけ。
// 左の一覧・操作帯から選んだフレーム（`reveal`）は、見える所へ寄せる（足りない分だけ：動きなし）。
import { useCallback, useEffect, useRef } from 'react';
import type { Board } from '../../shared/board';
import { BOARD_TEXT } from '../lib/boardText';
import { useBoardSel } from '../store/boardSel';
import { FrameCard } from './FrameCard';

// カードへ渡す操作は、いつも同じ関数（カードは `memo`：選びが替わっても、押したカードと外れたカードだけを描き直す）
const pick = (id: string): void => useBoardSel.getState().select(id);
const open = (id: string): void => useBoardSel.getState().open(id, 'draw');

export function BoardGrid({ slug, board }: { slug: string; board: Board }) {
  const cur = useBoardSel((s) => s.cur);
  const reveal = useBoardSel((s) => s.reveal);
  const els = useRef(new Map<string, HTMLElement>());
  const handled = useRef(0);
  const entered = useRef(cur); // 入ったときのフレーム

  // 見える所へ（グリッドに入ったとき・選びが替わったとき）。`reveal` の連番で、同じ依頼を 2 度処理しない
  useEffect(() => {
    if (!reveal || reveal.n === handled.current) return;
    handled.current = reveal.n;
    els.current.get(reveal.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [reveal]);
  // グリッドに戻ったとき、いまのフレームが見えるように
  // 入ったときだけ（選びが替わるたびに、寄せない：カードを押したとき、グリッドが動かない）
  useEffect(() => {
    if (entered.current) els.current.get(entered.current)?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const reg = useCallback((id: string, el: HTMLElement | null): void => {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  }, []);

  return (
    <div className="bd-scroll">
      <ul className="bd-grid" aria-label={BOARD_TEXT.gridLabel}>
        {board.frames.map((f, i) => (
          <FrameCard
            key={f.id}
            slug={slug}
            frame={f}
            n={i + 1}
            aspect={board.aspect}
            selected={cur === f.id}
            onPick={pick}
            onOpen={open}
            reg={reg}
          />
        ))}
      </ul>
    </div>
  );
}

// 本文の大きさ・位置が変わるときの、置き直しの契機（`Overlays`・`DensityStrip` で共通）。測定・描画・ドラッグ中の抑止は、呼ぶ側が持つ（`place`）。
// 契機：本文（`#article`）・`#docscroll` の `ResizeObserver`（図・数式の描画・折りたたみ・幅の変更）・画像の `load`/`error`・窓の `resize`。
// `#article` の要素は、DocModel ごとに作り直されることがあるので、`model` が変わるたびに、つなぎ直す。置くのは、1 フレームに 1 回（rAF）。
import { type RefObject, useEffect, useRef } from 'react';
import { $ } from '../lib/dom';
import type { DocModel } from '../store/doc';

/** 返す `schedule` は、次のフレームで `place` を 1 回呼ぶ（すでに予約済みなら、何もしない）。外れるとき（unmount）は、予約を取り消す */
export function useRemeasure(
  scrollRef: RefObject<HTMLElement | null>,
  model: DocModel | null,
  place: RefObject<() => void>,
): RefObject<() => void> {
  const frame = useRef(0);
  const schedule = useRef(() => {});
  schedule.current = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      place.current();
    });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: model が変わると、本文（#article）の要素が、作り直されることがある
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const article = $('#article', scroller);
    const go = (): void => schedule.current();
    const ro = new ResizeObserver(go);
    ro.observe(scroller);
    if (article) {
      ro.observe(article);
      // load・error は、バブルしないので、捕まえる（画像の読み込みが終わったとき、範囲の基準が、ブロックから画像に変わる）
      article.addEventListener('load', go, true);
      article.addEventListener('error', go, true);
    }
    window.addEventListener('resize', go);
    return () => {
      ro.disconnect();
      article?.removeEventListener('load', go, true);
      article?.removeEventListener('error', go, true);
      window.removeEventListener('resize', go);
    };
  }, [scrollRef, model]);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  return schedule;
}

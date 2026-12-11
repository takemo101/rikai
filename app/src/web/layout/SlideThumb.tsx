// スライドの縮小図（F73・SL5）：枠に撮らせた PNG（`htmlpage/slideThumbs.ts`）を出す。**まだ・撮れなかった・読めなかったときは、「番号のカード」**（失敗を、絵に見せない）。
// 見えているときだけ、撮らせる（`want`）・見えなくなったら外す（`unwant`）：画面の外の行を、撮らない。内容（`hash`）・外観・版が変わると、鍵が変わり、撮り直す（`thumbKey`）。
// 置き場（`store`）は、本文なら `useSlides`・比べる画面は左右それぞれ。絵は、文字を持たない（`alt=""`：番号・題は、隣の文字）。
import { useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import { useStore } from 'zustand';
import { type SlideItem, thumbKey } from '../../shared/slides';
import { type SlidesStore, slidesStore } from '../store/slides';

export interface SlideThumbProps {
  index: number;
  item: SlideItem;
  /** 置き場（既定：画面の本文） */
  store?: StoreApi<SlidesStore>;
  /** 撮らせない：すでにある絵（キャッシュ）だけを出し、なければカード（`want` を呼ばない：ホバーのプレビューのように、通りすがりに、大量に撮らせないため） */
  passive?: boolean;
  /** 外側につける class（大きさは、呼ぶ側の CSS が決める：16:9 の箱） */
  className?: string;
}

export function SlideThumb({ index, item, store = slidesStore, passive = false, className }: SlideThumbProps) {
  const viewKey = useStore(store, (s) => s.key) ?? '';
  const mode = useStore(store, (s) => s.mode);
  const key = thumbKey(viewKey, mode, item);
  const png = useStore(store, (s) => s.thumbs[key]);
  const ref = useRef<HTMLSpanElement>(null);

  // 見えている間だけ、撮らせる。鍵（内容・外観）が変わったら、もう一度（`want` は、キャッシュ・失敗を見て、無駄に頼まない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` は、撮り直しの合図（内容・外観・版が変わったら、見えている行が、もう一度頼む）
  useEffect(() => {
    const el = ref.current;
    if (!el || passive) return;
    const ask = (): void => store.getState().want?.(index);
    const drop = (): void => store.getState().unwant?.(index);
    if (typeof IntersectionObserver !== 'function') {
      ask();
      return drop;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) ask();
        else drop();
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      drop();
    };
  }, [store, index, key, passive]);

  return (
    <span
      ref={ref}
      className={`slthumb${className ? ` ${className}` : ''}`}
      data-state={typeof png === 'string' ? 'img' : png === null ? 'card' : 'wait'}
      aria-hidden="true"
    >
      {typeof png === 'string' ? (
        <img src={png} alt="" draggable={false} />
      ) : (
        <span className="slthumb-n">{index + 1}</span>
      )}
    </span>
  );
}

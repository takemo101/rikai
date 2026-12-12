// 完全な HTML のページの枠（本文：`PageFrame.tsx`・版を並べて比べる画面：`compare/comparePage.ts`）の、**読み込みの失敗の帯と、高さの固定の配線**（2 つの画面で同じ規則：ここ 1 か所）。
// 読み込みの失敗：枠の中身（サーバーの応答）が読み込めないと、橋が動かず、高さの知らせ（`resize`）が届かない。読み込みが終わって 4 秒たっても届かないとき、説明と「もう一度読み込む」を出す。
// 高さの固定：橋が `100vh` の循環を検出して `pin` を送ったら、枠を、本文の見える高さに固定する（`pageFit.ts`）。見える高さの測り方（`visible`）は、画面ごとに違う（本文：上のバーを引く／比べる画面：見出しを引く）。
import { PAGE_MAX_HEIGHT } from '../../shared/htmlpage-bridge';
import type { FrameHandlers } from '../htmlapp/frameBridge';
import { h } from '../lib/dom';
import { createPageFit, type PageFitOptions } from './pageFit';

/** 枠が読み込まれてから、高さの知らせが届くまで待つ時間（ms）。届かなければ、読み込みに失敗したとみなす（橋は、読み込み・描画・フォントの完了で、数百 ms 以内に知らせる） */
export const PAGE_LOAD_GRACE_MS = 4000;

export const PAGE_LOAD_FAILED =
  'ページを読み込めませんでした（サーバーが応答しないか、ページの中身を読めませんでした）。';

export interface PageLoadOptions {
  /** 高さの固定の入力（`createPageFit` にそのまま渡す）。**スライド表示の枠は、渡さない**：枠の高さは定数で、`pin` は受けない（固定しない） */
  fit?: PageFitOptions;
  /** 「もう一度読み込む」が押された（帯は、先に隠す）。枠を読み込み直す方法は、画面ごとに違う（本文：枠を作り直す／比べる画面：同じ `src` を設定し直す） */
  onRetry(): void;
  /** 高さの知らせが届いたあと（帯を隠し、固定を解いたあと）に、画面が足す処理 */
  onResize?: () => void;
}

export interface PageLoad {
  /** 読み込みの失敗の帯（隠れている。枠の隣に、画面が置く） */
  note: HTMLElement;
  /** `registerFrame` に渡す、高さの上限・高さの知らせ・固定の頼み（`onPin` は、`fit` を渡したときだけ） */
  handlers: Required<Pick<FrameHandlers, 'maxHeight' | 'onResize'>> & Pick<FrameHandlers, 'onPin'>;
  /** 枠が動いている（高さの知らせ・スライド表示では、最初の `slides`）：失敗の帯を隠し、固定を解く */
  arrived(): void;
  /** タイマー・固定を外す（枠を外すとき） */
  dispose(): void;
}

export function createPageLoad(iframe: HTMLIFrameElement, opts: PageLoadOptions): PageLoad {
  const note = h(
    'div',
    { class: 'mm-err pageerr', role: 'alert', hidden: true },
    h('span', { text: PAGE_LOAD_FAILED }),
    ' ',
    h('button', {
      class: 'link',
      type: 'button',
      text: 'もう一度読み込む',
      onclick: () => {
        note.hidden = true;
        opts.onRetry();
      },
    }),
  );
  let timer = 0;
  let arrived = false;
  iframe.addEventListener('load', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!arrived) note.hidden = false;
    }, PAGE_LOAD_GRACE_MS);
  });
  const fit = opts.fit ? createPageFit(iframe, opts.fit) : null;
  const arrive = (): void => {
    arrived = true;
    note.hidden = true;
    fit?.release(); // 中身が枠より低くなった（循環でなくなった）：自動の高さへ戻る
    opts.onResize?.();
  };
  return {
    note,
    handlers: { maxHeight: PAGE_MAX_HEIGHT, onResize: arrive, onPin: fit?.pin },
    arrived: arrive,
    dispose() {
      clearTimeout(timer);
      fit?.dispose();
    },
  };
}

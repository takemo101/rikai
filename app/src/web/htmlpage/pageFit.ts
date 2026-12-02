// 完全な HTML のページの枠を、**本文の見える高さに固定する**（`100vh` の循環への対応）。
// 枠の高さを、中身に合わせる（自動の高さ）と、`100vh`・`min-height: 100vh`・`height: 100%` の連鎖が、枠の高さを参照して、枠が伸び、中身がさらに伸びる（上限 `PAGE_MAX_HEIGHT` まで）。
// 枠の橋が、これを検出して、`pin` を送る（`server/appframe-bridge.ts`）：このファイルが、枠の高さを、**窓の高さ**（本文の容器の見える高さ − 上端のバー）にして、そのあいだ保つ。
// `100vh` は、枠の窓の高さ（＝この高さ）に解決される。枠の文書が `overflow-y: auto` になる（橋が付ける）：スライドは、枠の中をスクロールして見る。
// 固定は、枠が `resize` を送ったとき（中身が枠より低くなった：循環でなくなった）に解く（橋は、固定のあいだ `resize` を送らない）。
// 窓の大きさが変わったとき（窓・上のバー・右のパネル・幅ボタン）：本文の容器・枠の大きさを観察して、100ms でまとめて、固定の高さを更新する。
// **本文（`#docscroll`）自身は、スクロールしない**：容器の上下の余白（`padding`）の分、枠の置き場の外側の余白を負にして打ち消す（枠が、容器の見える範囲にぴったり収まる。
// 余白が残ると、枠の下 60px が、容器の下に隠れたまま、容器のスクロールが、枠の中のスクロールと、二重になる）。
import { MIN_HEIGHT } from '../../shared/htmlapp-resize';
import { PAGE_MAX_HEIGHT } from '../../shared/htmlpage-bridge';

/** 固定の高さを、測り直す間隔（ms） */
export const FIT_DEBOUNCE_MS = 100;

/**
 * 固定の高さ（枠の座標の px）。`visible`：枠が使える、画面の高さ（本文の見える高さ − 枠の上のバー）・`scale`：枠の縮小率（幅ボタンで、本文より広い幅を選んだとき、枠は縮小して見える：
 * 枠の高さ × 縮小率が、見える高さに収まるよう、割る）。整数に切り捨て（はみ出さない）・`MIN_HEIGHT`〜`PAGE_MAX_HEIGHT`
 */
export function fitHeight(visible: number, scale: number): number {
  const k = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const h = Math.floor(visible / k);
  return Number.isFinite(h) ? Math.min(PAGE_MAX_HEIGHT, Math.max(MIN_HEIGHT, h)) : MIN_HEIGHT;
}

export interface PageFitOptions {
  /** 枠が使える、画面の高さ（px）：本文の見える高さ − 枠の上に載るバー・見出し。測れなければ null */
  visible(): number | null;
  /**
   * 固定のあいだ、容器（`#docscroll`）の余白を打ち消す箱（本文の枠だけ：`#article`）。なければ、打ち消さない（版を並べて比べる画面）。
   * 容器の `padding-top`・`padding-bottom` の値を、負の `margin` にする（余白の値は、CSS の 1 か所：読んで使う）
   */
  flush?: HTMLElement;
}

export interface PageFit {
  /** 枠の橋が、固定を頼んだ。`push`：枠の高さを変える（`registerFrame` の `onPin` が渡す） */
  pin(push: (height: number) => void): void;
  /** 固定を解く（枠が、`resize` を知らせた）。固定していなければ、何もしない */
  release(): void;
  dispose(): void;
}

/** 固定している間、枠に付ける印（`data-fit`）。目次・カード・候補へのスクロールが、枠の中で動くか（`scrollFrame`）を決める */
export const FIT_ATTR = 'data-fit';

export function createPageFit(iframe: HTMLIFrameElement, opts: PageFitOptions): PageFit {
  let push: ((height: number) => void) | null = null;
  let timer = 0;
  let ro: ResizeObserver | null = null;
  const scroller = (): HTMLElement | null => iframe.closest<HTMLElement>('#docscroll');

  const flush = (on: boolean): void => {
    const box = opts.flush;
    if (!box) return;
    const sc = scroller();
    if (!on || !sc) {
      box.style.marginTop = box.style.marginBottom = '';
      return;
    }
    const cs = getComputedStyle(sc);
    box.style.marginTop = `-${Number.parseFloat(cs.paddingTop) || 0}px`;
    box.style.marginBottom = `-${Number.parseFloat(cs.paddingBottom) || 0}px`;
  };

  const apply = (): void => {
    timer = 0;
    if (!push || !iframe.isConnected) return;
    flush(true);
    const visible = opts.visible();
    if (visible === null || visible <= 0) return;
    push(fitHeight(visible, iframe.offsetWidth ? iframe.getBoundingClientRect().width / iframe.offsetWidth : 1));
  };
  const schedule = (): void => {
    if (!timer) timer = window.setTimeout(apply, FIT_DEBOUNCE_MS);
  };

  const stop = (): void => {
    window.clearTimeout(timer);
    timer = 0;
    ro?.disconnect();
    ro = null;
    window.removeEventListener('resize', schedule);
  };

  return {
    pin(p) {
      push = p;
      if (iframe.hasAttribute(FIT_ATTR)) {
        schedule(); // すでに固定している：もう一度頼まれた（読み込み直した）。測り直すだけ
        return;
      }
      iframe.setAttribute(FIT_ATTR, 'window');
      const sc = scroller();
      ro = new ResizeObserver(schedule); // 容器（窓・上のバー・右のパネルの開閉）・枠（幅ボタン：縮小率）の大きさ
      if (sc) ro.observe(sc);
      ro.observe(iframe);
      window.addEventListener('resize', schedule);
      apply(); // すぐ固定する（循環で伸びた高さを、残さない）
    },
    release() {
      if (!iframe.hasAttribute(FIT_ATTR)) return;
      iframe.removeAttribute(FIT_ATTR);
      push = null;
      stop();
      flush(false);
    },
    dispose() {
      iframe.removeAttribute(FIT_ATTR);
      push = null;
      stop();
      flush(false);
    },
  };
}

/**
 * 枠が窓の高さに固定されているとき、枠の中の文書を、`dy`（画面の px。正：下へ）だけスクロールさせる（枠の橋へ `scroll` を送る）。固定していなければ false（呼ぶ側が、本文をスクロールする）。
 * 枠の中の座標は、縮小しているとき、画面の座標の 1 / 縮小率
 */
export function scrollFrame(iframe: HTMLIFrameElement, dy: number, smooth: boolean): boolean {
  if (!iframe.hasAttribute(FIT_ATTR) || !Number.isFinite(dy)) return false;
  const k = iframe.offsetWidth ? iframe.getBoundingClientRect().width / iframe.offsetWidth : 1;
  iframe.contentWindow?.postMessage({ __rikai: 1, type: 'scroll', dy: dy / (k || 1), smooth }, '*'); // オリジンは、指定できない（null）。中身は、数と真偽だけ
  return true;
}

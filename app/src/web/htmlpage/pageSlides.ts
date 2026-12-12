// スライド表示（F73：`?deck=1` の枠）の、枠 1 つぶんの、親の側：枠が送る `page-doc`（`slide` つきのブロック）・`slides`（スライドの一覧）・`slide-state`（現在の位置）・`nav`（タッチのスワイプ）・`key`（枠の中で押された ← →：`slideKeys.ts`）を、**検査して**、
// スライドの置き場（`store/slides.ts`）へ入れる。画面 → 枠の `goto`（スライドの番号）を送る。**書くのは、ここだけ**（読むのは、左のスライド一覧・操作帯・解説欄）。命令的（React の外：`PageFrame.tsx` が、枠を作る・消すとき、作る・`dispose`）。
// 現在の位置の真実は、枠が持つ：`goto` で頼み、`slide-state` で確かめる（**楽観的に、書き換えない**）。位置の計算（`nextSlide`・`prevSlide`）は、`shared/slides.ts` の純粋関数（枠は、位置を計算しない）。
// 非信頼な入力（枠の JS が送れる）：形・上限・`rev`・範囲を、`shared/htmlpage-bridge.ts` の `parse*` が確かめた値だけを使う。**表示を変えるだけ**（コメント・保存・外への操作に使わない）。頻度の上限つき（超えた分は、最後の 1 つだけ、あとで）。
// `rev` の競合：`slides`・`slide-state` が、`page-doc` より先に届いた（`rev` が、親の持つ `PageDoc.rev` より大きい）ときは、**1 つだけ覚えて**、`page-doc` が追いついてから処理する（`peekRev`）。
// 枠の再読み込み（`rev` が、前より大きくならない）：スライドの一覧・位置を捨てる（古いスライドを、残さない）。

import type { StoreApi } from 'zustand';
import {
  PAGE_DOC_RATE,
  type PageDoc,
  parseKey,
  parseNav,
  parsePageDoc,
  parseSlideState,
  parseSlides,
  peekRev,
} from '../../shared/htmlpage-bridge';
import {
  nextSlide,
  prevSlide,
  SLIDE_GOTO_WAIT_MS,
  SLIDE_NAV_RATE,
  SLIDE_STATE_RATE,
  type SlidesInfo,
  slideBodyTexts,
} from '../../shared/slides';
import { type SlidesStore, slidesStore } from '../store/slides';
import { postToFrame } from './pageFrameRef';
import { createKeyGate, slideKeysBlocked } from './slideKeys';
import { createSlideThumbs } from './slideThumbs';

export interface PageSlidesOptions {
  /** `View.key`（スライドの置き場の印） */
  key: string;
  /** 検査を通った `slides` が、初めて届いた（枠の橋が動いている：読み込みの失敗の帯を隠す） */
  onArrive?: () => void;
  /** 書き込み先の置き場（既定：画面の本文の置き場）。版を並べて比べる画面は、左右の枠ごとに、自分の置き場を渡す */
  store?: StoreApi<SlidesStore>;
  /** 版を並べて比べる画面の枠（読み取り専用）：枠の中の ← → を受けない */
  compare?: boolean;
}

export interface PageSlides {
  /** 枠から届いたメッセージ（`registerFrame` の `onOther`。送り元の窓が、この枠のものであることは、受け口が確かめ済み）。知らない `type` は、捨てる */
  onMessage(data: object): void;
  dispose(): void;
}

/** 1 秒に `perSec` 回まで、すぐ処理する。超えた分は、最後の 1 つだけ覚えて、窓が空いたあとで処理する（捨てると、親が古い位置のまま止まる） */
function gate(perSec: number, handle: (data: object) => void): { push(data: object): void; dispose(): void } {
  let times: number[] = [];
  let held: object | null = null;
  let timer = 0;
  const release = (): void => {
    timer = 0;
    const h = held;
    held = null;
    if (h) push(h);
  };
  function push(data: object): void {
    const now = Date.now();
    times = times.filter((t) => now - t < 1000);
    if (times.length >= perSec) {
      held = data;
      if (!timer) timer = window.setTimeout(release, Math.max(0, (times[0] ?? 0) + 1000 - now));
      return;
    }
    times.push(now);
    held = null;
    window.clearTimeout(timer);
    timer = 0;
    handle(data);
  }
  return {
    push,
    dispose() {
      window.clearTimeout(timer);
      timer = 0;
      held = null;
    },
  };
}

const isObj = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null;

export function createPageSlides(iframe: HTMLIFrameElement, opts: PageSlidesOptions): PageSlides {
  const { key } = opts;
  const store = opts.store ?? slidesStore;
  let doc: PageDoc | null = null;
  let info: SlidesInfo | null = null;
  let heldSlides: object | null = null;
  let heldState: object | null = null;
  let wanted: number | null = null; // 頼んだスライドの番号（`slides` の `rev` の競合で、`goto` が捨てられたときに、1 度だけ、頼み直す）
  let retried = false;
  let wantedTimer = 0;
  let arrived = false;
  let disposed = false;

  /** 検査して、`goto` を送る（範囲外・整数でないものは、送らない：枠も、同じ検査で無視する） */
  const send = (cur: number): void => {
    if (!info || disposed) return;
    if (!Number.isInteger(cur) || cur < 0 || cur >= info.items.length) return;
    postToFrame(iframe, { type: 'goto', rev: info.rev, slide: cur });
  };

  /** スライドを頼む（`store/slides.ts` の `go`：一覧）。頼んだスライドは、枠が `slide-state` で確かめるまで（か `SLIDE_GOTO_WAIT_MS`）覚える */
  const go = (cur: number): void => {
    wanted = cur;
    retried = false;
    window.clearTimeout(wantedTimer);
    wantedTimer = window.setTimeout(() => {
      wanted = null;
    }, SLIDE_GOTO_WAIT_MS);
    send(cur);
  };

  /** ◀ ▶・スワイプ：頼んだスライド（なければ、表示のスライド）から、1 つ進める・戻す。端は、何もしない */
  const move = (dir: 'next' | 'prev'): void => {
    if (!info) return;
    const base = wanted ?? store.getState().cur;
    const to = dir === 'next' ? nextSlide(info.items.length, base) : prevSlide(info.items.length, base);
    if (to !== null) go(to);
  };

  const onState = (data: object): void => {
    if (!info) {
      heldState = data;
      return;
    }
    const s = parseSlideState(data, info);
    if (!s) {
      // 新しい `rev`（`slides` が、まだ処理されていない）：覚える。古い `rev`・範囲外は、捨てる
      const rv = peekRev(data);
      if (rv !== null && rv > info.rev) heldState = data;
      return;
    }
    if (wanted === s.cur) {
      wanted = null;
      window.clearTimeout(wantedTimer);
    }
    store.getState().setCur(s.cur);
  };

  const onSlides = (data: object): void => {
    if (!doc) {
      heldSlides = data;
      return;
    }
    const r = parseSlides(data, doc);
    if (!r) {
      const rv = peekRev(data);
      if (rv !== null && rv > doc.rev) heldSlides = data; // `page-doc` が、まだ追いついていない
      return;
    }
    info = r;
    store.getState().publish(r.rev, r.items, slideBodyTexts(doc, r.items));
    if (!arrived) {
      arrived = true;
      opts.onArrive?.();
    }
    // 先に届いていた位置・`rev` の競合で捨てられた `goto` を、いまの一覧で処理し直す（頼み直しは、1 度だけ）
    const hs = heldState;
    heldState = null;
    if (hs) onState(hs);
    if (wanted !== null && !retried) {
      retried = true;
      send(wanted);
    }
  };

  const onDoc = (data: object): void => {
    const next = parsePageDoc(data, { deck: true });
    if (!next) return;
    // 再読み込み（`rev` が、前より大きくならない）：古い文書の一覧・位置は、残さない
    const reloaded = !!doc && next.rev <= doc.rev;
    if (doc && reloaded) {
      info = null;
      heldSlides = null;
      heldState = null;
      wanted = null;
      thumbs.reset();
      store.getState().begin(key, ctl);
    }
    doc = next;
    const hs = heldSlides;
    heldSlides = null;
    if (hs) onSlides(hs);
  };

  // ---- 縮小図（枠に撮らせる：`slideThumbs.ts`）。枠の外観（`data-mode`）が変わったら、鍵が変わる（撮り直す） ----
  const modeOf = (): string => (iframe.dataset.mode === 'dark' ? 'dark' : 'light');
  const thumbs = createSlideThumbs({
    viewKey: key,
    getInfo: () => info,
    getMode: modeOf,
    setThumb: (k, png) => store.getState().setThumb(k, png),
    post: (msg) => postToFrame(iframe, msg),
  });
  store.getState().setMode(modeOf());
  const modeWatch =
    typeof MutationObserver === 'function' ? new MutationObserver(() => store.getState().setMode(modeOf())) : null;
  modeWatch?.observe(iframe, { attributes: true, attributeFilter: ['data-mode'] });

  const docGate = gate(PAGE_DOC_RATE, onDoc);
  const slidesGate = gate(PAGE_DOC_RATE, onSlides); // `slides` は、`page-doc` と同じ契機でしか送られない
  const stateGate = gate(SLIDE_STATE_RATE, onState);
  const navGate = gate(SLIDE_NAV_RATE, (d) => {
    const dir = parseNav(d);
    if (dir) move(dir);
  });

  // 枠の中で押された ← →（`key`）：`parseKey` が通した向きだけ。比べる画面の枠・動かしてはいけない場面（概観・ダイアログ…：`slideKeys.ts`）・1 秒に 20 回を超える分は、捨てる（資料の JS が、偽の `key` を送っても、できるのは「前へ・次へ」だけ）
  const keyGate = createKeyGate();
  const onKey = (d: object): void => {
    if (opts.compare) return;
    const dir = parseKey(d);
    if (!dir || slideKeysBlocked() || !keyGate.admit(false)) return;
    move(dir);
  };

  const ctl = { go, move, want: thumbs.want, unwant: thumbs.unwant, capture: thumbs.capture };
  store.getState().begin(key, ctl);

  return {
    onMessage(data) {
      if (disposed || !isObj(data)) return;
      const type = data.type;
      if (type === 'page-doc') docGate.push(data);
      else if (type === 'slides') slidesGate.push(data);
      else if (type === 'slide-state') stateGate.push(data);
      else if (type === 'nav') navGate.push(data);
      else if (type === 'key') onKey(data);
      else if (type === 'slide-thumb') thumbs.onMessage(data);
    },
    dispose() {
      disposed = true;
      window.clearTimeout(wantedTimer);
      modeWatch?.disconnect();
      thumbs.dispose();
      docGate.dispose();
      slidesGate.dispose();
      stateGate.dispose();
      navGate.dispose();
      store.getState().clear(key);
    },
  };
}

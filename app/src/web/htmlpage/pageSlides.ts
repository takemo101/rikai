// スライド表示（F73：`?deck=1` の枠）の、枠 1 つぶんの、親の側：枠が送る `page-doc`（`slide` つきのブロック）・`slides`（スライドの一覧）・`slide-state`（現在の位置）・`nav`（タッチのスワイプ）・`key`（枠の中で押された ← →：`slideKeys.ts`）を、**検査して**、
// スライドの置き場（`store/slides.ts`）へ入れる。画面 → 枠の `goto`（絶対の位置）を送る。**書くのは、ここだけ**（読むのは、左のスライド一覧・操作帯・解説欄）。命令的（React の外：`PageFrame.tsx` が、枠を作る・消すとき、作る・`dispose`）。
// 現在の位置の真実は、枠が持つ：`goto` で頼み、`slide-state` で確かめる（**楽観的に、書き換えない**）。位置の計算（`nextPos`・`prevPos`・`jumpPos`）は、`shared/slides.ts` の純粋関数（枠は、位置を計算しない）。
// 非信頼な入力（枠の JS が送れる）：形・上限・`rev`・範囲を、`shared/htmlpage-bridge.ts` の `parse*` が確かめた値だけを使う。**表示を変えるだけ**（コメント・保存・外への操作に使わない）。頻度の上限つき（超えた分は、最後の 1 つだけ、あとで）。
// `rev` の競合：`slides`・`slide-state` が、`page-doc` より先に届いた（`rev` が、親の持つ `PageDoc.rev` より大きい）ときは、**1 つだけ覚えて**、`page-doc` が追いついてから処理する（`peekRev`）。
// 枠の再読み込み（`rev` が、前より大きくならない）：スライドの一覧・位置を捨てる（古いスライドを、残さない）。
// 動き（SL4）：**`fx`**（動きの量〔`ui.motion`：`auto` は OS の「視差効果を減らす」に従う〕・切り替えの種類〔`ui.transition`〕）を、枠の `page-doc` が届いたとき・`ui` の変化・OS の設定の変化のときに送る。
//   進み具合の線をつかんで動かしている間（`scrubbing`）は、動きを止める（`motion`・`transition` とも `none`）：離したら、設定の値を送り直す。
//   **`pulse`**：選んだスレッド（`ui.active`・`focusSeq`：カードの押下・印の押下）の対象を、枠へ頼む（位置づけは、`pageModel.ts` の既存の関数。コメントの土台〔`pageComments.ts`〕には、触れない）。
//   別のスライドにあれば、そのスライドへ移るのを待ってから（切り替えの動きが終わるまで）：移すのは、コメントの側（`goto`）。移らなければ、強調しない。

import type { StoreApi } from 'zustand';
import {
  type FxMotion,
  type FxTransition,
  PAGE_DOC_RATE,
  type PageDoc,
  type PulseTarget,
  parseKey,
  parseNav,
  parsePageDoc,
  parseSlideState,
  parseSlides,
  peekRev,
} from '../../shared/htmlpage-bridge';
import { fxWaitMs } from '../../shared/slide-fx';
import {
  nextPos,
  prevPos,
  SLIDE_GOTO_WAIT_MS,
  SLIDE_NAV_RATE,
  SLIDE_STATE_RATE,
  type SlidePos,
  type SlidesInfo,
  slideOfOffset,
} from '../../shared/slides';
import { prefersReduced, resolveMotion, subscribeReduced } from '../lib/motion';
import { getView } from '../lib/view';
import { type SlidesStore, slidesStore } from '../store/slides';
import { useUi } from '../store/ui';
import { postToFrame } from './pageFrameRef';
import { layoutFrameThreads, locateTargetsOf } from './pageModel';
import { createKeyGate, slideKeysBlocked } from './slideKeys';
import { createSlideThumbs } from './slideThumbs';

export interface PageSlidesOptions {
  /** `View.key`（スライドの置き場の印） */
  key: string;
  /** 検査を通った `slides` が、初めて届いた（枠の橋が動いている：読み込みの失敗の帯を隠す） */
  onArrive?: () => void;
  /** 書き込み先の置き場（既定：画面の本文の置き場）。版を並べて比べる画面は、左右の枠ごとに、自分の置き場を渡す */
  store?: StoreApi<SlidesStore>;
  /** 版を並べて比べる画面の枠（読み取り専用）：強調（`pulse`）・画面の動きの設定への追従をしない。動きは、常に止める（左右を、同じ見た目で比べる） */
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
  let wanted: SlidePos | null = null; // 頼んだ位置（`slides` の `rev` の競合で、`goto` が捨てられたときに、1 度だけ、頼み直す）
  let retried = false;
  let wantedTimer = 0;
  let arrived = false;
  let disposed = false;

  /** 検査して、`goto` を送る（範囲外・整数でないものは、送らない：枠も、同じ検査で無視する） */
  const send = (pos: SlidePos): void => {
    if (!info || disposed) return;
    const it = info.items[pos.cur];
    if (!it || !Number.isInteger(pos.cur) || !Number.isInteger(pos.step) || pos.step < 0 || pos.step > it.steps) return;
    postToFrame(iframe, { type: 'goto', rev: info.rev, slide: pos.cur, step: pos.step });
  };

  /** 位置を頼む（`store/slides.ts` の `go`：一覧）。頼んだ位置は、枠が `slide-state` で確かめるまで（か `SLIDE_GOTO_WAIT_MS`）覚える */
  const go = (pos: SlidePos): void => {
    wanted = pos;
    retried = false;
    window.clearTimeout(wantedTimer);
    wantedTimer = window.setTimeout(() => {
      wanted = null;
    }, SLIDE_GOTO_WAIT_MS);
    send(pos);
  };

  /** ◀ ▶・スワイプ：頼んだ位置（なければ、表示の位置）から、1 つ進める・戻す。端は、何もしない */
  const move = (dir: 'next' | 'prev'): void => {
    if (!info) return;
    const s = store.getState();
    const base = wanted ?? { cur: s.cur, step: s.step };
    const to = dir === 'next' ? nextPos(info.items, base) : prevPos(info.items, base);
    if (to) go(to);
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
    if (wanted && wanted.cur === s.cur && wanted.step === s.step) {
      wanted = null;
      window.clearTimeout(wantedTimer);
    }
    store.getState().setPos(s.cur, s.step);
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
    store.getState().publish(r.rev, r.items);
    if (!arrived) {
      arrived = true;
      opts.onArrive?.();
    }
    // 先に届いていた位置・`rev` の競合で捨てられた `goto` を、いまの一覧で処理し直す（頼み直しは、1 度だけ）
    const hs = heldState;
    heldState = null;
    if (hs) onState(hs);
    if (wanted && !retried) {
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
    const first = !doc;
    doc = next;
    if (first || reloaded) sendFx();
    const hs = heldSlides;
    heldSlides = null;
    if (hs) onSlides(hs);
  };

  /** 枠へ送る動きの量・切り替え（OS の「視差効果を減らす」で `auto` を決めた値） */
  const fxNow = (): { motion: FxMotion; transition: FxTransition } => {
    if (opts.compare) return { motion: 'none', transition: 'none' };
    // 進み具合の線をつかんで動かしている間：スライドを素早く切り替える（動画のシーク）。入場も切り替えも止め、離したら、設定の値に戻す
    if (store.getState().scrubbing) return { motion: 'none', transition: 'none' };
    const st = useUi.getState();
    // 概観を開いている間は、枠を覆っているだけ：枠の動きは止める（閉じたら、設定の値に戻す。位置・スクロールは、動かさない）
    if (st.overview) return { motion: 'none', transition: st.ui.transition };
    return { motion: resolveMotion(st.ui.motion, prefersReduced()), transition: st.ui.transition };
  };
  const sendFx = (): void => {
    if (!doc || disposed) return;
    postToFrame(iframe, { type: 'fx', ...fxNow() });
  };

  // ---- 強調（`pulse`）：選んだスレッドの対象を、枠へ頼む ----
  let pulseSeq = 0;
  let pulseTimer = 0;
  let pulseUnsub: (() => void) | null = null;
  const stopPulseWait = (): void => {
    window.clearTimeout(pulseTimer);
    pulseTimer = 0;
    pulseUnsub?.();
    pulseUnsub = null;
  };
  /** スレッドの対象（`LocateTarget` から `tid` を除いた形）と、それがあるスライド（−1：スライドの外）。位置のない・別のページ・見つからないスレッドは null */
  const pulseTargetOf = (tid: string): { target: PulseTarget; slide: number } | null => {
    const view = getView();
    const thread = view && view.key === key && doc ? view.topic.threads.find((t) => t.id === tid) : undefined;
    if (!view || !doc || !thread || thread.page !== view.page) return null;
    const layout = layoutFrameThreads(doc, [thread], view.version);
    const spot = layout.spots.get(tid);
    const found = locateTargetsOf(doc, layout, null, 2)[0];
    if (!spot || !found) return null;
    const { tid: _tid, ...target } = found;
    return { target, slide: slideOfOffset(doc, spot.s) };
  };
  const pulseThread = (tid: string): void => {
    stopPulseWait();
    const hit = pulseTargetOf(tid);
    if (!hit) return;
    const seq = ++pulseSeq;
    const fire = (): void => {
      if (seq !== pulseSeq || !doc || disposed) return;
      postToFrame(iframe, { type: 'pulse', rev: doc.rev, ...hit.target });
    };
    if (hit.slide < 0 || hit.slide === store.getState().cur) {
      fire();
      return;
    }
    // 別のスライド：移るのを待ち（`SLIDE_GOTO_WAIT_MS`）、切り替えの動きが終わってから光らせる。移らなければ、何もしない
    const fxv = fxNow();
    const settle = (): void => {
      stopPulseWait();
      pulseTimer = window.setTimeout(fire, fxWaitMs(fxv.motion, fxv.transition, 'transition'));
    };
    pulseUnsub = store.subscribe((s) => {
      if (s.cur === hit.slide) settle();
    });
    pulseTimer = window.setTimeout(stopPulseWait, SLIDE_GOTO_WAIT_MS);
  };
  const unsubUi = opts.compare
    ? () => {}
    : useUi.subscribe((s, prev) => {
        if (s.ui.motion !== prev.ui.motion || s.ui.transition !== prev.ui.transition || s.overview !== prev.overview)
          sendFx();
        if (s.active && (s.active !== prev.active || s.focusSeq !== prev.focusSeq)) pulseThread(s.active);
      });
  const unsubReduced = opts.compare ? () => {} : subscribeReduced(sendFx);
  const unsubScrub = opts.compare
    ? () => {}
    : store.subscribe((s, prev) => {
        if (s.scrubbing !== prev.scrubbing) sendFx();
      });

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

  const ctl = { go, move, want: thumbs.want, unwant: thumbs.unwant };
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
      stopPulseWait();
      unsubUi();
      unsubReduced();
      unsubScrub();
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

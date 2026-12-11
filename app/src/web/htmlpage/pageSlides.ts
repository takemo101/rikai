// スライド表示（F73：`?deck=1` の枠）の、枠 1 つぶんの、親の側：枠が送る `page-doc`（`slide` つきのブロック）・`slides`（スライドの一覧）・`slide-state`（現在の位置）・`nav`（タッチのスワイプ）を、**検査して**、
// スライドの置き場（`store/slides.ts`）へ入れる。画面 → 枠の `goto`（絶対の位置）を送る。**書くのは、ここだけ**（読むのは、左のスライド一覧・操作帯・解説欄）。命令的（React の外：`PageFrame.tsx` が、枠を作る・消すとき、作る・`dispose`）。
// 現在の位置の真実は、枠が持つ：`goto` で頼み、`slide-state` で確かめる（**楽観的に、書き換えない**）。位置の計算（`nextPos`・`prevPos`・`jumpPos`）は、`shared/slides.ts` の純粋関数（枠は、位置を計算しない）。
// 非信頼な入力（枠の JS が送れる）：形・上限・`rev`・範囲を、`shared/htmlpage-bridge.ts` の `parse*` が確かめた値だけを使う。**表示を変えるだけ**（コメント・保存・外への操作に使わない）。頻度の上限つき（超えた分は、最後の 1 つだけ、あとで）。
// `rev` の競合：`slides`・`slide-state` が、`page-doc` より先に届いた（`rev` が、親の持つ `PageDoc.rev` より大きい）ときは、**1 つだけ覚えて**、`page-doc` が追いついてから処理する（`peekRev`）。
// 枠の再読み込み（`rev` が、前より大きくならない）：スライドの一覧・位置を捨てる（古いスライドを、残さない）。
import {
  PAGE_DOC_RATE,
  type PageDoc,
  parseNav,
  parsePageDoc,
  parseSlideState,
  parseSlides,
  peekRev,
} from '../../shared/htmlpage-bridge';
import {
  nextPos,
  prevPos,
  SLIDE_GOTO_WAIT_MS,
  SLIDE_NAV_RATE,
  SLIDE_STATE_RATE,
  type SlidePos,
  type SlidesInfo,
} from '../../shared/slides';
import { useSlides } from '../store/slides';
import { postToFrame } from './pageFrameRef';

export interface PageSlidesOptions {
  /** `View.key`（スライドの置き場の印） */
  key: string;
  /** 検査を通った `slides` が、初めて届いた（枠の橋が動いている：読み込みの失敗の帯を隠す） */
  onArrive?: () => void;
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
    const s = useSlides.getState();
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
    useSlides.getState().setPos(s.cur, s.step);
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
    useSlides.getState().publish(r.rev, r.items);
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
    if (doc && next.rev <= doc.rev) {
      info = null;
      heldSlides = null;
      heldState = null;
      wanted = null;
      useSlides.getState().begin(key, ctl);
    }
    doc = next;
    const hs = heldSlides;
    heldSlides = null;
    if (hs) onSlides(hs);
  };

  const docGate = gate(PAGE_DOC_RATE, onDoc);
  const slidesGate = gate(PAGE_DOC_RATE, onSlides); // `slides` は、`page-doc` と同じ契機でしか送られない
  const stateGate = gate(SLIDE_STATE_RATE, onState);
  const navGate = gate(SLIDE_NAV_RATE, (d) => {
    const dir = parseNav(d);
    if (dir) move(dir);
  });

  const ctl = { go, move };
  useSlides.getState().begin(key, ctl);

  return {
    onMessage(data) {
      if (disposed || !isObj(data)) return;
      const type = data.type;
      if (type === 'page-doc') docGate.push(data);
      else if (type === 'slides') slidesGate.push(data);
      else if (type === 'slide-state') stateGate.push(data);
      else if (type === 'nav') navGate.push(data);
    },
    dispose() {
      disposed = true;
      window.clearTimeout(wantedTimer);
      docGate.dispose();
      slidesGate.dispose();
      stateGate.dispose();
      navGate.dispose();
      useSlides.getState().clear(key);
    },
  };
}

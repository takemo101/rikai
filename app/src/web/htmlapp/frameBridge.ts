// 実行できる枠（html-app）の「橋」の、画面の側（F28）。枠と画面の、狭い通信路：
//   枠 → 画面（検査は `shared/htmlapp-bridge.ts`・`frame-size.ts`）：`{ __rikai: 1, type: 'resize', height }`（自動の高さ）・`pin`（完全な HTML のページだけ：窓の高さへの固定の依頼）・`pick`・`pick-cancel`・`state`・`esc`・`snapshot`（下の「書き戻し」「枠の画像」）。
//   画面 → 枠：`{ __rikai: 1, type: 'theme', mode, by }`（ライト／ダーク）・`pick-start`・`pick-cancel`（選択モードの開始・中止）・`snapshot-req`（枠の画像の依頼）。
// 枠は、オリジンのない文書（sandbox に allow-same-origin がない）なので、`e.origin` は `"null"` で、枠を特定できない。**検査は、送り元の窓で行う**：
// `e.source` が、**この画面が置いた枠の `contentWindow` のどれか**でなければ、捨てる（ほかの窓・別のタブ・添付画像のプレビューなどの iframe は、受けない）。
// その枠の高さだけを変える（1 つの枠が、別の枠の高さを、変えられない）。値は、厳密な形・数・上下限を確かめる。固定の高さ（`height=480`）の枠は、報告を無視する。
// メッセージの受け口は、ドキュメントで 1 つ（枠が 1 つ以上あるあいだだけ、付ける：参照カウント）。後始末は、`releaseApps`（本文を描き直す前・本文が消えるとき）。
// 書き戻し（F42）：枠 → 画面の `pick`（利用者が、要素を選んだとき）・`state`（`rikai.state(obj)`）・`pick-cancel`・`esc`（個別表示 F43・比べる画面 F44・HTML ページの枠だけ）は、検査して受ける。**`pick` は、その枠が、選択モード（利用者が、ボタンを押した）のときだけ**受ける
// （枠のコードが、利用者の操作なしに、下書きを作れない）。値は、`shared/htmlapp-bridge.ts` の検査を通ったものだけ。枠ごとの最新の `state` は、メモリだけに持つ（保存しない）。
// 枠の画像（`snapshot-req` → `snapshot`）：範囲選択の画像（F25）に枠が入るとき、枠自身に、自分の見た目を画像にさせる。応答は、**こちらが出した id の、その枠からの、1 回だけ**を受ける
// 以下、状態は `frameState.ts`・登録簿は `frameRegistry.ts`・選択モードの Esc は `framePick.ts`・画像の検査は `frameSnapshot.ts`。

import { parseBare } from '../../shared/frame-check';
import { parsePin, parseResize } from '../../shared/frame-size';
import { type PickInfo, parseEsc, parsePick, parseSnapshot, parseState, snapshotId } from '../../shared/htmlapp-bridge';
import type { PickBlock } from '../../shared/htmlpage-bridge';
import { rateWindow } from '../lib/rate';
import { onPickKey, pickingFrames } from './framePick';
import { type AppFrame, type Entry, frames } from './frameRegistry';
import { decodesWithinLimit, SNAPSHOT_TIMEOUT_MS } from './frameSnapshot';
import { type FrameState, frameScale, frameScrolls, memory } from './frameState';

/** 1 つの枠の高さを、反映する回数の上限（1 秒あたり）。超えた分は、最後の値だけ、あとで反映する（連打で、画面が詰まらない） */
export const APPLY_LIMIT = 6;
/** 舞台（スライド表示）の縮小率の下限。`frameScale` の `MIN_SCALE`（0.5）は、窓の幅に収まらないので使わない：狭い窓でも、舞台は窓に収まる */
export const STAGE_MIN_SCALE = 0.05;

/** 枠 → 画面の、書き戻しの受け口（`registerFrame` に渡す） */
export interface FrameHandlers {
  /**
   * 幅・枠だけの外観を、同じ版の中で覚えるか（既定 true）。**版を並べて比べる画面（F44）の枠は、false**：左右の枠が、同じ番号（`n`）で、同じ覚えを使い合わない・
   * 本文の枠の覚えを、上書きしない。比較用ツールバーの選びは、`ui.compare` が持つ（`compareFrameState`）
   */
  remember?: boolean;
  /**
   * 利用者が、枠の中の要素を選んだ（検査済み）。`stateJson`：その枠の、最新の状態。`block`：完全な HTML のページ（`pagePick` を渡した枠）だけ：選んだ要素に最も近いブロック（なければ null）
   */
  onPick?: (pick: PickInfo, stateJson: string | null, block?: PickBlock | null) => void;
  /**
   * `pick` の検査（`parsePick` の代わり）。**完全な HTML のページの枠だけが渡す**（`block` つきの形：`parsePagePick`。ページの文字の索引と照らし合わせる）。null なら、`pick` を捨てる。
   * 選択モードのときだけ受ける・1 つ選べば終わる、の規則は、ここで変わらない
   */
  pagePick?: (data: unknown) => { pick: PickInfo; block: PickBlock | null } | null;
  /**
   * 枠の中の Esc（検査済み。頻度の上限つき）。**個別表示の枠（F43）・版を並べて比べる画面の枠（F44）・HTML ページの枠（`PageFrame.tsx` の `pageHandlers`：最大表示のときだけ効く）が渡す**：HTML アプリの本文の枠は、渡さない（枠の Esc は、何もしない）。
   * 枠のコードが、偽の `esc` を送れば、その画面が閉じる（閉じるだけ：データには触れない。個別表示と同じ）
   * 選択モードの Esc は、橋が `pick-cancel` で知らせる（ここへは、来ない）
   */
  onEsc?: () => void;
  /** 自動の高さの上限（px）。既定は html-app の枠の上限（`MAX_HEIGHT`）。完全な HTML のページは、`PAGE_MAX_HEIGHT`（縦長のインフォグラフィックが、2400 を超える） */
  maxHeight?: number;
  /** 高さの知らせ（検査済み）が、1 つ届いた：枠の橋が動いている（読み込めた）しるし。完全な HTML のページが、読み込みの失敗に気づくのに使う */
  onResize?: () => void;
  /**
   * 枠の橋が、`100vh` の循環を検出して、窓の高さへの固定を頼んだ（`pin`：検査済み。自動の高さの枠だけ）。完全な HTML のページが、枠の高さを、本文の見える高さにする（`htmlpage/pageFit.ts`）。
   * 高さは、画面が決める（枠は、値を送らない）。`push`：この枠の高さを変える（`resize` と同じ反映の列：1 秒に `APPLY_LIMIT` 回まで）。次に `resize` が届くまで（中身が枠より低くなった）、固定のまま
   */
  onPin?: (push: (height: number) => void) => void;
  /**
   * 上の知らせのどれでもない `type` のメッセージ（`resize`・`state`・`pick`・`esc`・`pick-cancel`・`snapshot` 以外）を、**そのまま**（検査せずに）渡す。
   * 完全な HTML のページの枠だけが渡す：`page-doc`・`selection`・`hit`・`located`・`probed`・`moved`（検査は、受け手：`htmlpage/`。`shared/htmlpage-bridge.ts`）。
   * 送り元が、この枠の窓であることは、この受け口が確かめ済み
   */
  onOther?: (data: object) => void;
  /**
   * スライド表示（F73）の舞台：枠を `w`×`h`（px）に固定し、置き場（`outer`）の**幅と高さの小さいほうの比**で、全体を縮める（`transform: scale`。再配置しない：枠の中は、いつも `w`×`h` のレイアウト）。
   * 縮小率の下限は 0.05（`frameScale` の 0.5 は、窓の幅に収まらず、舞台がはみ出す）。`auto` は false で登録する（`resize`・`pin` は、無視する：枠の高さは定数で、`100vh` は `h` に解決する）。
   * 渡さない枠（html-app・通常の HTML ページ）の動作は、変わらない
   */
  stage?: { w: number; h: number };
}

let snapshotSeq = 0;

/** 1 つの枠の、`state` を受ける頻度の上限（1 秒あたり。橋は、1 秒に 4 回まで）。超えた分は、捨てる */
const STATE_LIMIT = 8;
/** 1 つの枠の、`esc` を受ける頻度の上限（1 秒あたり。橋は、150ms に 1 回まで送る） */
const ESC_LIMIT = 6;

/** 枠・縮小後の箱・本文の幅の箱に当てる、スタイルの値（`layoutOf` が決め、`registerFrame` の `layout` が当てる）。`''` は、指定を外す */
interface FrameLayout {
  iframeWidth: string;
  /** 舞台だけ：枠の高さ（舞台でない枠の高さは、`height` 属性が決める：触らない） */
  iframeHeight: string | null;
  transform: string;
  /** 縮小後の大きさを持つ箱に、`appscaled` を付けるか */
  scaled: boolean;
  innerWidth: string;
  innerHeight: string;
  /** 本文の幅の箱に、`appscroll`（横にスクロール）を付けるか */
  scrolls: boolean;
}

/**
 * 枠の見せ方（純粋）。`avail`：本文の幅の箱の幅・`outerHeight`：その高さ・`attrHeight`：枠の `height` 属性（自動の高さ）。
 * 舞台：枠は `w`×`h` に固定し、幅と高さの小さいほうの比（下限 `STAGE_MIN_SCALE`）で縮める。ふつう：選んだ幅で縮める（`frameScale`）。縮小後の大きさは、箱が持つ
 */
export function layoutOf(
  state: Pick<FrameState, 'width'>,
  avail: number,
  outerHeight: number,
  attrHeight: number,
  stage?: { w: number; h: number },
): FrameLayout {
  if (stage) {
    const k = Math.max(STAGE_MIN_SCALE, Math.min(avail / stage.w, outerHeight / stage.h));
    return {
      iframeWidth: `${stage.w}px`,
      iframeHeight: `${stage.h}px`,
      transform: `scale(${k})`,
      scaled: true,
      innerWidth: `${stage.w * k}px`,
      innerHeight: `${stage.h * k}px`,
      scrolls: false,
    };
  }
  const { width } = state;
  const scale = frameScale(width, avail);
  return {
    iframeWidth: width === 'auto' ? '' : `${width}px`,
    iframeHeight: null,
    transform: scale < 1 ? `scale(${scale})` : '',
    scaled: scale < 1,
    innerWidth: scale < 1 && typeof width === 'number' ? `${width * scale}px` : '',
    innerHeight: scale < 1 ? `${attrHeight * scale}px` : '',
    scrolls: frameScrolls(width, avail),
  };
}

function onMessage(e: MessageEvent): void {
  if (!e.source) return; // 送り元の窓がない（detached な枠の contentWindow も null：一致させない）
  for (const f of frames) {
    if (f.iframe.contentWindow !== e.source) continue;
    f.receive(e.data); // この枠のメッセージは、この枠だけが受ける（ほかの枠は、見ない）
    return;
  }
}

/**
 * 枠（iframe）を、橋に登録する。`iframe` の親が、縮小後の大きさを持つ箱・その親が、本文の幅の箱（幅の基準。横にスクロールする箱）。`n`：枠の番号（覚えるときの印。`initialFrameState` と同じ版の中）。
 * `auto`：自動の高さ。`follows`：資料が、画面の配色への対応を示しているか（画面の外観の変化に従うか）。`initial`：`initialFrameState` の値。外すのは `releaseApps`
 */
export function registerFrame(
  iframe: HTMLIFrameElement,
  n: number,
  auto: boolean,
  follows: boolean,
  initial: FrameState,
  handlers: FrameHandlers = {},
): AppFrame {
  let state = initial;
  let stateJson: string | null = null; // この枠の、最新の状態（メモリだけ。描き直しで消えてよい）
  const stateRate = rateWindow(STATE_LIMIT);
  const escRate = rateWindow(ESC_LIMIT);
  const snapshots = new Map<string, { resolve: (png: string | null) => void; timer: number }>(); // 頼んで、まだ応答のない画像（id → 待っている人）
  const subs = new Set<() => void>();
  const cleanups: Array<() => void> = [];
  let wanted = 0;
  let applied = 0;
  let raf = 0;
  let timer = 0;
  const applyRate = rateWindow(APPLY_LIMIT);

  const notify = (): void => {
    for (const cb of subs) cb();
  };
  const remember = handlers.remember !== false;
  const set = (next: FrameState): void => {
    state = next;
    if (remember) memory.set(n, { width: next.width, mode: next.forced ? next.mode : null });
    showMode();
    notify();
  };
  // 幅：枠の中のレイアウトは、選んだ幅（iframe の実際の幅）で計算する。本文の幅より広いときは、左上を基点に縮小して、本文の幅に収める。
  // ラッパーの高さ＝枠の高さ × 縮小率（transform は、レイアウトの大きさを変えないので、ラッパーが、はみ出す分を切って、高さを持つ）
  const stage = handlers.stage;
  const layout = (): void => {
    const inner = iframe.parentElement; // 縮小後の大きさを持つ箱（iframe の直接の親）
    const outer = inner?.parentElement; // 本文の幅の箱（幅の基準。縮小しきれないときは、横にスクロールする）
    if (!inner || !outer) return;
    const avail = outer.clientWidth;
    if (avail !== state.avail) {
      state = { ...state, avail };
      notify();
    }
    const l = layoutOf(state, avail, outer.clientHeight, Number(iframe.getAttribute('height')) || 0, stage);
    iframe.style.width = l.iframeWidth;
    if (l.iframeHeight !== null) iframe.style.height = l.iframeHeight;
    iframe.style.transform = l.transform;
    // transform は、レイアウトの大きさを変えない（スクロールできる範囲も、縮小前の幅になってしまう）ので、縮小後の大きさを持つ箱が、はみ出す分を切る
    inner.classList.toggle('appscaled', l.scaled);
    inner.style.width = l.innerWidth;
    inner.style.height = l.innerHeight;
    outer.classList.toggle('appscroll', l.scrolls);
  };
  const showMode = (): void => {
    iframe.dataset.mode = state.mode;
  };
  const postTheme = (by: 'auto' | 'user'): void => {
    iframe.contentWindow?.postMessage({ __rikai: 1, type: 'theme', mode: state.mode, by }, '*'); // オリジンは、指定できない（null）。中身は、外観の名前だけ
  };
  // 読み込みの遅い枠（lazy）・読み込み中に外観が変わった枠のために、読み込みが終わったら、いまの外観を、もう一度送る（対応を示さない枠は、枠だけの外観のときだけ）
  const onLoad = (): void => {
    if (state.forced) postTheme('user');
    else if (follows) postTheme('auto');
    if (state.picking) iframe.contentWindow?.postMessage({ __rikai: 1, type: 'pick-start' }, '*'); // 選んでいる途中に、読み込み直した
  };
  const setPicking = (picking: boolean): void => {
    if (state.picking === picking) return;
    const others = pickingFrames(entry); // ほかに、選んでいる枠があれば、Esc の受け口は、そのまま
    state = { ...state, picking };
    if (!others) {
      if (picking) document.addEventListener('keydown', onPickKey);
      else document.removeEventListener('keydown', onPickKey);
    }
    notify();
  };
  iframe.addEventListener('load', onLoad);
  // 本文の幅の変化（窓・パネル・一覧の開閉）に追従する。ResizeObserver の通知の中で、観測している要素を変えないよう、rAF で（幅が変わったときだけ。舞台は、高さも）
  let layoutRaf = 0;
  let seenH = -1;
  const ro = new ResizeObserver(() => {
    const box = iframe.parentElement?.parentElement;
    const w = box?.clientWidth ?? 0;
    const hh = stage ? (box?.clientHeight ?? 0) : -1;
    if ((w === state.avail && hh === seenH) || layoutRaf) return;
    seenH = hh;
    layoutRaf = requestAnimationFrame(() => {
      layoutRaf = 0;
      layout();
    });
  });
  const outerBox = iframe.parentElement?.parentElement;
  if (outerBox) ro.observe(outerBox);
  showMode();
  layout();

  // 反映：rAF でまとめる。1 秒に APPLY_LIMIT 回まで（超えたら、窓が空くまで待って、最後の値だけ反映する）
  const flush = (): void => {
    raf = 0;
    if (wanted === applied) return;
    if (!applyRate.allow()) {
      if (!timer) {
        timer = window.setTimeout(() => {
          timer = 0;
          flush();
        }, applyRate.retryIn());
      }
      return;
    }
    applied = wanted;
    iframe.setAttribute('height', String(applied));
    layout(); // 縮小しているときの、ラッパーの高さ
  };

  const entry: Entry = {
    iframe,
    auto,
    get: () => state,
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    setWidth(width) {
      if (width === state.width) return;
      set({ ...state, width });
      layout();
    },
    setMode(mode) {
      if (mode === state.mode && state.forced) return;
      set({ ...state, mode, forced: true });
      postTheme('user');
    },
    follow(mode) {
      if (!follows) return; // 対応を示さない従来の枠は、画面の外観に従わない（常にライト）
      if (mode === state.mode && !state.forced) return;
      const changed = mode !== state.mode;
      state = { ...state, mode, forced: false };
      if (remember) memory.set(n, { width: state.width, mode: null });
      showMode();
      notify();
      if (changed) postTheme('auto');
    },
    push(height) {
      wanted = height;
      if (!raf && !timer) raf = requestAnimationFrame(flush);
    },
    onRelease: (fn) => {
      cleanups.push(fn);
    },
    latestState: () => stateJson,
    requestSnapshot(rect) {
      const id = snapshotId(++snapshotSeq);
      return new Promise<string | null>((resolve) => {
        const timer = window.setTimeout(() => {
          snapshots.delete(id);
          resolve(null); // 時間切れ：枠は、応答しない
        }, SNAPSHOT_TIMEOUT_MS);
        snapshots.set(id, { resolve, timer });
        iframe.contentWindow?.postMessage({ __rikai: 1, type: 'snapshot-req', id, ...(rect ? { rect } : {}) }, '*');
      });
    },
    startPick() {
      if (state.picking) return;
      for (const f of frames) if (f !== entry) f.cancelPick(); // 選べるのは、同時に 1 つの枠
      setPicking(true);
      iframe.contentWindow?.postMessage({ __rikai: 1, type: 'pick-start' }, '*');
    },
    cancelPick() {
      if (!state.picking) return;
      setPicking(false);
      iframe.contentWindow?.postMessage({ __rikai: 1, type: 'pick-cancel' }, '*');
    },
    receive(data) {
      if (typeof data !== 'object' || data === null) return;
      const type = (data as { type?: unknown }).type;
      if (type === 'resize') {
        const h = auto ? parseResize(data, handlers.maxHeight) : null;
        if (h !== null) {
          entry.push(h);
          handlers.onResize?.();
        }
      } else if (type === 'pin') {
        if (auto && parsePin(data)) handlers.onPin?.(entry.push);
      } else if (type === 'state') {
        if (!stateRate.allow()) return; // 頻度の上限
        const json = parseState(data);
        if (json !== null) stateJson = json;
      } else if (type === 'pick') {
        if (!state.picking) return; // 利用者が、ボタンを押したときだけ。枠が、勝手に送っても、下書きは作らない
        if (handlers.pagePick) {
          // 完全な HTML のページの枠：`pagePick`（`block` つき。文字の索引と照らす）
          const page = handlers.pagePick(data);
          if (!page) return;
          setPicking(false);
          handlers.onPick?.(page.pick, stateJson, page.block);
          return;
        }
        const pick = parsePick(data); // html-app の枠：`block` を持たない
        if (!pick) return;
        setPicking(false); // 1 つ選ぶと、終わる（続けて届いても、受けない：洪水で、下書きが増えない）
        handlers.onPick?.(pick, stateJson);
      } else if (type === 'esc') {
        if (!handlers.onEsc || !parseEsc(data)) return; // 個別表示・比べる画面・HTML ページの枠だけ。形の検査
        if (!escRate.allow()) return; // 頻度の上限
        handlers.onEsc();
      } else if (type === 'pick-cancel') {
        if (parseBare(data, 'pick-cancel')) setPicking(false); // 内容なしの知らせだけ（形の検査）
      } else if (type === 'snapshot') {
        const r = parseSnapshot(data);
        const waiting = r ? snapshots.get(r.id) : undefined;
        if (!r || !waiting) return; // 頼んでいない id・古い・二重の応答は、捨てる
        snapshots.delete(r.id);
        clearTimeout(waiting.timer);
        if (r.png === null) waiting.resolve(null);
        else {
          const png = r.png;
          void decodesWithinLimit(png).then((ok) => waiting.resolve(ok ? png : null));
        }
      } else {
        handlers.onOther?.(data);
      }
    },
    release() {
      if (!frames.delete(entry)) return;
      if (state.picking) {
        const others = pickingFrames(entry);
        state = { ...state, picking: false };
        if (!others) document.removeEventListener('keydown', onPickKey);
      }
      for (const [, w] of snapshots) {
        clearTimeout(w.timer);
        w.resolve(null); // 枠が消えた：待っている人には、箱に戻らせる
      }
      snapshots.clear();
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      raf = timer = 0;
      iframe.removeEventListener('load', onLoad);
      ro.disconnect();
      cancelAnimationFrame(layoutRaf);
      for (const fn of cleanups.splice(0)) fn();
      if (frames.size === 0) window.removeEventListener('message', onMessage);
    },
  };
  if (frames.size === 0) window.addEventListener('message', onMessage);
  frames.add(entry);
  return entry;
}

// 完全な HTML のページ（枠）の、範囲のコメント：本文の右下の「範囲を選ぶ」で、矩形をドラッグして、ページの一部にコメントする。範囲の枠・番号の丸・線は、Markdown の範囲と同じ（`overlay/place.ts`・`locs.ts`）。
// 流れ（`finishPageRegion`：`interact/Interact.tsx` が、HTML のページのとき、`finishRegion` の代わりに呼ぶ）：
//   (1) ドラッグした矩形（画面の座標）を、枠の座標へ（`PageFrameRef.toFrame`）。枠の外へ出た分は、切る。
//   (2) `probe { x, y, w, h }`（画面 → 枠）→ `probed { base }`（枠 → 画面。`parseProbed` が検査）：矩形の左上を含むブロック（画像・`svg`・`canvas` があれば、その最初のもの）。
//   (3) 比率は、**基準のブロックの箱**に対する割合（`ratioRect`。ページ全体に対する割合にしない：版でページの高さが変わっても、ずれにくい）。アンカーは、`blockId`・`blockHash`（枠の橋が計算した目印）・`sel`（要素の selector）。
//   (4) 範囲の画像：`snapshot-req { id, rect }` で、枠自身に、**その範囲だけ**を画像にさせる（枠は、範囲と重なる要素だけを複製する：`server/appframe-bridge.ts`）。`frameMeta.imageFromFrame`（F42・F45）。
//       撮れない（外部の資源・巨大・時間切れ・検査に通らない）ときは、失敗をトーストで知らせ、位置だけでコメントできる（失敗を、成功に見せない）。
// 範囲の枠・番号の丸の位置は、`probe` で決めた基準のブロックの箱（`locate` の `blk` の応答：`pageComments.ts`）× 比率。
// 枠から来る `probed` は、非信頼：**出した `id` の、その枠からの、1 回だけ**（`locate` と同じ流儀）。`rev` が進んだ（ページが書き換わった）あとの応答は、捨てる。
import { EXCERPT } from '../../shared/anchor';
import { type PageBlock, type PageDoc, type ProbeBase, parseProbed, probeId } from '../../shared/htmlpage-bridge';
import type { Anchor, Rect } from '../../shared/types';
import { frameMetaOf } from '../htmlapp/frameMeta';
import { latestStateOf, requestFrameSnapshot } from '../htmlapp/frameRegistry';
import { ratioRect } from '../interact/geometry';
import { commentOnRegion, type RegionDeps } from '../interact/region';
import { UserError } from '../interact/regionImage';
import { trunc } from '../lib/dom';
import type { Box } from '../lib/geom';
import { RANGE_TOO_SMALL } from '../lib/messages';
import type { PageFrameRef } from '../store/doc';
import { toast } from '../store/ui';
import type { FrameMessage } from './pageFrameRef';

/** `probe` の応答を待つ時間（ms）。枠が応答しない（読み込み中・重い）とき、範囲を選べないと知らせる */
export const PROBE_TIMEOUT_MS = 2000;

export const PAGE_REGION_NOT_READY = 'ページの読み込みが終わっていません。少し待って、もう一度、範囲を選んでください';
export const PAGE_REGION_NO_BASE = 'そこには本文がありません。本文の上で、範囲を選んでください';
export const PAGE_REGION_NO_IMAGE =
  'この範囲の画像を作れませんでした（ページの中身が、画像にできないことがあります）。位置だけで、コメントできます';

/** 範囲の基準の問い合わせの結果：枠の橋が答えたブロック（`base`）と、その文字（`block`：親の文字の索引の、同じ `id` のブロック） */
export interface PageProbe {
  base: ProbeBase;
  block: PageBlock;
}

/** 範囲の入口（`finishPageRegion`）が使う、枠 1 つぶんの窓口 */
export interface PageRegionHandle {
  readonly frame: PageFrameRef;
  /** 矩形（枠の座標）の左上を含むブロックを、枠の橋に問う。枠が「基準がない」と答えたら `'none'`。時間切れ・枠が古い・検査に通らないときは null */
  probe(rect: Rect): Promise<PageProbe | 'none' | null>;
}

export interface PageRegion {
  handle: PageRegionHandle;
  /** 枠から届いた `probed`（検査前）。待っていないとき・出した `id` でないものは、捨てる */
  onProbed(data: object): void;
  dispose(): void;
}

/** いま開いているページの枠の窓口（枠は、本文に 1 つだけ。枠を作ると入り、外すと出る） */
let current: PageRegionHandle | null = null;

/**
 * 枠 1 つぶんの、範囲の基準の問い合わせ。`getDoc`：いまの文字の索引（`PageDoc`。まだ届いていなければ null）・`post`：枠へ送る（`pageComments.ts` の `post`）。
 * 同時に待つのは 1 つだけ（新しい問い合わせが、古いものを、null で終わらせる）
 */
export function createPageRegion(
  frame: PageFrameRef,
  getDoc: () => PageDoc | null,
  post: (msg: FrameMessage) => void,
): PageRegion {
  let seq = 0;
  let waiting: { id: string; rev: number; done: (r: PageProbe | 'none' | null) => void; timer: number } | null = null;

  const settle = (r: PageProbe | 'none' | null): void => {
    const w = waiting;
    waiting = null;
    if (!w) return;
    clearTimeout(w.timer);
    w.done(r);
  };

  const handle: PageRegionHandle = {
    frame,
    probe(rect) {
      const doc = getDoc();
      if (!doc) return Promise.resolve(null);
      settle(null);
      const id = probeId(++seq);
      const { promise, resolve: done } = Promise.withResolvers<PageProbe | 'none' | null>();
      waiting = { id, rev: doc.rev, done, timer: window.setTimeout(() => settle(null), PROBE_TIMEOUT_MS) };
      post({ type: 'probe', id, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      return promise;
    },
  };
  current = handle;

  return {
    handle,
    onProbed(data) {
      const doc = getDoc();
      if (!waiting || !doc) return;
      const r = parseProbed(data, waiting.id, doc);
      if (!r) return; // 出した要求の応答でない・形の誤り：待ち続ける（時間切れで終わる）
      const base = r.base;
      if (!base) {
        settle('none'); // 枠は、答えた：その範囲に、本文のブロックがない（読み込みの途中ではない）
        return;
      }
      const block = doc.blocks.find((b) => b.id === base.id);
      // 問い合わせてから、文字の索引が進んだ（ページが書き換わった）：基準の `id`・目印が、別のものを指しているかもしれない
      settle(block && doc.rev === waiting.rev ? { base, block } : null);
    },
    dispose() {
      settle(null);
      if (current === handle) current = null;
    },
  };
}

/** 枠の中に収めた矩形（枠の座標）。収まる所がなければ null */
function clipToFrame(r: Rect, w: number, h: number): Rect | null {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(w, r.x + r.w);
  const y1 = Math.min(h, r.y + r.h);
  return x1 - x0 >= 1 && y1 - y0 >= 1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

const boxOfRect = (r: Rect): Box => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/** 検査済みの PNG の data URL（`parseSnapshot`）を、添付するファイルにする */
function pngFile(dataUrl: string): File {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return new File([Uint8Array.from(bin, (c) => c.charCodeAt(0))], 'region.png', { type: 'image/png' });
}

/**
 * HTML のページで、範囲（`vr`：ビューポートの矩形）を選び終えた。基準のブロックを枠に問い、入力欄を開き、範囲の画像を、枠に作らせて付ける（非同期）。
 * 範囲が枠の外・基準が見つからない・小さすぎる・最新版でない、ときは、トーストを出して、何もしない（最新版の確認は、入力欄を開くとき：`openComposer`）。
 * `finishRegion`（Markdown の本文）と同じく、入力中の範囲の枠を、ドラッグで調整して離したときも、これが呼ばれる（新しい範囲で、対象と画像を作り直す）
 */
export async function finishPageRegion(vr: Box, deps: RegionDeps): Promise<void> {
  const h = current;
  if (!h?.frame.iframe.isConnected) {
    toast(PAGE_REGION_NOT_READY, true);
    return;
  }
  const { frame } = h;
  const shot = clipToFrame(frame.toFrame(vr), frame.iframe.offsetWidth, frame.iframe.offsetHeight);
  if (!shot) {
    toast(PAGE_REGION_NO_BASE, true);
    return;
  }
  const probed = await h.probe(shot);
  if (probed === 'none') {
    toast(PAGE_REGION_NO_BASE, true);
    return;
  }
  if (!probed) {
    toast(frame.iframe.isConnected ? PAGE_REGION_NOT_READY : PAGE_REGION_NO_BASE, true);
    return;
  }
  const { base, block } = probed;
  const rect = ratioRect(boxOfRect(shot), boxOfRect(base.rect));
  if (!rect) {
    toast(RANGE_TOO_SMALL, true);
    return;
  }
  const anchor: Anchor = {
    blockId: base.id,
    blockHash: base.hash,
    blockTag: base.tag,
    blockText: block.text.slice(0, EXCERPT),
    quote: '',
    prefix: '',
    suffix: '',
    label: `範囲：${trunc(base.label, 30) || base.tag}`,
    rect,
    ...(base.sel ? { sel: base.sel } : {}),
  };
  // 枠が `rikai.state(obj)` で知らせた状態があれば、下書きの `frameMeta.state` に持つ（本文には書かない：F45）
  const art = frame.iframe.closest('#article');
  const meta = frameMetaOf({ stateJson: art ? latestStateOf(art) : null });
  if (!meta.ok) toast(meta.reason, true); // 状態は付けず、対象だけで開く
  // 画像にする範囲（枠の座標・整数。切った矩形を、外へ丸める）
  const x = Math.floor(shot.x);
  const y = Math.floor(shot.y);
  const img: Rect = { x, y, w: Math.ceil(shot.x + shot.w) - x, h: Math.ceil(shot.y + shot.h) - y };
  commentOnRegion(
    anchor,
    async (hooks) => {
      const png = await requestFrameSnapshot(frame.iframe, img);
      if (!png) throw new UserError(PAGE_REGION_NO_IMAGE);
      hooks.onFrameImages?.();
      return pngFile(png);
    },
    deps,
    meta.ok ? meta.meta : undefined,
  );
}

// スライドの縮小図（サムネイル）の、親の側（F73・SL5）。親は、枠の DOM を読めない（`sandbox="allow-scripts"`・オリジンなし）：**枠に撮らせる**。
// `thumb-req { id, slide }` を、同時に 1 つだけ送り、枠（橋の `appframe-deck-bridge.ts`）が、対象のスライドだけを複製して PNG（480×270）にして、`slide-thumb` で返す。
// 枠が送れる値は非信頼：**親が出した id の・その枠からの・1 回だけ**の応答を受け（偽・古い・2 回目は捨てる）、`parseSlideThumb`（形・上限）→ 要求した `slide` との一致 → 画像として読めるか（`decodesThumb`）の順に確かめる。
// 撮れない（`png: null`・時間切れ〔`SLIDE_THUMB_MS`〕・検査に落ちる・読めない）は、**「題と番号のカード」に戻す**（`setThumb(key, null)`）：失敗を成功に見せない・同じ鍵を、撮り直し続けない。
// キャッシュ：鍵 `thumbKey`（版・外観・`id`・`hash`）。内容（`hash`）が変われば、鍵が変わり、撮り直す。メモリだけ（`SLIDE_THUMB_CACHE` 枚まで）。遅延：見えている行だけが `want` する（`unwant` で外せる）。
// 命令的（React の外）：1 つの枠につき 1 つ。書き込み先（`setThumb`）・送り先（`post`）は、呼ぶ側が渡す（本文は `store/slides.ts`・比べる画面は左右それぞれの置き場）。

import { snapshotId } from '../../shared/htmlapp-bridge';
import { parseSlideThumb } from '../../shared/htmlpage-bridge';
import {
  SLIDE_THUMB_CACHE,
  SLIDE_THUMB_H,
  SLIDE_THUMB_MS,
  SLIDE_THUMB_W,
  type SlidesInfo,
  thumbKey,
} from '../../shared/slides';

const cache = new Map<string, string>(); // 鍵 → PNG（古い順。使うたびに末尾へ）
const failed = new Set<string>(); // 撮れなかった鍵（撮り直し続けない）

/** 覚えている縮小図・失敗を、すべて捨てる（試験用・版の外観を切り替えたときなどに、呼ぶ側が使ってよい） */
export function clearThumbCache(): void {
  cache.clear();
  failed.clear();
}

function remember(key: string, png: string): void {
  cache.delete(key);
  cache.set(key, png);
  while (cache.size > SLIDE_THUMB_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** PNG が、画像として読めて、大きさが縮小図の寸法の中か（検査を通った文字列でも、読めない・巨大な寸法の PNG は、画像にしない） */
export function decodesThumb(png: string): Promise<boolean> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () =>
      resolve(
        im.naturalWidth > 0 &&
          im.naturalHeight > 0 &&
          im.naturalWidth <= SLIDE_THUMB_W &&
          im.naturalHeight <= SLIDE_THUMB_H,
      );
    im.onerror = () => resolve(false);
    im.src = png;
  });
}

export interface ThumbsOptions {
  /** `View.key`（版まで含む。別の版の縮小図と混ぜない） */
  viewKey: string;
  /** いまの一覧（検査済み）。まだなければ null（何も頼まない） */
  getInfo: () => SlidesInfo | null;
  /** 枠の外観（`light`｜`dark`）。鍵に入れる */
  getMode: () => string;
  /** 結果を入れる：PNG の data URL か、null（カードに戻す） */
  setThumb: (key: string, png: string | null) => void;
  /** 枠へ送る（`thumb-req`。送り先の枠・形は、呼ぶ側が持つ） */
  post: (msg: { type: 'thumb-req'; id: string; slide: number }) => void;
  /** 画像として読めるか（既定：`decodesThumb`） */
  decode?: (png: string) => Promise<boolean>;
}

export interface SlideThumbs {
  /** この行の縮小図が要る（見えている）：キャッシュにあれば、すぐ入れる。なければ、順番を待って、撮らせる */
  want(index: number): void;
  /** この行が見えなくなった：まだ頼んでいなければ、頼まない */
  unwant(index: number): void;
  /** 枠から届いたメッセージ（`slide-thumb`。ほかの `type` は、見ない） */
  onMessage(data: unknown): void;
  /** 枠を作り直した・一覧を捨てた：待ち・順番を、捨てる（覚えた縮小図は、残る） */
  reset(): void;
  dispose(): void;
}

interface Pending {
  id: string;
  slide: number;
  key: string;
  timer: number;
}

const isObj = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null;

export function createSlideThumbs(opts: ThumbsOptions): SlideThumbs {
  const decode = opts.decode ?? decodesThumb;
  const queue = new Map<number, string>(); // 順番待ち：slide → 鍵（入れた順）
  let pending: Pending | null = null;
  let seq = 0;
  let epoch = 0; // reset・dispose で進める：古い非同期の完了を、捨てる
  let disposed = false;

  const keyOfSlide = (i: number): string | null => {
    const it = opts.getInfo()?.items[i];
    return it ? thumbKey(opts.viewKey, opts.getMode(), it) : null;
  };
  const fail = (key: string): void => {
    failed.add(key);
    opts.setThumb(key, null);
  };

  const pump = (): void => {
    if (pending || disposed) return;
    for (const [slide, key] of queue) {
      queue.delete(slide);
      if (keyOfSlide(slide) !== key) continue; // 内容・外観が変わった：その鍵は、もう要らない（見ている側が、新しい鍵で、もう一度 want する）
      const id = snapshotId(++seq);
      const timer = window.setTimeout(() => {
        if (pending?.id !== id) return;
        pending = null;
        fail(key); // 時間切れ：枠が応えない
        pump();
      }, SLIDE_THUMB_MS);
      pending = { id, slide, key, timer };
      opts.post({ type: 'thumb-req', id, slide });
      return;
    }
  };

  const finish = (): void => {
    pending = null;
    pump();
  };

  return {
    want(index) {
      if (disposed) return;
      const key = keyOfSlide(index);
      if (key === null) return;
      const hit = cache.get(key);
      if (hit !== undefined) {
        remember(key, hit);
        opts.setThumb(key, hit);
        return;
      }
      if (failed.has(key)) {
        opts.setThumb(key, null);
        return;
      }
      if (pending?.key === key || queue.get(index) === key) return;
      queue.set(index, key);
      pump();
    },
    unwant(index) {
      queue.delete(index);
    },
    onMessage(data) {
      const p = pending;
      if (!p || disposed || !isObj(data) || data.type !== 'slide-thumb' || data.id !== p.id) return; // 頼んでいない id：無視（待ちは続く）
      // この id の応答は、1 回だけ：受けた時点で待ちを終える（2 回目は、上で捨てる）。中身が悪ければ、カードに戻す
      window.clearTimeout(p.timer);
      pending = null;
      const info = opts.getInfo();
      const r = info ? parseSlideThumb(data, p.id, info) : null;
      if (!r || r.png === null || r.slide !== p.slide) {
        fail(p.key);
        pump();
        return;
      }
      const png = r.png;
      const mine = epoch;
      pending = { ...p, timer: 0 }; // 読めるか確かめる間も、次の要求は出さない（同時に 1 つ）
      void decode(png).then(
        (ok) => {
          if (mine !== epoch || disposed) return;
          if (keyOfSlide(p.slide) !== p.key) {
            finish(); // 読み込み中に、内容・外観が変わった：古い絵を、入れない
            return;
          }
          if (ok) {
            remember(p.key, png);
            opts.setThumb(p.key, png);
          } else fail(p.key);
          finish();
        },
        () => {
          if (mine !== epoch || disposed) return;
          fail(p.key);
          finish();
        },
      );
    },
    reset() {
      epoch++;
      window.clearTimeout(pending?.timer);
      pending = null;
      queue.clear();
    },
    dispose() {
      this.reset();
      disposed = true;
    },
  };
}

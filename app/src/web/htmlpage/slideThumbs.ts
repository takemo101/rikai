// スライドの縮小図（サムネイル）の、親の側（F73・SL5）。親は、枠の DOM を読めない（`sandbox="allow-scripts"`・オリジンなし）：**枠に撮らせる**。
// `thumb-req { id, slide }` を、同時に 1 つだけ送り、枠（橋の `appframe-deck-bridge.ts`）が、対象のスライドだけを複製して PNG（480×270）にして、`slide-thumb` で返す。
// 枠が送れる値は非信頼：**親が出した id の・その枠からの・1 回だけ**の応答を受け（偽・古い・2 回目は捨てる）、`parseSlideThumb`（形・上限）→ 要求した `slide` との一致 → 画像として読めるか（`decodesThumb`）の順に確かめる。
// 撮れない（`png: null`・時間切れ〔`SLIDE_THUMB_MS`〕・検査に落ちる・読めない）は、**「題と番号のカード」に戻す**（`setThumb(key, null)`）：失敗を成功に見せない・同じ鍵を、撮り直し続けない。
// キャッシュ：鍵 `thumbKey`（版・外観・`id`・`hash`）。内容（`hash`）が変われば、鍵が変わり、撮り直す。メモリだけ（`SLIDE_THUMB_CACHE` 枚まで）。遅延：見えている行だけが `want` する（`unwant` で外せる）。
// **フルサイズ（`capture`：PowerPoint の書き出し。F75）**：同じ仕組みで、`size: 'full'`（1920×1080）を撮らせる。**要求は、縮小図と合わせて、同時に 1 つ**（枠が、撮っている最中の次の要求に `png: null` を返すため）：撮らせる順番は、フルサイズが先。
// 検査は、要求した `size` の表（`SLIDE_THUMB_SIZES`）で行う（長さの上限・寸法：フルサイズは、ちょうど 1920×1080）：枠（資料の JS）が、巨大な画像・別のスライド・別の大きさを返しても、受け取らない。
// 1 枚の時間切れは `SLIDE_FULL_MS`・結果は、キャッシュしない（1 度だけ撮る）。**「同じスライドか」は、`id` と外観で見る**（縮小図の鍵に入る `hash` は、見ない：読み込みの直後に、1 度、変わる〔最初の 1 枚が現在のスライドになると、文字の「見える」状態が変わる〕：それで、書き出しを失敗させない。資料の中身の更新は、版が変わる＝枠が作り直される〔`closed`〕）。中止（`AbortSignal`）：すぐ解く。枠は、撮り終えるまで、次の要求に答えられないので、撮っている最中の要求は、応答か時間切れまで、枠を「使用中」のままにする。
// 命令的（React の外）：1 つの枠につき 1 つ。書き込み先（`setThumb`）・送り先（`post`）は、呼ぶ側が渡す（本文は `store/slides.ts`・比べる画面は左右それぞれの置き場）。

import { snapshotId } from '../../shared/htmlapp-bridge';
import { parseSlideThumb } from '../../shared/htmlpage-bridge';
import {
  type CaptureResult,
  SLIDE_FULL_MS,
  SLIDE_THUMB_CACHE,
  SLIDE_THUMB_MS,
  SLIDE_THUMB_SIZES,
  type SlidesInfo,
  type SlideThumbSize,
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

/** PNG が、画像として読めて、寸法が `size` の表の中か（検査を通った文字列でも、読めない・巨大な寸法の PNG は、画像にしない）。縮小図：480×270 以下（長さの上限に収めるため、半分の大きさもある）・フルサイズ：ちょうど 1920×1080 */
export function decodesThumb(png: string, size: SlideThumbSize = 'thumb'): Promise<boolean> {
  const { w, h } = SLIDE_THUMB_SIZES[size];
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () =>
      resolve(
        size !== 'thumb'
          ? im.naturalWidth === w && im.naturalHeight === h
          : im.naturalWidth > 0 && im.naturalHeight > 0 && im.naturalWidth <= w && im.naturalHeight <= h,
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
  post: (msg: { type: 'thumb-req'; id: string; slide: number; size: SlideThumbSize }) => void;
  /** 画像として読めて、`size` の寸法か（既定：`decodesThumb`） */
  decode?: (png: string, size: SlideThumbSize) => Promise<boolean>;
}

export interface SlideThumbs {
  /** この行の縮小図が要る（見えている）：キャッシュにあれば、すぐ入れる。なければ、順番を待って、撮らせる */
  want(index: number): void;
  /** この行が見えなくなった：まだ頼んでいなければ、頼まない */
  unwant(index: number): void;
  /** フルサイズ（1920×1080）の PNG を、1 枚、撮らせる（PowerPoint の書き出し）。`index` 番のスライドが、`id` のスライドであること（違えば `changed`）。順番を待って、1 つずつ。キャッシュしない。`signal` が中止されたら、すぐ `aborted` で解く。
   * `text`：文字の実行（`runs`）も撮る（`size: 'full-text'`：画像は、文字を透明にして撮る。結果の `runs` は検査済み） */
  capture(index: number, id: string, signal?: AbortSignal, text?: boolean): Promise<CaptureResult>;
  /** 枠から届いたメッセージ（`slide-thumb`。ほかの `type` は、見ない） */
  onMessage(data: unknown): void;
  /** 枠を作り直した・一覧を捨てた：待ち・順番を、捨てる（覚えた縮小図は、残る） */
  reset(): void;
  dispose(): void;
}

/** フルサイズの要求 1 つ。`settled`：もう解いた（中止・結果）。撮っている最中に解いたものは、応答か時間切れまで、枠を使用中にしておく（結果は捨てる） */
interface FullReq {
  index: number;
  /** 文字の実行も撮る（`size: 'full-text'`：PowerPoint の「文字を編集できる」方式） */
  text: boolean;
  /** 撮ろうとしているスライドの `id`・外観（`getMode`）：撮り終えるまで、同じでなければ、`changed` */
  id: string;
  mode: string;
  settled: boolean;
  settle(r: CaptureResult): void;
}

interface Pending {
  id: string;
  slide: number;
  key: string;
  size: SlideThumbSize;
  /** `size` が `full`・`full-text` のときの、要求（縮小図は null） */
  full: FullReq | null;
  timer: number;
  /** 応答を受けて、画像として読めるか確かめている間：この id の、次の応答は、受けない（1 回だけ） */
  answered: boolean;
}

const isObj = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null;

export function createSlideThumbs(opts: ThumbsOptions): SlideThumbs {
  const decode = opts.decode ?? decodesThumb;
  const queue = new Map<number, string>(); // 順番待ち：slide → 鍵（入れた順）
  const fulls: FullReq[] = []; // フルサイズの順番待ち（縮小図より先に撮る）
  let pending: Pending | null = null;
  let seq = 0;
  let disposed = false;

  /** `index` のスライドが、いまも、`id` のスライドで、外観も同じか（フルサイズの要求の、同一性の確認） */
  const sameSlide = (f: Pick<FullReq, 'index' | 'id' | 'mode'>): boolean =>
    opts.getInfo()?.items[f.index]?.id === f.id && opts.getMode() === f.mode;
  const keyOfSlide = (i: number): string | null => {
    const it = opts.getInfo()?.items[i];
    return it ? thumbKey(opts.viewKey, opts.getMode(), it) : null;
  };
  const fail = (key: string): void => {
    failed.add(key);
    opts.setThumb(key, null);
  };

  /** 1 つ、枠へ送る（`pending` を置く。時間切れの印つき）。`full`：フルサイズの要求（なければ縮小図） */
  const send = (slide: number, key: string, full: FullReq | null): void => {
    const id = snapshotId(++seq);
    const size: SlideThumbSize = full ? (full.text ? 'full-text' : 'full') : 'thumb';
    const timer = window.setTimeout(
      () => {
        const p = pending;
        if (p?.id !== id) return;
        pending = null;
        if (p.full) p.full.settle({ ok: false, reason: 'timeout' });
        else fail(key); // 時間切れ：枠が応えない
        pump();
      },
      full ? SLIDE_FULL_MS : SLIDE_THUMB_MS,
    );
    pending = { id, slide, key, size, full, timer, answered: false };
    opts.post({ type: 'thumb-req', id, slide, size });
  };

  const pump = (): void => {
    if (pending || disposed) return;
    // フルサイズが先（書き出しの待ちが、縮小図の順番待ちで、延びない）
    for (let f = fulls.shift(); f; f = fulls.shift()) {
      if (f.settled) continue;
      if (!sameSlide(f)) {
        f.settle({ ok: false, reason: 'changed' }); // 順番を待つ間に、スライドの並び・外観が変わった
        continue;
      }
      send(f.index, keyOfSlide(f.index) ?? '', f);
      return;
    }
    for (const [slide, key] of queue) {
      queue.delete(slide);
      if (keyOfSlide(slide) !== key) continue; // 内容・外観が変わった：その鍵は、もう要らない（見ている側が、新しい鍵で、もう一度 want する）
      send(slide, key, null);
      return;
    }
  };

  const finish = (): void => {
    window.clearTimeout(pending?.timer);
    pending = null;
    pump();
  };

  /** 撮れなかった：縮小図はカードに戻す・フルサイズは、理由つきで解く（次の要求へ） */
  const miss = (p: Pending, reason: 'unavailable' | 'invalid' | 'changed'): void => {
    if (p.full) p.full.settle({ ok: false, reason });
    else fail(p.key);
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
    capture(index, id, signal, text = false) {
      return new Promise<CaptureResult>((resolve) => {
        const item = disposed ? undefined : opts.getInfo()?.items[index];
        if (!item) return resolve({ ok: false, reason: 'closed' });
        if (item.id !== id) return resolve({ ok: false, reason: 'changed' });
        if (signal?.aborted) return resolve({ ok: false, reason: 'aborted' });
        const onAbort = (): void => {
          f.settle({ ok: false, reason: 'aborted' });
          const at = fulls.indexOf(f);
          if (at >= 0) fulls.splice(at, 1);
        };
        const f: FullReq = {
          index,
          text,
          id,
          mode: opts.getMode(),
          settled: false,
          settle(r) {
            if (f.settled) return;
            f.settled = true;
            signal?.removeEventListener('abort', onAbort);
            resolve(r);
          },
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        fulls.push(f);
        pump();
      });
    },
    onMessage(data) {
      const p = pending;
      if (!p || disposed || p.answered || !isObj(data) || data.type !== 'slide-thumb' || data.id !== p.id) return; // 頼んでいない id・すでに答えた id：無視（待ちは続く）
      // この id の応答は、1 回だけ：受けた時点で、答え済みにする（2 回目は、上で捨てる）。中身が悪ければ、カードに戻す（フルサイズは、理由つきで失敗）。時計は、読めるか確かめる間も、動かし続ける
      if (p.full?.settled) {
        finish(); // 中止した要求の応答：捨てる（枠が空いたので、次へ）
        return;
      }
      const info = opts.getInfo();
      const r = info ? parseSlideThumb(data, p.id, info, p.size) : null;
      if (!r || r.png === null || r.slide !== p.slide) {
        miss(p, r && r.png === null && r.slide === p.slide ? 'unavailable' : 'invalid');
        finish();
        return;
      }
      const png = r.png;
      pending = { ...p, answered: true }; // 読めるか確かめる間も、次の要求は出さない（同時に 1 つ）
      void decode(png, p.size).then(
        (ok) => {
          if (pending?.id !== p.id || disposed) return; // 時間切れ・再読み込み・破棄で、すでに終わった
          if (p.full?.settled) {
            finish(); // 確かめる間に、中止された
            return;
          }
          if (p.full ? !sameSlide(p.full) : keyOfSlide(p.slide) !== p.key) {
            if (p.full) p.full.settle({ ok: false, reason: 'changed' });
            finish(); // 読み込み中に、内容・外観が変わった：古い絵を、入れない
            return;
          }
          if (ok) {
            if (p.full) p.full.settle(r.runs ? { ok: true, png, runs: r.runs } : { ok: true, png });
            else {
              remember(p.key, png);
              opts.setThumb(p.key, png);
            }
          } else miss(p, 'invalid');
          finish();
        },
        () => {
          if (pending?.id !== p.id || disposed) return;
          miss(p, 'invalid');
          finish();
        },
      );
    },
    reset() {
      window.clearTimeout(pending?.timer);
      pending?.full?.settle({ ok: false, reason: 'closed' });
      pending = null;
      queue.clear();
      for (const f of fulls.splice(0)) f.settle({ ok: false, reason: 'closed' });
    },
    dispose() {
      this.reset();
      disposed = true;
    },
  };
}

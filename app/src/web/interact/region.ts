// 本文の、好きな範囲（ビューポートの矩形）を選んだあと：基準のブロックと比率を決め、入力欄を開き、範囲の画像を作って添付する。
// 範囲は、**左上にあるブロック**（画像・図があれば、その最初の画像・図）の大きさに対する比率 `{x,y,w,h}`（左上が原点）で持つ。範囲がブロックの外へ出れば、0〜1 を超える。
// 範囲の画像：1 つの画像・図の中に収まるなら、元の解像度から切り出す（`cropMedia`）。そうでなければ、表示されている本文を複製して画像にする（`rasterRegion`）。どちらも `regionImage.ts`。
// 完全な HTML のページ（`PageKind` が `html`）の範囲は、基準のブロックを枠に問い、画像も枠に作らせる（`htmlpage/pageRegion.ts` の `finishPageRegion`。範囲のあとの入力欄・添付は、ここの `commentOnRegion`）。
// 画像にできなくても、位置だけで、コメントできる（トーストで知らせる）。

import { IMG_MAX_N } from '../../shared/image';
import type { Anchor, FrameMeta, Rect } from '../../shared/types';
import { blockAnchor, diagramLabel, frameOf, isDiagram } from '../doc/render/blocks';
import { appName } from '../htmlapp/appName';
import { $, $$ } from '../lib/dom';
import type { Box, Size } from '../lib/geom';
import { checkImage, readBase64 } from '../lib/image';
import { RANGE_TOO_SMALL, REGION_NO_BASE } from '../lib/messages';
import { getView } from '../lib/view';
import { COMPOSER_IMG_KEY } from '../store/slices/composer';
import { toast, useUi } from '../store/ui';
import { openComposer } from './compose';
import { isInsideFrame, overlaps, pickBase, ratioRect } from './geometry';
import { cropMedia, type RasterHooks, rasterRegion, UserError } from './regionImage';
import { regionLabel, regionTitle } from './selection';

/** 範囲の画像を作る部品（テストで、差し替える） */
export interface RegionDeps {
  /** 画像（base64）を、いまのトピックの assets/ に保存する。失敗（トーストを出した）なら null */
  attach: (slug: string, data: string) => Promise<{ name: string } | null>;
  /** `hooks.onFrameImages`：html-app の枠が、自分の見た目の画像を作って、範囲の画像に入った（F42） */
  raster?: (vr: Box, article: HTMLElement, hooks?: RasterHooks) => Promise<File | null>;
  crop?: (media: Element, rect: Rect, size?: Size) => Promise<File | null>;
}

export const textOfBlock = (blk: Element): string => {
  // 実行できる枠：見出しは、空（注意は、見える文字にしない：`htmlapp/appName.ts`）。枠の名前を、名前にする（道具の文字・ソースを、名前にしない）
  if (blk.classList.contains('htmlapp')) {
    const n = Number((blk as HTMLElement).dataset.n);
    return Number.isInteger(n) && n >= 0 ? appName(n) : '実行できる枠';
  }
  // <style>・<script> の中身（図の CSS など）・描いた数式（`.math-out`。文中の数式は、元の文字が、名前に入る）は、名前に入れない
  const plain = blk.cloneNode(true) as Element;
  for (const x of plain.querySelectorAll('style, script, .math-out')) x.remove();
  return (plain.textContent ?? '').replace(/\s+/g, ' ').trim();
};

/**
 * 範囲（ビューポートの矩形）を選び終えた。入力欄を開き、範囲の画像を、作って付ける（非同期）。
 * 本文に重なる所がない・小さすぎる・最新版でない、ときは、トーストを出して、何もしない。
 */
export function finishRegion(vr: Box, deps: RegionDeps): void {
  const article = $('#article');
  if (!article) return;
  const hits = $$('[data-bid]', article)
    .map((item) => ({ item, box: item.getBoundingClientRect() }))
    .filter((h) => overlaps(h.box, vr));
  const blk = pickBase(hits, vr);
  if (!blk) {
    toast(REGION_NO_BASE, true);
    return;
  }
  const frame = frameOf(blk);
  // html-app の枠の置き場（基準）は、画像・図ではない：切り出さず、枠自身に撮らせる（`rasterRegion`）
  const media = frame === blk || blk.classList.contains('htmlapp') ? null : frame;
  const fr = frame.getBoundingClientRect();
  const rect = ratioRect(vr, fr);
  if (!rect) {
    toast(RANGE_TOO_SMALL, true);
    return;
  }
  // 範囲が、1 つの画像・図の中に収まるなら、元の解像度から切り出す。そうでなければ、表示されている本文を、画像にする
  const ready = media !== null && (!(media instanceof HTMLImageElement) || media.naturalWidth > 0);
  const inside = media !== null && isInsideFrame(vr, fr, ready);
  const text = isDiagram(blk) ? diagramLabel(blk) : textOfBlock(blk);
  // 画像・図の外へ出る範囲は、画像の一部ではない
  const label = inside && media ? `${regionLabel(blk, media)}の一部` : regionTitle(text, blk.tagName.toLowerCase());
  // 画像にする作業は、入力欄を開く前に始める（入力中の強調が、画像に写らないように。スタイルを写す所までは、同期で終わる）
  const raster = deps.raster ?? rasterRegion;
  const crop = deps.crop ?? cropMedia;
  commentOnRegion(
    { ...blockAnchor(blk), label, rect },
    (hooks) => (inside && media ? crop(media, rect) : raster(vr, article, hooks)),
    deps,
  );
}

/**
 * 範囲の対象（`anchor`：ブロック＋比率＋名前）で、入力欄を開き、範囲の画像（`makeImage`）を作って付ける（本文の範囲選択と、個別表示の範囲選択が、共に使う：F25・F43）。
 * `makeImage` は、**入力欄を開く前**に呼ぶ（入力中の強調が、画像に写らないように）。`hooks.onFrameImages`：html-app の枠が、自分の見た目の画像を作って、範囲の画像に入った（F42）。
 * `frameMeta`：枠から取った情報（完全な HTML のページの範囲：枠の状態〔`rikai.state`〕。検査済み。F45）。下書きに持つ（本文には書かない）
 */
export function commentOnRegion(
  anchor: Anchor,
  makeImage: (hooks: RasterHooks) => Promise<File | null>,
  deps: RegionDeps,
  frameMeta?: FrameMeta,
): void {
  let compId = -1; // 入力欄（このあと開く）。枠の画像が入ったとき、その入力欄に、印を付ける
  const job = makeImage({ onFrameImages: () => useUi.getState().noteFrameImage(compId) });
  const comp = openComposer(anchor, frameMeta);
  compId = comp?.id ?? -1;
  if (!comp) {
    job.catch(() => {}); // 最新版でないとき、入力欄の起動が断った
    return;
  }
  // 画像にする（写真は 2 秒ほど、長い範囲はそれ以上かかる）間も、「アップロード中」にして、その間の送信を断る（画像が、送られずに消えないように）
  const ui = useUi.getState();
  ui.beginUpload(COMPOSER_IMG_KEY);
  job
    .then(async (file) => {
      // 画像にしている間に、入力欄をやめた・別の対象へ移ったなら、付けない
      if (!file || useUi.getState().composer?.id !== comp.id) return;
      await attachRegionImage(file, comp.id, deps);
    })
    .catch((e: unknown) =>
      toast(
        e instanceof UserError
          ? e.message
          : 'この範囲の画像を作れませんでした（このブラウザでは、できないことがあります）。位置だけで、コメントできます',
        true,
      ),
    )
    .finally(() => useUi.getState().endUpload(COMPOSER_IMG_KEY));
}

/** 切り出した画像を、入力欄（composerId）に付ける。付ける直前に、まだ同じ入力欄・同じトピックかを確かめる */
async function attachRegionImage(file: File, composerId: number, deps: RegionDeps): Promise<void> {
  const imgs = () => useUi.getState().drafts.imgs[COMPOSER_IMG_KEY] ?? [];
  const bad = checkImage(file, imgs().length);
  if (bad) {
    toast(bad.message, true);
    return;
  }
  const slug = getView()?.slug;
  if (!slug) return;
  const gen = useUi.getState().imgGen[COMPOSER_IMG_KEY] ?? 0;
  const r = await deps.attach(slug, await readBase64(file));
  const s = useUi.getState();
  // 終わるまでに、入力欄をやめた・送った・別のトピックへ移った、なら、この画像は、付けない（別の入力欄に、出ないように）
  if (!r || getView()?.slug !== slug || (s.imgGen[COMPOSER_IMG_KEY] ?? 0) !== gen || s.composer?.id !== composerId)
    return;
  if (imgs().length >= IMG_MAX_N || !s.addDraftImg(COMPOSER_IMG_KEY, r.name)) return;
  s.setComposerRegionImg(composerId, r.name); // 対象を選び直したとき、この画像だけを外すため
}

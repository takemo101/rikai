// 送る画像（F79）の合成（ブラウザの canvas）：元の画像（`/asset/<トピック>/<名前>`・同じオリジンなので、canvas は汚れない）に、未送信の印と番号の丸を重ねた PNG（`Blob`）を作る。**元の画像は、変えない**。
// 計画は純粋な `compositePlan.ts`（命令の配列）：ここは、それを canvas に描くだけ。印の形は、画面と同じ `d`（`new Path2D(d)`）。
// 大きさ：長い辺が、元の大きさと 1600px の小さい方。PNG が 5MB（`IMG_MAX_BYTES`）を超えたら、1200・800 と縮めて作り直す。それでも超える・画像を読めない・巨大な画像・canvas が使えない・PNG にできない：**成功に見える代用品にせず、`CompositeError` で、明示的に失敗させる**（呼ぶ側が、理由を見せる）。
// プレビュー（右のパネル・送るダイアログ）と、送る画像は、**同じ関数・同じキャッシュ**（`compositeFor`）：見せたものが、そのまま送られる。キーは `トピック|画像|印・番号`（印が変わると、別のもの）。
import { readBoard } from '../../../shared/board';
import { IMG_MAX_BYTES } from '../../../shared/image';
import { pageQuery, type TopicState, topicKey } from '../../api/queries';
import { queryClient } from '../../api/queryClient';
import { assetSrcOfRef } from '../../lib/assetUrl';
import { frameGrab } from '../video/frameGrab';
import { fpsOf } from '../video/timeAnchor';
import {
  COMPOSITE_SIDES,
  type CompositeEntry,
  type CompositePlan,
  compositePlan,
  compositeSize,
} from './compositePlan';
import { DRAW_TEXT } from './drawText';

/** サーバーが受ける画像の上限（`apply` の検査と同じ）：これを超える画像は、合成しない */
const SOURCE_MAX_SIDE = 6000;
const SOURCE_MAX_PIXELS = 24_000_000;

export class CompositeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CompositeError';
  }
}

export interface CompositeRequest {
  slug: string;
  /** 元の素材の名前（`assets/` の下。動画なら `video` がある） */
  image: string;
  entries: readonly CompositeEntry[];
  /** 動画だけ：元は、このコマ（fps は、ページの最新版のボードから） */
  video?: { page: string; coma: number };
}

const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", system-ui, sans-serif';

/** 計画を、canvas に描く（画像は、すでに、出力の大きさで描いてある） */
export function drawPlan(ctx: CanvasRenderingContext2D, plan: CompositePlan): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const o of plan.ops) {
    if (o.op === 'path') {
      const p = new Path2D(o.d);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = o.halo;
      if (o.haloFill) {
        ctx.fillStyle = '#ffffff';
        ctx.fill(p);
      }
      ctx.stroke(p);
      // canvas は lineWidth = 0 を無視して前の値（縁取りの太さ）のままにする：0 のときは stroke しない
      if (o.width > 0) {
        ctx.strokeStyle = o.stroke;
        ctx.lineWidth = o.width;
        ctx.stroke(p);
      }
      if (o.fill) {
        ctx.fillStyle = o.fill;
        ctx.fill(p);
      }
    } else if (o.op === 'note') {
      ctx.beginPath();
      ctx.roundRect(o.x, o.y, o.w, o.h, o.radius);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = Math.max(1, o.font * 0.08);
      ctx.stroke();
      ctx.fillStyle = '#18181b';
      ctx.font = `${o.font}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(o.text, o.x + o.pad, o.y + o.h / 2);
    } else {
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fillStyle = o.fill;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = o.ring;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${o.font}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(o.label, o.x, o.y + o.font * 0.04);
    }
  }
}

async function loadBitmap(slug: string, image: string): Promise<ImageBitmap> {
  let blob: Blob;
  try {
    const res = await fetch(assetSrcOfRef(slug, image));
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch {
    throw new CompositeError(DRAW_TEXT.errLoad(image));
  }
  try {
    return await createImageBitmap(blob);
  } catch {
    throw new CompositeError(DRAW_TEXT.errLoad(image));
  }
}

/** 動画の 1 コマを、元の大きさの画像にする */
async function loadVideoBitmap(slug: string, video: string, page: string, coma: number): Promise<ImageBitmap> {
  try {
    const version = queryClient.getQueryData<TopicState>(topicKey(slug))?.meta.pages[page]?.versions ?? 0;
    const board = readBoard(await queryClient.ensureQueryData(pageQuery(slug, page, version)));
    const fps = board?.frames.map((f) => fpsOf(f, video)).find((v) => v !== undefined);
    if (!fps) throw new Error('no fps');
    const shot = await frameGrab(slug, video, coma, fps, Number.POSITIVE_INFINITY, 'image/png');
    const img = new Image();
    img.src = shot.url;
    await img.decode();
    return await createImageBitmap(img);
  } catch {
    throw new CompositeError(DRAW_TEXT.errFrame(video, coma));
  }
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const { promise, resolve, reject } = Promise.withResolvers<Blob>();
  canvas.toBlob((b) => (b ? resolve(b) : reject(new CompositeError(DRAW_TEXT.errPng))), 'image/png');
  return promise;
}

/** 合成して、PNG にする。失敗は `CompositeError`（理由の文つき） */
export async function compositePng(req: CompositeRequest): Promise<Blob> {
  const bmp = req.video
    ? await loadVideoBitmap(req.slug, req.image, req.video.page, req.video.coma)
    : await loadBitmap(req.slug, req.image);
  try {
    if (Math.max(bmp.width, bmp.height) > SOURCE_MAX_SIDE || bmp.width * bmp.height > SOURCE_MAX_PIXELS)
      throw new CompositeError(DRAW_TEXT.errHuge(req.image));
    const tried = new Set<string>();
    for (const side of COMPOSITE_SIDES) {
      const { w, h } = compositeSize(bmp.width, bmp.height, side);
      if (tried.has(`${w}x${h}`)) continue;
      tried.add(`${w}x${h}`);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new CompositeError(DRAW_TEXT.errCanvas);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      drawPlan(ctx, compositePlan(w, h, req.entries));
      const png = await toPng(canvas);
      if (png.size <= IMG_MAX_BYTES) return png;
    }
    throw new CompositeError(DRAW_TEXT.errBig);
  } finally {
    bmp.close();
  }
}

// ---- 共有のキャッシュ（プレビューと送る画像が、同じ PNG） ----

const CACHE_MAX = 24;
const cache = new Map<string, Promise<Blob>>();

/** キャッシュのキー：トピック・素材・コマ・印と番号（同じなら、同じ PNG） */
export const compositeKey = (req: CompositeRequest): string =>
  `${req.slug}\0${req.image}\0${req.video?.coma ?? ''}\0${JSON.stringify(req.entries)}`;

/** 合成する（同じ要求は、同じ `Promise`：プレビューが見せた PNG を、そのまま送る）。失敗は、覚えない（もう一度、試せる） */
export function compositeFor(req: CompositeRequest): Promise<Blob> {
  const key = compositeKey(req);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = compositePng(req);
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  if (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return p;
}

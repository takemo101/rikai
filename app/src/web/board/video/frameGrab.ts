// 動画の 1 コマを、画像（`data:` の URL）にする（サムネイル・送る画像・書き出し）。画面の外の、消音の `<video>` 1 個を、順番待ちで使う（接続の節約）。
// 素材の名前は不変（同じ名前で中身は変わらない）なので、`slug/名前/コマ/大きさ/形式` でメモリに覚える（全体の文字数で打ち切る。失敗は覚えない）。
import { assetSrcOfRef } from '../../lib/assetUrl';

export interface FrameShot {
  url: string;
  w: number;
  h: number;
}

/** 覚える `data:` の URL の、文字数の合計の上限（古いものから捨てる） */
const CACHE_MAX_CHARS = 48 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

const cache = new Map<string, FrameShot>();
let cached = 0;
const pending = new Map<string, Promise<FrameShot>>();
let queue: Promise<unknown> = Promise.resolve();
let video: HTMLVideoElement | null = null;

function once(el: HTMLVideoElement, event: 'loadedmetadata' | 'seeked'): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error): void => {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener('error', failed);
      if (error) reject(error);
      else resolve();
    };
    const ok = (): void => done();
    const failed = (): void => done(new Error('video error'));
    const timer = setTimeout(() => done(new Error('video timeout')), TIMEOUT_MS);
    el.addEventListener(event, ok);
    el.addEventListener('error', failed);
  });
}

async function grab(src: string, time: number, maxSide: number, type: string): Promise<FrameShot> {
  if (!video) {
    video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
  }
  const v = video;
  if (v.getAttribute('src') !== src || v.error) {
    const loaded = once(v, 'loadedmetadata');
    v.src = src;
    await loaded;
  }
  const seeked = once(v, 'seeked');
  v.currentTime = time;
  await seeked;
  const scale = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
  return { url: canvas.toDataURL(type, 0.92), w: canvas.width, h: canvas.height };
}

function remember(key: string, shot: FrameShot): void {
  cache.set(key, shot);
  cached += shot.url.length;
  for (const [k, v] of cache) {
    if (cached <= CACHE_MAX_CHARS || k === key) break;
    cache.delete(k);
    cached -= v.url.length;
  }
}

/** `assets/<name>` の `frame` コマ目（0 始まり。`fps` はサーバーが付けた値）。`maxSide`：長い辺の上限（`Infinity`＝元の大きさ） */
export function frameGrab(
  slug: string,
  name: string,
  frame: number,
  fps: number,
  maxSide: number,
  type: 'image/jpeg' | 'image/png' = 'image/jpeg',
): Promise<FrameShot> {
  const key = `${slug}/${name}/${frame}/${maxSide}/${type}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const running = pending.get(key);
  if (running) return running;
  const job = queue.then(() => grab(assetSrcOfRef(slug, name), (frame + 0.5) / fps, maxSide, type));
  const result = job
    .then((shot) => {
      remember(key, shot);
      return shot;
    })
    .finally(() => {
      pending.delete(key);
      // 待ちがなくなったら、接続を放す
      if (pending.size === 0 && video) {
        video.removeAttribute('src');
        video.load();
      }
    });
  pending.set(key, result);
  queue = result.catch(() => undefined);
  return result;
}

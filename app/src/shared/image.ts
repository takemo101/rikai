// 画像の上限（画面とサーバーで同じ値）。添付の画像（F24）：形式・1 枚の大きさ・1 つの入力に付ける枚数。
// 最終の検査は、サーバー（`server/image.ts`：中身の先頭のバイトで形式を決める：`sniffImage`）。画面は、付ける前に、同じ値で、早く断る（`web/lib/image.ts`）。

/** 付けられる画像の形式（申告の MIME。サーバーは、中身の先頭のバイトで、改めて決める） */
export const IMG_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** 1 枚の上限（MB） */
export const IMG_MAX_MB = 5;
/** 1 枚の上限（バイト） */
export const IMG_MAX_BYTES = IMG_MAX_MB * 1024 * 1024;
/** 1 つのコメント・返信に付けられる枚数 */
export const IMG_MAX_N = 4;
/** 画面が作る画像（範囲の画像・html-app の枠の画像）の、長い辺の上限（px） */
export const IMG_OUT_MAX_SIDE = 2400;

/** 中身の先頭のバイトで決めた、画像の形式（拡張子の綴り） */
export type ImageExt = 'png' | 'jpg' | 'gif' | 'webp';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIG = [0xff, 0xd8, 0xff];
const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
const GIF87A = ascii('GIF87a');
const GIF89A = ascii('GIF89a');
const RIFF = ascii('RIFF');
const WEBP = ascii('WEBP');

const hasAt = (head: Uint8Array, at: number, sig: readonly number[]): boolean =>
  head.length >= at + sig.length && sig.every((b, i) => head[at + i] === b);

/**
 * 画像の形式を、中身の**先頭のバイト**で決める（申告・拡張子は信用しない）：PNG の 8 バイトの署名・JPEG `ff d8 ff`・`GIF87a`／`GIF89a`・`RIFF....WEBP`（12 バイトまで見る）。
 * **SVG・そのほかは null**（スクリプトを持てる SVG は、受けない）。サーバー（添付・ボードの画像）と書き出し（画面：読んだ画像の確かめ・書いた `data:` の確かめ）が、この 1 つを使う
 */
export function sniffImage(head: Uint8Array): ImageExt | null {
  if (hasAt(head, 0, PNG_SIG)) return 'png';
  if (hasAt(head, 0, JPEG_SIG)) return 'jpg';
  if (hasAt(head, 0, GIF87A) || hasAt(head, 0, GIF89A)) return 'gif';
  if (hasAt(head, 0, RIFF) && hasAt(head, 8, WEBP)) return 'webp';
  return null;
}

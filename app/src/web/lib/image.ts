// 画像を付ける前の検査と、読み込み（base64）。入力欄への貼り付け・ドラッグ・選択（`panel/useImageAttach.ts`）と、範囲の画像（`interact/regionImage.ts`）が、同じ検査を通す。書き出し（`doc/export/exportPage.ts`）・フォント（`lib/katexFonts.ts`）・PPTX・drawio・HTML ページの範囲の画像も、読み込みと base64 の変換を、ここから使う。
// 形式・大きさ・枚数の最終の検査は、サーバー（`server/image.ts`）。値は `shared/image.ts`。
import { IMG_MAX_BYTES, IMG_MAX_MB, IMG_MAX_N, IMG_TYPES } from '../../shared/image';

export interface ImageRejection {
  reason: 'type' | 'size' | 'count';
  message: string;
}

/** 付ける前の検査。`count`：すでに付けている枚数。通れば null */
export function checkImage(file: { type: string; size: number }, count: number): ImageRejection | null {
  if (!IMG_TYPES.includes(file.type))
    return { reason: 'type', message: '画像は、png・jpeg・gif・webp だけ付けられます' };
  if (file.size > IMG_MAX_BYTES) return { reason: 'size', message: `画像が大きすぎます（${IMG_MAX_MB}MB まで）` };
  if (count >= IMG_MAX_N) return { reason: 'count', message: `画像は ${IMG_MAX_N} 枚までです` };
  return null;
}

/** Blob を、data URL にする */
export function readDataUrl(blob: Blob): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error ?? new Error('画像を読めません'));
  r.readAsDataURL(blob);
  return promise;
}

/** ファイルを、base64（data URL の本体の部分）にする */
export async function readBase64(file: Blob): Promise<string> {
  return (await readDataUrl(file)).split(',')[1] ?? '';
}

/** base64 を、バイト列にする（base64 でなければ、`atob` が投げる） */
export const base64Bytes = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

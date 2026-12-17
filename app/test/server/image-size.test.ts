// 画像の大きさの読み取り（`server/imageSize.ts`）：実際の画像（PNG・JPEG〔EXIF つき〕・GIF・WebP の 3 形式）・寸法だけを偽った画像・壊れた画像（null）。形式の見分け（`sniffImage`：SVG は null）。画像は、作り物。
import { expect, test } from 'vitest';
import { type ImageSize, imageSize } from '../../src/server/imageSize';
import { sniffImage } from '../../src/shared/image';
import {
  gifOf,
  jpegOf,
  pngOf,
  REAL_GIF,
  REAL_JPEG_EXIF,
  REAL_JPEG_ODD,
  REAL_PNG,
  REAL_WEBP_ALPHA,
  REAL_WEBP_LOSSLESS,
  REAL_WEBP_LOSSY,
  SVG,
  webpOf,
} from '../support/board';

/** 呼ぶ側（`boardImages.ts`）と同じ：形式を先頭のバイトで決めてから、大きさを読む。形式が決まらなければ null */
const sizeOf = (b: Buffer): ImageSize | null => {
  const kind = sniffImage(b);
  return kind ? imageSize(b, kind) : null;
};

test('実際の画像（ツールで書き出したもの）：PNG・JPEG（EXIF つき・奇数の大きさ）・GIF・WebP（失われる・可逆・拡張＝透過）の、幅と高さを読む', () => {
  for (const [name, img] of Object.entries({
    REAL_PNG,
    REAL_JPEG_EXIF,
    REAL_JPEG_ODD,
    REAL_GIF,
    REAL_WEBP_LOSSY,
    REAL_WEBP_LOSSLESS,
    REAL_WEBP_ALPHA,
  }))
    expect(sizeOf(img.data), name).toEqual({ w: img.w, h: img.h });
  expect(sniffImage(REAL_PNG.data)).toBe('png');
  expect(sniffImage(REAL_JPEG_EXIF.data)).toBe('jpg');
  expect(sniffImage(REAL_GIF.data)).toBe('gif');
  expect(sniffImage(REAL_WEBP_LOSSY.data)).toBe('webp');
});

test('寸法だけを書いた画像（大きな値）：PNG・JPEG・GIF・WebP の 3 形式で、宣言のとおりに読む（展開しない）', () => {
  expect(sizeOf(pngOf(6000, 4000))).toEqual({ w: 6000, h: 4000 });
  expect(sizeOf(pngOf(4_000_000_000, 4_000_000_000))).toEqual({ w: 4_000_000_000, h: 4_000_000_000 });
  expect(sizeOf(jpegOf(1920, 1080))).toEqual({ w: 1920, h: 1080 });
  expect(sizeOf(jpegOf(65535, 65535))).toEqual({ w: 65535, h: 65535 });
  expect(sizeOf(gifOf(640, 480))).toEqual({ w: 640, h: 480 });
  expect(sizeOf(webpOf('lossy', 800, 600))).toEqual({ w: 800, h: 600 });
  expect(sizeOf(webpOf('lossless', 12345, 6789))).toEqual({ w: 12345, h: 6789 });
  expect(sizeOf(webpOf('ext', 16_000_000, 16_000_000))).toEqual({ w: 16_000_000, h: 16_000_000 });
});

test('JPEG：大きな APP（EXIF・ICC。1 MB）の後ろの SOF も読む。プログレッシブ（SOF2）も。SOF の前に SOS があれば null', () => {
  expect(sizeOf(jpegOf(300, 200, { app: 1_000_000 }))).toEqual({ w: 300, h: 200 });
  expect(sizeOf(jpegOf(300, 200, { sof: 0xc2 }))).toEqual({ w: 300, h: 200 });
  const sos = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]), jpegOf(300, 200).subarray(2)]);
  expect(sizeOf(sos)).toBeNull();
  // C4（ハフマン表）・C8・CC は、SOF ではない：読み飛ばして、次を探す
  const dht = Buffer.from([0xff, 0xc4, 0x00, 0x04, 0x00, 0x00]);
  expect(sizeOf(Buffer.concat([jpegOf(1, 1).subarray(0, 2), dht, jpegOf(50, 60).subarray(2)]))).toEqual({
    w: 50,
    h: 60,
  });
});

test('壊れた・途中で切れた・0 の画像は null（読めない：呼ぶ側が断る）', () => {
  const png = pngOf(10, 10);
  expect(sizeOf(png.subarray(0, 20))).toBeNull();
  expect(sizeOf(pngOf(0, 10))).toBeNull();
  expect(sizeOf(pngOf(10, 0))).toBeNull();
  const notIhdr = Buffer.from(png);
  notIhdr.write('IDAT', 12, 'latin1');
  expect(sizeOf(notIhdr)).toBeNull();
  expect(sizeOf(jpegOf(10, 10).subarray(0, 8))).toBeNull();
  expect(sizeOf(jpegOf(0, 10))).toBeNull();
  expect(sizeOf(gifOf(10, 10).subarray(0, 8))).toBeNull();
  expect(sizeOf(webpOf('lossy', 10, 10).subarray(0, 25))).toBeNull();
  const badStart = webpOf('lossy', 10, 10);
  badStart[23] = 0;
  expect(sizeOf(badStart)).toBeNull();
  const badSig = webpOf('lossless', 10, 10);
  badSig[20] = 0;
  expect(sizeOf(badSig)).toBeNull();
  expect(sizeOf(Buffer.alloc(0))).toBeNull();
  expect(sizeOf(Buffer.from('これは画像ではありません'))).toBeNull();
});

test('SVG（スクリプトつき）・HTML・テキストは、形式が決まらない（sniffImage は null）。拡張子では決めない', () => {
  expect(sniffImage(SVG)).toBeNull();
  expect(sniffImage(Buffer.from('<!doctype html><p>x'))).toBeNull();
  expect(sniffImage(Buffer.from('<?xml version="1.0"?><svg/>'))).toBeNull();
  expect(sniffImage(Buffer.alloc(0))).toBeNull();
  expect(sizeOf(SVG)).toBeNull();
});

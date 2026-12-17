// 画像の大きさ（幅・高さ）を、ファイルの中身から読む：PNG の IHDR・JPEG の SOF・WebP の VP8／VP8L／VP8X・GIF の画面記述。**ライブラリは足さない**（N5）。
// ボードの画像の検査（`server/boardImages.ts`）が、画素の爆弾（小さなファイルが、巨大な大きさを宣言する）を、画面・合成に持ち込まない前に、断るために使う。
// 形式の決定は、`image.ts` の `sniffImageExt`（先頭のバイト）。ここは、その形式の、大きさの置き場だけを読む：**宣言を読むだけで、画像を展開しない**。読めなければ null（呼ぶ側が、断る）。
export interface ImageSize {
  w: number;
  h: number;
}

const size = (w: number, h: number): ImageSize | null => (w > 0 && h > 0 ? { w, h } : null);

/** PNG：先頭の 8 バイトの署名のあと、最初のチャンクが IHDR（長さ 13・幅 4 バイト・高さ 4 バイト：ビッグエンディアン） */
function pngSize(b: Buffer): ImageSize | null {
  if (b.length < 24 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return size(b.readUInt32BE(16), b.readUInt32BE(20));
}

/** GIF：署名（6 バイト）のあと、論理画面の幅・高さ（各 2 バイト：リトルエンディアン） */
function gifSize(b: Buffer): ImageSize | null {
  return b.length < 10 ? null : size(b.readUInt16LE(6), b.readUInt16LE(8));
}

/**
 * JPEG：SOI のあと、マーカーを順にたどり、最初の SOF（C0〜CF のうち、C4・C8・CC を除く）の、高さ・幅（各 2 バイト）を読む。
 * APPn（EXIF・ICC）が大きくても、長さの分だけ飛ばす。SOS（画像データの始まり）までに SOF がなければ null
 */
function jpegSize(b: Buffer): ImageSize | null {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1] as number;
    if (marker === 0xff) {
      i += 1; // 詰め物
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // 長さを持たないマーカー
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI・SOS：SOF が、見つからなかった
    const len = b.readUInt16BE(i + 2);
    if (len < 2) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (sof) return i + 9 <= b.length ? size(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)) : null;
    i += 2 + len;
  }
  return null;
}

/** WebP：RIFF コンテナ。最初のチャンクが、`VP8 `（失われる圧縮）・`VP8L`（可逆）・`VP8X`（拡張：キャンバスの大きさ）のどれか */
function webpSize(b: Buffer): ImageSize | null {
  if (b.length < 30) return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') {
    // フレームタグ（3 バイト）・開始コード（9d 01 2a）・幅（14 ビット）・高さ（14 ビット）
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return size(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8X') return size(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  return null;
}

/** 画像（PNG・JPEG・GIF・WebP）の大きさ。形式は、中身の先頭で決める。どれでもない・読めない・0 は null */
export function imageSize(b: Buffer): ImageSize | null {
  if (b.length >= 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return pngSize(b);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegSize(b);
  if (b.length >= 6 && b.toString('latin1', 0, 3) === 'GIF') return gifSize(b);
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
    return webpSize(b);
  return null;
}

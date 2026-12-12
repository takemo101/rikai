// PNG（8 ビット・RGB／RGBA・インターレースなし）の読み取り：大きさ（IHDR）と、1 画素。e2e が、枠の画像（範囲のコメントに添えた画像）や、画面を写した画像の中身を、画素で確かめる。
import zlib from 'node:zlib';

export interface Png {
  width: number;
  height: number;
  /** (x, y) の画素 [r, g, b]（透明度は見ない） */
  pixel(x: number, y: number): [number, number, number];
}

/** `readPng` の戻り値：`pixel` に、透明度まで返す `at` を足した形（`Png` は、`pixel` だけの形：縮小した複製などが、同じ形で作れる） */
export interface ReadPng extends Png {
  /** (x, y) の画素 [r, g, b, a]（RGB の PNG は、a = 255） */
  at(x: number, y: number): [number, number, number, number];
}

export function readPng(png: Buffer): ReadPng {
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('PNG ではありません');
  let off = 8;
  let w = 0;
  let h = 0;
  let bpp = 0;
  const idat: Buffer[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || (data[9] !== 6 && data[9] !== 2) || data[12] !== 0) throw new Error('PNG の形が想定外');
      bpp = data[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? (out[y * stride + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (out[(y - 1) * stride + x - bpp] ?? 0) : 0;
      let v = raw[y * (stride + 1) + 1 + x] ?? 0;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return {
    width: w,
    height: h,
    pixel(px, py) {
      const i = py * stride + px * bpp;
      return [out[i] ?? 0, out[i + 1] ?? 0, out[i + 2] ?? 0];
    },
    at(px, py) {
      const i = py * stride + px * bpp;
      return [out[i] ?? 0, out[i + 1] ?? 0, out[i + 2] ?? 0, bpp === 4 ? (out[i + 3] ?? 0) : 255];
    },
  };
}

/** 色が近いか（各チャンネルの差が `tol` 以下） */
export const near = (p: [number, number, number], want: [number, number, number], tol = 24): boolean =>
  p.every((v, i) => Math.abs(v - (want[i] ?? 0)) <= tol);

// SKILL.md の eval（ボード）：AI が `assets/` に置いたことにする、作り物の画像。AI は、1 回の応答（ツールなし）で答えるので、画像を作れない：
// 書いた画像の名前（`image`）のうち、まだ `assets/` にないものを、この小さな画像で置いて、本物の `cmdApply`（画像の存在・形式・大きさ・画素数の検査）に流す。
// 中身は、名前から決まる単色（PNG）か、寸法だけを持つ最小の画像（JPEG・GIF・WebP）。作り物だけ：利用者の画像は、読まない。
import zlib from 'node:zlib';

const W = 64;
const H = 48;
const ext = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

/** `apply` が受ける名前の形（`assets/` の直下・png・jpg・jpeg・gif・webp）。これに合わない名前は、置かない（本物の `cmdApply` が断る） */
export const MOCK_IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(?:png|jpe?g|gif|webp)$/i;

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** 名前から決まる色の、単色の PNG（名前が違えば、中身も違う） */
function png(name: string): Buffer {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const rgb = [h & 255, (h >> 8) & 255, (h >> 16) & 255];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + W * 3);
  for (let x = 0; x < W; x++) Buffer.from(rgb).copy(row, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: H }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function jpeg(): Buffer {
  const sof = Buffer.alloc(19);
  sof.set([0xff, 0xc0], 0);
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(H, 5);
  sof.writeUInt16BE(W, 7);
  sof[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}

function gif(): Buffer {
  const b = Buffer.alloc(14);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(W, 6);
  b.writeUInt16LE(H, 8);
  b[13] = 0x3b;
  return b;
}

function webp(): Buffer {
  const p = Buffer.alloc(10);
  p[0] = 0x2f;
  p.writeUInt32LE((W - 1) | ((H - 1) << 14), 1);
  const head = Buffer.alloc(20);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(12 + p.length, 4);
  head.write('WEBP', 8, 'latin1');
  head.write('VP8L', 12, 'latin1');
  head.writeUInt32LE(p.length, 16);
  return Buffer.concat([head, p]);
}

/** 名前の拡張子に合う、作り物の画像（`MOCK_IMAGE_NAME` に合う名前だけ） */
export function mockImage(name: string): Buffer {
  const e = ext(name);
  if (e === 'png') return png(name);
  if (e === 'gif') return gif();
  if (e === 'webp') return webp();
  return jpeg();
}

/** `apply` の入力（AI が書いた JSON）の、ボードのフレームの `image` の名前：`revisions[].board`・`pages[].board` */
export function imageNamesIn(payload: unknown): string[] {
  const names: string[] = [];
  const obj = (v: unknown): Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const p = obj(payload);
  for (const list of [p.revisions, p.pages])
    for (const page of Array.isArray(list) ? list : []) {
      const frames = obj(obj(page).board).frames;
      for (const f of Array.isArray(frames) ? frames : []) {
        const image = obj(f).image;
        if (typeof image === 'string') names.push(image);
      }
    }
  return names;
}

// SKILL.md の eval（ボード）：AI が `assets/` に置いたことにする、作り物の画像。AI は、1 回の応答（ツールなし）で答えるので、画像を作れない：
// 書いた画像の名前（`image`）のうち、まだ `assets/` にないものを、この小さな画像で置いて、本物の `cmdApply`（画像の存在・形式・大きさ・画素数の検査）に流す。
// 中身は、名前から決まる単色（PNG）か、寸法だけを持つ最小の画像（JPEG・GIF・WebP）。作り物だけ：利用者の画像は、読まない。
import zlib from 'node:zlib';
import { M4A_HEAD, MP3_ID3 } from '../test/support/audio-fixtures';
import { silentWav, VIDEO_FIXTURES } from '../test/support/video-fixtures';

const W = 64;
const H = 48;
const ext = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

/** `apply` が受ける名前の形（`assets/` の直下の、画像・動画・音楽の拡張子）。これに合わない名前は、置かない（本物の `cmdApply` が断る） */
export const MOCK_MEDIA_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(?:png|jpe?g|gif|webp|mp4|mov|mp3|m4a|wav)$/i;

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

/** 動画：小さな H.264 に、名前を入れた `free` の箱を足す（名前が違えば、中身も違う） */
function video(name: string, mov: boolean): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + Buffer.byteLength(name), 0);
  head.write('free', 4, 'ascii');
  return Buffer.concat([(mov ? VIDEO_FIXTURES.movFile : VIDEO_FIXTURES.cfr24A).data, head, Buffer.from(name)]);
}

/** 名前の拡張子に合う、作り物の素材（`MOCK_MEDIA_NAME` に合う名前だけ） */
export function mockMedia(name: string): Buffer {
  const e = ext(name);
  if (e === 'png') return png(name);
  if (e === 'gif') return gif();
  if (e === 'webp') return webp();
  if (e === 'mp4' || e === 'mov') return video(name, e === 'mov');
  if (e === 'wav') return silentWav(1);
  if (e === 'mp3') return MP3_ID3;
  if (e === 'm4a') return M4A_HEAD;
  return jpeg();
}

/** `apply` の入力（AI が書いた JSON）の、ボードの素材の名前（`image`・`video`・`takes[].video`・`music`）：`revisions[].board`・`pages[].board` */
export function mediaNamesIn(payload: unknown): string[] {
  const names: string[] = [];
  const obj = (v: unknown): Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const add = (v: unknown): void => {
    if (typeof v === 'string') names.push(v);
  };
  const p = obj(payload);
  for (const list of [p.revisions, p.pages])
    for (const page of arr(list)) {
      const board = obj(obj(page).board);
      add(board.music);
      for (const f of arr(board.frames)) {
        add(obj(f).image);
        add(obj(f).video);
        for (const t of arr(obj(f).takes)) add(obj(t).video);
      }
    }
  return names;
}

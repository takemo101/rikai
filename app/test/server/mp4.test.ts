// `server/mp4.ts`：テスト素材が表どおり通る／断られること・非信頼の入力（途中で切れた・壊した・嘘の大きさや件数の箱）で、例外を投げず理由を返すこと。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Mp4Info, parseMp4 } from '../../src/server/mp4';
import { box, FTYP, type MovieOptions, moovBox, movie } from '../support/mp4-boxes';
import { VIDEO_FIXTURES } from '../support/video-fixtures';

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-mp4-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function withFd<T>(data: Uint8Array, run: (fd: number) => T): T {
  const file = path.join(dir, 'a.mp4');
  fs.writeFileSync(file, data);
  const fd = fs.openSync(file, 'r+');
  try {
    return run(fd);
  } finally {
    fs.closeSync(fd);
  }
}
const parse = (data: Uint8Array): Mp4Info | string => withFd(data, (fd) => parseMp4(fd, data.length));

test.each(Object.entries(VIDEO_FIXTURES))('素材 %s：期待どおりの情報か、理由', (_name, fx) => {
  const r = parse(fx.data);
  if (fx.expect) expect(r).toEqual(fx.expect);
  else expect(typeof r).toBe('string');
});

test('断る素材の理由は、何が違うかを言う', () => {
  expect(parse(VIDEO_FIXTURES.noEditList.data)).toMatch(/先頭のコマの表示時刻/);
  expect(parse(VIDEO_FIXTURES.vfr.data)).toMatch(/VFR/);
  expect(parse(VIDEO_FIXTURES.fragmented.data)).toMatch(/fragmented/);
  expect(parse(VIDEO_FIXTURES.hevc.data)).toMatch(/H\.264/);
});

test('通る素材の、すべての前方切り詰めは、例外を投げず理由を返す', () => {
  for (const [name, fx] of Object.entries(VIDEO_FIXTURES)) {
    if (!fx.expect) continue;
    const passed: number[] = [];
    withFd(fx.data, (fd) => {
      for (let size = 0; size < fx.data.length; size++) if (typeof parseMp4(fd, size) !== 'string') passed.push(size);
    });
    expect(passed, name).toEqual([]);
  }
});

test('通る素材の `moov` の 4 バイトを壊しても、例外を投げない（理由か、範囲内の値）', () => {
  for (const fx of [VIDEO_FIXTURES.cfr24A, VIDEO_FIXTURES.movFile]) {
    const moov = fx.data.indexOf('moov', 0, 'latin1') - 4;
    const end = moov + fx.data.readUInt32BE(moov);
    withFd(fx.data, (fd) => {
      const word = Buffer.alloc(4);
      for (let at = moov; at + 4 <= end; at++)
        for (const v of [0, 1, 7, 0x7fffffff, 0xffffffff]) {
          word.writeUInt32BE(v);
          fs.writeSync(fd, word, 0, 4, at);
          const r = parseMp4(fd, fx.data.length);
          if (typeof r !== 'string') {
            expect(r.frames).toBeGreaterThanOrEqual(2);
            expect(r.frames).toBeLessThanOrEqual(36_000);
            expect(r.fps).toBeGreaterThan(0);
            expect(r.w).toBeGreaterThanOrEqual(1);
          }
          fs.writeSync(fd, fx.data, at, 4, at);
        }
    });
  }
});

/** 2 コマずつ表示の順が入れ替わる ctts（48 コマ） */
const swapped = (first: number, second: number): [number, number][] =>
  Array.from({ length: 48 }, (_, i) => [1, i % 2 ? second : first]);

const OK: Mp4Info = { w: 128, h: 72, fps: 24, frames: 48 };

test.each<[string, MovieOptions, Mp4Info]>([
  ['基本', {}, OK],
  ['版 1 の tkhd・mdhd・elst', { version1: true, elst: [0] }, OK],
  ['回転', { rotate: true }, { ...OK, w: 72, h: 128 }],
  ['B フレームの並べ替え（ctts）と、elst の先頭合わせ', { ctts: swapped(3, 1), elst: [2] }, OK],
  ['負の差の ctts', { ctts: swapped(1, -1), elst: [0] }, OK],
  [
    'timescale の丸めで間隔が揺れる',
    {
      timescale: 600,
      stts: [
        [1, 21],
        [47, 20],
      ],
    },
    { ...OK, fps: 29.968119 },
  ],
])('組み立てた箱：%s は通る', (_name, o, want) => {
  expect(parse(movie(o))).toEqual(want);
});

test.each<[string, MovieOptions, RegExp]>([
  ['HEVC', { codec: 'hvc1' }, /H\.264/],
  ['映像トラックがない', { handler: 'soun' }, /映像のトラックがありません/],
  ['stts が空', { stts: [] }, /fragmented/],
  ['mvex がある', { moovExtra: [box('mvex')] }, /fragmented/],
  ['編集が 2 つ', { elst: [0, 0] }, /edit list/],
  ['空の編集', { elst: [-1] }, /edit list/],
  ['版 1 の空の編集', { version1: true, elst: [-1] }, /edit list/],
  ['先頭のずれ', { elst: [1] }, /表示時刻が 0/],
  [
    'コマの間隔が違う',
    {
      stts: [
        [24, 1],
        [24, 3],
      ],
    },
    /VFR/,
  ],
  ['時間が進まない', { stts: [[48, 0]] }, /VFR/],
  ['1 コマ', { stts: [[1, 1]] }, /2 つ以上/],
  ['コマが多すぎる', { stts: [[36_001, 1]] }, /36000/],
  [
    'コマの合計の嘘',
    {
      stts: [
        [0xffffffff, 1],
        [0xffffffff, 1],
      ],
    },
    /36000/,
  ],
  ['stts の件数の嘘', { lie: { stts: 0x20000000 } }, /読めません/],
  ['ctts の件数の嘘', { ctts: [[48, 0]], lie: { ctts: 0xffffffff } }, /読めません/],
  ['ctts の差が、コマより多い', { ctts: [[49, 0]] }, /読めません/],
  ['elst の件数の嘘', { elst: [0], lie: { elst: 0x10000000 } }, /読めません/],
  ['stsd の件数の嘘', { lie: { stsd: 2 } }, /読めません/],
  ['timescale が 0', { timescale: 0 }, /読めません/],
  ['大きさが 0', { w: 0 }, /読めません/],
])('組み立てた箱：%s は断る', (_name, o, reason) => {
  expect(parse(movie(o))).toMatch(reason);
});

/** 箱の大きさの欄を書き換える */
function resized(data: Buffer, type: string, size: number): Buffer {
  const out = Buffer.from(data);
  out.writeUInt32BE(size >>> 0, out.indexOf(type, 0, 'latin1') - 4);
  return out;
}

test('箱の大きさの境界：8 未満・親の残りを超える・64bit の大きさ・末尾まで（0）', () => {
  const base = movie();
  for (const [type, size] of [
    ['ftyp', 4],
    ['ftyp', 0xffffffff],
    ['moov', 7],
    ['trak', 0xffff],
    ['stsd', 3],
    ['stts', 0xffffff00],
  ] as const)
    expect(parse(resized(base, type, size)), `${type} ${size}`).toMatch(/読めません/);
  const large = (size: bigint): Buffer => {
    const head = Buffer.alloc(16);
    head.writeUInt32BE(1, 0);
    head.write('mdat', 4, 'latin1');
    head.writeBigUInt64BE(size, 8);
    return Buffer.concat([FTYP, moovBox(), head, Buffer.alloc(4)]);
  };
  expect(parse(large(20n))).toEqual(OK);
  expect(parse(large(12n))).toMatch(/読めません/);
  expect(parse(large(2n ** 63n))).toMatch(/読めません/);
  expect(parse(Buffer.concat([FTYP, moovBox(), Buffer.from('\0\0\0\0mdat', 'latin1'), Buffer.alloc(9)]))).toEqual(OK);
  expect(parse(Buffer.concat([movie(), Buffer.alloc(3)]))).toMatch(/読めません/);
});

test('moov か mdat がなければ断る', () => {
  expect(parse(Buffer.concat([FTYP, moovBox()]))).toMatch(/読めません/);
  expect(parse(Buffer.concat([FTYP, box('mdat', Buffer.alloc(4))]))).toMatch(/読めません/);
});

test('箱の数の上限（最上位・moov の中）', () => {
  const free = Array.from({ length: 1001 }, () => box('free'));
  expect(parse(Buffer.concat([...free, movie()]))).toMatch(/読めません/);
  expect(parse(movie({ moovExtra: free }))).toMatch(/読めません/);
});

test('16MiB を超える moov は、読み込まずに断る', () => {
  const size = 17 * 1024 * 1024;
  const head = Buffer.alloc(8);
  head.writeUInt32BE(size, 0);
  head.write('moov', 4, 'latin1');
  const r = withFd(head, (fd) => {
    fs.ftruncateSync(fd, size);
    return parseMp4(fd, size);
  });
  expect(r).toMatch(/moov が大きすぎます/);
});

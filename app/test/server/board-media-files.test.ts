// 動画ボードの素材の検査（`server/boardImages.ts`）：`apply`・`new` が、動画・音楽を検査して `asset` を付ける・1 件でも誤れば何も書かない・上限は読まずに断る・版（`rev`・`hist`）の引き継ぎ。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BOARD_MUSIC_MAX_BYTES, BOARD_VIDEO_MAX_BYTES, readBoard } from '../../src/shared/board';
import { M4A_HEAD, MP3_ID3, MP3_SYNC } from '../support/audio-fixtures';
import { pngOf, putAsset } from '../support/board';
import { silentWav, VIDEO_FIXTURES } from '../support/video-fixtures';
import { type Project, removeProject, tempProject, treeText } from './helpers';

const A = VIDEO_FIXTURES.cfr24A;
const B = VIDEO_FIXTURES.cfr24B;

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => {
  vi.restoreAllMocks();
  removeProject(p);
});

const assets = (): string => path.join(p.dir, '.rikai', 'bd', 'assets');
type Input = { music?: string; frames: (Record<string, unknown> & { id: unknown })[] };
/** `title` は必須なので、足す */
const titled = (board: Input) => ({ ...board, frames: board.frames.map((f) => ({ ...f, title: String(f.id) })) });
const create = (board: Input): void => {
  p.store.newTopic('bd', 'ボード', '試験', JSON.stringify(titled(board)), 'board');
};
const apply = (board: Input): void => {
  p.agent.cmdApply('bd', { revisions: [{ page: 'root', board: titled(board) }] });
};
const saved = (v: number) =>
  readBoard(fs.readFileSync(path.join(p.dir, '.rikai', 'bd', 'pages', 'root', `v${v}.board.json`), 'utf8'));
const put = (name: string, data: Uint8Array): string => putAsset(p, 'bd', name, data);
/** 中身を書かずに、大きさだけを持つファイル */
const sparse = (name: string, head: Uint8Array, size: number): void => {
  put(name, head);
  fs.truncateSync(path.join(assets(), name), size);
};

const video = (id: string, name: string, extra: object = {}) => ({ id, video: name, ...extra });

test('動画・テイク・静止画・音楽が混ざるボード：asset に大きさ・sha・rev・fps・コマ数が付き、音楽には付かない', () => {
  const board = {
    music: 'song.wav',
    frames: [
      video('a', 'a.mp4'),
      {
        id: 'b',
        takes: [
          { id: 'A', video: 'b.mov' },
          { id: 'B', video: 'rot.mp4' },
        ],
      },
      { id: 'c', image: 'c.png', sec: 2 },
    ],
  };
  create(board);
  put('a.mp4', A.data);
  put('b.mov', VIDEO_FIXTURES.movFile.data);
  put('rot.mp4', VIDEO_FIXTURES.rotated.data);
  put('c.png', pngOf(40, 30));
  put('song.wav', silentWav(1));
  apply(board);
  const b = saved(2);
  expect(b?.music).toBe('song.wav');
  const sha = /^[0-9a-f]{16}$/;
  expect(b?.frames[0]?.asset).toEqual({ ...A.expect, sha: expect.stringMatching(sha), rev: 1, hist: [] });
  expect(b?.frames[1]?.takes?.map((t) => [t.asset?.w, t.asset?.h, t.asset?.rev])).toEqual([
    [128, 72, 1],
    [72, 128, 1],
  ]);
  expect(b?.frames[2]?.asset).toMatchObject({ w: 40, h: 30, rev: 1 });
  expect(b?.frames[2]?.asset?.fps).toBeUndefined();
});

test('new：素材はまだなくてよい（asset なし）。ある動画は検査して asset を付け、不正なら 400 でトピックを作らない', () => {
  fs.mkdirSync(assets(), { recursive: true });
  put('a.mp4', A.data);
  create({ music: 'none.mp3', frames: [video('a', 'a.mp4'), video('b', 'none.mp4')] });
  expect(saved(1)?.frames.map((f) => f.asset?.frames)).toEqual([48, undefined]);

  removeProject(p);
  p = tempProject();
  fs.mkdirSync(assets(), { recursive: true });
  put('a.mp4', VIDEO_FIXTURES.hevc.data);
  expect(() => create({ frames: [video('a', 'a.mp4')] })).toThrow(/frames\[0\]\.video: .*H\.264.*ffmpeg.*（a\.mp4）/);
  expect(fs.existsSync(path.join(p.dir, '.rikai', 'bd', 'meta.json'))).toBe(false);
});

test('1 件でも誤れば、何も書かない。誤りは、すべて位置つきで集める', () => {
  const board = {
    music: 'm.mp3',
    frames: [
      video('a', 'a.mp4'),
      {
        id: 'b',
        takes: [
          { id: 'A', video: 'ok.mp4' },
          { id: 'B', video: 'vfr.mp4' },
        ],
      },
      video('c', 'text.mp4'),
      video('d', 'none.mp4'),
      video('e', 'link.mp4'),
    ],
  };
  create(board);
  put('a.mp4', VIDEO_FIXTURES.fragmented.data);
  put('ok.mp4', A.data);
  put('vfr.mp4', VIDEO_FIXTURES.vfr.data);
  put('text.mp4', Buffer.from('<html></html>'));
  fs.symlinkSync(path.join(assets(), 'ok.mp4'), path.join(assets(), 'link.mp4'));
  put('m.mp3', silentWav(1));
  const before = treeText(path.join(p.dir, '.rikai'), 'latin1');
  let message = '';
  try {
    apply(board);
  } catch (e) {
    message = (e as Error).message;
  }
  for (const want of [
    /frames\[0\]\.video: fragmented/,
    /frames\[1\]\.takes\[1\]\.video: コマの間隔/,
    /frames\[2\]\.video: MP4／MOV ではありません/,
    /frames\[3\]\.video: assets\/none\.mp4 がありません/,
    /frames\[4\]\.video: assets\/link\.mp4 は、ふつうのファイルではありません/,
    /board\.music: 音楽の形式が/,
  ])
    expect(message).toMatch(want);
  expect(message).not.toContain('ok.mp4）');
  expect(treeText(path.join(p.dir, '.rikai'), 'latin1')).toEqual(before);
});

test.each([
  ['a.mp3', MP3_ID3, true],
  ['a.mp3', MP3_SYNC, true],
  ['a.m4a', M4A_HEAD, true],
  ['a.wav', silentWav(0.1), true],
  ['a.mp3', Buffer.from([0xff, 0xf1, 0x50, 0x80]), false], // ADTS の AAC
  ['a.mp3', M4A_HEAD, false],
  ['a.m4a', MP3_ID3, false],
  ['a.wav', Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), false],
  ['a.wav', Buffer.alloc(0), false],
])('音楽 %s の先頭 %#：受ける＝%s', (name, data, ok) => {
  const board = { music: name, frames: [video('a', 'v.mp4')] };
  create(board);
  put('v.mp4', A.data);
  put(name, data);
  if (ok) apply(board);
  else expect(() => apply(board)).toThrow(/board\.music: 音楽の形式が/);
});

test('200MB を超える動画・30MB を超える音楽は、開かずに断る', () => {
  const board = { music: 'big.mp3', frames: [video('a', 'big.mp4')] };
  create(board);
  sparse('big.mp4', A.data, BOARD_VIDEO_MAX_BYTES + 1);
  sparse('big.mp3', MP3_ID3, BOARD_MUSIC_MAX_BYTES + 1);
  const open = vi.spyOn(fs, 'openSync');
  const read = vi.spyOn(fs, 'readFileSync');
  expect(() => apply(board)).toThrow(
    /board\.music: 30MB を超えています[\s\S]*frames\[0\]\.video: 200MB を超えています/,
  );
  const touched = [...open.mock.calls, ...read.mock.calls].map((c) => String(c[0])).filter((f) => f.includes('big.'));
  expect(touched).toEqual([]);
});

test('動画の合計が 1GB を超えたら、どれも読まずに断る', () => {
  const board = { frames: Array.from({ length: 6 }, (_, i) => video(`f${i}`, `v${i}.mp4`)) };
  create(board);
  for (let i = 0; i < 6; i++) sparse(`v${i}.mp4`, A.data, 180 * 1024 * 1024);
  const open = vi.spyOn(fs, 'openSync');
  expect(() => apply(board)).toThrow(/動画の合計が大きすぎます（1024MB まで）/);
  expect(open.mock.calls.map((c) => String(c[0])).filter((f) => f.endsWith('.mp4'))).toEqual([]);
});

test('同じ名前で中身が変わった動画は 400（大きいファイルも、全体を比べる）', () => {
  const board = { frames: [video('a', 'a.mp4')] };
  create(board);
  // moov が先頭の素材の後ろに、大きい箱を足して、1MiB の区切りを越えた所を変える
  const tail = Buffer.alloc(3 * 1024 * 1024);
  tail.writeUInt32BE(tail.length, 0);
  tail.write('free', 4, 'latin1');
  put('a.mp4', Buffer.concat([A.data, tail]));
  apply(board);
  tail[tail.length - 1] = 1;
  put('a.mp4', Buffer.concat([A.data, tail]));
  expect(() => apply(board)).toThrow(/frames\[0\]\.video: 前の版から、同じ名前で中身が変わっています/);
});

test('rev・hist：同じ素材は引き継ぎ、同じ枠の差し替えは rev＋1 で前を hist へ。テイクは id ごと', () => {
  const takes = (a: string, b: string) => ({
    frames: [
      {
        id: 't',
        takes: [
          { id: 'A', video: a },
          { id: 'B', video: b },
        ],
      },
    ],
  });
  create(takes('a.mp4', 'b.mp4'));
  put('a.mp4', A.data);
  put('b.mp4', B.data);
  apply(takes('a.mp4', 'b.mp4'));
  put('a2.mp4', VIDEO_FIXTURES.moovEnd.data);
  apply(takes('a2.mp4', 'b.mp4'));
  const [a, b] = saved(3)?.frames[0]?.takes ?? [];
  expect(a?.asset?.rev).toBe(2);
  expect(a?.asset?.hist).toEqual([{ video: 'a.mp4', ...A.expect, sha: expect.any(String), rev: 1 }]);
  expect(b?.asset).toMatchObject({ rev: 1, hist: [] });

  // テイクの順を入れ替えても、素材に rev・hist が付いてくる
  apply({
    frames: [
      {
        id: 't',
        takes: [
          { id: 'A', video: 'b.mp4' },
          { id: 'B', video: 'a2.mp4' },
        ],
      },
    ],
  });
  expect(saved(4)?.frames[0]?.takes?.map((t) => [t.video, t.asset?.rev, t.asset?.hist.length])).toEqual([
    ['b.mp4', 1, 0],
    ['a2.mp4', 2, 1],
  ]);
});

test('rev・hist：静止画 ↔ 動画の差し替えでも、rev＋1 で前の素材を hist に保つ。保存した版は、asset が読める', () => {
  create({ frames: [{ id: 'a', image: 'a.png' }] });
  put('a.png', pngOf(40, 30));
  apply({ frames: [{ id: 'a', image: 'a.png' }] });
  put('a.mp4', A.data);
  apply({ frames: [video('a', 'a.mp4')] });
  expect(saved(3)?.frames[0]?.asset).toMatchObject({ rev: 2, frames: 48, hist: [{ image: 'a.png', rev: 1, w: 40 }] });
  put('b.png', pngOf(20, 10));
  apply({ frames: [{ id: 'a', image: 'b.png' }] });
  expect(saved(4)?.frames[0]?.asset).toMatchObject({
    rev: 3,
    hist: [
      { video: 'a.mp4', rev: 2, frames: 48 },
      { image: 'a.png', rev: 1 },
    ],
  });
});

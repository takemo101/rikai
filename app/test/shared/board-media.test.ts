// 動画ボードの契約（F82〜F88）：`normBoard` の素材の指定・`slotsOf`／`shownSlot`・`timecode`・`stateChanged`・`lockedErrors`・位置と番号の時刻（`at`）。
import { expect, test } from 'vitest';
import {
  type Board,
  type BoardAsset,
  boardNo,
  boardRefOf,
  diffBoards,
  isFrameWide,
  locateBoard,
  normBoard,
  readBoard,
  serializeBoard,
} from '../../src/shared/board';
import { isVideoBoard, lockedErrors, shownSlot, stateChanged, timecode } from '../../src/shared/boardMedia';

const takes = [
  { id: 'A', video: 'assets/a.mp4' },
  { id: 'B', video: 'b.mov' },
];
const INPUT = {
  aspect: '16:9',
  music: 'assets/song.m4a',
  frames: [
    { id: 'drop', video: 'drop.mp4', title: '雫' },
    { id: 'signal', takes, title: '信号' },
    { id: 'stairs', image: 's.png', sec: 2.5, title: '階段' },
  ],
};
const norm = (raw: unknown): Board => {
  const errs: string[] = [];
  const b = normBoard(raw, 'board', errs);
  expect(errs).toEqual([]);
  return b as Board;
};
const errorsOf = (frame: Record<string, unknown>, over: Record<string, unknown> = {}): string => {
  const errs: string[] = [];
  expect(normBoard({ frames: [{ id: 'x', title: 't', ...frame }], ...over }, 'board', errs)).toBeNull();
  return errs.join('\n');
};

test('normBoard：music・video・takes・sec を受け、保存して読み直しても同じ。画像だけのボードは、動画ボードではない', () => {
  const b = norm(INPUT);
  expect(b.music).toBe('song.m4a');
  expect(b.frames[1]?.takes).toEqual([
    { id: 'A', video: 'a.mp4' },
    { id: 'B', video: 'b.mov' },
  ]);
  expect(b.frames[2]?.sec).toBe(2.5);
  expect(readBoard(serializeBoard(b))).toEqual(b);
  expect(isVideoBoard(b)).toBe(true);
  expect(isVideoBoard(norm({ frames: [{ id: 'a', image: 'a.png', title: 't' }] }))).toBe(false);
});

test('normBoard：素材の 2 つ指定・指定なし・テイク 1/3 個・テイクの id の重複・sec の範囲外と画像以外・拡張子違いを断る', () => {
  expect(errorsOf({ image: 'a.png', video: 'a.mp4' })).toContain('どれか 1 つだけ');
  expect(errorsOf({})).toContain('.image が必要です');
  expect(errorsOf({ takes: [takes[0]] })).toContain('2 つのテイク');
  expect(errorsOf({ takes: [...takes, { id: 'C', video: 'c.mp4' }] })).toContain('2 つのテイク');
  expect(errorsOf({ takes: [takes[0], { id: 'A', video: 'c.mp4' }] })).toContain('重複');
  for (const sec of [0.4, 60.1, 1.25, '3'])
    expect(errorsOf({ image: 'a.png', sec }), String(sec)).toContain('.sec は 0.5〜60');
  expect(errorsOf({ video: 'a.mp4', sec: 3 })).toContain('image のフレームだけ');
  expect(errorsOf({ image: 'a.mp4' })).toContain('名前が使えません');
  expect(errorsOf({ video: 'a.webm' })).toContain('mp4・mov だけ');
  expect(errorsOf({ image: 'a.png' }, { music: 'a.ogg' })).toContain('mp3・m4a・wav だけ');
});

const asset = (sha: string, over: Partial<BoardAsset> = {}): BoardAsset => ({
  w: 128,
  h: 72,
  sha: sha.repeat(16),
  rev: 1,
  fps: 24,
  frames: 48,
  hist: [],
  ...over,
});
const old = { video: 'a0.mp4', w: 128, h: 72, sha: '0'.repeat(16), rev: 1, fps: 24, frames: 24 };
const DERIVED: Board = {
  aspect: '16:9',
  frames: [
    {
      id: 'signal',
      title: '信号',
      takes: [
        { id: 'A', video: 'a.mp4', asset: asset('a', { rev: 2, hist: [old] }) },
        { id: 'B', video: 'b.mp4', asset: asset('b') },
      ],
    },
  ],
};
const SIGNAL = DERIVED.frames[0] as Board['frames'][number];

test('readBoard：動画の asset と hist（fps・frames）を読み直す', () => {
  expect(readBoard(serializeBoard(DERIVED))).toEqual(DERIVED);
});

test('shownSlot：選んだテイク・採用した素材（前の版も）。採用でなければ media は効かない', () => {
  expect(shownSlot(SIGNAL).name).toBe('a.mp4');
  expect(shownSlot(SIGNAL, { status: 'review', take: 'B' }).name).toBe('b.mp4');
  expect(shownSlot(SIGNAL, { status: 'review', take: 'gone' }).name).toBe('a.mp4');
  const adopted = shownSlot(SIGNAL, { status: 'adopted', take: 'A', media: 'a0.mp4' });
  expect([adopted.take, adopted.name, adopted.asset?.frames]).toEqual(['A', 'a0.mp4', 24]);
  expect(shownSlot(SIGNAL, { status: 'redo', take: 'B', media: 'a0.mp4' }).name).toBe('b.mp4');
});

test('timecode：mm:ss:ff。端数の fps でも、秒の最初のコマが 00', () => {
  expect(timecode(0, 24)).toBe('00:00:00');
  expect(timecode(60, 24)).toBe('00:02:12');
  expect(timecode(1500, 24)).toBe('01:02:12');
  expect([29, 30, 31].map((f) => timecode(f, 30000 / 1001))).toEqual(['00:00:29', '00:01:00', '00:01:01']);
});

test('stateChanged：sent がなければ「確認中・1 つ目のテイク」と比べる', () => {
  expect(stateChanged({ status: 'review' }, SIGNAL)).toBe(false);
  expect(stateChanged({ status: 'review', take: 'A' }, SIGNAL)).toBe(false);
  expect(stateChanged({ status: 'review', take: 'B' }, SIGNAL)).toBe(true);
  expect(stateChanged({ status: 'redo' }, SIGNAL)).toBe(true);
  const sent = { status: 'adopted' as const, media: 'a.mp4' };
  expect(stateChanged({ status: 'adopted', media: 'a.mp4', sent })).toBe(false);
  expect(stateChanged({ status: 'adopted', media: 'a0.mp4', sent })).toBe(true);
});

test('lockedErrors：固定中は、欠落と各項目の変更を断り、順番・change・他のフレームは通す', () => {
  const prev = norm(INPUT);
  const states = { drop: { status: 'adopted' as const }, stairs: { status: 'redo' as const } };
  const run = (frames: Board['frames']) => lockedErrors(prev, { ...prev, frames }, states, 'revisions[0].board');
  const [drop, signal, stairs] = prev.frames as [
    Board['frames'][number],
    Board['frames'][number],
    Board['frames'][number],
  ];
  expect(run([stairs, { ...drop, change: '順番' }, { ...signal, title: '別' }])).toEqual([]);
  expect(run([signal, stairs])).toEqual([
    expect.stringContaining('drop は、利用者が採用して固定しています。消せません'),
  ]);
  for (const [k, v] of Object.entries({ video: 'z.mp4', title: '別', caption: '説明', note: 'メモ' }))
    expect(run([{ ...drop, [k]: v }]), k).toEqual([expect.stringContaining(`${k} を変えられません`)]);
  const swapped = { ...signal, takes: [...(signal.takes ?? [])].reverse() };
  expect(lockedErrors(prev, { ...prev, frames: [drop, swapped] }, { signal: states.drop }, 'b')).toEqual([
    expect.stringContaining('takes を変えられません'),
  ]);
  // `constructor` という id でも、状態がなければ、固定ではない
  const c = { ...prev, frames: [{ ...drop, id: 'constructor' }] };
  expect(lockedErrors(c, { ...c, frames: [] }, {}, 'b')).toEqual([]);
});

test('時刻つきの位置：boardRefOf は素材と at を付け、番号に数え、フレーム全体ではない。locateBoard・diffBoards はテイクを見る', () => {
  const ref = boardRefOf(DERIVED, { frame: { id: 'signal', take: 'B' }, at: { from: 3 } });
  expect(ref).toEqual({
    frame: { id: 'signal', video: 'b.mp4', take: 'B', n: 1, title: '信号', rev: 1 },
    at: { from: 3 },
  });
  const anchor = { board: ref ?? undefined };
  expect(isFrameWide(anchor as never)).toBe(false);
  expect(boardNo([{ id: 't1', page: 'root', origin: 'user', anchor }], 'root', 'signal', 't1')).toBe(1);
  expect(locateBoard({ id: 'signal', video: 'b.mp4' }, DERIVED).state).toBe('same');
  expect(locateBoard({ id: 'signal', video: 'a0.mp4' }, DERIVED)).toMatchObject({ state: 'older', rev: 1 });
  const next: Board = {
    ...DERIVED,
    frames: [{ ...SIGNAL, takes: [SIGNAL.takes?.[0] as never, { id: 'B', video: 'b2.mp4' }] }],
  };
  expect(diffBoards(DERIVED, next).frames[0]).toMatchObject({ fields: ['takes'], imageChanged: true });
});

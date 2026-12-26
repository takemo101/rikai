// 動画ボード（F83〜F85）のサーバー側の規則：シーンの状態の表（`frameState`）・固定の検査と引き継ぎ（`apply`）・時刻つきコメントと送る画像（`comment`・`marks`・`submit` → `poll`）・`SCHEMA` 5。
// 動画の版は、素材の検査（`deriveBoard`）を通さず、`asset` を付けたファイルを直接置く。`apply` の版の検査は、`sec` を持つ静止画のボード（動画ボードの 1 種）で通す。作り物だけ。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { carryFrameStates } from '../../src/server/boardRules';
import type { HttpError } from '../../src/server/util';
import { type Board, normBoard, serializeBoard } from '../../src/shared/board';
import type { FeedbackItem, ThreadsFile } from '../../src/shared/types';
import { putAsset } from '../support/board';
import { solidPng } from '../support/png';
import { type Project, removeProject, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const sha = (c: string) => c.repeat(16);
const video = (c: string, over: Record<string, unknown> = {}) => ({
  w: 128,
  h: 72,
  sha: sha(c),
  rev: 1,
  fps: 24,
  frames: 48,
  hist: [],
  ...over,
});
const image = (c: string) => ({ w: 40, h: 30, sha: sha(c), rev: 1, hist: [] });

const VIDEO: Board = {
  aspect: '16:9',
  frames: [
    { id: 'drop', video: 'drop.mp4', title: '雫', asset: video('1') },
    {
      id: 'signal',
      takes: [
        { id: 'A', video: 'a.mp4', asset: video('2') },
        {
          id: 'B',
          video: 'b.mp4',
          asset: video('3', { rev: 2, hist: [{ video: 'b0.mp4', ...video('4'), hist: undefined }] }),
        },
      ],
      title: '信号',
    },
    { id: 'stairs', image: 's.png', sec: 3, title: '階段', asset: image('5') },
  ],
};

const dirOf = () => path.join(p.dir, '.rikai', 'demo');
const boardFile = (v: number) => path.join(dirOf(), 'pages', 'root', `v${v}.board.json`);
const metaNow = () => p.store.loadMeta('demo');
const threadsNow = (): ThreadsFile => p.store.loadThreads('demo');
/** 版 `v` を、`asset` を付けたまま直接置く（`meta.json` の版の数も合わせる） */
function putVersion(v: number, board: Board): void {
  fs.writeFileSync(boardFile(v), serializeBoard(board));
  const meta = metaNow();
  (meta.pages.root as { versions: number }).versions = v;
  fs.writeFileSync(path.join(dirOf(), 'meta.json'), JSON.stringify(meta));
}
function videoTopic(board: Board = VIDEO): void {
  p.store.newTopic('demo', '題', '試験', serializeBoard(board), 'board');
  putVersion(1, board);
}

const state = (req: Record<string, unknown>) =>
  p.actions.frameState({ topic: 'demo', page: 'root', version: metaNow().pages.root?.versions, ...req } as never);
const framesNow = () => threadsNow().frames?.root;
const unsent = () => p.store.topicState('demo').unsent;
const failure = (fn: () => unknown): [number, string] => {
  try {
    fn();
  } catch (e) {
    return [(e as HttpError).status, (e as HttpError).message];
  }
  throw new Error('投げるはず');
};

const BLANK = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };
const rect = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.1, 0.2],
    [0.4, 0.6],
  ],
};
const post = (board: Record<string, unknown>, text = 'x') =>
  p.actions.comment({
    topic: 'demo',
    page: 'root',
    version: metaNow().pages.root?.versions,
    anchor: { ...BLANK, board },
    text,
  } as never).thread;
const refOf = (id: string) => threadsNow().threads.find((t) => t.id === id)?.anchor?.board;
const attach = (c = 1): string =>
  p.actions.attach({ topic: 'demo', data: Buffer.from(solidPng(40, 30, [c, c, c])).toString('base64') }).name;
const poll = () => {
  const r = p.agent.peek('demo');
  if (r.status !== 'feedback') throw new Error(`feedback ではない: ${r.status}`);
  return r;
};

// ---- SCHEMA ----

test('SCHEMA 5 は動画ボードを書くトピックだけ：new（動画ボード）・apply（画像ボードが sec を持つ版になる）', () => {
  videoTopic();
  expect(metaNow().schema).toBe(5);

  const still = { frames: [{ id: 'a', image: 'a.png', title: 't' }] };
  p.store.newTopic('plain', '題', '試験', JSON.stringify(still), 'board');
  putAsset(p, 'plain', 'a.png', solidPng(40, 30, [1, 1, 1]));
  p.agent.cmdApply('plain', { revisions: [{ page: 'root', board: still }] });
  expect(p.store.loadMeta('plain').schema).toBe(4);
  p.agent.cmdApply('plain', { revisions: [{ page: 'root', board: { frames: [{ ...still.frames[0], sec: 2 }] } }] });
  expect(p.store.loadMeta('plain').schema).toBe(5);
});

// ---- frameState ----

test('frameState：採用は現在の素材を固定し、固定中はテイク・版を変えられない。外すと media は消え、戻すと何も残らない', () => {
  videoTopic();
  state({ frame: 'drop', status: 'adopted' });
  expect(framesNow()).toEqual({ drop: { status: 'adopted', media: 'drop.mp4' } });
  expect(unsent()).toBe(1);
  expect(p.store.topicState('demo').frames?.root?.drop?.status).toBe('adopted');
  state({ frame: 'drop', status: 'adopted', media: 'drop.mp4' }); // 同じ状態は通る

  state({ frame: 'signal', status: 'adopted', take: 'B', media: 'b0.mp4' }); // 前の版（hist）の素材も固定できる
  expect(framesNow()?.signal).toEqual({ status: 'adopted', take: 'B', media: 'b0.mp4' });
  for (const req of [
    { take: 'A' },
    { take: 'B', media: 'b.mp4' },
    { take: 'B' }, // media の省略は、現在の素材：固定した前の版から変わる
  ])
    expect(failure(() => state({ frame: 'signal', status: 'adopted', ...req }))).toEqual([
      409,
      '固定中はテイク・版を切り替えられません',
    ]);
  state({ frame: 'signal', status: 'redo', take: 'B' });
  expect(framesNow()?.signal).toEqual({ status: 'redo', take: 'B' });
  state({ frame: 'signal', status: 'review', take: 'A' }); // 1 つ目のテイクは省いて持つ＝既定と同じ
  state({ frame: 'drop', status: 'review' });
  expect(threadsNow()).not.toHaveProperty('frames');
  expect(unsent()).toBe(0);
});

test('frameState の 400・409：終了・古い版・フレーム・テイク・素材・状態・動画ボードでないページ', () => {
  videoTopic();
  const status = (req: Record<string, unknown>) => failure(() => state(req))[0];
  expect(status({ frame: 'nope', status: 'redo' })).toBe(400);
  expect(status({ frame: 'constructor', status: 'redo' })).toBe(400);
  expect(status({ frame: 'drop', status: 'done' })).toBe(400);
  expect(status({ frame: 'drop', status: 'redo', take: 'A' })).toBe(400);
  expect(status({ frame: 'signal', status: 'redo', take: 'C' })).toBe(400);
  expect(status({ frame: 'signal', status: 'adopted', media: 'b.mp4' })).toBe(400); // 選んだ枠（A）の素材ではない
  expect(status({ frame: 'drop', status: 'redo', version: 2 })).toBe(400);
  expect(status({ frame: 'drop', status: 'redo', page: 'constructor' })).toBe(400);
  expect(threadsNow()).not.toHaveProperty('frames');

  putVersion(2, { aspect: '4:3', frames: [{ id: 'drop', image: 'a.png', title: 't' }] });
  expect(failure(() => state({ frame: 'drop', status: 'redo' }))[1]).toBe('root は、動画ボードのページではありません');

  p.actions.end({ topic: 'demo' });
  expect(status({ frame: 'drop', status: 'redo' })).toBe(409);
});

// ---- コメント ----

test('時刻つきコメント：コマの範囲・画像は時刻を持てない・動画への印は at が必須・mark は区間と印があって from と違うときだけ', () => {
  videoTopic();
  const drop = { id: 'drop', video: 'drop.mp4' };
  const error = (board: Record<string, unknown>) => failure(() => post(board))[1];
  expect(error({ frame: drop, at: { from: 48 } })).toContain('0 以上 48 未満');
  expect(error({ frame: drop, at: { from: 0, to: 48 } })).toContain('0 以上 48 未満');
  expect(error({ frame: drop, at: { from: 3, to: 3 } })).toContain('anchor.board.at が不正');
  expect(error({ frame: drop, at: { from: -1 } })).toContain('anchor.board.at が不正');
  expect(error({ frame: drop, at: { from: 3, mark: 4 }, marks: [rect] })).toContain('anchor.board.at が不正');
  expect(error({ frame: drop, marks: [rect] })).toContain('anchor.board.at が必要');
  expect(error({ frame: { id: 'stairs', image: 's.png' }, at: { from: 0 } })).toContain('動画のコメントにだけ');
  expect(error({ frame: { id: 'signal', video: 'b.mp4', take: 'A' } })).toContain('最新の動画に付けてください');
  expect(error({ frame: { id: 'drop', video: 'drop.mp4', image: 's.png' } })).toContain('どちらか 1 つ');
  expect(threadsNow().threads).toEqual([]);

  const t = post({ frame: { id: 'signal', video: 'b.mp4', take: 'B' }, at: { from: 10, to: 20, mark: 12 } });
  expect(refOf(t)).toEqual({
    frame: { id: 'signal', video: 'b.mp4', take: 'B', n: 2, title: '信号', rev: 2 },
    at: { from: 10, to: 20 },
  });
  const same = post({ frame: drop, at: { from: 5, to: 9, mark: 5 }, marks: [rect] });
  expect(refOf(same)?.at).toEqual({ from: 5, to: 9 });
});

test('印の上限は「素材＋コマ」ごと。marks は at を保ち、印を消すと mark も消える', () => {
  videoTopic();
  const drop = { id: 'drop', video: 'drop.mp4' };
  const many = Array.from({ length: 12 }, () => rect);
  for (let i = 0; i < 5; i++) post({ frame: drop, at: { from: 7 }, marks: many });
  expect(failure(() => post({ frame: drop, at: { from: 7 }, marks: [rect] }))[1]).toContain(
    'このコマへの印は、60 個まで',
  );
  const t = post({ frame: drop, at: { from: 7, to: 9, mark: 8 }, marks: [rect] }); // 別のコマは別の数え
  expect(refOf(t)?.at).toEqual({ from: 7, to: 9, mark: 8 });
  p.actions.marks({ topic: 'demo', thread: t, marks: [rect, rect] });
  expect(refOf(t)).toMatchObject({ at: { from: 7, to: 9, mark: 8 }, marks: [{}, {}] });
  p.actions.marks({ topic: 'demo', thread: t, marks: [] });
  expect(refOf(t)?.at).toEqual({ from: 7, to: 9 });
  expect(failure(() => p.actions.marks({ topic: 'demo', thread: t, marks: many }))[1]).toContain('60 個まで'); // 印が from のコマに移る
});

// ---- submit → poll ----

test('submit → poll：時刻・composite／still・olderVideo・states・locked（設計 1.7 の形）。送ると未送信は 0', () => {
  videoTopic();
  const drop = { id: 'drop', video: 'drop.mp4' };
  const signal = { id: 'signal', video: 'b.mp4', take: 'B' };
  const marked = post({ frame: signal, at: { from: 24, to: 47, mark: 36 }, marks: [rect] });
  const same = post({ frame: signal, at: { from: 36 } }); // 同じコマ：同じ合成画像
  const stilled = post({ frame: drop, at: { from: 1 } });
  state({ frame: 'drop', status: 'adopted' });
  state({ frame: 'signal', status: 'redo', take: 'B' });
  expect(unsent()).toBe(5);
  const [a, b] = [attach(1), attach(2)];
  const of36 = { page: 'root', frame: 'signal', video: 'b.mp4', at: 36, composite: a };
  const bad = (board: Record<string, unknown>) =>
    failure(() => p.actions.submit({ topic: 'demo', boards: [board] } as never))[1];
  expect(bad({ ...of36, at: 24 })).toBe('送る画像が、送るコメントと合いません（root・signal）');
  expect(bad({ ...of36, at: undefined })).toContain('{ page, frame, video, at, composite }');
  expect(bad({ page: 'root', frame: 'stairs', image: 's.png', at: 0, composite: a })).toContain(
    '{ page, frame, image, composite }',
  );
  p.actions.submit({
    topic: 'demo',
    boards: [of36, { page: 'root', frame: 'drop', video: 'drop.mp4', at: 1, composite: b }],
  } as never);
  expect(unsent()).toBe(0);

  const r = poll();
  const board = (id: string) => (r.items as FeedbackItem[]).find((i) => i.thread === id)?.anchor?.board;
  const assets = path.join(dirOf(), 'assets');
  expect(Object.keys(board(marked) ?? {})).toEqual(['frame', 'at', 'time', 'no', 'composite', 'marks']);
  expect(board(marked)).toMatchObject({
    at: { from: 24, to: 47, mark: 36 },
    time: { from: '00:01:00', to: '00:01:23', mark: '00:01:12', fromSec: 1, toSec: 1.958, fps: 24 },
    no: 1,
    composite: path.join(assets, a),
  });
  expect(board(same)).toMatchObject({ no: 2, composite: path.join(assets, a) });
  expect(board(same)).not.toHaveProperty('still');
  expect(board(stilled)).toMatchObject({ still: path.join(assets, b), time: { from: '00:00:01', fromSec: 0.042 } });
  expect(board(stilled)).not.toHaveProperty('composite');
  expect(r.states).toEqual([
    { page: 'root', frame: 'drop', n: 1, title: '雫', status: { from: 'review', to: 'adopted' }, video: 'drop.mp4' },
    {
      page: 'root',
      frame: 'signal',
      n: 2,
      title: '信号',
      status: { from: 'review', to: 'redo' },
      take: { from: 'A', to: 'B' },
      video: 'b.mp4',
    },
  ]);
  expect(r.locked).toEqual([{ page: 'root', frame: 'drop', n: 1, title: '雫', video: 'drop.mp4' }]);

  // 状態だけでも送れる（pages に載る）。変わらないシーンは states に出ないが、固定中は毎回 locked に出る
  p.agent.cmdApply('demo', {});
  expect(failure(() => p.actions.submit({ topic: 'demo' }))[1]).toBe('送るコメントがありません');
  state({ frame: 'signal', status: 'review', take: 'B' });
  p.actions.submit({ topic: 'demo' });
  const next = poll();
  expect(next.items).toEqual([]);
  expect(next.pages.root?.version).toBe(1);
  expect(next.states).toEqual([
    { page: 'root', frame: 'signal', n: 2, title: '信号', status: { from: 'redo', to: 'review' }, video: 'b.mp4' },
  ]);
  expect(next.locked?.map((l) => l.frame)).toEqual(['drop']);
});

test('poll：版が進んで動画が差し替わったコメントは olderVideo。時刻は付けた版の fps で出す', () => {
  videoTopic();
  const t = post({ frame: { id: 'drop', video: 'drop.mp4' }, at: { from: 24 } });
  const frames = VIDEO.frames.map((f) =>
    f.id === 'drop' ? { ...f, video: 'drop2.mp4', asset: video('6', { rev: 2, fps: 30 }) } : f,
  );
  putVersion(2, { ...VIDEO, frames });
  p.actions.submit({ topic: 'demo' });
  expect((poll().items as FeedbackItem[]).find((i) => i.thread === t)?.anchor?.board).toMatchObject({
    olderVideo: true,
    time: { from: '00:01:00', fps: 24 },
  });
});

// ---- apply ----

const STILLS = {
  frames: ['a', 'b', 'c'].map((id) => ({ id, image: `${id}.png`, sec: 2, title: id, caption: '説明' })),
};
function stillTopic(): void {
  p.store.newTopic('demo', '題', '試験', JSON.stringify(STILLS), 'board');
  ['a', 'b', 'c', 'a2', 'b2'].forEach((n, i) => {
    putAsset(p, 'demo', `${n}.png`, solidPng(40, 30, [i, i, i]));
  });
  p.agent.cmdApply('demo', { revisions: [{ page: 'root', board: STILLS }] }); // v2
}
const revise = (frames: unknown[]) => p.agent.cmdApply('demo', { revisions: [{ page: 'root', board: { frames } }] });

test('apply：固定中のシーンは消せず、素材・sec・題・説明を変えられない（何も書かない）。順番・change・他のシーンは通り、commented は locked', () => {
  stillTopic();
  state({ frame: 'b', status: 'adopted' });
  const t = post({ frame: { id: 'b', image: 'b.png' } });
  const [a, b, c] = STILLS.frames as [object, object, object];
  expect(failure(() => revise([a, c]))[1]).toBe(
    'revisions[0].board.frames: b は、利用者が採用して固定しています。消せません（前の版のまま書いてください）',
  );
  for (const [key, over] of Object.entries({
    image: { image: 'b2.png' },
    sec: { sec: 4 },
    title: { title: '別' },
    caption: { caption: '別' },
    note: { note: '足す' },
  }))
    expect(failure(() => revise([a, { ...b, ...over }, c]))).toEqual([
      400,
      `revisions[0].board.frames[1]（b）は、利用者が採用して固定しています。${key} を変えられません（前の版のまま書いてください）`,
    ]);
  expect(metaNow().pages.root?.versions).toBe(2);
  const r = revise([c, { ...b, change: '順番' }, { ...a, image: 'a2.png' }]);
  expect(r.board?.[0]?.commented).toEqual([{ thread: t, frame: 'b', state: 'locked' }]);
  expect(framesNow()?.b).toEqual({ status: 'adopted', media: 'b.png' });
});

test('apply：「作り直し」のシーンに新しい素材が来たら確認中に戻り（送った状態も）、消えたシーンの状態は消える', () => {
  stillTopic();
  state({ frame: 'a', status: 'redo' });
  state({ frame: 'b', status: 'redo' });
  state({ frame: 'c', status: 'redo' });
  p.actions.submit({ topic: 'demo' });
  const [a, b] = STILLS.frames as [object, object];
  revise([
    { ...a, image: 'a2.png' },
    { ...b, title: '題だけ' },
  ]);
  expect(framesNow()).toEqual({ b: { status: 'redo', sent: { status: 'redo' } } });
  expect(unsent()).toBe(0);
});

test('版の引き継ぎ：選んだテイクは順番が変わっても同じ id を指し、消えたら外れる', () => {
  const takes = (...ids: string[]): Board => {
    const board = normBoard(
      { frames: [{ id: 's', takes: ids.map((id) => ({ id, video: `${id}.mp4` })), title: 't' }] },
      'board',
      [],
    );
    return board as Board;
  };
  const th: ThreadsFile = {
    seq: 0,
    threads: [],
    frames: { root: { s: { status: 'review', sent: { status: 'redo', take: 'B' } } } },
  };
  carryFrameStates(th, 'root', takes('A', 'B'), takes('B', 'A')); // 選択は A（省略）・送ったのは B
  expect(th.frames?.root?.s).toEqual({ status: 'review', take: 'A', sent: { status: 'redo' } });
  carryFrameStates(th, 'root', takes('B', 'A'), takes('B', 'C')); // A が消えた
  expect(th.frames?.root?.s).toEqual({ status: 'review', sent: { status: 'redo' } });
});

test('AI の threads[].anchor.board：動画への印は at が必須・コマとテイクは最新版のもの。poll に時刻が出る形で保存する', () => {
  videoTopic();
  const thread = (board: unknown) =>
    p.agent.cmdApply('demo', { threads: [{ page: 'root', body: 'ここですか', anchor: { board } }] });
  const marks = [{ kind: 'pin', points: [[0.5, 0.5]], text: '確認' }];
  const error = (board: unknown) => failure(() => thread(board))[1];
  expect(error({ frame: { id: 'drop' }, marks })).toBe(
    'threads[0].anchor.board.at が必要です（動画への印は、コマを指定します）',
  );
  expect(error({ frame: { id: 'drop' }, at: { from: 48 } })).toContain('0 以上 48 未満');
  expect(error({ frame: { id: 'signal', take: 'C' } })).toContain('.frame.take が存在しない');
  expect(error({ frame: { id: 'stairs' }, at: { from: 0 } })).toContain('動画のコメントにだけ');
  expect(error({ frame: { id: 'drop' }, at: { from: 1, sec: 2 } })).toContain('at.sec は使えません');
  const [id] = thread({ frame: { id: 'signal', take: 'B' }, at: { from: 2 }, marks }).newThreads;
  expect(refOf(id as string)).toMatchObject({
    frame: { id: 'signal', video: 'b.mp4', take: 'B', n: 2, rev: 2 },
    at: { from: 2 },
  });
});

// references/board.md・poll-output.md の例（AI が、そのまま真似る入力と、受け取る出力）を、本物の `new`・`apply`・`pull` に流す：入力の形を変えたとき、例だけが古くならないように（AGENTS.md：サンプルの入力を流して確かめる）。
// 作り物のボード（初回オンボーディング）・作り物の小さな画像・作り物のコメントだけを使い、一時のディレクトリで動かす（利用者の .rikai には触れない）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, test } from 'vitest';
import { createActions } from '../../src/server/actions';
import { createAgent } from '../../src/server/agent';
import { createStore } from '../../src/server/store';
import { M4A_HEAD } from '../support/audio-fixtures';
import { solidPng } from '../support/png';
import { VIDEO_FIXTURES as V } from '../support/video-fixtures';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'rikai');
const read = (file: string): string => fs.readFileSync(path.join(SKILL_DIR, file), 'utf8');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** `from` より後ろの、`opener` で始まるコードブロックの中身 */
function fenced(md: string, opener: RegExp, from = 0): string {
  const at = md.slice(from).search(opener);
  assert.ok(at >= 0, `例が見つからない: ${opener}`);
  const body = /^[^\n]*\n([\s\S]*?)\n(?:`{3,}|JSON)\s*$/m.exec(md.slice(from + at));
  assert.ok(body, `例の終わりが見つからない: ${opener}`);
  return body[1] as string;
}

const BOARD_MD = read('references/board.md');
const NEW_INPUT = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(BOARD_MD)?.[1] as string;

const blank = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '' };
const at = (id: string, image: string, label: string, marks?: unknown[]) => ({
  ...blank,
  label,
  board: { frame: { id, image }, ...(marks ? { marks } : {}) },
});
const png = (rgb: [number, number, number]): string => Buffer.from(solidPng(40, 30, rgb)).toString('base64');

/** `new` の例のボードに、作り物の画像を置いて版 2 にし、3 つのコメント（四角と付箋・ペン・ラベル）を送ったところ（スレッドは `t1`・`t3`・`t5`） */
function submitted() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-example-'));
  dirs.push(dir);
  const store = createStore(dir);
  const actions = createActions(store, {});
  const agent = createAgent(store);
  store.newTopic('onboarding', '初回オンボーディング', '作り物の資料', NEW_INPUT, 'board');
  const assets = path.join(dir, '.rikai', 'onboarding', 'assets');
  const put = (name: string, n: number): void => fs.writeFileSync(path.join(assets, name), solidPng(40, 30, [n, n, n]));
  put('onb-01-splash.png', 10);
  put('onb-02-account.png', 40);
  put('onb-03-notify.png', 70);
  put('onb-03-notify-v2.png', 100);
  agent.cmdApply('onboarding', { revisions: [{ page: 'root', board: JSON.parse(NEW_INPUT) }] });
  return { dir, assets, put, store, actions, agent };
}

type Seed = ReturnType<typeof submitted>;

const rect = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.31, 0.56],
    [0.69, 0.69],
  ],
};
const pin = { kind: 'pin', color: 'blue', width: 2, points: [[0.5, 0.74]], text: '理由を先に' };

function round1(s: Seed): void {
  const comment = (anchor: unknown, text: string) =>
    s.actions.comment({ topic: 'onboarding', page: 'root', version: 2, anchor, text } as never);
  comment(
    at('notify', 'onb-03-notify.png', 'フレーム 3：通知の許可', [rect, pin]),
    '「許可する」だけだと、なぜ許可が要るか分からない。ボタンの前に、理由を見せたい。',
  );
  const pen = {
    kind: 'pen',
    color: 'green',
    width: 1,
    points: Array.from({ length: 20 }, (_, i) => [0.2 + i * 0.03, 0.5 + Math.sin(i / 3) * 0.04]),
  };
  comment(
    at('account', 'onb-02-account.png', 'フレーム 2：アカウント作成', [pen]),
    'この辺りは、入力欄ですか？ 何を入れるのか、分かりません。',
  );
  comment(at('splash', 'onb-01-splash.png', 'フレーム 1：スプラッシュ'), 'このフレームが、わかりません');
  const notify = s.actions.attach({ topic: 'onboarding', data: png([200, 220, 250]) }).name;
  const account = s.actions.attach({ topic: 'onboarding', data: png([210, 230, 255]) }).name;
  s.actions.submit({
    topic: 'onboarding',
    boards: [
      { page: 'root', frame: 'notify', image: 'onb-03-notify.png', composite: notify },
      { page: 'root', frame: 'account', image: 'onb-02-account.png', composite: account },
    ],
  } as never);
}

describe('references/board.md の例は、本物の new・apply に通る', () => {
  test('`new --board` の例が通る（画像がなくてよい）。ボードの形（aspect・frames）で、保存される', () => {
    const s = submitted();
    assert.ok(fs.existsSync(path.join(s.dir, '.rikai', 'onboarding', 'pages', 'root', 'v1.board.json')));
    assert.deepEqual(
      JSON.parse(NEW_INPUT).frames.map((f: { id: string }) => f.id),
      ['splash', 'account', 'notify'],
    );
  });

  test('`apply` の例（直す・返信だけ・説明を直す・anchor.board の質問）が通り、出力の例は、実際の出力と同じ', () => {
    const input = fenced(BOARD_MD, /^```json\n\{\n {2}"round": 1,/m);
    const out = fenced(BOARD_MD, /^```text\n\{"ok": true,/m);
    const s = submitted();
    round1(s);
    assert.deepEqual(s.agent.cmdApply('onboarding', JSON.parse(input)), JSON.parse(out));
  });

  test('同じ名前の画像の中身を書き換えると、apply は断る（board.md の「やってはいけないこと」）。新しい名前なら通る', () => {
    const input = JSON.parse(fenced(BOARD_MD, /^```json\n\{\n {2}"round": 1,/m)) as {
      revisions: { page: string; board: { frames: { id: string; image: string }[] } }[];
    };
    const s = submitted();
    round1(s);
    fs.writeFileSync(path.join(s.assets, 'onb-03-notify-v2.png'), solidPng(40, 30, [101, 101, 101]));
    const frames = input.revisions[0]?.board.frames;
    const notify = frames?.find((f) => f.id === 'notify');
    assert.ok(notify);
    notify.image = 'onb-03-notify.png';
    s.put('onb-03-notify.png', 71); // 前の版と同じ名前で、中身が違う
    assert.throws(() => s.agent.cmdApply('onboarding', input), /同じ名前で中身が変わっています/);
  });

  test('座標・印・asset を書く・SVG を指す・外部 URL・board を文字にする・markdown と board の両方は、何も書かれずに断られる', () => {
    const input = JSON.parse(fenced(BOARD_MD, /^```json\n\{\n {2}"round": 1,/m)) as {
      revisions: { page: string; board: Record<string, unknown> & { frames: Record<string, unknown>[] } }[];
    };
    const board = input.revisions[0]?.board as { frames: Record<string, unknown>[] };
    const bad: [string, (b: typeof board) => unknown, RegExp][] = [
      ['座標', (b) => ({ ...b, frames: [{ ...b.frames[0], x: 1 }, ...b.frames.slice(1)] }), /座標・印は書けません/],
      ['印', (b) => ({ ...b, frames: [{ ...b.frames[0], marks: [] }, ...b.frames.slice(1)] }), /座標・印は書けません/],
      [
        'SVG',
        (b) => ({ ...b, frames: [{ ...b.frames[0], image: 'x.svg' }, ...b.frames.slice(1)] }),
        /名前が使えません/,
      ],
      [
        'URL',
        (b) => ({ ...b, frames: [{ ...b.frames[0], image: 'https://example.com/a.png' }, ...b.frames.slice(1)] }),
        /名前が使えません/,
      ],
      ['文字', (b) => JSON.stringify(b), /オブジェクト/],
    ];
    for (const [name, make, re] of bad) {
      const s = submitted();
      round1(s);
      const before = fs.readdirSync(path.join(s.dir, '.rikai', 'onboarding', 'pages', 'root'));
      assert.throws(
        () => s.agent.cmdApply('onboarding', { ...input, revisions: [{ page: 'root', board: make(board) }] }),
        re,
        name,
      );
      assert.deepEqual(
        fs.readdirSync(path.join(s.dir, '.rikai', 'onboarding', 'pages', 'root')),
        before,
        `${name}：何も書かれない`,
      );
    }
    const s = submitted();
    round1(s);
    assert.throws(
      () => s.agent.cmdApply('onboarding', { revisions: [{ page: 'root', markdown: '# x', board }] }),
      /どれか 1 つ/,
    );
  });
});

describe('poll-output.md の「ボードのコメント」の出力の例は、実際の出力と同じ', () => {
  const md = read('references/poll-output.md');
  const from = md.indexOf('### ボードのコメント（`anchor.board`）');

  test('pages・items（四角と付箋・ペン・ラベル）：本物の agent.peek（rikai pull と同じ出力）', () => {
    assert.ok(from >= 0);
    const sample = JSON.parse(fenced(md, /^```json\n\{\n {2}"pages": \{/m, from));
    const s = submitted();
    round1(s);
    const fb = s.agent.peek('onboarding');
    assert.equal(fb.status, 'feedback');
    if (fb.status !== 'feedback') return;
    const actual = JSON.parse(JSON.stringify({ pages: fb.pages, items: fb.items }).replaceAll(s.dir, '<project>'));
    assert.deepEqual(actual, sample);
  });

  test('olderImage（コメントのあと、画像が新しくなった）：anchor だけ', () => {
    const sample = JSON.parse(fenced(md, /^```json\n\{\n {2}"quote": ""/m, from));
    const s = submitted();
    s.actions.comment({
      topic: 'onboarding',
      page: 'root',
      version: 2,
      anchor: at('notify', 'onb-03-notify.png', 'フレーム 3：通知の許可', [rect]),
      text: '許可ボタンを、もう少し目立たせたい。',
    } as never);
    const board = JSON.parse(NEW_INPUT) as { frames: { id: string; image: string; change?: string }[] };
    const notify = board.frames.find((f) => f.id === 'notify');
    assert.ok(notify);
    notify.image = 'onb-03-notify-v2.png';
    notify.change = '許可ボタンを大きくしました。';
    s.agent.cmdApply('onboarding', { revisions: [{ page: 'root', board }] });
    const name = s.actions.attach({ topic: 'onboarding', data: png([200, 220, 250]) }).name;
    s.actions.submit({
      topic: 'onboarding',
      boards: [{ page: 'root', frame: 'notify', image: 'onb-03-notify.png', composite: name }],
    } as never);
    const fb = s.agent.peek('onboarding');
    assert.equal(fb.status, 'feedback');
    if (fb.status !== 'feedback') return;
    assert.deepEqual(JSON.parse(JSON.stringify(fb.items[0]?.anchor).replaceAll(s.dir, '<project>')), sample);
  });
});

describe('動画ボードの例（board.md・poll-output.md）は、本物の new・apply・pull と同じ', () => {
  const videoNew = BOARD_MD.slice(BOARD_MD.indexOf('### 動画ボードの例'));
  const input = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(videoNew)?.[1] as string;
  const applyInput = JSON.parse(fenced(videoNew, /^```json\n\{\n {2}"round": 1,/m));
  const applyOutput = JSON.parse(fenced(videoNew, /^```text\n\{"ok": true,/m));

  /** `new` の例に作り物の素材を置いて版にし、例の説明どおりに状態を変え、コメントを 2 件送る */
  function sent() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-video-example-'));
    dirs.push(dir);
    const store = createStore(dir);
    const actions = createActions(store, {});
    const agent = createAgent(store);
    store.newTopic('mv', '雨上がりの MV', '作り物の資料', input, 'board');
    const assets = path.join(dir, '.rikai', 'mv', 'assets');
    const put = (name: string, data: Buffer): void => fs.writeFileSync(path.join(assets, name), data);
    put('s1-drop.mp4', V.cfr24A.data);
    put('s2-signal-a.mp4', V.cfr24A.data);
    put('s2-signal-b.mp4', V.cfr24B.data);
    put('s3-stairs.png', Buffer.from(solidPng(64, 36, [20, 30, 40])));
    put('song.m4a', M4A_HEAD);
    agent.cmdApply('mv', { revisions: [{ page: 'root', board: JSON.parse(input) }] });
    const state = (frame: string, status: string, take?: string): void => {
      actions.frameState({ topic: 'mv', page: 'root', version: 2, frame, status, take } as never);
    };
    state('drop', 'adopted');
    state('signal', 'review', 'B');
    state('stairs', 'redo');
    const comment = (label: string, board: object, text: string): void => {
      actions.comment({ topic: 'mv', page: 'root', version: 2, anchor: { ...blank, label, board }, text } as never);
    };
    comment(
      'フレーム 2：水たまりの信号',
      {
        frame: { id: 'signal', video: 's2-signal-b.mp4', take: 'B' },
        at: { from: 12, to: 36, mark: 24 },
        marks: [
          {
            ...rect,
            points: [
              [0.1, 0.2],
              [0.4, 0.6],
            ],
          },
        ],
      },
      'ここで信号が急に変わる',
    );
    comment(
      'フレーム 1：雨どいの雫',
      { frame: { id: 'drop', video: 's1-drop.mp4' }, at: { from: 30 } },
      'この雫の動きは好きです',
    );
    const image = (rgb: [number, number, number]): string =>
      actions.attach({ topic: 'mv', data: Buffer.from(solidPng(64, 36, rgb)).toString('base64') }).name;
    actions.submit({
      topic: 'mv',
      boards: [
        { page: 'root', frame: 'signal', video: 's2-signal-b.mp4', at: 24, composite: image([200, 200, 200]) },
        { page: 'root', frame: 'drop', video: 's1-drop.mp4', at: 30, composite: image([90, 200, 200]) },
      ],
    } as never);
    return { dir, assets, put, agent };
  }

  test('poll の出力の例（at・time・composite・still・states・locked）', () => {
    const md = read('references/poll-output.md');
    const sample = JSON.parse(fenced(md, /^```json\n\{\n {2}"pages": \{/m, md.indexOf('### 動画ボードのコメント')));
    const s = sent();
    const fb = s.agent.peek('mv');
    assert.equal(fb.status, 'feedback');
    if (fb.status !== 'feedback') return;
    const { pages, items, states, locked } = fb;
    const actual = JSON.parse(JSON.stringify({ pages, items, states, locked }).replaceAll(s.dir, '<project>'));
    // 送る画像の名前は中身のハッシュ：例と同じ中身なので、そのまま一致する
    assert.deepEqual(actual, sample);
  });

  test('apply の例が通り、出力は例と同じ。固定中の題を変えると、何も書かれず断られる', () => {
    const s = sent();
    s.put('s2-signal-b-v2.mp4', V.moovEnd.data);
    s.put('s3-stairs-v2.png', Buffer.from(solidPng(64, 36, [60, 30, 40])));
    const bad = structuredClone(applyInput);
    bad.revisions[0].board.frames[0].title = '雫';
    assert.throws(() => s.agent.cmdApply('mv', bad), /採用して固定しています。title を変えられません/);
    assert.deepEqual(s.agent.cmdApply('mv', applyInput), applyOutput);
  });
});

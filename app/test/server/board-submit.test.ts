// ボードの送信（F79）：`submit` の `boards[]`（送る画像：`composite`）・round に残る `anchor.board`（`no`・`composite`）・`poll`／`pull` の出力（`marks[].bbox/at`・ペンの要約・`olderImage`・`where.lines`）。
// 送る画像は、画面が、canvas で合成して、`attach` で `assets/c-….png` に保存したもの（ここでは、作り物の PNG）。サーバーは、名前・存在・送るコメントとの対応だけを検査する。コメント・画像は、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { FeedbackItem, Round } from '../../src/shared/types';
import { BOARD3, frame, putAsset, putBoard3Images } from '../support/board';
import { solidPng } from '../support/png';
import { type Project, removeProject, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
  p.store.newTopic('demo', '題', '試験', JSON.stringify(BOARD3), 'board');
  putBoard3Images(p, 'demo');
  p.agent.cmdApply('demo', { revisions: [{ page: 'root', board: BOARD3 }] }); // v2
});
afterEach(() => removeProject(p));

const BLANK = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };
const at = (id: string, image: string, marks?: unknown[]) =>
  ({ ...BLANK, label: `フレーム：${id}`, board: { frame: { id, image }, ...(marks ? { marks } : {}) } }) as never;
const rect = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.38, 0.56],
    [0.62, 0.653],
  ],
};
const pin = { kind: 'pin', color: 'blue', width: 2, points: [[0.9, 0.1]], text: 'ここ' };
const arrow = {
  kind: 'arrow',
  color: 'green',
  width: 3,
  points: [
    [0.1, 0.9],
    [0.3, 0.7],
  ],
};
const pen = (n: number) => ({
  kind: 'pen',
  color: 'black',
  width: 1,
  points: Array.from({ length: n }, (_, i) => [0.1 + i * 0.01, 0.1 + (i % 4) * 0.02]),
});
const post = (anchor: unknown, text = '') =>
  p.actions.comment({ topic: 'demo', page: 'root', version: 2, anchor, text } as never).thread;
const msg = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('投げるはず');
};
/** 送る画像（作り物の PNG）を attach で保存して、名前を返す */
const attach = (c = 1): string =>
  p.actions.attach({ topic: 'demo', data: Buffer.from(solidPng(40, 30, [c, c, c])).toString('base64') }).name;
const assets = () => path.join(p.dir, '.rikai', 'demo', 'assets');
const roundOf = (n = 1): Round =>
  JSON.parse(
    fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'rounds', `${String(n).padStart(3, '0')}.json`), 'utf8'),
  ) as Round;
const items = (): FeedbackItem[] => {
  const r = p.agent.peek('demo');
  if (r.status !== 'feedback') throw new Error(`feedback ではない: ${r.status}`);
  return r.items;
};

/** 3 つのコメント（splash に印つき 2・全体 1）と、account に印つき 1 */
function fixture() {
  const t1 = post(at('splash', 's1.png', [rect]), '強調したい');
  const t2 = post(at('splash', 's1.png', [pin, arrow]));
  const t3 = post(at('splash', 's1.png'), 'このフレームが、わかりません');
  const t4 = post(at('account', 'a1.png', [pen(64)]), '線');
  return { t1, t2, t3, t4 };
}

test('boards[]：送る画像は、そのフレーム・その画像の、印のあるコメントすべての composite（絶対パス）になる。no は、フレームごとの番号。印のないコメントには、composite も no も付かない', () => {
  const { t1, t2, t3, t4 } = fixture();
  const name = attach();
  const r = p.actions.submit({
    topic: 'demo',
    boards: [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }],
  } as never);
  expect(r).toEqual({ round: 1 });
  const round = roundOf();
  const byThread = Object.fromEntries(round.items.map((i) => [i.thread, i.anchor?.board]));
  const composite = path.join(assets(), name);
  expect(byThread[t1]).toEqual({
    frame: { id: 'splash', image: 's1.png', n: 1, title: 'スプラッシュ', rev: 1 },
    marks: [{ ...rect }],
    no: 1,
    composite,
  });
  expect(byThread[t2]).toMatchObject({ no: 2, composite, marks: [{ kind: 'pin', text: 'ここ' }, { kind: 'arrow' }] });
  expect(byThread[t3]).toEqual({ frame: { id: 'splash', image: 's1.png', n: 1, title: 'スプラッシュ', rev: 1 } });
  expect(byThread[t4]).toMatchObject({ no: 1 }); // account の 1 番目（フレームごとに数える）
  expect(byThread[t4]).not.toHaveProperty('composite');
  expect(Object.keys(byThread[t1] ?? {})).toEqual(['frame', 'marks', 'no', 'composite']);
  expect(path.isAbsolute(composite)).toBe(true);
  expect(fs.existsSync(composite)).toBe(true);
  expect(round.items.find((i) => i.thread === t3)?.anchor).not.toHaveProperty('region');
  expect(round.pages.root).toMatchObject({ kind: 'board', version: 2 });
  expect(round.pages.root?.file).toBe(path.join(p.dir, '.rikai', 'demo', 'pages', 'root', 'v2.board.json'));
});

test('送る画像に入らない印（送信済みへの続報だけ・解決の変更だけ・最初から解決済み）のコメントには、composite も no も付かない。送る画像の合わせ方も、同じ条件（画面の sendsMarks）', () => {
  const t1 = post(at('splash', 's1.png', [rect]), '強調したい');
  p.actions.submit({ topic: 'demo' }); // round 1：t1 の印は、送信済み
  const follow = p.actions.reply({ topic: 'demo', thread: t1, text: '続報です' });
  expect(follow).toBeDefined();
  const t2 = post(at('splash', 's1.png', [pin]), '新しい印');
  const t3 = post(at('splash', 's1.png', [arrow]), '解決済みにする');
  p.actions.resolve({ topic: 'demo', thread: t3, resolved: true }); // 最初の発言が未送信のまま解決：画面は、画像に入れない
  const name = attach();
  const boards = [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }];
  p.actions.submit({ topic: 'demo', boards } as never);
  const byThread = Object.fromEntries(roundOf(2).items.map((i) => [i.thread, i.anchor?.board]));
  const composite = path.join(assets(), name);
  expect(byThread[t2]).toMatchObject({ no: 2, composite }); // 画像に入る印は、番号は、前の送信も数えた、フレームごとの位置
  for (const old of [t1, t3]) {
    expect(byThread[old], old).toBeDefined();
    expect(byThread[old], old).not.toHaveProperty('no');
    expect(byThread[old], old).not.toHaveProperty('composite');
    expect(byThread[old], old).toHaveProperty('marks'); // 位置の情報（marks）は、従来どおり
  }
  // 解決の変更だけ：画像は付かない
  p.actions.resolve({ topic: 'demo', thread: t1, resolved: true });
  const only = msg(() =>
    p.actions.submit({
      topic: 'demo',
      boards: [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }],
    } as never),
  );
  expect(only).toBe('送る画像が、送るコメントと合いません（root・splash）');
  p.actions.submit({ topic: 'demo' });
  const r3 = roundOf(3).items.find((i) => i.thread === t1);
  expect(r3?.userMarked).toBe('resolved');
  expect(r3?.anchor?.board).not.toHaveProperty('composite');
  expect(r3?.anchor?.board).not.toHaveProperty('no');
});

test('boards[] なしで、印つきのコメントを送る（画像なしで送る）：composite は付かない。no は付く', () => {
  const { t1 } = fixture();
  p.actions.submit({ topic: 'demo' });
  const b = roundOf().items.find((i) => i.thread === t1)?.anchor?.board;
  expect(b).toMatchObject({ no: 1, marks: [{ kind: 'rect' }] });
  expect(b).not.toHaveProperty('composite');
});

test('boards[] の誤りは 400（何も送らない：round は進まず、コメントは未送信のまま）。画像・フレームが、送るコメントと合わない・名前・存在・重複・件数・形', () => {
  fixture();
  const name = attach();
  const ok = { page: 'root', frame: 'splash', image: 's1.png', composite: name };
  const bad = (boards: unknown) => msg(() => p.actions.submit({ topic: 'demo', boards } as never));
  const before = p.store.loadMeta('demo');
  expect(bad([{ ...ok, frame: 'notify' }])).toBe('送る画像が、送るコメントと合いません（root・notify）'); // notify には、コメントがない
  expect(bad([{ ...ok, image: 'a1.png' }])).toBe('送る画像が、送るコメントと合いません（root・splash）'); // splash の、別の画像
  expect(bad([{ ...ok, page: 'other' }])).toBe('送る画像が、送るコメントと合いません（other・splash）');
  expect(
    bad([
      { ...ok, frame: 'account', image: 'a1.png' },
      { ...ok, frame: 'account', image: 'a1.png' },
    ]),
  ).toBe('boards[1]: 同じフレーム・同じ画像の、送る画像が、2 枚あります');
  expect(bad([{ ...ok, composite: '../x.png' }])).toBe('boards[0].composite の画像の名前が不正です');
  expect(bad([{ ...ok, composite: 'c-0123456789abcdef.png' }])).toBe('boards[0].composite の画像がありません');
  expect(bad([{ ...ok, composite: 'a1.png' }])).toBe('boards[0].composite の画像の名前が不正です'); // 添付の名前（c-<16 桁>）の形だけ
  expect(bad([{ ...ok, composite: 5 }])).toBe('boards[0].composite の画像の名前が不正です');
  expect(bad([{ ...ok, frame: 'a b' }])).toBe('boards[0] は { page, frame, image, composite } で指定してください');
  expect(bad([{ ...ok, image: '../s1.png' }])).toBe(
    'boards[0] は { page, frame, image, composite } で指定してください',
  );
  expect(bad([{ frame: 'splash', image: 's1.png', composite: name }])).toBe(
    'boards[0] は { page, frame, image, composite } で指定してください',
  );
  expect(bad(['splash'])).toBe('boards[0] はオブジェクトで指定してください');
  expect(bad([[]])).toBe('boards[0] はオブジェクトで指定してください');
  expect(bad('x')).toBe('送る画像は、配列で、100 件までです');
  expect(bad({})).toBe('送る画像は、配列で、100 件までです');
  expect(bad(Array.from({ length: 101 }, () => ok))).toBe('送る画像は、配列で、100 件までです');
  expect(bad(new Array(5_000_000))).toBe('送る画像は、配列で、100 件までです');
  expect(p.store.loadMeta('demo').round).toBe(before.round);
  expect(fs.readdirSync(path.join(p.dir, '.rikai', 'demo', 'rounds'))).toEqual([]);
  expect(p.store.loadThreads('demo').threads.every((t) => t.messages.every((m) => !m.sent))).toBe(true);
  expect(() => p.actions.submit({ topic: 'demo', boards: [ok] } as never)).not.toThrow(); // 直せば、送れる
});

test('boards[]：印のないコメント（ラベル・全体）だけのフレームへの送る画像は 400。既に送った（前の round の）コメントだけのフレームへも 400', () => {
  post(at('notify', 'n1.png'), 'このフレームが、わかりません');
  const name = attach();
  const to = (frameId: string, image: string) =>
    msg(() =>
      p.actions.submit({ topic: 'demo', boards: [{ page: 'root', frame: frameId, image, composite: name }] } as never),
    );
  expect(to('notify', 'n1.png')).toBe('送る画像が、送るコメントと合いません（root・notify）');
  post(at('splash', 's1.png', [rect]), 'x');
  p.actions.submit({ topic: 'demo' });
  post(at('account', 'a1.png', [rect]), 'y');
  expect(to('splash', 's1.png')).toBe('送る画像が、送るコメントと合いません（root・splash）'); // splash の印は、前の round で送った
});

test('AI が付けた印（AI 起点のスレッド）には、送る画像も番号も付かない。AI の印だけを根拠にした送る画像は 400（送る画像は、人の印を重ねたもの）', () => {
  p.agent.cmdApply('demo', {
    threads: [
      {
        page: 'root',
        body: 'ここですか',
        anchor: { board: { frame: { id: 'splash' }, marks: [{ kind: 'pin', points: [[0.5, 0.5]], text: '確認' }] } },
      },
    ],
  });
  const ai = p.store.loadThreads('demo').threads.find((t) => t.origin === 'ai')?.id as string;
  p.actions.reply({ topic: 'demo', thread: ai, text: 'はい' });
  const human = post(at('splash', 's1.png', [rect]), '人の印');
  const name = attach();
  const boards = [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }];
  p.actions.submit({ topic: 'demo', boards } as never);
  const byThread = Object.fromEntries(roundOf().items.map((i) => [i.thread, i.anchor?.board]));
  expect(byThread[human]).toMatchObject({ no: 1, composite: path.join(assets(), name) });
  expect(byThread[ai]).toMatchObject({ marks: [{ kind: 'pin', text: '確認' }] });
  expect(byThread[ai]).not.toHaveProperty('composite');
  expect(byThread[ai]).not.toHaveProperty('no');
  // 人の印がない round に、AI の印だけの送る画像は、送れない
  post(at('account', 'a1.png'), 'このフレームが、わかりません');
  p.agent.cmdApply('demo', {
    round: 1,
    threads: [
      {
        page: 'root',
        body: '続き',
        anchor: { board: { frame: { id: 'account' }, marks: [{ kind: 'pin', points: [[0.5, 0.5]], text: '確認' }] } },
      },
    ],
  });
  const ai2 = p.store
    .loadThreads('demo')
    .threads.find((x) => x.origin === 'ai' && x.anchor?.board?.frame.id === 'account')?.id as string;
  p.actions.reply({ topic: 'demo', thread: ai2, text: 'はい' });
  expect(
    msg(() =>
      p.actions.submit({
        topic: 'demo',
        boards: [{ page: 'root', frame: 'account', image: 'a1.png', composite: name }],
      } as never),
    ),
  ).toBe('送る画像が、送るコメントと合いません（root・account）');
});

test('同じフレーム・同じ画像の 1 枚だけ。別のフレームにも、それぞれ送る画像を付けられる（フレームごとに 1 枚）', () => {
  const { t1, t4 } = fixture();
  const n1 = attach(10);
  const n2 = attach(20);
  p.actions.submit({
    topic: 'demo',
    boards: [
      { page: 'root', frame: 'splash', image: 's1.png', composite: n1 },
      { page: 'root', frame: 'account', image: 'a1.png', composite: n2 },
    ],
  } as never);
  const round = roundOf();
  expect(round.items.find((i) => i.thread === t1)?.anchor?.board?.composite).toBe(path.join(assets(), n1));
  expect(round.items.find((i) => i.thread === t4)?.anchor?.board?.composite).toBe(path.join(assets(), n2));
});

test('poll：anchor.board に、frame・no・composite・marks（bbox・at・ペンの pointsCount と path）。where は、コメントを付けた版の vN.board.json の、そのフレームの行', () => {
  const { t1, t2, t4 } = fixture();
  const name = attach();
  p.actions.submit({
    topic: 'demo',
    boards: [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }],
  } as never);
  const out = items();
  const one = out.find((i) => i.thread === t1);
  expect(one?.anchor?.board).toEqual({
    frame: { id: 'splash', image: 's1.png', n: 1, title: 'スプラッシュ', rev: 1 },
    no: 1,
    composite: path.join(assets(), name),
    marks: [
      {
        kind: 'rect',
        color: 'red',
        width: 2,
        points: [
          [0.38, 0.56],
          [0.62, 0.653],
        ],
        bbox: [0.38, 0.56, 0.62, 0.653],
        at: '中央',
      },
    ],
  });
  expect(Object.keys(one?.anchor?.board ?? {})).toEqual(['frame', 'no', 'composite', 'marks']);
  expect(one?.anchor).not.toHaveProperty('region');
  expect(one?.anchor?.board).not.toHaveProperty('olderImage');
  const two = out.find((i) => i.thread === t2)?.anchor?.board?.marks;
  expect(two).toEqual([
    {
      kind: 'pin',
      color: 'blue',
      width: 2,
      points: [[0.9, 0.1]],
      text: 'ここ',
      bbox: [0.9, 0.1, 0.9, 0.1],
      at: '右上',
    },
    {
      kind: 'arrow',
      color: 'green',
      width: 3,
      points: [
        [0.1, 0.9],
        [0.3, 0.7],
      ],
      bbox: [0.1, 0.7, 0.3, 0.9],
      at: '左下',
    },
  ]);
  const penMark = out.find((i) => i.thread === t4)?.anchor?.board?.marks?.[0];
  expect(penMark).not.toHaveProperty('points');
  expect(penMark).toMatchObject({ kind: 'pen', pointsCount: 64 });
  expect(penMark?.path).toHaveLength(8);
  // where：v2 の board.json の、splash のフレームの行
  const file = fs
    .readFileSync(path.join(p.dir, '.rikai', 'demo', 'pages', 'root', 'v2.board.json'), 'utf8')
    .split('\n');
  const where = one?.anchor?.where;
  expect(where).toMatchObject({ headings: [], version: 2 });
  const slice = file.slice((where?.lines[0] ?? 0) - 1, where?.lines[1]);
  expect(slice[0]).toBe('    {');
  expect(slice[1]).toBe('      "id": "splash",');
  expect(slice.join('\n')).not.toContain('"id": "account"');
  expect(one?.anchor).not.toHaveProperty('follow');
  // 保存した round は、変わらない（出力にだけ bbox・at が付く）
  expect(roundOf().items.find((i) => i.thread === t1)?.anchor?.board?.marks?.[0]).not.toHaveProperty('bbox');
});

test('poll：付けた画像が、いまの画像と違う（画像が新しくなったあとの送信）なら olderImage: true。where は、付けた版の行（付け直されていない）', () => {
  const t = post(at('account', 'a1.png', [rect]), '色');
  p.actions.submit({ topic: 'demo' });
  putAsset(p, 'demo', 'a2.png', solidPng(40, 30, [9, 9, 9]));
  p.agent.cmdApply('demo', {
    revisions: [
      {
        page: 'root',
        board: {
          frames: BOARD3.frames.map((f) =>
            f.id === 'account' ? frame('account', 'a2.png', 'アカウント作成', { change: '直した' }) : f,
          ),
        },
      },
    ],
  });
  p.actions.reply({ topic: 'demo', thread: t, text: 'まだ違います' });
  p.actions.submit({ topic: 'demo' });
  const it = items()[0];
  expect(it).toMatchObject({ thread: t, createdOnVersion: 2, latestVersion: 3 });
  expect(it?.anchor?.board).toMatchObject({
    olderImage: true,
    frame: { id: 'account', image: 'a1.png', rev: 1 },
    marks: [{ kind: 'rect', at: '中央' }],
  });
  expect(it?.anchor?.board).not.toHaveProperty('no'); // 続報だけ：今回の送る画像に、この印は入らない
  expect(it?.anchor?.where?.version).toBe(2);
});

test('フレームの id が、最新版にない（消えた）コメントも、poll に出る（olderImage は付かない：比べる画像がない）。where は付けた版の行', () => {
  const t = post(at('notify', 'n1.png', [rect]), 'x');
  p.actions.submit({ topic: 'demo' });
  p.agent.cmdApply('demo', {
    revisions: [{ page: 'root', board: { frames: BOARD3.frames.filter((f) => f.id !== 'notify') } }],
  });
  p.actions.reply({ topic: 'demo', thread: t, text: 'もう一度' });
  p.actions.submit({ topic: 'demo' });
  const it = items()[0];
  expect(it?.anchor?.board?.frame.id).toBe('notify');
  expect(it?.anchor?.board).not.toHaveProperty('olderImage');
  expect(it?.anchor?.where).toBeTruthy();
});

test('status：ボードのページは、file が vN.board.json・kind: board', () => {
  const [s] = p.agent.status('demo');
  expect(s).toMatchObject({ pages: { root: { versions: 2, kind: 'board' } } });
  const file = s && 'pages' in s ? s.pages.root?.file : '';
  expect(file).toBe(path.join(p.dir, '.rikai', 'demo', 'pages', 'root', 'v2.board.json'));
});

test('ボードでないトピックの submit は、変わらない：boards なし・anchor に board のキーが現れない', () => {
  p.store.newTopic('md', '題', '試験', '# 題\n\n本文です。\n');
  p.actions.comment({
    topic: 'md',
    page: 'root',
    version: 1,
    anchor: { ...BLANK, quote: '本文', blockId: 'b1' },
    text: '質問',
  } as never);
  p.actions.submit({ topic: 'md' });
  const round = JSON.parse(fs.readFileSync(path.join(p.dir, '.rikai', 'md', 'rounds', '001.json'), 'utf8')) as Round;
  expect(round.items[0]?.anchor).toEqual({ quote: '本文', label: '', prefix: '', suffix: '' });
});

test('poll：筆圧つきのペンの出力に pressures は出ない（pointsCount・path・bbox・at だけ）。保存した round には残る', () => {
  const penP = { ...pen(5), pressures: [0.1, 0.3, 0.9, 0.5, 0.2] };
  const t = post(at('splash', 's1.png', [penP]), '筆圧');
  const name = attach();
  p.actions.submit({
    topic: 'demo',
    boards: [{ page: 'root', frame: 'splash', image: 's1.png', composite: name }],
  } as never);
  const mark = items().find((i) => i.thread === t)?.anchor?.board?.marks?.[0];
  expect(mark).toMatchObject({ kind: 'pen', pointsCount: 5 });
  expect(mark).not.toHaveProperty('pressures');
  expect(JSON.stringify(mark)).not.toContain('pressures');
  expect(roundOf().items.find((i) => i.thread === t)?.anchor?.board?.marks?.[0]?.pressures).toEqual([
    0.1, 0.3, 0.9, 0.5, 0.2,
  ]);
});

// ボードのフレームへのコメント（F78・F79。`actions.comment`・`edit`・`marks`・`reanchor`・`delete`/`restore`）：印つき・**印だけ（本文なし）**・ピンの文・上限（1 コメント 12 本・点 256・1 フレーム 60 本）・ボードでないページ・
// 最新版・最新の画像だけ・手がかりの付け直し・ラベルの冪等・`marks` API（未送信・人が作った・置き換え・上限）・`boardNo`。画像・コメントは、作り物。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type BoardNoThread, boardNo, readBoard } from '../../src/shared/board';
import type { BoardMark, Thread } from '../../src/shared/types';
import { BOARD3, frame, putAsset, putBoard3Images } from '../support/board';
import { solidPng } from '../support/png';
import { addComment, makeTopic, type Project, removeProject, tempProject } from './helpers';

const execFileAsync = promisify(execFile);

let p: Project;
beforeEach(() => {
  p = tempProject();
  p.store.newTopic('demo', '題', '試験', JSON.stringify(BOARD3), 'board');
  putBoard3Images(p, 'demo');
  p.agent.cmdApply('demo', { revisions: [{ page: 'root', board: BOARD3 }] }); // v2：asset つき
});
afterEach(() => removeProject(p));

const rect = (x0 = 0.1, y0 = 0.1, x1 = 0.5, y1 = 0.5, over: Record<string, unknown> = {}) => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [x0, y0],
    [x1, y1],
  ],
  ...over,
});
const pin = (text = '要確認', over: Record<string, unknown> = {}) => ({
  kind: 'pin',
  points: [[0.5, 0.5]],
  text,
  ...over,
});
const pen = (n = 5) => ({
  kind: 'pen',
  points: Array.from({ length: n }, (_, i) => [0.1 + i * 0.02, 0.2 + (i % 2) * 0.05]),
});
const BLANK = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };

/** フレームへのコメントの位置（画面が送る形：手がかり n・title・rev も付く） */
const where = (id: string, image: string, marks?: unknown[], extra: Record<string, unknown> = {}) =>
  ({
    ...BLANK,
    board: { frame: { id, image, n: 1, title: id, rev: 1 }, ...(marks ? { marks } : {}) },
    ...extra,
  }) as never;
const comment = (anchor: unknown, text = '', over: Record<string, unknown> = {}): string =>
  p.actions.comment({
    topic: 'demo',
    page: 'root',
    version: p.store.loadMeta('demo').pages.root?.versions ?? 2,
    anchor,
    text,
    ...over,
  } as never).thread;
const thread = (id: string): Thread => p.store.loadThreads('demo').threads.find((t) => t.id === id) as Thread;
const msg = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message.split('\n');
  }
  throw new Error('投げるはず');
};
/** いまの版に、新しい画像のフレームを足した版を作る（`account` の画像を、`a2.png` に） */
function nextImage(): void {
  putAsset(p, 'demo', 'a2.png', solidPng(40, 30, [1, 2, 3]));
  const frames = BOARD3.frames.map((f) =>
    f.id === 'account' ? frame('account', 'a2.png', 'アカウント作成', { change: '直した' }) : f,
  );
  p.agent.cmdApply('demo', { revisions: [{ page: 'root', board: { frames } }] });
}

// ---- コメントを作る ----

test('印つきのコメント：保存する anchor.board は、検査済みの印と、最新のボードから付け直した手がかり（画面が偽っても、n・title・rev・image は最新のもの）', () => {
  const t = comment(
    where('account', 'a1.png', [rect(0.123456, 0.2, 0.6, 0.5), pin('  ここが   弱い ')], {
      frame: { id: 'account', image: 'a1.png', n: 99, title: '偽の題', rev: 42 },
    }),
    '大きくしたい',
  );
  expect(thread(t).anchor?.board).toEqual({
    frame: { id: 'account', image: 'a1.png', n: 2, title: 'アカウント作成', rev: 1 },
    marks: [
      {
        kind: 'rect',
        color: 'red',
        width: 2,
        points: [
          [0.1235, 0.2],
          [0.6, 0.5],
        ],
      },
      { kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'ここが 弱い' },
    ],
  });
  expect(thread(t).origin).toBe('user');
});

test('印だけ（本文なし）でも、コメントになる。印も本文もないコメントは 400。ピンの文がなければ 400（印の誤りは、位置を示す）', () => {
  const t = comment(where('splash', 's1.png', [pen()]));
  expect(thread(t).messages[0]).toMatchObject({ author: 'user', kind: 'comment', text: '', sent: false });
  expect(msg(() => comment(where('splash', 's1.png'), ''))).toEqual(['コメントが空です']);
  expect(msg(() => comment(where('splash', 's1.png', []), '  '))).toEqual(['コメントが空です']);
  expect(msg(() => comment(where('splash', 's1.png', [pin('')])))).toEqual([
    'anchor.board.marks[0].text が空（付箋ピンの文は必須です）',
  ]);
  expect(msg(() => comment(where('splash', 's1.png', [{ kind: 'pin', points: [[0.5, 0.5]] }])))).toEqual([
    'anchor.board.marks[0].text が必要です（付箋ピンの文：1〜80 字）',
  ]);
});

test('フレーム全体へのコメント（印なし）：本文が要る。anchor.board は frame だけ（marks は持たない）', () => {
  const t = comment(where('notify', 'n1.png'), 'このフレーム全体について');
  expect(thread(t).anchor?.board).toEqual({
    frame: { id: 'notify', image: 'n1.png', n: 3, title: '通知の許可', rev: 1 },
  });
  expect(thread(t).anchor?.board).not.toHaveProperty('marks');
});

test('印の誤りは、すべて集めて 400（座標が文字・外れた kind・印が 13 本・点の合計 257）。何も書かない', () => {
  const before = p.store.loadThreads('demo');
  expect(
    msg(() =>
      comment(
        where('splash', 's1.png', [
          rect(0.1, 0.1, 0.5, 0.5, {
            points: [
              ['0.1', 0.1],
              [0.5, 0.5],
            ],
          }),
          { kind: 'star' },
        ]),
      ),
    ),
  ).toEqual([
    'anchor.board.marks[0].points[0] は [x, y]（有限の数 2 つ。0〜1：画像の左上が (0,0)）',
    'anchor.board.marks[1].kind は pen / arrow / rect / ellipse / pin のどれか',
  ]);
  expect(
    msg(() =>
      comment(
        where(
          'splash',
          's1.png',
          Array.from({ length: 13 }, () => rect()),
        ),
      ),
    ),
  ).toEqual(['anchor.board.marks は 12 個まで']);
  const four = [pen(64), pen(64), pen(64), pen(64)];
  expect(() => comment(where('splash', 's1.png', four))).not.toThrow(); // 256 点：ちょうど通る
  expect(msg(() => comment(where('splash', 's1.png', [...four, pin()])))).toEqual([
    'anchor.board の点の合計は 256 点まで'.replace('anchor.board', 'anchor.board.marks'),
  ]);
  expect(msg(() => comment(where('splash', 's1.png', [pen(65)])))).toEqual([
    'anchor.board.marks[0].points は 2〜64 点（ペン）',
  ]);
  expect(p.store.loadThreads('demo').threads).toHaveLength(before.threads.length + 1); // 通った 1 件だけ
});

test('ボードの位置の形の誤り：frame がない・id が不正・image が assets の外・marks が配列でない・rect などとの同居は 400', () => {
  const at = (board: unknown, extra: Record<string, unknown> = {}) =>
    msg(() => comment({ ...BLANK, board, ...extra }, 'x'));
  expect(at({})).toEqual([
    'anchor.board.frame.id が不正です（ボードのフレームの id）',
    'anchor.board.frame.image が不正です（assets/ の中の、画像の名前）',
  ]);
  expect(at({ frame: { id: 'splash' } })).toEqual([
    'anchor.board.frame.image が不正です（assets/ の中の、画像の名前）',
  ]);
  expect(at({ frame: { id: 'splash', image: '../s1.png' } })).toEqual([
    'anchor.board.frame.image が不正です（assets/ の中の、画像の名前）',
  ]);
  expect(at({ frame: { id: 'splash', image: 's1%2F.png' } })).toEqual([
    'anchor.board.frame.image が不正です: 名前に % は使えません。% を含まない別の名前で assets/ に置いてください（例 100pct.png）',
  ]);
  expect(at({ frame: { id: 'splash', image: 's1.png' }, marks: 'x' })).toEqual([
    'anchor.board.marks は配列で指定してください',
  ]);
  expect(at('splash')).toEqual(['anchor.board はオブジェクトで指定してください']);
  expect(at({ frame: { id: 'splash', image: 's1.png' } }, { rect: { x: 0, y: 0, w: 1, h: 1 } })).toEqual([
    'anchor.board と anchor.rect は、同時に指定できません',
  ]);
  expect(at({ frame: { id: 'splash', image: 's1.png' } }, { sel: 'p' })).toEqual([
    'anchor.board と anchor.sel は、同時に指定できません',
  ]);
});

test('最新版・最新のボード・最新の画像にだけ付けられる：ボードでないページ・古い版・存在しない frame・古い画像は 400', () => {
  makeTopic(p, 'md');
  expect(
    msg(() =>
      p.actions.comment({
        topic: 'md',
        page: 'root',
        version: 1,
        anchor: where('splash', 's1.png', [rect()]),
        text: 'x',
      } as never),
    ),
  ).toEqual(['root は、ボードのページではありません（フレームへのコメントは、ボードのページにだけ付けられます）']);
  expect(msg(() => comment(where('nothing', 's1.png', [rect()])))).toEqual(['フレームが、最新版のボードにありません']);
  expect(
    msg(() =>
      p.actions.comment({
        topic: 'demo',
        page: 'root',
        version: 1,
        anchor: where('splash', 's1.png', [rect()]),
        text: 'x',
      } as never),
    ),
  ).toEqual(['最新版にだけコメントできます']);
  nextImage();
  expect(msg(() => comment(where('account', 'a1.png', [rect()])))).toEqual([
    'このフレームの画像は、新しくなっています。最新の画像に付けてください',
  ]);
  expect(() => comment(where('account', 'a2.png', [rect()]))).not.toThrow();
  expect(thread(comment(where('account', 'a2.png', [rect()]))).anchor?.board?.frame).toMatchObject({
    image: 'a2.png',
    rev: 2,
  });
});

test('同じ (page, frame, image) の、人の印は、全コメントの合計で 60 まで。別のフレーム・別の画像・AI の印は数えない。削除すると、空く', () => {
  const ids = Array.from({ length: 5 }, () =>
    comment(
      where(
        'splash',
        's1.png',
        Array.from({ length: 12 }, (_, i) => rect(0.1 + i * 0.01, 0.1, 0.5, 0.5)),
      ),
    ),
  );
  expect(msg(() => comment(where('splash', 's1.png', [rect()])))).toEqual([
    'このフレームの、この画像への印は、60 個までです（いま 60 個）',
  ]);
  expect(() => comment(where('account', 'a1.png', [rect()]))).not.toThrow(); // 別のフレーム
  p.actions.delete({
    topic: 'demo',
    thread: ids[0] as string,
    msg: thread(ids[0] as string).messages[0]?.id as string,
  });
  expect(() =>
    comment(
      where(
        'splash',
        's1.png',
        Array.from({ length: 12 }, () => rect()),
      ),
    ),
  ).not.toThrow();
  expect(msg(() => comment(where('splash', 's1.png', [rect()])))).toHaveLength(1);
  // AI の印は、数えない
  p.agent.cmdApply('demo', {
    threads: [
      {
        page: 'root',
        body: '見て',
        anchor: { board: { frame: { id: 'notify' }, marks: [pin(), pin(), pin(), pin()] } },
      },
    ],
  });
  expect(() =>
    comment(
      where(
        'notify',
        'n1.png',
        Array.from({ length: 12 }, () => rect()),
      ),
    ),
  ).not.toThrow();
});

test('別のプロセスが同時に付ける 2 つのコメントが、60 本の上限を競っても、通るのは 1 つだけ（ロックの下で数える）', async () => {
  for (let i = 0; i < 4; i++)
    comment(
      where(
        'splash',
        's1.png',
        Array.from({ length: 12 }, () => rect()),
      ),
    );
  comment(
    where(
      'splash',
      's1.png',
      Array.from({ length: 7 }, () => rect()),
    ),
  ); // 55 本
  const child = path.resolve(import.meta.dirname, '..', 'support', 'comment-child.ts');
  const tsx = path.resolve(import.meta.dirname, '..', '..', 'node_modules', '.bin', 'tsx');
  const run = async (): Promise<string> => (await execFileAsync(tsx, [child, p.dir, '4'])).stdout;
  const out = await Promise.all([run(), run()]);
  expect(out.map((o) => o.split(' ')[0]).sort()).toEqual(['ng', 'ok']);
  expect(out.find((o) => o.startsWith('ng'))).toContain('60 個まで');
  const total = p.store
    .loadThreads('demo')
    .threads.filter((t) => t.anchor?.board?.frame.id === 'splash')
    .reduce((n, t) => n + (t.anchor?.board?.marks?.length ?? 0), 0);
  expect(total).toBe(59);
}, 60_000);

// ---- edit・reanchor ----

test('edit：印のあるコメントは、最初の発言を空にできる（印だけのコメント）。印のないコメント・返信は、空にできない', () => {
  const t = comment(where('splash', 's1.png', [rect()]), '文');
  const m = thread(t).messages[0]?.id as string;
  p.actions.edit({ topic: 'demo', thread: t, msg: m, text: '  ' });
  expect(thread(t).messages[0]?.text).toBe('');
  const plain = comment(where('splash', 's1.png'), '全体');
  expect(
    msg(() => p.actions.edit({ topic: 'demo', thread: plain, msg: thread(plain).messages[0]?.id as string, text: '' })),
  ).toEqual(['空にはできません']);
  p.actions.submit({ topic: 'demo' });
  p.actions.reply({ topic: 'demo', thread: t, text: '追記' });
  const reply = thread(t).messages.at(-1)?.id as string;
  expect(msg(() => p.actions.edit({ topic: 'demo', thread: t, msg: reply, text: '' }))).toEqual(['空にはできません']);
});

test('reanchor：ボードのコメントは、付け直せない（位置が、文字の索引ではない）。ボードの位置への付け直しも 400', () => {
  const t = comment(where('splash', 's1.png', [rect()]), 'x');
  const re = (thread: string, anchor: unknown) =>
    msg(() => p.actions.reanchor({ topic: 'demo', thread, version: 2, anchor } as never));
  expect(re(t, { ...BLANK, quote: '本文', blockId: 'b1' })).toEqual(['ボードのフレームへのコメントは、付け直せません']);
  makeTopic(p, 'md');
  const md = addComment(p, { topic: 'md' });
  expect(
    msg(() =>
      p.actions.reanchor({
        topic: 'md',
        thread: md,
        version: 1,
        anchor: { ...BLANK, quote: '本文', blockId: 'b1', board: { frame: { id: 'a', image: 'a.png' } } },
      } as never),
    ),
  ).toEqual(['付け直す位置が不正です']);
});

test('ボードの位置と一緒に送られた文（quote ほか）は、保存しない（ボードの位置は、文を持たない）。同じフレームの、文なしのラベルと、冪等', () => {
  const id = comment(
    where('splash', 's1.png', undefined, {
      quote: '文',
      prefix: 'p',
      suffix: 's',
      blockId: 'b1',
      blockHash: 'h',
      blockTag: 'P',
      blockText: '本文',
    }),
    'わかりません',
  );
  expect(thread(id).anchor).toMatchObject({
    quote: '',
    prefix: '',
    suffix: '',
    blockId: '',
    blockHash: '',
    blockTag: '',
    blockText: '',
  });
  expect(comment(where('splash', 's1.png'), 'わかりません'), '文が混ざっていても、同じラベルは、同じスレッド').toBe(id);
});

// ---- ラベル（フレーム全体・同じ文）の冪等 ----

test('ラベルの冪等：同じフレーム・同じ画像・同じ文の、未解決・未送信は、新しく作らず、同じスレッド ID を返す。別のフレーム・別の画像・別の文・印つきは、別', () => {
  const confused = 'このフレームが、わかりません';
  const a = comment(where('splash', 's1.png'), confused);
  expect(comment(where('splash', 's1.png'), confused)).toBe(a);
  expect(comment(where('account', 'a1.png'), confused)).not.toBe(a);
  expect(comment(where('splash', 's1.png'), '別の文')).not.toBe(a);
  expect(comment(where('splash', 's1.png', [rect()]), confused)).not.toBe(a);
  expect(
    p.store
      .loadThreads('demo')
      .threads.filter(
        (t) => t.messages[0]?.text === confused && t.anchor?.board?.frame.id === 'splash' && !t.anchor.board.marks,
      ),
  ).toHaveLength(1);
  // 画像が新しくなったあとは、新しい画像の同じ文は、別のスレッド
  const acc = comment(where('account', 'a1.png'), confused);
  nextImage();
  expect(comment(where('account', 'a2.png'), confused)).not.toBe(acc);
  // 解決済み・送信済みの「わからない」は、重複と見ない
  p.actions.resolve({ topic: 'demo', thread: a, resolved: true });
  expect(comment(where('splash', 's1.png'), confused)).not.toBe(a);
});

test('「わかった」：コメントを作って、すぐ解決にする（2 回の呼び出し）。作ったあと解決済みでも、同じ文の連打は、同じスレッド。送信すると、userMarked: resolved で届く（返信は要らない）', () => {
  const ok = 'このフレームは、わかりました';
  const t = comment(where('notify', 'n1.png'), ok);
  p.actions.resolve({ topic: 'demo', thread: t, resolved: true });
  expect(comment(where('notify', 'n1.png'), ok)).toBe(t);
  expect(p.store.loadThreads('demo').threads.filter((x) => x.messages[0]?.text === ok)).toHaveLength(1);
  p.actions.submit({ topic: 'demo' });
  const r = p.agent.peek('demo');
  if (r.status !== 'feedback') throw new Error('feedback');
  expect(r.items[0]).toMatchObject({ thread: t, userMarked: 'resolved', new: [{ text: ok }] });
  expect(r.items[0]?.anchor?.board?.frame.id).toBe('notify');
  // 送ったあとの「わかった」は、新しいスレッド
  expect(comment(where('notify', 'n1.png'), ok)).not.toBe(t);
});

// ---- marks API ----

const marksOf = (id: string): BoardMark[] | undefined => thread(id).anchor?.board?.marks;
const setMarks = (id: string, marks: unknown) => p.actions.marks({ topic: 'demo', thread: id, marks } as never);

test('marks：未送信のコメントの印を置き換える（まとめる・消しゴム・全部消す）。本文・位置の手がかりは、そのまま。検査は、comment と同じ', () => {
  const t = comment(where('splash', 's1.png', [rect(), pin('A')]), '本文');
  const frame = thread(t).anchor?.board?.frame;
  expect(setMarks(t, [rect(0.2, 0.2, 0.7, 0.7), pen(), pin('B')])).toEqual({ thread: t });
  expect(marksOf(t)?.map((m) => m.kind)).toEqual(['rect', 'pen', 'pin']);
  expect(thread(t).anchor?.board?.frame).toEqual(frame);
  expect(thread(t).messages[0]?.text).toBe('本文');
  setMarks(t, [pin('B')]);
  expect(marksOf(t)).toEqual([{ kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'B' }]);
  setMarks(t, []); // 本文があるので、印を消せる
  expect(thread(t).anchor?.board).toEqual({ frame });
  setMarks(t, [rect()]); // 印のなかった（フレーム全体の）コメントにも、足せる
  expect(marksOf(t)).toHaveLength(1);
  expect(msg(() => setMarks(t, [rect(), { kind: 'zzz' }]))).toEqual([
    'marks[1].kind は pen / arrow / rect / ellipse / pin のどれか',
  ]);
  expect(msg(() => setMarks(t, 'x'))).toEqual(['marks は配列で指定してください（印を消すときは、空の配列）']);
  expect(msg(() => setMarks(t, undefined))).toEqual(['marks は配列で指定してください（印を消すときは、空の配列）']);
  expect(marksOf(t)).toHaveLength(1);
});

test('marks：印だけのコメントの印を、全部消すと空になるので 400（コメントごと、削除する）。AI 起点・送信済み・ボードでないコメントは 400', () => {
  const only = comment(where('splash', 's1.png', [rect()]));
  expect(msg(() => setMarks(only, []))).toEqual(['印を消すと、コメントが空になります。コメントごと、削除してください']);
  expect(marksOf(only)).toHaveLength(1);
  const sent = comment(where('account', 'a1.png', [rect()]), '送る');
  p.actions.submit({ topic: 'demo' });
  expect(msg(() => setMarks(sent, [pin('x')]))).toEqual(['送信済みのコメントの印は、変えられません']);
  const open = comment(where('notify', 'n1.png', [rect()]), '送る前');
  p.actions.reply({ topic: 'demo', thread: sent, text: '追記' }); // 送信済みのスレッドの、未送信の返信：スレッドとしては、送信済みを含む
  expect(msg(() => setMarks(sent, [pin('x')]))).toEqual(['送信済みのコメントの印は、変えられません']);
  expect(() => setMarks(open, [pin('x')])).not.toThrow();
  p.agent.cmdApply('demo', {
    round: 1,
    threads: [{ page: 'root', body: '質問', anchor: { board: { frame: { id: 'splash' } } } }],
  });
  const ai = p.store.loadThreads('demo').threads.find((t) => t.origin === 'ai')?.id as string;
  expect(msg(() => setMarks(ai, [pin('x')]))).toEqual([
    'このコメントには、書き込みの印を付けられません（人が作った、ボードのフレームへのコメントだけ）',
  ]);
  makeTopic(p, 'md');
  const md = addComment(p, { topic: 'md' });
  expect(msg(() => p.actions.marks({ topic: 'md', thread: md, marks: [] } as never))).toEqual([
    'このコメントには、書き込みの印を付けられません（人が作った、ボードのフレームへのコメントだけ）',
  ]);
  expect(msg(() => setMarks('t999', []))).toEqual(['スレッドがありません: t999']);
});

test('marks：上限は置き換えの合計で守る（別のコメントが 48 本・このコメントを 12 本に置き換えると 60・13 本は、コメント自体が作れない）', () => {
  for (let i = 0; i < 4; i++)
    comment(
      where(
        'splash',
        's1.png',
        Array.from({ length: 12 }, () => rect()),
      ),
    );
  const t = comment(where('splash', 's1.png', [rect()]), 'x');
  expect(() =>
    setMarks(
      t,
      Array.from({ length: 12 }, () => pin()),
    ),
  ).not.toThrow(); // 48 + 12 = 60
  const t2 = comment(where('account', 'a1.png', [rect()]), 'y');
  expect(() =>
    setMarks(
      t2,
      Array.from({ length: 12 }, () => pin()),
    ),
  ).not.toThrow(); // 別のフレームは、別に数える
  expect(msg(() => comment(where('splash', 's1.png', [rect()])))).toEqual([
    'このフレームの、この画像への印は、60 個までです（いま 60 個）',
  ]);
  const one = comment(where('splash', 's1.png'), '印なし');
  expect(msg(() => setMarks(one, [rect()]))).toEqual(['このフレームの、この画像への印は、60 個までです（いま 60 個）']);
});

test('marks：画像が新しくなったあとは 400（印は、前の画像のもの）。終了したトピックは 409', () => {
  const t = comment(where('account', 'a1.png', [rect()]), 'x');
  nextImage();
  expect(msg(() => setMarks(t, [pin('x')]))).toEqual([
    'このフレームの画像は、新しくなっています。最新の画像に付けてください',
  ]);
  p.actions.end({ topic: 'demo' });
  const keep = marksOf(t);
  expect(msg(() => setMarks(t, [pin('x')]))[0]).toMatch(/レビューを終了しています/);
  expect(marksOf(t)).toEqual(keep);
});

test('削除（delete）・元に戻す（restore）：スレッドごと消えて、番号が繰り上がり、戻すと印・番号も戻る', () => {
  const [t1, t2, t3] = [1, 2, 3].map((i) =>
    comment(where('splash', 's1.png', [rect(0.1 * i, 0.1, 0.5, 0.5)]), `c${i}`),
  ) as [string, string, string];
  const no = (id: string) => boardNo(p.store.loadThreads('demo').threads as BoardNoThread[], 'root', 'splash', id);
  expect([t1, t2, t3].map(no)).toEqual([1, 2, 3]);
  const { undo } = p.actions.delete({ topic: 'demo', thread: t2, msg: thread(t2).messages[0]?.id as string });
  expect([t1, t3].map(no)).toEqual([1, 2]);
  p.actions.restore({ topic: 'demo', undo });
  expect([t1, t2, t3].map(no)).toEqual([1, 2, 3]);
  expect(marksOf(t2)).toHaveLength(1);
});

test('restore：戻すと、同じ (page, frame, image) の人の印が 60 を超えるなら、戻さない（削除→別のコメントで埋める→戻す、で上限を破れない）。空きがあれば、戻せる', () => {
  const twelve = () =>
    comment(
      where(
        'splash',
        's1.png',
        Array.from({ length: 12 }, (_, i) => rect(0.1 + i * 0.01, 0.1, 0.5, 0.5)),
      ),
    );
  const ids = Array.from({ length: 5 }, twelve); // 60 個
  const first = thread(ids[0] as string).messages[0]?.id as string;
  const { undo } = p.actions.delete({ topic: 'demo', thread: ids[0] as string, msg: first });
  const refill = twelve(); // 空いた 12 個を、別のコメントで埋める：60 個
  const before = p.store.loadThreads('demo').threads.map((t) => t.id);
  expect(msg(() => p.actions.restore({ topic: 'demo', undo }))).toEqual([
    'このフレームの、この画像への印は、60 個までです（いま 60 個）',
  ]);
  expect(p.store.loadThreads('demo').threads.map((t) => t.id)).toEqual(before); // 何も書かれない
  // 空きができれば、同じ undo で戻せる（失敗した restore は、記録を残す）
  p.actions.delete({ topic: 'demo', thread: refill, msg: thread(refill).messages[0]?.id as string });
  p.actions.restore({ topic: 'demo', undo });
  expect(marksOf(ids[0] as string)).toHaveLength(12);
  // 別の画像・別のフレームの印や、印のないコメントは、数えない・戻せる
  const other = comment(where('account', 'a1.png', [rect()]), 'a');
  const { undo: undo2 } = p.actions.delete({
    topic: 'demo',
    thread: other,
    msg: thread(other).messages[0]?.id as string,
  });
  expect(() => p.actions.restore({ topic: 'demo', undo: undo2 })).not.toThrow();
});

test('古い版のボードのコメントも、最新版のボードを読み直して検査する：版のファイルが壊れていると 500（黙って通さない）', () => {
  const file = p.store.pageFileOf(p.store.loadMeta('demo'), 'root', 2);
  const saved = readBoard(fs.readFileSync(file, 'utf8'));
  expect(saved?.frames).toHaveLength(3);
  fs.writeFileSync(file, '{ broken');
  expect(() => comment(where('splash', 's1.png', [rect()]))).toThrow(
    'ボードの版のファイルを読めません（壊れています）',
  );
});

test('筆圧つきのペン：comment は pressures を保存し（小数 2 桁）、marks（消しゴムで残す）でも残る。長さ違い・pen 以外は 400 で何も書かない', () => {
  const prs = { pressures: [0.2, 0.456, 0.9, 0.5, 0.7] };
  const t = comment(where('splash', 's1.png', [{ ...pen(), ...prs }, rect()]), '筆圧');
  expect(marksOf(t)?.[0]?.pressures).toEqual([0.2, 0.46, 0.9, 0.5, 0.7]);
  expect(marksOf(t)?.[1]).not.toHaveProperty('pressures');
  const saved = marksOf(t) as BoardMark[];
  setMarks(t, [saved[0]]); // 消しゴム：画面が保存済みの印を送り返す
  expect(marksOf(t)).toEqual([saved[0]]);
  const file = path.join(p.dir, '.rikai', 'demo', 'threads.json');
  const before = fs.readFileSync(file, 'utf8');
  expect(msg(() => setMarks(t, [{ ...pen(), pressures: [0.1, 0.2] }]))).toEqual([
    'marks[0].pressures は points と同じ長さの数の配列（各 0〜1）',
  ]);
  expect(msg(() => setMarks(t, [rect(0.1, 0.1, 0.5, 0.5, { pressures: [0.1, 0.2] })]))).toEqual([
    'marks[0].pressures は pen だけに付けられます',
  ]);
  expect(msg(() => comment(where('splash', 's1.png', [{ ...pen(), pressures: [0.1] }]), 'x'))).toEqual([
    'anchor.board.marks[0].pressures は points と同じ長さの数の配列（各 0〜1）',
  ]);
  expect(fs.readFileSync(file, 'utf8')).toBe(before);
});

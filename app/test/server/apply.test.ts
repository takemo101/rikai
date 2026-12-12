import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HttpError } from '../../src/server/util';
import type { Thread } from '../../src/shared/types';
import {
  addComment,
  httpError,
  makeTopic,
  type Project,
  readThreads,
  removeProject,
  singleAsk,
  submit,
  tempProject,
} from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p);
});
afterEach(() => removeProject(p));

const files = () => fs.readdirSync(path.join(p.dir, '.rikai', 'demo', 'pages')).sort();
const snapshot = () =>
  JSON.stringify([
    fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'meta.json'), 'utf8'),
    fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'threads.json'), 'utf8'),
    files(),
    p.agent.listRounds('demo'),
  ]);

test('誤りがあれば、すべての誤りを返し、何も書かない', () => {
  const id = addComment(p);
  submit(p);
  const before = snapshot();
  assert.throws(
    () =>
      p.agent.cmdApply('demo', {
        replies: [
          { thread: 't99', body: '' },
          { thread: id, body: '有効な返信' },
        ],
        revisions: [{ page: 'nope', markdown: 'x' }],
        pages: [{ id: 'Bad_ID', title: '', markdown: '' }],
      }),
    (e) => e instanceof HttpError && e.status === 400 && e.message.split('\n').length >= 5,
  );
  assert.equal(snapshot(), before, '有効な返信も書かれず、round も pending のまま');
});

test('返信・新版・子ページ・質問を 1 回で反映し、round を handled にする', () => {
  const id = addComment(p);
  submit(p);
  const r = p.agent.cmdApply('demo', {
    round: 1,
    replies: [{ thread: id, body: '返信です', page: 'detail', ask: singleAsk }],
    revisions: [{ page: 'root', markdown: '# 題\n\n直した本文です。\n' }],
    pages: [{ id: 'detail', title: '詳細', markdown: '# 詳細\n' }],
    threads: [
      { page: 'root', anchor: { quote: '直した' }, body: '確認です', ask: { type: 'yes_no', question: 'いい？' } },
    ],
  });
  assert.deepEqual(r.handledRounds, [1]);
  assert.deepEqual(r.newPages, ['detail']);
  assert.deepEqual(r.revised, { root: 2 });
  assert.deepEqual(r.repliedThreads, [id]);
  assert.equal(r.unansweredThreads, undefined);

  const meta = p.store.loadMeta('demo');
  assert.equal(meta.pages.root?.versions, 2);
  assert.equal(meta.pages.detail?.parent, 'root');
  assert.deepEqual(meta.pending, []);
  assert.equal(p.agent.listRounds('demo')[0]?.status, 'handled');
  assert.match(fs.readFileSync(p.store.pageFileOf(meta, 'root', 2), 'utf8'), /直した本文/);
  assert.match(fs.readFileSync(p.store.pageFileOf(meta, 'root', 1), 'utf8'), /本文です/, '古い版は残る');

  const [t1, t2] = readThreads(p).threads as [Thread, Thread];
  const reply = t1.messages.find((m) => m.author === 'ai');
  assert.equal(reply?.revision, 2, '資料を直した返信には、新しい版が付く');
  assert.equal(reply?.page, 'detail');
  assert.equal(reply?.ask?.type, 'single_choice');
  assert.equal(t2.origin, 'ai');
  assert.equal(t2.messages[0]?.ask?.type, 'yes_no');
});

test('返信し忘れたスレッドを知らせる（解決・再開の通知だけのものは除く）', () => {
  const a = addComment(p);
  const b = addComment(p, { text: '別の質問' });
  submit(p);
  const r = p.agent.cmdApply('demo', { replies: [{ thread: a, body: '返信' }] });
  assert.deepEqual(r.unansweredThreads, [b]);
  assert.match(r.warning ?? '', /返信していない/);
});

test('同じページは、1 回の apply で 1 回しか直せない。存在しない参照は断る', () => {
  assert.throws(
    () =>
      p.agent.cmdApply('demo', {
        revisions: [
          { page: 'root', markdown: 'a' },
          { page: 'root', markdown: 'b' },
        ],
      }),
    httpError(400, /2回直せない/),
  );
  assert.throws(
    () => p.agent.cmdApply('demo', { pages: [{ id: 'x', title: 't', parent: 'nope', markdown: 'm' }] }),
    httpError(400, /parent/),
  );
  assert.throws(
    () => p.agent.cmdApply('demo', { pages: [{ id: 'root', title: 't', markdown: 'm' }] }),
    httpError(400, /既存/),
  );
  const id = addComment(p);
  assert.throws(
    () => p.agent.cmdApply('demo', { replies: [{ thread: id, body: 'b', page: 'nope' }] }),
    httpError(400, /page/),
  );
});

test('同じ呼び出しで作った子ページへ、返信からリンクできる。孫ページも作れる', () => {
  const id = addComment(p);
  p.agent.cmdApply('demo', {
    replies: [{ thread: id, body: 'b', page: 'child' }],
    pages: [
      { id: 'child', title: '子', markdown: 'c' },
      { id: 'grand', title: '孫', parent: 'child', markdown: 'g' },
    ],
  });
  assert.equal(p.store.loadMeta('demo').pages.grand?.parent, 'child');
  assert.deepEqual(files(), ['child', 'grand', 'root']);
});

test('round を指定すると、その round だけを処理する。未処理でない round は断る', () => {
  const id = addComment(p);
  submit(p);
  p.actions.reply({ topic: 'demo', thread: id, text: '追加' });
  submit(p);
  assert.deepEqual(p.store.loadMeta('demo').pending, [1, 2]);
  // 読んでいない round を、巻き込まない：poll・pull が出すのは、いちばん古い round だけ。round を省いたとき、未処理が複数なら、断る（何も書かない）
  const first = p.agent.peek('demo');
  assert.equal('round' in first && first.round, 1);
  const before = JSON.stringify(p.store.loadMeta('demo').pending);
  assert.throws(
    () => p.agent.cmdApply('demo', { replies: [{ thread: id, body: '返信' }] }),
    httpError(400, /未処理の round が複数.*1・2/),
  );
  assert.equal(JSON.stringify(p.store.loadMeta('demo').pending), before, '断ったときは、何も書かない');
  assert.throws(() => p.agent.cmdApply('demo', { round: 9, replies: [] }), httpError(400, /未処理ではありません/));
  const r = p.agent.cmdApply('demo', { round: 1, replies: [{ thread: id, body: '返信' }] });
  assert.deepEqual(r.handledRounds, [1]);
  assert.deepEqual(p.store.loadMeta('demo').pending, [2]);
  assert.deepEqual(p.agent.cmdApply('demo', {}).handledRounds, [2], '未処理が 1 つなら、round を省いてよい');
});

test('質問が不正なら、apply 全体を断る', () => {
  const id = addComment(p);
  assert.throws(
    () =>
      p.agent.cmdApply('demo', {
        replies: [
          { thread: id, body: 'b', ask: { type: 'single_choice', question: 'q', options: [{ id: 'a', label: 'A' }] } },
        ],
      }),
    httpError(400, /options/),
  );
  assert.equal(readThreads(p).threads[0]?.messages.length, 1);
});

test('返信が要るのは、新しい発言か再開があるスレッド。「解決」だけの通知には要らない', () => {
  const a = addComment(p);
  submit(p);
  p.agent.cmdApply('demo', { replies: [{ thread: a, body: '返信' }] });
  p.actions.resolve({ topic: 'demo', thread: a, resolved: true });
  submit(p);
  assert.equal(p.agent.cmdApply('demo', {}).unansweredThreads, undefined, '「解決」だけなら、返信しなくてよい');

  p.actions.resolve({ topic: 'demo', thread: a, resolved: false });
  submit(p);
  assert.deepEqual(p.agent.cmdApply('demo', {}).unansweredThreads, [a], '再開されたのに、返信がない');
});

// ------------------------------------------------------------------------------------------------ 断ったときは、何も書かない（N4）

/** `.rikai/demo/` の中を、すべて（ファイルとフォルダの一覧・ファイルの中身と更新時刻）。ロックのフォルダは、含めない（apply の間だけある） */
function tree(dir = path.join(p.dir, '.rikai', 'demo'), rel = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.lock') continue;
    const file = path.join(dir, e.name);
    const key = path.posix.join(rel, e.name);
    if (e.isDirectory()) {
      out[`${key}/`] = 'dir';
      Object.assign(out, tree(file, key));
    } else out[key] = `${fs.statSync(file).mtimeMs}:${fs.readFileSync(file, 'utf8')}`;
  }
  return out;
}

test('2 つめのページが文字列でない markdown なら、1 つめのページも作らず、断る（呼ぶ前と、フォルダ全体が同じ）', () => {
  const id = addComment(p);
  submit(p);
  const before = tree();
  const beforeRounds = JSON.stringify(p.agent.listRounds('demo'));
  assert.throws(
    () =>
      p.agent.cmdApply('demo', {
        replies: [{ thread: id, body: '返信' }],
        pages: [
          { id: 'first', title: 'First', markdown: 'valid' },
          { id: 'second', title: 'Second', markdown: 42 },
        ],
      }),
    httpError(400, /pages\[1\]\.markdown は文字列/),
  );
  assert.deepEqual(tree(), before);
  assert.equal(JSON.stringify(p.agent.listRounds('demo')), beforeRounds);
  assert.deepEqual(p.store.loadMeta('demo').pending, [1], 'round は pending のまま');
});

// 書き込みの失敗（ディスク容量・rename の失敗）を、n 回目の書き込みに差し込む。どこで失敗しても、作ったフォルダ・ファイルを残さない
const WRITE_FAULTS = [
  { fn: 'writeFileSync', calls: 4, note: '版のファイル 3 つ（子ページ 2 つ・新版）と、round の一時ファイル' },
  { fn: 'mkdirSync', calls: 2, note: '子ページのフォルダ 2 つ' },
  { fn: 'renameSync', calls: 1, note: 'round の記録を置く rename' },
] as const;
for (const { fn, calls, note } of WRITE_FAULTS)
  test(`apply の途中で ${fn} が失敗しても、何も残さない（${note}。1〜${calls} 回目のどれで失敗しても、呼ぶ前と同じ）`, () => {
    const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
    const orig = target[fn] as (...a: unknown[]) => unknown;
    let thrown = 0;
    for (let n = 1; n <= calls + 1; n++) {
      removeProject(p);
      p = tempProject();
      makeTopic(p);
      const id = addComment(p);
      submit(p);
      const before = tree();
      let seen = 0;
      const spy = vi.spyOn(target, fn).mockImplementation(function (this: unknown, ...args: unknown[]) {
        const file = typeof args[0] === 'string' ? args[0] : '';
        if (!/[\\/](pages|rounds)[\\/]/.test(file)) return orig.apply(this, args);
        if (++seen !== n) return orig.apply(this, args);
        if (fn === 'writeFileSync') orig.apply(this, args); // 書いてから、失敗する（容量が足りず、途中で止まった）
        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
      });
      try {
        p.agent.cmdApply('demo', {
          replies: [{ thread: id, body: '返信' }],
          revisions: [{ page: 'root', markdown: '# 題\n\n直した。\n' }],
          pages: [
            { id: 'first', title: 'First', markdown: 'one' },
            { id: 'second', title: 'Second', markdown: 'two' },
          ],
        });
        assert.ok(n > calls, `${n} 回目の ${fn} で失敗するはずが、成功した`);
      } catch (e) {
        thrown++;
        assert.match((e as Error).message, /ENOSPC/);
        spy.mockRestore();
        assert.deepEqual(tree(), before, `${n} 回目の ${fn} の失敗のあと、フォルダ全体が、呼ぶ前と同じ`);
        assert.deepEqual(p.store.loadMeta('demo').pending, [1]);
      } finally {
        spy.mockRestore();
      }
    }
    assert.equal(thrown, calls, `${fn} の差し込みが、すべて届いた`);
  });

// 保存の段階（threads.json・meta.json を置く rename）の失敗：`mutate` は、書いたもの（版・round の記録・保存済みの threads.json）を戻す。
// 戻したあとは、呼ぶ前と同じ中身（更新時刻は、戻したファイルだけ変わる）で、同じ操作をやり直せる
const contentsOf = (): Record<string, string> =>
  Object.fromEntries(Object.entries(tree()).map(([k, v]) => [k, v.replace(/^[\d.]+:/, '')]));
function failRename(dest: 'threads.json' | 'meta.json'): { restore(): void } {
  const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  const orig = target.renameSync as (...a: unknown[]) => unknown;
  const spy = vi.spyOn(target, 'renameSync').mockImplementation(function (this: unknown, ...args: unknown[]) {
    if (typeof args[1] === 'string' && args[1].endsWith(`${path.sep}${dest}`))
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return orig.apply(this, args);
  });
  return { restore: () => spy.mockRestore() };
}
for (const dest of ['threads.json', 'meta.json'] as const) {
  test(`apply：${dest} の保存が失敗したら、返信・新版・round の記録を、すべて戻す（呼ぶ前と同じ。やり直せる）`, () => {
    const id = addComment(p);
    submit(p);
    const before = contentsOf();
    const payload = {
      replies: [{ thread: id, body: '返信' }],
      revisions: [{ page: 'root', markdown: '# 題\n\n直した。\n' }],
      pages: [{ id: 'first', title: 'First', markdown: 'one' }],
    };
    const fault = failRename(dest);
    try {
      assert.throws(() => p.agent.cmdApply('demo', payload), /ENOSPC/);
    } finally {
      fault.restore();
    }
    assert.deepEqual(contentsOf(), before, 'フォルダ全体が、呼ぶ前と同じ');
    assert.deepEqual(p.store.loadMeta('demo').pending, [1], 'round は、処理されないまま');
    assert.equal(p.agent.peek('demo').status, 'feedback');
    assert.deepEqual(p.agent.cmdApply('demo', payload).handledRounds, [1], 'やり直せる（断られない）');
  });

  test(`Submit：${dest} の保存が失敗したら、round の記録も、送った印も残さない（呼ぶ前と同じ。やり直せる）`, () => {
    addComment(p);
    const before = contentsOf();
    const fault = failRename(dest);
    try {
      assert.throws(() => p.actions.submit({ topic: 'demo' }), /ENOSPC/);
    } finally {
      fault.restore();
    }
    assert.deepEqual(contentsOf(), before, 'フォルダ全体が、呼ぶ前と同じ（rounds/ の記録も、送った印もない）');
    assert.equal(p.agent.peek('demo').status, 'none', 'AI には、届いていない');
    assert.equal(p.actions.submit({ topic: 'demo' }).round, 1, 'やり直せる');
  });
}

test('すでにある（前の失敗で残った）版のファイルを上書きしたあとで失敗したら、元の中身に戻す。消さない', () => {
  const id = addComment(p);
  submit(p);
  const orphan = path.join(p.dir, '.rikai', 'demo', 'pages', 'root', 'v2.md');
  fs.writeFileSync(orphan, '前から、あったファイル');
  const before = tree();
  const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  const orig = target.renameSync as (...a: unknown[]) => unknown;
  const spy = vi.spyOn(target, 'renameSync').mockImplementation(function (this: unknown, ...args: unknown[]) {
    if (typeof args[1] === 'string' && args[1].includes(`${path.sep}rounds${path.sep}`)) throw new Error('rename 失敗');
    return orig.apply(this, args);
  });
  try {
    assert.throws(
      () =>
        p.agent.cmdApply('demo', {
          replies: [{ thread: id, body: '返信' }],
          revisions: [{ page: 'root', markdown: '# 題\n\n新しい版。\n' }],
        }),
      /rename 失敗/,
    ); // 新版の書き込みは済んでいる：そのあと、round の記録で失敗する
  } finally {
    spy.mockRestore();
  }
  // 上書きして戻したファイルは、更新時刻が変わる：中身を別に確かめ、ほかは、すべて同じ
  const after = tree();
  delete after['pages/root/v2.md'];
  delete before['pages/root/v2.md'];
  assert.deepEqual(after, before);
  assert.equal(fs.readFileSync(orphan, 'utf8'), '前から、あったファイル');
});

// 配列の項目に、配列でない値を渡す・項目の型が違う：黙って「なし」にして round を処理済みにしない（返信が、失われる）。null・省略は、「なし」
const BAD_SHAPES: [string, (id: string) => unknown, RegExp][] = [
  ['pages がオブジェクト', () => ({ pages: { id: 'x', title: 't', markdown: 'm' } }), /pages は配列/],
  ['pages が文字列', () => ({ pages: 'abc' }), /pages は配列/],
  ['pages が数', () => ({ pages: 5 }), /pages は配列/],
  ['pages が false', () => ({ pages: false }), /pages は配列/],
  ['revisions がオブジェクト', () => ({ revisions: { page: 'root', markdown: 'm' } }), /revisions は配列/],
  ['threads がオブジェクト', () => ({ threads: { page: 'root', body: 'b' } }), /threads は配列/],
  ['replies がオブジェクト', (id) => ({ replies: { thread: id, body: '返信' } }), /replies は配列/],
  ['replies が文字列', () => ({ replies: '返信' }), /replies は配列/],
  ['入力が配列', (id) => [{ thread: id, body: '返信' }], /入力は.*オブジェクト/],
  ['入力が文字列', () => 'x', /入力は.*オブジェクト/],
  ['pages の項目が null', () => ({ pages: [null] }), /pages\[0\] はオブジェクト/],
  ['pages の項目が数', () => ({ pages: [5] }), /pages\[0\] はオブジェクト/],
  ['replies の項目が null', () => ({ replies: [null] }), /replies\[0\] はオブジェクト/],
  ['revisions の項目が配列', () => ({ revisions: [[]] }), /revisions\[0\] はオブジェクト/],
  ['threads の項目が文字列', () => ({ threads: ['s'] }), /threads\[0\] はオブジェクト/],
  ['返信の body が数', (id) => ({ replies: [{ thread: id, body: 42 }] }), /replies\[0\]\.body は文字列/],
  [
    '返信の body がオブジェクト',
    (id) => ({ replies: [{ thread: id, body: { a: 1 } }] }),
    /replies\[0\]\.body は文字列/,
  ],
  ['返信の thread が数', () => ({ replies: [{ thread: 5, body: 'b' }] }), /replies\[0\]\.thread が存在しない: 5/],
  ['ページの id が数', () => ({ pages: [{ id: 5, title: 't', markdown: 'm' }] }), /pages\[0\]\.id は英小文字/],
  ['ページの title が数', () => ({ pages: [{ id: 'x', title: 5, markdown: 'm' }] }), /pages\[0\]\.title は文字列/],
  [
    'ページの markdown が数',
    () => ({ pages: [{ id: 'x', title: 't', markdown: 5 }] }),
    /pages\[0\]\.markdown は文字列/,
  ],
  ['新版の markdown が数', () => ({ revisions: [{ page: 'root', markdown: 5 }] }), /revisions\[0\]\.markdown は文字列/],
  [
    '新版の title が数',
    () => ({ revisions: [{ page: 'root', markdown: 'm', title: 5 }] }),
    /revisions\[0\]\.title は文字列/,
  ],
  ['新スレッドの body が数', () => ({ threads: [{ page: 'root', body: 5 }] }), /threads\[0\]\.body は文字列/],
  [
    '新スレッドの anchor が文字列',
    () => ({ threads: [{ page: 'root', body: 'b', anchor: 'x' }] }),
    /threads\[0\]\.anchor はオブジェクト/,
  ],
];
for (const [name, make, message] of BAD_SHAPES)
  test(`断る：${name}（round は pending のまま・何も書かない）`, () => {
    const id = addComment(p);
    submit(p);
    const before = tree();
    assert.throws(() => p.agent.cmdApply('demo', make(id)), httpError(400, message));
    assert.deepEqual(tree(), before);
    assert.deepEqual(p.store.loadMeta('demo').pending, [1]);
  });

test('null・省略は、いままでどおり「なし」として受ける', () => {
  const id = addComment(p);
  submit(p);
  const r = p.agent.cmdApply('demo', {
    pages: null,
    revisions: null,
    threads: undefined,
    replies: [{ thread: id, body: '返信', page: null, ask: null }],
  });
  assert.deepEqual(r.handledRounds, [1]);
  assert.deepEqual(r.repliedThreads, [id]);
  expect(p.agent.cmdApply('demo', null).handledRounds).toEqual([]);
});

// ページ ID は、`Object.prototype` の名前（`constructor`）でもよい（`SLUG_RE` を通る）。継承の名前を、「すでに直した」「直したページがある」と見ない
test('ページ ID が `constructor` でも、新しいページ・新しい版・返信が、ほかの ID と同じに扱われる', () => {
  p.agent.cmdApply('demo', { pages: [{ id: 'constructor', title: '構築', markdown: '# 構築\n\n本文です。' }] });
  const id = p.actions.comment({
    topic: 'demo',
    page: 'constructor',
    version: 1,
    anchor: null,
    text: '質問です',
  }).thread;
  submit(p);
  // 直す前（1 回目の apply）：revisions を渡さない返信に、`revision` は付かない
  const r1 = p.agent.cmdApply('demo', { replies: [{ thread: id, body: '返信' }] });
  assert.deepEqual(r1.revised, {});
  const sent = readThreads(p).threads.find((t) => t.id === id) as Thread;
  assert.equal(sent.messages.at(-1)?.revision, undefined, '直していないページの返信に、版は付かない');

  const r2 = p.agent.cmdApply('demo', {
    revisions: [{ page: 'constructor', markdown: '# 構築\n\n直しました。' }],
  });
  assert.deepEqual({ ...r2.revised }, { constructor: 2 });
  assert.equal(p.store.pageOf(p.store.loadMeta('demo'), 'constructor')?.versions, 2);
  assert.throws(
    () =>
      p.agent.cmdApply('demo', {
        revisions: [
          { page: 'constructor', markdown: '# a' },
          { page: 'constructor', markdown: '# b' },
        ],
      }),
    httpError(400, /1回の apply で2回直せない: constructor/),
  ); // 本物の「2 回直す」は、これまでどおり断る
});

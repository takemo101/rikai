// 完全な HTML のページ（`pages[].kind: 'html'`・`pages/<page>/vN.html`）：データ（kind・版のファイル・データの版 2）・apply の排他と検査・出力（poll・pull・status の kind）・
// Markdown だけのトピックが、変わらないこと（golden）。資料・コメントは、作り物。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { isSupported, SCHEMA, schemaFor } from '../../src/server/store';
import { PAGE_HTML_MAX } from '../../src/shared/htmlpage-bridge';
import type { Meta } from '../../src/shared/types';
import {
  addComment,
  cliResult,
  httpError,
  makeTopic,
  type Project,
  readThreads,
  removeProject,
  runCli,
  tempProject,
} from './helpers';

const PAGE =
  '<!doctype html><html><head><title>図解</title></head><body><h1 id="top">題</h1><p>本文です。</p></body></html>';
let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const dirOf = (slug = 'page') => path.join(p.dir, '.rikai', slug);
const metaText = (slug = 'page') => fs.readFileSync(path.join(dirOf(slug), 'meta.json'), 'utf8');
const metaJson = (slug = 'page') => JSON.parse(metaText(slug)) as Meta;
const makePage = (html = PAGE) => p.store.newTopic('page', '図解', '試験', html, 'html');
const submitPage = () => p.actions.submit({ topic: 'page' }).round;
const comment = () => addComment(p, { topic: 'page', anchor: { ...addAnchor(), blockId: 'f0' } });
const addAnchor = () => ({
  blockId: 'f0',
  blockHash: 'h1',
  blockTag: 'p',
  blockText: '本文です。',
  quote: '本文です。',
  prefix: '',
  suffix: '',
  label: '',
});

// ---- データ：種類・版のファイル・データの版 ----

test('HTML のページ：kind が meta.json に入り、版のファイルは vN.html。データの版は 2（HTML のページがあるトピックだけ）', () => {
  const meta = makePage();
  assert.equal(meta.pages.root?.kind, 'html');
  assert.equal(p.store.pageFileOf(meta, 'root', 1), path.join(dirOf(), 'pages', 'root', 'v1.html'));
  assert.equal(
    fs.readFileSync(path.join(dirOf(), 'pages', 'root', 'v1.html'), 'utf8'),
    PAGE,
    '渡した HTML が、そのまま',
  );
  assert.equal(fs.existsSync(path.join(dirOf(), 'pages', 'root', 'v1.md')), false);
  assert.equal(metaJson().schema, 2);
  assert.equal(metaJson().pages.root?.kind, 'html');
});

test('Markdown のページだけのトピックは、データの版 1 のまま。kind の項目は、meta.json に出ない（既存のデータは 1 バイトも変わらない）', () => {
  makeTopic(p, 'plain');
  const raw = metaText('plain');
  const m = JSON.parse(raw) as Meta;
  assert.equal(m.schema, 1);
  assert.deepEqual(Object.keys(m), [
    'slug',
    'title',
    'source',
    'createdAt',
    'rev',
    'round',
    'closed',
    'pending',
    'pages',
    'schema',
  ]);
  assert.deepEqual(Object.keys(m.pages.root as object), ['title', 'parent', 'versions', 'createdAt']);
  assert.ok(!raw.includes('"kind"'));
  // 保存し直しても（mutate）、同じ
  p.store.mutate('plain', () => ({}));
  const again = metaText('plain');
  assert.equal(JSON.parse(again).schema, 1);
  assert.ok(!again.includes('"kind"'));
  assert.equal(p.store.pageFileOf(m, 'root', 1), path.join(dirOf('plain'), 'pages', 'root', 'v1.md'));
});

test('schemaFor：HTML のページがあれば 2・なければ 1。いまの版より下げない。pages がなくても投げない', () => {
  const md = { pages: { root: { title: 't', parent: null, versions: 1, createdAt: '' } } };
  const html = { pages: { root: { ...md.pages.root, kind: 'html' as const } } };
  assert.equal(schemaFor({ ...md }), 1);
  assert.equal(schemaFor({ schema: 1, ...md }), 1);
  assert.equal(schemaFor({ ...html }), 2);
  assert.equal(schemaFor({ schema: 1, ...html }), 2);
  assert.equal(schemaFor({ schema: 2, ...md }), 2, '下げない');
  assert.equal(schemaFor({ schema: 'x' as unknown as number, ...md }), 1);
  assert.equal(schemaFor({} as never), 1);
  assert.equal(SCHEMA, 4);
});

test('データの版：4 まで読める。それより新しい版・不正な版は 409 で断る。HTML のページのあるトピックは、保存し直しても 2', () => {
  makePage();
  assert.equal(isSupported({ schema: 2 }), true);
  assert.equal(isSupported({ schema: 4 }), true);
  assert.equal(isSupported({ schema: 5 }), false);
  assert.equal(p.store.loadMeta('page').slug, 'page');
  p.store.mutate('page', () => ({}));
  assert.equal(metaJson().schema, 2);
  const file = path.join(dirOf(), 'meta.json');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.schema = SCHEMA + 2; // SCHEMA + 1 は、廃止した動画ボードの版
  fs.writeFileSync(file, JSON.stringify(m));
  assert.throws(() => p.store.loadMeta('page'), httpError(409, /新しい rikai に更新/));
});

test('HTML のトピックの新規作成：空・空白だけは 400。1 版は PAGE_HTML_MAX（UTF-8 のバイト数）まで。何も作らない', () => {
  for (const empty of ['', '   \n']) {
    assert.throws(() => p.store.newTopic('page', '題', '', empty, 'html'), httpError(400, /資料\(HTML\)が空/));
  }
  assert.equal(fs.existsSync(dirOf()), false);
  // ちょうど上限（1 バイト文字）は通る・1 バイト増えると断る
  const exact = `<p>${'a'.repeat(PAGE_HTML_MAX - 7)}</p>`;
  assert.equal(Buffer.byteLength(exact, 'utf8'), PAGE_HTML_MAX);
  p.store.newTopic('exact', '題', '', exact, 'html');
  assert.equal(fs.statSync(path.join(dirOf('exact'), 'pages', 'root', 'v1.html')).size, PAGE_HTML_MAX);
  assert.throws(() => p.store.newTopic('over', '題', '', `${exact}a`, 'html'), httpError(400, /大きすぎ/));
  assert.equal(fs.existsSync(dirOf('over')), false, '断ったら、何も作らない');
  // 文字数ではなく、バイト数：3 バイト文字（699051 字 = 2097153 バイト）は、文字数は少なくても断る
  const wide = 'あ'.repeat(Math.floor(PAGE_HTML_MAX / 3) + 1);
  assert.ok(wide.length < PAGE_HTML_MAX && Buffer.byteLength(wide, 'utf8') > PAGE_HTML_MAX);
  assert.throws(() => p.store.newTopic('wide', '題', '', wide, 'html'), httpError(400, /大きすぎ/));
});

test('Markdown のトピックの空の検査は、従来のまま（文言も同じ）', () => {
  assert.throws(() => p.store.newTopic('page', '題', '', '  '), httpError(400, /資料\(Markdown\)が空/));
});

// ---- apply：html と markdown は排他・ページの種類に合う項目だけ ----

const tree = (dir = dirOf(), rel = ''): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    const key = path.posix.join(rel, e.name);
    if (e.isDirectory()) {
      out[`${key}/`] = 'dir';
      Object.assign(out, tree(file, key));
    } else out[key] = `${fs.statSync(file).mtimeMs}:${fs.readFileSync(file, 'utf8')}`;
  }
  return out;
};

test('apply：HTML のページの新しい版（revisions[].html）は vN.html に全文で入り、版が増える。種類は変わらない', () => {
  makePage();
  const id = comment();
  submitPage();
  const next = PAGE.replace('本文です。', '直した本文です。');
  const r = p.agent.cmdApply('page', {
    replies: [{ thread: id, body: '直しました' }],
    revisions: [{ page: 'root', html: next, title: '図解（改）' }],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.revised, { root: 2 });
  const meta = metaJson();
  assert.equal(meta.pages.root?.versions, 2);
  assert.equal(meta.pages.root?.kind, 'html');
  assert.equal(meta.pages.root?.title, '図解（改）');
  assert.equal(meta.schema, 2);
  assert.equal(fs.readFileSync(path.join(dirOf(), 'pages', 'root', 'v2.html'), 'utf8'), next);
  assert.equal(fs.readFileSync(path.join(dirOf(), 'pages', 'root', 'v1.html'), 'utf8'), PAGE, '古い版は残る');
  assert.equal(
    fs.readdirSync(path.join(dirOf(), 'pages', 'root')).some((f) => f.endsWith('.md')),
    false,
  );
  // 返信が、新しい版に紐づく（Markdown と同じ）
  assert.equal(readThreads(p, 'page').threads[0]?.messages.at(-1)?.revision, 2);
});

test('apply：HTML の子ページ（pages[].html）は kind: html・v1.html。Markdown のページの子に HTML・HTML の子に Markdown も作れる', () => {
  makePage();
  makeTopic(p, 'plain');
  p.agent.cmdApply('page', {
    pages: [
      { id: 'detail', title: '詳細', parent: 'root', html: '<p>詳細</p>' },
      { id: 'notes', title: 'メモ', parent: 'detail', markdown: '# メモ\n' },
    ],
  });
  const meta = metaJson();
  assert.equal(meta.pages.detail?.kind, 'html');
  assert.equal(meta.pages.detail?.parent, 'root');
  assert.equal(meta.pages.notes?.kind, undefined, 'Markdown の子には、kind を付けない');
  assert.equal(meta.pages.notes?.parent, 'detail');
  assert.ok(fs.existsSync(path.join(dirOf(), 'pages', 'detail', 'v1.html')));
  assert.ok(fs.existsSync(path.join(dirOf(), 'pages', 'notes', 'v1.md')));
  // Markdown のトピックの子に HTML
  p.agent.cmdApply('plain', { pages: [{ id: 'fig', title: '図', html: '<svg></svg>' }] });
  assert.equal(metaJson('plain').pages.fig?.kind, 'html');
  assert.equal(metaJson('plain').pages.root?.kind, undefined);
  assert.equal(metaJson('plain').schema, 2, 'HTML のページができたトピックは、版 2');
});

const BAD: [string, (id: string) => unknown, RegExp][] = [
  [
    'pages：markdown と html の両方',
    () => ({ pages: [{ id: 'x', title: 't', markdown: 'm', html: '<p>h</p>' }] }),
    /pages\[0\] は、markdown と html の、どちらか 1 つだけ/,
  ],
  ['pages：どちらもない', () => ({ pages: [{ id: 'x', title: 't' }] }), /pages\[0\]\.markdown が空/],
  ['pages：html が空', () => ({ pages: [{ id: 'x', title: 't', html: '  ' }] }), /pages\[0\]\.html が空/],
  ['pages：html が文字列でない', () => ({ pages: [{ id: 'x', title: 't', html: 5 }] }), /pages\[0\]\.html は文字列/],
  [
    'revisions：html のページに markdown',
    () => ({ revisions: [{ page: 'root', markdown: '# 直す' }] }),
    /revisions\[0\]\.markdown は渡せません。このページは HTML のページです。html で渡してください/,
  ],
  ['revisions：html のページに、どちらもなし', () => ({ revisions: [{ page: 'root' }] }), /revisions\[0\]\.html が空/],
  [
    'revisions：html のページに、markdown と html',
    () => ({ revisions: [{ page: 'root', markdown: 'm', html: '<p>h</p>' }] }),
    /revisions\[0\] は、markdown と html の、どちらか 1 つだけ/,
  ],
  [
    'revisions：md のページに html',
    () => ({ revisions: [{ page: 'plain', html: '<p>h</p>' }] }),
    /revisions\[0\]\.html は渡せません。このページは Markdown のページです。markdown で渡してください/,
  ],
  [
    'revisions：html が文字列でない',
    () => ({ revisions: [{ page: 'root', html: { a: 1 } }] }),
    /revisions\[0\]\.html は文字列/,
  ],
  ['revisions：空', () => ({ revisions: [{ page: 'root', html: '' }] }), /revisions\[0\]\.html が空/],
  [
    'revisions：上限を 1 バイト超える',
    () => ({ revisions: [{ page: 'root', html: 'a'.repeat(PAGE_HTML_MAX + 1) }] }),
    /revisions\[0\]\.html が大きすぎます/,
  ],
  [
    'revisions：3 バイト文字で、バイト数が上限を超える',
    () => ({ revisions: [{ page: 'root', html: 'あ'.repeat(Math.floor(PAGE_HTML_MAX / 3) + 1) }] }),
    /revisions\[0\]\.html が大きすぎます/,
  ],
  [
    'pages：上限を 1 バイト超える',
    () => ({ pages: [{ id: 'big', title: 't', html: 'a'.repeat(PAGE_HTML_MAX + 1) }] }),
    /pages\[0\]\.html が大きすぎます/,
  ],
];
for (const [name, make, re] of BAD)
  test(`apply：${name} は、断る（400）。何も書かない（フォルダ全体が、呼ぶ前と同じ）`, () => {
    makePage();
    // 同じトピックに、Markdown のページ（plain）も置く
    p.agent.cmdApply('page', { pages: [{ id: 'plain', title: '平文', markdown: '# 平文\n' }] });
    const id = comment();
    submitPage();
    const before = tree();
    const beforeMeta = metaText();
    assert.throws(
      () => p.agent.cmdApply('page', { replies: [{ thread: id, body: '返信' }], ...(make(id) as object) }),
      httpError(400, re),
    );
    assert.deepEqual(tree(), before);
    assert.equal(metaText(), beforeMeta);
  });

test('apply：HTML は、ちょうど上限（PAGE_HTML_MAX バイト）まで書ける', () => {
  makePage();
  const exact = `<p>${'a'.repeat(PAGE_HTML_MAX - 7)}</p>`;
  p.agent.cmdApply('page', { revisions: [{ page: 'root', html: exact }] });
  assert.equal(fs.statSync(path.join(dirOf(), 'pages', 'root', 'v2.html')).size, PAGE_HTML_MAX);
});

test('apply：誤りは、まとめて返す（HTML の誤りも、ほかの誤りと一緒に）', () => {
  makePage();
  const id = comment();
  submitPage();
  let msg = '';
  try {
    p.agent.cmdApply('page', {
      replies: [{ thread: 't99', body: '' }],
      revisions: [{ page: 'root', markdown: 'm' }],
      pages: [{ id: 'x', title: 't', markdown: 'm', html: 'h' }],
    });
  } catch (e) {
    msg = (e as Error).message;
  }
  assert.match(msg, /replies\[0\]\.thread が存在しない/);
  assert.match(msg, /revisions\[0\]\.markdown は渡せません/);
  assert.match(msg, /pages\[0\] は、markdown と html の、どちらか 1 つだけ/);
  assert.ok(id);
});

test('apply：HTML のページには、follow（近い文の探し直し）を出さない（サーバーの文字は、ブラウザが描く文字と一致しない）', () => {
  makePage();
  const id = comment();
  submitPage();
  const r = p.agent.cmdApply('page', {
    replies: [{ thread: id, body: '直した' }],
    revisions: [{ page: 'root', html: '<p>まったく別の文章</p>' }],
  });
  assert.equal(r.follow, undefined);
});

// ---- apply の後始末が、.html のファイルにも効く ----

const WRITE_FAULTS = [
  { fn: 'writeFileSync', calls: 3, note: 'HTML の版のファイル 2 つ（子ページ・新版）と、round の一時ファイル' },
  { fn: 'mkdirSync', calls: 1, note: '子ページのフォルダ' },
  { fn: 'renameSync', calls: 1, note: 'round の記録を置く rename' },
] as const;
for (const { fn, calls, note } of WRITE_FAULTS)
  test(`apply の途中で ${fn} が失敗しても、.html のファイルを残さない（${note}。どこで失敗しても、呼ぶ前と同じ）`, () => {
    const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
    const orig = target[fn] as (...a: unknown[]) => unknown;
    let thrown = 0;
    for (let n = 1; n <= calls + 1; n++) {
      removeProject(p);
      p = tempProject();
      makePage();
      const id = comment();
      submitPage();
      const before = tree();
      const beforeMeta = metaText();
      let seen = 0;
      const spy = vi.spyOn(target, fn).mockImplementation(function (this: unknown, ...args: unknown[]) {
        const file = typeof args[0] === 'string' ? args[0] : '';
        if (!/[\\/](pages|rounds)[\\/]/.test(file)) return orig.apply(this, args);
        if (++seen !== n) return orig.apply(this, args);
        if (fn === 'writeFileSync') orig.apply(this, args); // 書いてから、失敗する（容量が足りず、途中で止まった）
        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
      });
      try {
        p.agent.cmdApply('page', {
          replies: [{ thread: id, body: '返信' }],
          revisions: [{ page: 'root', html: '<p>直した。</p>' }],
          pages: [{ id: 'first', title: 'First', html: '<p>one</p>' }],
        });
        assert.ok(n > calls, `${n} 回目の ${fn} で失敗するはずが、成功した`);
      } catch (e) {
        thrown++;
        assert.match((e as Error).message, /ENOSPC/);
        spy.mockRestore();
        assert.deepEqual(tree(), before, `${n} 回目の ${fn} の失敗のあと、フォルダ全体が、呼ぶ前と同じ`);
        assert.equal(metaText(), beforeMeta, 'meta.json も、そのまま');
      } finally {
        spy.mockRestore();
      }
    }
    assert.equal(thrown, calls, `${fn} の差し込みが、すべて届いた`);
  });

test('すでにある（前の失敗で残った）vN.html を上書きしたあとで失敗したら、元の中身に戻す。消さない', () => {
  makePage();
  const id = comment();
  submitPage();
  const orphan = path.join(dirOf(), 'pages', 'root', 'v2.html');
  fs.writeFileSync(orphan, '前から、あったファイル');
  const target = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  const orig = target.renameSync as (...a: unknown[]) => unknown;
  const spy = vi.spyOn(target, 'renameSync').mockImplementation(function (this: unknown, ...args: unknown[]) {
    if (typeof args[1] === 'string' && args[1].includes(`${path.sep}rounds${path.sep}`)) throw new Error('rename 失敗');
    return orig.apply(this, args);
  });
  try {
    assert.throws(
      () =>
        p.agent.cmdApply('page', {
          replies: [{ thread: id, body: '返信' }],
          revisions: [{ page: 'root', html: '<p>新しい版</p>' }],
        }),
      /rename 失敗/,
    );
  } finally {
    spy.mockRestore();
  }
  assert.equal(fs.readFileSync(orphan, 'utf8'), '前から、あったファイル');
  assert.equal(metaJson().pages.root?.versions, 1, 'meta は、版を進めない');
});

// ---- poll・pull・status の出力 ----

test('status：HTML のページは、file が vN.html で kind: "html"。Markdown のページには kind を付けない', () => {
  makePage();
  makeTopic(p, 'plain');
  p.agent.cmdApply('page', { pages: [{ id: 'notes', title: 'メモ', markdown: '# メモ\n' }] });
  const root = p.dir;
  const [t] = JSON.parse(runCli(root, ['status', 'page'])) as { pages: Record<string, Record<string, unknown>> }[];
  assert.deepEqual(t?.pages.root, {
    title: '図解',
    parent: null,
    versions: 1,
    file: path.join(dirOf(), 'pages', 'root', 'v1.html'),
    kind: 'html',
  });
  assert.deepEqual(Object.keys(t?.pages.notes as object), ['title', 'parent', 'versions', 'file']);
  assert.equal(t?.pages.notes?.file, path.join(dirOf(), 'pages', 'notes', 'v1.md'));
  const [pl] = JSON.parse(runCli(root, ['status', 'plain'])) as { pages: Record<string, Record<string, unknown>> }[];
  assert.deepEqual(
    Object.keys(pl?.pages.root as object),
    ['title', 'parent', 'versions', 'file'],
    'Markdown のトピックの出力は、従来のまま',
  );
});

test('pull：HTML のページの round は、pages[].file が vN.html・kind: "html"。items[].anchor に where（vN.html の行・block なし）は付くが、follow は付かない。Markdown のページは、従来どおり where が付く', () => {
  makePage();
  p.agent.cmdApply('page', { pages: [{ id: 'notes', title: 'メモ', markdown: '# メモ\n\n本文です。\n' }] });
  comment(); // HTML のページ（root）
  addComment(p, { topic: 'page', page: 'notes', anchor: { ...addAnchor(), blockId: 'b1' } });
  submitPage();
  const r = JSON.parse(runCli(p.dir, ['pull', 'page'])) as {
    status: string;
    pages: Record<string, { file: string; kind?: string }>;
    items: { page: string; anchor: Record<string, unknown> | null }[];
  };
  assert.equal(r.status, 'feedback');
  assert.deepEqual(r.pages.root, {
    title: '図解',
    version: 1,
    file: path.join(dirOf(), 'pages', 'root', 'v1.html'),
    kind: 'html',
  });
  assert.deepEqual(r.pages.notes, { title: 'メモ', version: 1, file: path.join(dirOf(), 'pages', 'notes', 'v1.md') });
  const html = r.items.find((i) => i.page === 'root');
  const md = r.items.find((i) => i.page === 'notes');
  assert.ok(html?.anchor);
  assert.deepEqual(
    html.anchor.where,
    { headings: ['題'], lines: [1, 1], version: 1 },
    'HTML のページの where は、vN.html の行',
  );
  assert.equal('follow' in html.anchor, false);
  assert.ok(md?.anchor && 'where' in md.anchor, 'Markdown のページには、where が付く（従来どおり）');
  // 保存した round には、HTML のページだけに kind が入る
  const saved = JSON.parse(fs.readFileSync(path.join(dirOf(), 'rounds', '001.json'), 'utf8'));
  assert.equal(saved.pages.root.kind, 'html');
  assert.equal('kind' in saved.pages.notes, false);
});

test('new --html（CLI）：標準入力を HTML のページとして読み、rootPage は v1.html。kind を出力する。--html の直後の引数を、値として食わない', () => {
  const out = JSON.parse(runCli(p.dir, ['new', 'cli', '--html', '--title', '図解'], PAGE)) as Record<string, unknown>;
  assert.deepEqual(out, {
    ok: true,
    topic: 'cli',
    dir: dirOf('cli'),
    rootPage: path.join(dirOf('cli'), 'pages', 'root', 'v1.html'),
    assets: path.join(dirOf('cli'), 'assets'),
    kind: 'html',
  });
  assert.equal(fs.readFileSync(String(out.rootPage), 'utf8'), PAGE);
  assert.equal(metaJson('cli').title, '図解', '--html が、次の --title を値として食わない');
  assert.equal(metaJson('cli').schema, 2);
  // --html なし：従来の出力（kind を出さない）
  const md = JSON.parse(runCli(p.dir, ['new', 'plain', '--title', '平文'], '# 平文\n')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(md), ['ok', 'topic', 'dir', 'rootPage', 'assets']);
  assert.match(String(md.rootPage), /v1\.md$/);
  assert.equal(metaJson('plain').schema, 1);
});

test('new --html：空の標準入力・上限超えは、失敗（{ok:false}・終了コード 1）。何も作らない', () => {
  const empty = cliResult(p.dir, ['new', 'e', '--html'], '  \n');
  assert.equal(empty.status, 1);
  assert.match(empty.stdout, /資料\(HTML\)が空/);
  const big = cliResult(p.dir, ['new', 'b', '--html'], 'a'.repeat(PAGE_HTML_MAX + 1));
  assert.equal(big.status, 1);
  assert.match(big.stdout, /大きすぎ/);
  assert.equal(fs.existsSync(dirOf('e')) || fs.existsSync(dirOf('b')), false);
  const exact = cliResult(p.dir, ['new', 'x', '--html'], 'a'.repeat(PAGE_HTML_MAX));
  assert.equal(exact.status, 0);
});

// ---- Markdown のトピックは、変わらない（golden） ----

test('golden：Markdown だけのトピックの、meta.json・threads.json・round に、HTML のページの項目（kind: html・schema: 2）が、現れない', () => {
  makeTopic(p, 'plain');
  const id = addComment(p, { topic: 'plain' });
  p.actions.submit({ topic: 'plain' });
  p.agent.cmdApply('plain', {
    replies: [{ thread: id, body: '返信' }],
    revisions: [{ page: 'root', markdown: '# 直した\n\n本文です。\n' }],
    pages: [{ id: 'sub', title: '子', markdown: '# 子\n' }],
  });
  const raw = [
    metaText('plain'),
    fs.readFileSync(path.join(dirOf('plain'), 'threads.json'), 'utf8'),
    fs.readFileSync(path.join(dirOf('plain'), 'rounds', '001.json'), 'utf8'),
  ].join('\n');
  assert.ok(!raw.includes('"html"'), 'kind: html は、出ない');
  assert.equal(JSON.parse(metaText('plain')).schema, 1);
  assert.deepEqual(Object.keys((JSON.parse(metaText('plain')) as Meta).pages.sub as object), [
    'title',
    'parent',
    'versions',
    'createdAt',
  ]);
  assert.deepEqual(fs.readdirSync(path.join(dirOf('plain'), 'pages', 'root')).sort(), ['v1.md', 'v2.md']);
});

// 完全な HTML のページの `where`（poll・pull・watch の `items[].anchor.where`）：コメントを付けた版の `vN.html` の行。サーバー・CLI の側（画面は、別）。
// 見つからない・決められないコメントには、where を付けない（嘘の位置を出さない）。Markdown のページの出力は、変えない。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import type { FeedbackItem, Round } from '../../src/shared/types';
import { makeTopic, type Project, removeProject, runCli, tempProject } from './helpers';

const PAGE = `<!doctype html>
<html lang="ja">
<head><title>図解</title><style>.card{padding:8px}</style></head>
<body>
<h1 id="top">認証の仕組み</h1>
<section class="card" id="token">
  <h2>トークン</h2>
  <p>期限が切れたら、更新用の鍵で取り直します。</p>
  <p>期限が切れたら、もう一度ログインします。</p>
</section>
<script>document.title = "動的に足した題";</script>
<h2>まとめ</h2>
<p>まとめの段落です。</p>
</body>
</html>
`;

let p: Project;
beforeEach(() => {
  p = tempProject();
  p.store.newTopic('page', '図解', '試験', PAGE, 'html');
});
afterEach(() => removeProject(p));

const dirOf = () => path.join(p.dir, '.rikai', 'page');
const html = (over: Record<string, unknown>) => ({
  blockId: 'f1',
  blockHash: 'h1',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
  ...over,
});
const comment = (anchor: Record<string, unknown> | null, over: Record<string, unknown> = {}): string =>
  p.actions.comment({ topic: 'page', page: 'root', version: 1, anchor: anchor as never, text: '質問です', ...over })
    .thread;
const submit = () => p.actions.submit({ topic: 'page' }).round;
const items = (): FeedbackItem[] => {
  const r = p.agent.peek('page');
  assert.equal(r.status, 'feedback');
  return r.status === 'feedback' ? r.items : [];
};
const pick = (selector: string, text: string) => ({
  pick: {
    selector,
    tag: 'section',
    text,
    rect: { x: 1, y: 2, w: 3, h: 4 },
    styles: {},
    frame: { w: 800, h: 600 },
  },
});

test('引用・要素・範囲のコメントに、where（vN.html の行）が付く。sel は anchor に出る。保存した round・threads.json に、where は入らない', () => {
  comment(html({ quote: 'まとめの段落です。', prefix: 'まとめ\n', suffix: '' }));
  comment(html({ blockTag: 'section', sel: 'section#token', label: '枠から：section' }), {
    frameMeta: pick(
      'section#token',
      'トークン 期限が切れたら、更新用の鍵で取り直します。 期限が切れたら、もう一度ログインします。',
    ),
  });
  comment(html({ sel: 'section#token > p:nth-of-type(2)', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }));
  submit();
  const [text, element, region] = items();
  assert.deepEqual(text?.anchor?.where, { headings: ['認証の仕組み', 'まとめ'], lines: [13, 13], version: 1 });
  assert.deepEqual(element?.anchor?.where, { headings: ['認証の仕組み'], lines: [6, 10], version: 1 });
  assert.equal(element?.anchor?.sel, 'section#token');
  assert.deepEqual(region?.anchor?.where, { headings: ['認証の仕組み', 'トークン'], lines: [9, 9], version: 1 });
  assert.equal(region?.anchor?.sel, 'section#token > p:nth-of-type(2)');
  assert.deepEqual(region?.anchor?.region, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
  // where の行は、vN.html の行そのもの
  const lines = PAGE.split('\n');
  assert.ok(lines[(text?.anchor?.where?.lines[0] ?? 0) - 1]?.includes('まとめの段落です。'));
  assert.ok(lines[(region?.anchor?.where?.lines[0] ?? 0) - 1]?.includes('もう一度ログインします。'));
  assert.equal('block' in (text?.anchor?.where ?? {}), false, 'HTML のページには、block を付けない');

  const saved = fs.readFileSync(path.join(dirOf(), 'rounds', '001.json'), 'utf8');
  assert.ok(!saved.includes('"where"'));
  assert.ok(saved.includes('"sel": "section#token"'), '保存した round には、sel が入る（要素・範囲のコメントだけ）');
  assert.ok(!fs.readFileSync(path.join(dirOf(), 'threads.json'), 'utf8').includes('"where"'));
  const round = JSON.parse(saved) as Round;
  assert.equal('sel' in (round.items[0]?.anchor ?? {}), false, '引用のコメントは、sel を持たない');
});

test('同じ文が複数・見つからない・要素が決まらない・申告した文字と合わない：where を付けない（嘘の位置を出さない）。ほかのコメントには、付く', () => {
  comment(html({ quote: '期限が切れたら、' })); // 2 か所：文脈なし
  comment(html({ quote: '動的に足した題' })); // スクリプトの中の文字（見える文字ではない）
  comment(html({ quote: '存在しない文' }));
  comment(html({ sel: 'p' })); // 複数の要素
  comment(html({ sel: 'section#token > h2' }), {
    frameMeta: pick('section#token > h2', '全く別の文章がここに入ります'),
  });
  comment(html({ sel: 'section#token > h2' }), { frameMeta: pick('section#token > h2', 'トークン') }); // 合う
  comment(html({ quote: 'まとめの段落です。' }));
  submit();
  assert.deepEqual(
    items().map((i) => i.anchor?.where?.lines ?? null),
    [null, null, null, null, null, [7, 7], [13, 13]],
  );
});

test('同じ文が複数：前後の文脈で、どちらかに決まれば、その行。決まらなければ付けない', () => {
  comment(html({ quote: '期限が切れたら、', prefix: '取り直します。\n', suffix: 'もう一度' }));
  comment(html({ quote: '期限が切れたら、', suffix: '更新用の鍵' }));
  submit();
  assert.deepEqual(
    items().map((i) => i.anchor?.where?.lines),
    [
      [9, 9],
      [8, 8],
    ],
  );
});

test('版が進んでも、where は、コメントを付けた版（createdOnVersion）の vN.html の行。最新版の行ではない', () => {
  const t = comment(html({ quote: 'まとめの段落です。', prefix: 'まとめ\n' }));
  submit();
  const next = `<!doctype html>\n<html><body>\n<p>前書きを足した。</p>\n${PAGE.split('\n').slice(3).join('\n')}`;
  p.agent.cmdApply('page', { revisions: [{ page: 'root', html: next }], replies: [{ thread: t, body: '直しました' }] });
  p.actions.reply({ topic: 'page', thread: t, text: 'もう少し詳しく' });
  submit();
  const it = items()[0];
  assert.equal(it?.createdOnVersion, 1);
  assert.equal(it?.latestVersion, 2);
  assert.deepEqual(it?.anchor?.where, { headings: ['認証の仕組み', 'まとめ'], lines: [13, 13], version: 1 });
  assert.equal('follow' in (it?.anchor ?? {}), false, 'HTML のページには、follow を出さない');
});

test('vN.html がない・読めない版：where を付けず、落ちない。anchor のない（全体の）コメントは、anchor: null のまま', () => {
  comment(html({ quote: 'まとめの段落です。', prefix: 'まとめ\n' }));
  comment(null);
  submit();
  fs.rmSync(path.join(dirOf(), 'pages', 'root', 'v1.html'));
  const [a, b] = items();
  assert.equal(a?.anchor?.where, undefined);
  assert.equal(a?.anchor?.quote, 'まとめの段落です。');
  assert.equal(b?.anchor, null);
});

test('上限（2MB）を超える vN.html（手で置いた）：where を付けず、落ちない', () => {
  comment(html({ quote: 'まとめの段落です。' }));
  submit();
  fs.writeFileSync(path.join(dirOf(), 'pages', 'root', 'v1.html'), `${PAGE}<!-- ${'x'.repeat(2 * 1024 * 1024)} -->`);
  assert.equal(items()[0]?.anchor?.where, undefined);
});

test('Markdown のページ：where は従来どおり（block つき・md の行）。sel を持たない。HTML のページと同じトピックでも、変わらない', () => {
  p.agent.cmdApply('page', { pages: [{ id: 'notes', title: 'メモ', markdown: '# メモ\n\n最初の段落です。\n' }] });
  p.actions.comment({
    topic: 'page',
    page: 'notes',
    version: 1,
    anchor: {
      blockId: 'b1',
      blockHash: 'h',
      blockTag: 'P',
      blockText: '最初の段落です。',
      quote: '最初の段落',
      prefix: '',
      suffix: '',
      label: '',
    },
    text: '質問',
  });
  comment(html({ quote: 'まとめの段落です。', prefix: 'まとめ\n' }));
  submit();
  const r = items();
  const md = r.find((i) => i.page === 'notes');
  assert.deepEqual(md?.anchor?.where, { headings: ['メモ'], block: 1, lines: [3, 3], version: 1 });
  assert.equal('sel' in (md?.anchor ?? {}), false);
  assert.deepEqual(Object.keys(md?.anchor ?? {}), ['quote', 'label', 'prefix', 'suffix', 'where']);
  assert.ok(r.find((i) => i.page === 'root')?.anchor?.where);
});

test('CLI：new --html → コメント → pull（JSON）に where。HTML のページの行が、vN.html と合う', () => {
  const cli = JSON.parse(runCli(p.dir, ['new', 'cli', '--html', '--title', '図解'], PAGE)) as { rootPage: string };
  p.actions.comment({
    topic: 'cli',
    page: 'root',
    version: 1,
    anchor: html({ quote: 'まとめの段落です。', prefix: 'まとめ\n' }) as never,
    text: '質問',
  });
  p.actions.comment({
    topic: 'cli',
    page: 'root',
    version: 1,
    anchor: html({ sel: 'h1#top', blockTag: 'h1', blockText: '認証の仕組み' }) as never,
    text: '要素への質問',
  });
  p.actions.submit({ topic: 'cli' });
  const out = JSON.parse(runCli(p.dir, ['pull', 'cli'])) as {
    pages: Record<string, { file: string; kind?: string }>;
    items: FeedbackItem[];
  };
  assert.equal(out.pages.root?.kind, 'html');
  assert.equal(out.pages.root?.file, cli.rootPage);
  const src = fs.readFileSync(cli.rootPage, 'utf8').split('\n');
  const [text, element] = out.items;
  assert.deepEqual(text?.anchor?.where, { headings: ['認証の仕組み', 'まとめ'], lines: [13, 13], version: 1 });
  assert.ok(src[(text?.anchor?.where?.lines[0] ?? 0) - 1]?.includes('まとめの段落です。'));
  assert.deepEqual(element?.anchor?.where, { headings: ['認証の仕組み'], lines: [5, 5], version: 1 });
  assert.equal(element?.anchor?.sel, 'h1#top');
});

test('where を付けた poll の出力は、保存した round を変えない（付け直す・再読み込みしても同じ）', () => {
  comment(html({ quote: 'まとめの段落です。', prefix: 'まとめ\n' }));
  submit();
  const file = path.join(dirOf(), 'rounds', '001.json');
  const before = fs.readFileSync(file, 'utf8');
  items();
  items();
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('対照：Markdown だけのトピックの出力に、sel・HTML の項目は現れない', () => {
  makeTopic(p, 'demo');
  p.actions.comment({
    topic: 'demo',
    page: 'root',
    version: 1,
    anchor: {
      blockId: 'b1',
      blockHash: 'h',
      blockTag: 'P',
      blockText: '本文です。',
      quote: '本文',
      prefix: '',
      suffix: '',
      label: '',
    },
    text: '質問',
  });
  p.actions.submit({ topic: 'demo' });
  const r = p.agent.peek('demo');
  assert.equal(r.status, 'feedback');
  const a = r.status === 'feedback' ? r.items[0]?.anchor : null;
  assert.deepEqual(Object.keys(a ?? {}), ['quote', 'label', 'prefix', 'suffix', 'where']);
  assert.equal(r.status === 'feedback' ? 'kind' in (r.pages.root ?? {}) : true, false);
});

// `apply` とフロー（F77）：`pages[].flow`・`revisions[].flow`（JSON のオブジェクト）・子ページ（`cards[].page`：同じ apply で作るページを含め、全部そろってから検査）・
// 種類の取り違え（Markdown・HTML・フローは、互いに渡せない）・`threads[].anchor.flow`・出力の `flow[]`（要約）・**すべて検査してから書く**（誤りが 1 つでもあれば、何も書かない）。資料・コメントは、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ApplyResult } from '../../src/server/apply';
import { readFlow, serializeFlow } from '../../src/shared/flow';
import { addComment, makeTopic, type Project, readThreads, removeProject, submit, tempProject } from './helpers';

const FLOW = {
  direction: 'LR',
  cards: [
    { id: 'apply', kind: 'start', title: '申請する' },
    { id: 'check', kind: 'decision', title: '金額は 5 万円以上？', page: 'rules' },
    { id: 'boss', title: '上長が承認する' },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'check', to: 'pay', label: '少額' },
    { id: 'again', from: 'boss', to: 'apply', label: '差し戻し' },
  ],
};
const RULES = { id: 'rules', title: '規則', markdown: '# 規則\n\n5 万円で分かれる。\n' };

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p, 'demo');
});
afterEach(() => removeProject(p));

const dir = () => path.join(p.dir, '.rikai', 'demo');
const pageFile = (page: string, v: number, ext = 'flow.json') => path.join(dir(), 'pages', page, `v${v}.${ext}`);
/** トピックの全ファイル（相対パス → 文字）。何も書かれなかったことの確認に使う */
const snapshot = (): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else out[path.relative(dir(), f)] = fs.readFileSync(f, 'utf8');
    }
  };
  walk(dir());
  return out;
};
const errorsOf = (payload: unknown): string[] => {
  const before = snapshot();
  try {
    p.agent.cmdApply('demo', payload);
  } catch (e) {
    expect(snapshot(), '誤りがあれば、何も書かない').toEqual(before);
    return (e as Error).message.split('\n');
  }
  throw new Error('投げるはず');
};
const apply = (payload: unknown): ApplyResult => p.agent.cmdApply('demo', payload);
const flowAnchor = (flow: unknown) => ({
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
  flow,
});
const commentOn = (page: string, flow: unknown, version = 1): string =>
  p.actions.comment({ topic: 'demo', page, version, anchor: flowAnchor(flow) as never, text: '質問です' }).thread;

// ---- 作る・直す ----

test('pages[].flow：フローのページを作る。保存する形で vN.flow.json に書き、ページの kind は flow。子ページは、同じ apply の中の、前でも後ろでもよい', () => {
  const r = apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  expect(r.newPages).toEqual(['flow', 'rules']);
  const meta = p.store.loadMeta('demo');
  expect(meta.pages.flow).toMatchObject({ title: 'フロー', parent: 'root', versions: 1, kind: 'flow' });
  expect(meta.pages.rules?.kind).toBeUndefined();
  const saved = fs.readFileSync(pageFile('flow', 1), 'utf8');
  expect(saved).toBe(serializeFlow(readFlow(JSON.stringify(FLOW)) as never));
  expect(fs.existsSync(pageFile('flow', 1, 'md'))).toBe(false);
  // 子ページが先でもよい（親は、先に作ったページだけ）
  p = tempProject();
  makeTopic(p, 'demo');
  apply({ pages: [RULES, { id: 'flow', title: 'フロー', parent: 'rules', flow: FLOW }] });
  expect(p.store.loadMeta('demo').pages.flow?.parent).toBe('rules');
});

test('子ページ：既存のページも指せる。存在しないページ・フロー自身は、400 で、何も書かない', () => {
  apply({ pages: [RULES] });
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }] });
  expect(
    errorsOf({ pages: [{ id: 'f2', title: 'x', flow: { cards: [{ id: 'a', title: 't', page: 'nothing' }] } }] }),
  ).toEqual(['pages[0].flow.cards[0].page が存在しない: nothing']);
  expect(
    errorsOf({ pages: [{ id: 'f2', title: 'x', flow: { cards: [{ id: 'a', title: 't', page: 'f2' }] } }] }),
  ).toEqual(['pages[0].flow.cards[0].page は、このフローのページ自身を指せません']);
  expect(errorsOf({ revisions: [{ page: 'flow', flow: { cards: [{ id: 'a', title: 't', page: 'flow' }] } }] })).toEqual(
    ['revisions[0].flow.cards[0].page は、このフローのページ自身を指せません'],
  );
  // 別のフローのページ・root も、指せる（ページであれば）
  apply({ revisions: [{ page: 'flow', flow: { cards: [{ id: 'a', title: 't', page: 'root' }] } }] });
});

test('revisions[].flow：新しい版（全文）。版が 1 つ進み、前の版のファイルは、そのまま。title も直せる', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  const v1 = fs.readFileSync(pageFile('flow', 1), 'utf8');
  const r = apply({
    revisions: [
      {
        page: 'flow',
        title: '直したフロー',
        flow: { ...FLOW, direction: 'TB', cards: [...FLOW.cards, { id: 'new', title: '追加' }] },
      },
    ],
  });
  expect(r.revised).toEqual({ flow: 2 });
  expect(p.store.loadMeta('demo').pages.flow).toMatchObject({ title: '直したフロー', versions: 2, kind: 'flow' });
  expect(fs.readFileSync(pageFile('flow', 1), 'utf8')).toBe(v1);
  expect(readFlow(fs.readFileSync(pageFile('flow', 2), 'utf8'))?.direction).toBe('TB');
});

// ---- 種類の取り違え ----

test('種類の取り違え：フローのページに markdown・html、Markdown・HTML のページに flow は、渡せない（ほかの誤りと一緒に集める）', () => {
  apply({
    pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, { id: 'flow2', title: 'フロー 2', flow: FLOW }, RULES],
  });
  apply({ pages: [{ id: 'page', title: 'ページ', html: '<!doctype html><p>x' }] });
  expect(
    errorsOf({
      revisions: [
        { page: 'flow', markdown: '# x' },
        { page: 'flow2', html: '<p>x' },
        { page: 'rules', flow: FLOW },
        { page: 'page', flow: FLOW },
        { page: 'root', flow: FLOW },
      ],
    }),
  ).toEqual([
    'revisions[0].markdown は渡せません。このページは フロー のページです。flow で渡してください',
    'revisions[1].html は渡せません。このページは フロー のページです。flow で渡してください',
    'revisions[2].flow は渡せません。このページは Markdown のページです。markdown で渡してください',
    'revisions[3].flow は渡せません。このページは HTML のページです。html で渡してください',
    'revisions[4].flow は渡せません。このページは Markdown のページです。markdown で渡してください',
  ]);
  expect(errorsOf({ revisions: [{ page: 'flow' }] })).toEqual(['revisions[0].flow が空']);
  expect(errorsOf({ revisions: [{ page: 'flow', flow: null }] })).toEqual(['revisions[0].flow が空']);
});

test('pages[]：markdown・html・flow は、どれか 1 つだけ。複数は断る（Markdown と HTML は、いままでの文言）', () => {
  expect(errorsOf({ pages: [{ id: 'a', title: 'x', markdown: '# x', flow: FLOW }] })).toEqual([
    'pages[0] は、markdown・html・flow の、どれか 1 つだけ指定してください',
  ]);
  expect(errorsOf({ pages: [{ id: 'a', title: 'x', html: '<p>x', flow: FLOW }] })).toEqual([
    'pages[0] は、markdown・html・flow の、どれか 1 つだけ指定してください',
  ]);
  expect(errorsOf({ pages: [{ id: 'a', title: 'x', markdown: '# x', html: '<p>x' }] })).toEqual([
    'pages[0] は、markdown と html の、どちらか 1 つだけ指定してください',
  ]);
  expect(errorsOf({ pages: [{ id: 'a', title: 'x' }] })).toEqual(['pages[0].markdown が空']);
});

test('flow は、JSON のオブジェクト。文字（JSON を文字にしたもの）・配列・数は、400', () => {
  for (const bad of [JSON.stringify(FLOW), [], 3, true]) {
    const errs = errorsOf({ pages: [{ id: 'a', title: 'x', flow: bad }] });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/^pages\[0\]\.flow は JSON のオブジェクトで指定してください/);
  }
});

// ---- 検査：すべて成功するか、何も書かない ----

test('誤りが 1 つでもあれば、何も書かない：正しいフロー・返信・新しいページがあっても、フローの誤り 1 つで、すべて取り消し', () => {
  const t = addComment(p);
  submit(p);
  const errs = errorsOf({
    replies: [{ thread: t, body: '返信' }],
    revisions: [{ page: 'root', markdown: '# 直した\n' }],
    pages: [
      { id: 'good', title: '良', flow: FLOW },
      { id: 'badflow', title: '悪', flow: { cards: [{ id: 'a', title: 't', lable: 'x' }] } },
      RULES,
    ],
  });
  expect(errs).toEqual([
    'pages[1].flow.cards[0].lable は使えません（使えるキー：id・kind・title・summary・tag・tone・page）',
  ]);
  expect(p.store.loadMeta('demo').pending).toEqual([1]);
});

test('座標・未知のキー・重複 id・端点なし・自己ループ・数の上限・__proto__ は、400（値を文言に入れない）', () => {
  const evil = JSON.parse('{"cards": [{"id": "a", "title": "秘密の題", "__proto__": {"x": 1}}]}');
  const errs = errorsOf({
    pages: [
      { id: 'p0', title: 'x', flow: { cards: [{ id: 'a', title: '秘密の題', x: 10, y: 20 }] } },
      {
        id: 'p1',
        title: 'x',
        flow: {
          cards: [
            { id: 'a', title: 't' },
            { id: 'a', title: 't' },
          ],
        },
      },
      {
        id: 'p2',
        title: 'x',
        flow: { cards: [{ id: 'a', title: 't' }], edges: [{ from: 'a' }, { from: 'a', to: 'a' }] },
      },
      { id: 'p3', title: 'x', flow: { cards: Array.from({ length: 201 }, (_, i) => ({ id: `c${i}`, title: 't' })) } },
      { id: 'p4', title: 'x', flow: evil },
    ],
  });
  expect(errs).toEqual([
    'pages[0].flow.cards[0].x は使えません（座標・大きさは書けません。rikai が自動で配置します）',
    'pages[0].flow.cards[0].y は使えません（座標・大きさは書けません。rikai が自動で配置します）',
    'pages[1].flow.cards[1].id が重複しています',
    'pages[2].flow.edges[0].to が必要です',
    'pages[2].flow.edges[1] は自己ループ（from と to が同じ）にできません',
    'pages[3].flow.cards は 200 個まで',
    'pages[4].flow.cards[0].__proto__ は使えません（使えるキー：id・kind・title・summary・tag・tone・page）',
  ]);
  expect(errs.join('\n')).not.toContain('秘密');
});

test('Markdown・HTML の入力の検査は、いままでと同じ（flow を足しても、文言・動作が変わらない）', () => {
  expect(errorsOf({ pages: [{ id: 'a', title: 'x', markdown: '  ' }] })).toEqual(['pages[0].markdown が空']);
  expect(errorsOf({ revisions: [{ page: 'root', html: '<p>x' }] })).toEqual([
    'revisions[0].html は渡せません。このページは Markdown のページです。markdown で渡してください',
  ]);
  const r = apply({ revisions: [{ page: 'root', markdown: '# 直した\n' }] });
  expect(r.revised).toEqual({ root: 2 });
  expect(r).not.toHaveProperty('flow');
});

// ---- 出力の要約 ----

test('出力の flow[]：前の版との数（kept・added・removed）と、未解決のスレッドの付け先が、新しい版に残ったか。解決済みは出さない。Markdown・初版は出さない', () => {
  const first = apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  expect(first).not.toHaveProperty('flow');
  const t1 = commentOn('flow', { kind: 'card', id: 'boss' });
  const t2 = commentOn('flow', { kind: 'edge', id: 'check>pay#2' });
  const t3 = commentOn('flow', { kind: 'card', id: 'pay' });
  const t4 = commentOn('flow', { kind: 'edge', id: 'again' });
  p.actions.resolve({ topic: 'demo', thread: t3, resolved: true });
  const r = apply({
    revisions: [
      {
        page: 'flow',
        flow: {
          ...FLOW,
          cards: [
            ...FLOW.cards.filter((c) => c.id !== 'boss'),
            { id: 'extra', title: '追加' },
            { id: 'extra2', title: '追加 2' },
          ],
          edges: [
            { from: 'apply', to: 'check' },
            { from: 'check', to: 'pay', label: 'いいえ' },
          ],
        },
      },
    ],
  });
  expect(r.flow).toEqual([
    {
      page: 'flow',
      version: 2,
      cards: { kept: 3, added: 2, removed: 1 },
      edges: { kept: 2, added: 0, removed: 3 },
      commented: [
        { thread: t1, kind: 'card', id: 'boss', state: 'removed' },
        { thread: t2, kind: 'edge', id: 'check>pay#2', state: 'removed' },
        { thread: t4, kind: 'edge', id: 'again', state: 'removed' },
      ],
    },
  ]);
  // 残ったものは kept
  const r2 = apply({
    revisions: [
      {
        page: 'flow',
        flow: {
          ...FLOW,
          cards: [
            ...FLOW.cards.filter((c) => c.id !== 'boss'),
            { id: 'boss', title: '戻した' },
            { id: 'extra', title: '追加' },
            { id: 'extra2', title: '追加 2' },
          ],
          edges: [
            { from: 'apply', to: 'check' },
            { from: 'check', to: 'pay', label: 'いいえ' },
            { from: 'check', to: 'pay', label: '少額' },
            { id: 'again', from: 'boss', to: 'apply' },
          ],
        },
      },
    ],
  });
  expect(r2.flow?.[0]?.commented.map((c) => [c.id, c.state])).toEqual([
    ['boss', 'kept'],
    ['check>pay#2', 'kept'],
    ['again', 'kept'],
  ]);
});

test('フローのページを直しても、follow（文の探し直し）は出ない（付け先は id）。文の位置を持つ、おかしなコメントがあっても、投げない', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  p.actions.comment({
    topic: 'demo',
    page: 'flow',
    version: 1,
    anchor: { ...flowAnchor(undefined), quote: '申請する', blockHash: 'h' } as never,
    text: '質問です',
  });
  const r = apply({ revisions: [{ page: 'flow', flow: { cards: [{ id: 'z', title: '全然ちがう' }] } }] });
  expect(r).not.toHaveProperty('follow');
});

// ---- threads[].anchor.flow ----

test('threads[].anchor.flow：カード・線（導いた ID・書いた id）を指せる。手がかり（題・端点・label）は、サーバーが付ける。同じ apply で作るフローも指せる', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  const r = apply({
    threads: [
      { page: 'flow', body: 'このカードは？', anchor: { flow: { kind: 'card', id: 'check' } } },
      { page: 'flow', body: 'この線は？', anchor: { flow: { kind: 'edge', id: 'check>pay#2' } } },
      {
        page: 'flow',
        body: 'この線は？',
        anchor: { flow: { kind: 'edge', id: 'again', title: '無視される', extra: 1 } },
      },
    ],
  });
  expect(r.newThreads).toHaveLength(3);
  const th = readThreads(p).threads;
  expect(th.map((t) => t.anchor?.flow)).toEqual([
    { kind: 'card', id: 'check', title: '金額は 5 万円以上？' },
    { kind: 'edge', id: 'check>pay#2', from: 'check', to: 'pay', label: '少額' },
    { kind: 'edge', id: 'again', from: 'boss', to: 'apply', label: '差し戻し' },
  ]);
  const created = apply({
    pages: [{ id: 'f2', title: '新', flow: { cards: [{ id: 'x', title: 'エックス' }] } }],
    threads: [{ page: 'f2', body: '確認', anchor: { flow: { kind: 'card', id: 'x' } } }],
  });
  expect(created.newThreads).toHaveLength(1);
  expect(readThreads(p).threads.at(-1)?.anchor?.flow).toEqual({ kind: 'card', id: 'x', title: 'エックス' });
});

test('threads[].anchor.flow の検査：存在しない id・種類の取り違え・形の誤り・フローでないページは、400。この apply で直したあとの版で見る', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  const th = (flow: unknown, page = 'flow') => ({ threads: [{ page, body: 'x', anchor: { flow } }] });
  expect(errorsOf(th({ kind: 'card', id: 'nothing' }))).toEqual([
    'threads[0].anchor.flow.id が存在しない: nothing（このページの最新版の cards[].id）',
  ]);
  expect(errorsOf(th({ kind: 'edge', id: 'boss>pay' }))).toEqual([
    'threads[0].anchor.flow.id が存在しない: boss>pay（このページの最新版の edges[].id か、導いた ID）',
  ]);
  expect(errorsOf(th({ kind: 'card', id: 'check>pay' }))[0]).toMatch(/不正です/);
  for (const bad of [
    'card',
    7,
    [],
    { kind: 'node', id: 'a' },
    { kind: 'card' },
    { kind: 'card', id: 'a b' },
    { kind: 'edge', id: 'a>b#1' },
  ]) {
    expect(errorsOf(th(bad))[0], JSON.stringify(bad)).toMatch(
      /^threads\[0\]\.anchor\.flow (が不正です|はオブジェクトで指定)/,
    );
  }
  expect(errorsOf(th({ kind: 'card', id: 'check' }, 'root'))).toEqual([
    'threads[0].anchor.flow は、フローのページにだけ付けられます（root は Markdown のページです）',
  ]);
  expect(errorsOf(th({ kind: 'card', id: 'check' }, 'nothing'))).toEqual(['threads[0].page が存在しない: nothing']);
  // 同じ apply で消すカードは、もう指せない・同じ apply で足すカードは指せる
  expect(
    errorsOf({
      revisions: [{ page: 'flow', flow: { cards: [{ id: 'only', title: '唯一' }] } }],
      threads: [{ page: 'flow', body: 'x', anchor: { flow: { kind: 'card', id: 'check' } } }],
    }),
  ).toHaveLength(1);
  const ok = apply({
    revisions: [{ page: 'flow', flow: { cards: [{ id: 'only', title: '唯一' }] } }],
    threads: [{ page: 'flow', body: 'x', anchor: { flow: { kind: 'card', id: 'only' } } }],
  });
  expect(ok.newThreads).toHaveLength(1);
});

test('threads[].page が、ページ名でない文字（版のファイルの下の道・上へ抜ける道・ないページ）でも、anchor.flow があっても 400（ファイルを開こうとして 500 にならない）', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  for (const page of ['flow/v1.flow.json/x', '../../..', 'nope']) {
    expect(errorsOf({ threads: [{ page, body: 'x', anchor: { flow: { kind: 'card', id: 'check' } } }] }), page).toEqual(
      [`threads[0].page が存在しない: ${page}`],
    );
  }
});

test('Markdown・HTML のページへの anchor.slide・anchor.flow の検査は、取り違えを断る（slide はフローのページに付けられない）', () => {
  apply({ pages: [{ id: 'flow', title: 'フロー', flow: FLOW }, RULES] });
  expect(errorsOf({ threads: [{ page: 'flow', body: 'x', anchor: { slide: { id: 's1' } } }] })).toEqual([
    'threads[0].anchor.slide は、HTML のページにだけ付けられます（flow は Markdown のページです）',
  ]);
});

test('flow のキーを持たない anchor・threads は、いままでと同じ形で保存される（threads.json に flow が現れない）', () => {
  apply({ threads: [{ page: 'root', body: '確認', anchor: { quote: '本文', label: 'x' } }] });
  expect(fs.readFileSync(path.join(dir(), 'threads.json'), 'utf8')).not.toContain('"flow"');
});

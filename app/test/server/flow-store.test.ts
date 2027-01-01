// フローのページ（F77）の保存（`server/store.ts`）：データの版 3（`schemaFor`・下げない）・版のファイル（`pageExt`・`pageFileOf`：種類の分岐は 1 か所）・`newTopic` の種別（フローは、検査して、保存する形で書く）・古い rikai の 409。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { isSupported, kindEntry, pageExt, SCHEMA, schemaFor } from '../../src/server/store';
import { httpError, type Project, removeProject, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const FLOW = {
  direction: 'TB',
  cards: [
    { id: 'a', title: '始まり', kind: 'start' },
    { id: 'b', title: '終わり', kind: 'end' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};
const flowText = JSON.stringify(FLOW);
const metaOf = (slug: string) => JSON.parse(fs.readFileSync(path.join(p.dir, '.rikai', slug, 'meta.json'), 'utf8'));
const dirOf = (slug: string) => path.join(p.dir, '.rikai', slug);

test('schemaFor：フローのページがあれば 3・HTML のページがあれば 2・なければ 1。いまの版より下げない', () => {
  const page = (kind?: 'md' | 'html' | 'flow') => ({
    title: 't',
    parent: null,
    versions: 1,
    createdAt: 'x',
    ...(kind ? { kind } : {}),
  });
  expect(SCHEMA).toBe(4);
  expect(schemaFor({ pages: { root: page() } })).toBe(1);
  expect(schemaFor({ pages: { root: page('md') } })).toBe(1);
  expect(schemaFor({ pages: { root: page('html') } })).toBe(2);
  expect(schemaFor({ pages: { root: page('flow') } })).toBe(3);
  expect(schemaFor({ pages: { root: page('html'), sub: page('flow') } })).toBe(3);
  expect(schemaFor({ pages: { root: page('md'), sub: page('html') } })).toBe(2);
  expect(schemaFor({ schema: 3, pages: { root: page() } })).toBe(3);
  expect(schemaFor({ schema: 2, pages: { root: page() } })).toBe(2);
  expect(schemaFor({ schema: 1, pages: { root: page('flow') } })).toBe(3);
  expect(schemaFor({ schema: 'x' as unknown as number, pages: { root: page('flow') } })).toBe(3);
});

test('pageExt：種類ごとの拡張子（md・html・flow.json）。ない種類は md。知らない種類は、黙って Markdown にせず 409', () => {
  expect(pageExt(undefined)).toBe('md');
  expect(pageExt('md')).toBe('md');
  expect(pageExt('html')).toBe('html');
  expect(pageExt('flow')).toBe('flow.json');
  assert.throws(() => pageExt('slides' as never), httpError(409, /知らないページの種類/));
  expect(kindEntry('md')).toEqual({});
  expect(kindEntry('html')).toEqual({ kind: 'html' });
  expect(kindEntry('flow')).toEqual({ kind: 'flow' });
});

test('newTopic（flow）：検査して、保存する形（キーの順・2 字下げ・末尾の改行）で、v1.flow.json に書く。ページの kind・データの版 3', () => {
  const meta = p.store.newTopic('fl', '題', '試験', `  ${flowText}  `, 'flow');
  expect(meta.pages.root?.kind).toBe('flow');
  expect(p.store.pageFileOf(meta, 'root', 1)).toBe(path.join(dirOf('fl'), 'pages', 'root', 'v1.flow.json'));
  const saved = fs.readFileSync(path.join(dirOf('fl'), 'pages', 'root', 'v1.flow.json'), 'utf8');
  expect(saved).toBe(`{
  "direction": "TB",
  "cards": [
    {
      "id": "a",
      "kind": "start",
      "title": "始まり"
    },
    {
      "id": "b",
      "kind": "end",
      "title": "終わり"
    }
  ],
  "edges": [
    {
      "from": "a",
      "to": "b"
    }
  ]
}
`);
  expect(fs.existsSync(path.join(dirOf('fl'), 'pages', 'root', 'v1.md'))).toBe(false);
  expect(metaOf('fl').schema).toBe(3);
  expect(metaOf('fl').pages.root.kind).toBe('flow');
  // 保存形のキーの順（Markdown・HTML・ボードのトピックの保存形は、board-golden が 1 バイト単位で固定している）
  expect(Object.keys(metaOf('fl'))).toEqual([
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
  expect(Object.keys(metaOf('fl').pages.root)).toEqual(['title', 'parent', 'versions', 'createdAt', 'kind']);
});

test('newTopic（flow）：誤りは、400 で、フォルダも作らない（検査が先）。JSON でない・空・フローでない・未知のキー・子ページ（new は、ページが root だけ）', () => {
  const bad: Array<[string, RegExp]> = [
    ['', /資料\(Flow JSON\)が空/],
    ['   \n', /資料\(Flow JSON\)が空/],
    ['{', /Flow JSON が不正です/],
    ['# 題\n\n本文', /Flow JSON が不正です/],
    ['"文字"', /JSON のオブジェクトで指定/],
    ['[]', /JSON のオブジェクトで指定/],
    ['{"cards": []}', /cards は 1 個以上/],
    [JSON.stringify({ cards: [{ id: 'a', title: 't', x: 1 }] }), /座標・大きさは書けません/],
    [JSON.stringify({ cards: [{ id: 'a', title: 't', page: 'sub' }] }), /page が存在しない: sub/],
    [JSON.stringify({ cards: [{ id: 'a', title: 't', page: 'root' }] }), /このフローのページ自身/],
  ];
  for (const [text, pattern] of bad) {
    assert.throws(() => p.store.newTopic('bad', '題', '試験', text, 'flow'), httpError(400, pattern), text);
    expect(fs.existsSync(dirOf('bad')), text).toBe(false);
  }
});

test('newTopic（flow）の誤りは、すべて集めて 1 回で返す', () => {
  const text = JSON.stringify({
    cards: [{ id: 'a' }, { id: 'a', title: 't', kind: 'x' }],
    edges: [{ from: 'a', to: 'z' }],
  });
  try {
    p.store.newTopic('bad', '題', '試験', text, 'flow');
    assert.fail('投げる');
  } catch (e) {
    expect((e as Error).message.split('\n')).toEqual([
      'flow.cards[0].title が必要です',
      'flow.cards[1].id が重複しています',
      'flow.cards[1].kind は start / step / decision / end のどれか',
      'flow.edges[0].to が、存在しないカードを指しています',
    ]);
  }
});

test('同じ名前の new は 409（種類によらない）。Markdown・HTML の new は、いままでどおり', () => {
  p.store.newTopic('fl', '題', '試験', flowText, 'flow');
  assert.throws(() => p.store.newTopic('fl', '題', '試験', flowText, 'flow'), httpError(409, /既にあります/));
  assert.throws(() => p.store.newTopic('fl', '題', '試験', '# 題', 'md'), httpError(409, /既にあります/));
  assert.throws(() => p.store.newTopic('md', '題', '試験', '', 'md'), httpError(400, /資料\(Markdown\)が空/));
  assert.throws(() => p.store.newTopic('ht', '題', '試験', ' ', 'html'), httpError(400, /資料\(HTML\)が空/));
});

test('データの版：4 まで読める。新しい版は、409（新しい rikai に更新）。フローのトピックは、保存し直しても、3 のまま（下げない）', () => {
  p.store.newTopic('fl', '題', '試験', flowText, 'flow');
  expect(isSupported({ schema: 3 })).toBe(true);
  expect(isSupported({ schema: SCHEMA + 1 })).toBe(false);
  p.store.mutate('fl', () => ({}));
  expect(metaOf('fl').schema).toBe(3);
  const file = path.join(dirOf('fl'), 'meta.json');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.schema = SCHEMA + 2; // SCHEMA + 1 は、廃止した動画ボードの版
  fs.writeFileSync(file, JSON.stringify(m));
  assert.throws(() => p.store.loadMeta('fl'), httpError(409, /版 4 までです。新しい rikai に更新/));
});

test('古い rikai（版 2 まで）は、フローのトピックを断る：フローのトピックの schema は 2 より大きい。Markdown・HTML のトピックは、2 以下のまま', () => {
  const OLD_SCHEMA = 2; // フローを足す前の rikai の `SCHEMA`
  p.store.newTopic('fl', '題', '試験', flowText, 'flow');
  p.store.newTopic('md', '題', '試験', '# 題\n');
  p.store.newTopic('ht', '題', '試験', '<!doctype html><p>x', 'html');
  expect(metaOf('fl').schema).toBeGreaterThan(OLD_SCHEMA);
  expect(metaOf('md').schema).toBeLessThanOrEqual(OLD_SCHEMA);
  expect(metaOf('ht').schema).toBeLessThanOrEqual(OLD_SCHEMA);
});

test('Markdown のトピックに、フローのページが足されると、そのトピックだけ 3 になる（apply）。HTML のページがあっても下がらない', () => {
  p.store.newTopic('md', '題', '試験', '# 題\n');
  expect(metaOf('md').schema).toBe(1);
  p.agent.cmdApply('md', { pages: [{ id: 'flow', title: 'フロー', flow: FLOW }] });
  expect(metaOf('md').schema).toBe(3);
  p.agent.cmdApply('md', { pages: [{ id: 'html', title: 'HTML', html: '<!doctype html><p>x' }] });
  expect(metaOf('md').schema).toBe(3);
  expect(p.store.pageFileOf(p.store.loadMeta('md'), 'flow', 1)).toBe(
    path.join(dirOf('md'), 'pages', 'flow', 'v1.flow.json'),
  );
  expect(p.store.pageFileOf(p.store.loadMeta('md'), 'html', 1)).toBe(
    path.join(dirOf('md'), 'pages', 'html', 'v1.html'),
  );
  expect(p.store.pageFileOf(p.store.loadMeta('md'), 'root', 1)).toBe(path.join(dirOf('md'), 'pages', 'root', 'v1.md'));
});

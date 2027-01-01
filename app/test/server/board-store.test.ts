// ボードのページ（F78）の保存（`server/store.ts`）：データの版 4（`schemaFor`・下げない）・版のファイル（`pageExt`・`pageFileOf`）・`newTopic` の種別（ボードは、名前の規則だけを検査して、保存する形で書く：画像は、まだなくてよい）・
// 古い rikai の 409・種別の取り違え（ボードのページを、Markdown として読まない）。資料・題は、作り物。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { isSupported, kindEntry, pageExt, SCHEMA, schemaFor } from '../../src/server/store';
import { HttpError } from '../../src/server/util';
import { readBoard } from '../../src/shared/board';
import type { PageKind } from '../../src/shared/types';
import { BOARD3, putAsset, putBoard3Images, REAL_JPEG_EXIF } from '../support/board';
import { solidPng } from '../support/png';
import { httpError, makeTopic, type Project, removeProject, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const boardText = JSON.stringify(BOARD3);
const metaOf = (slug: string) => JSON.parse(fs.readFileSync(path.join(p.dir, '.rikai', slug, 'meta.json'), 'utf8'));
const dirOf = (slug: string) => path.join(p.dir, '.rikai', slug);

test('schemaFor：ボードのページがあれば 4・フローなら 3・HTML なら 2・なければ 1。いまの版より下げない', () => {
  const page = (kind?: PageKind) => ({
    title: 't',
    parent: null,
    versions: 1,
    createdAt: 'x',
    ...(kind ? { kind } : {}),
  });
  expect(SCHEMA).toBe(4);
  expect(schemaFor({ pages: { root: page('board') } })).toBe(4);
  expect(schemaFor({ pages: { root: page('md'), sub: page('board') } })).toBe(4);
  expect(schemaFor({ pages: { root: page('flow'), sub: page('board'), s2: page('html') } })).toBe(4);
  expect(schemaFor({ pages: { root: page('flow') } })).toBe(3);
  expect(schemaFor({ pages: { root: page('html') } })).toBe(2);
  expect(schemaFor({ pages: { root: page() } })).toBe(1);
  expect(schemaFor({ schema: 4, pages: { root: page() } })).toBe(4);
  expect(schemaFor({ schema: 1, pages: { root: page('board') } })).toBe(4);
  expect(schemaFor({ schema: 'x' as unknown as number, pages: { root: page('board') } })).toBe(4);
});

test('pageExt：ボードは board.json。kindEntry は、ボードの kind を持つ（Markdown は持たない）。知らない種類は 409', () => {
  expect(pageExt('board')).toBe('board.json');
  expect(kindEntry('board')).toEqual({ kind: 'board' });
  expect(kindEntry('md')).toEqual({});
  assert.throws(() => pageExt('boards' as unknown as PageKind), httpError(409, /知らないページの種類/));
});

test('newTopic（board）：検査して、保存する形で vN.board.json に書く。ページの kind は board・データの版は 4・pageFileOf は board.json。画像がなくてもよい（asset は付かない）', () => {
  const meta = p.store.newTopic('bd', '題', '試験', boardText, 'board');
  expect(meta.pages.root?.kind).toBe('board');
  expect(metaOf('bd').schema).toBe(4);
  expect(p.store.pageFileOf(meta, 'root', 1)).toBe(path.join(dirOf('bd'), 'pages', 'root', 'v1.board.json'));
  const saved = readBoard(fs.readFileSync(p.store.pageFileOf(meta, 'root', 1), 'utf8'));
  expect(saved?.frames.map((f) => f.id)).toEqual(['splash', 'account', 'notify']);
  expect(saved?.frames.every((f) => f.asset === undefined)).toBe(true);
  expect(fs.existsSync(path.join(dirOf('bd'), 'assets'))).toBe(true);
  expect(fs.readdirSync(path.join(dirOf('bd'), 'assets'))).toEqual([]); // 画像は、AI が置く（new は、何も置かない）
});

test('newTopic（board）：assets/ に、すでにある画像は、apply と同じ検査をして、v1 から asset（寸法・sha・rev 1）が付く。ない画像は、いままでどおり許す（asset なし）。あとの apply は、同じ画像の rev を変えない', () => {
  putAsset(p, 'bd', 's1.png', solidPng(40, 30, [10, 20, 30])); // splash だけ、先に置く
  const meta = p.store.newTopic('bd', '題', '', boardText, 'board');
  const saved = readBoard(fs.readFileSync(p.store.pageFileOf(meta, 'root', 1), 'utf8'));
  const byId = Object.fromEntries((saved?.frames ?? []).map((f) => [f.id, f.asset]));
  expect(byId.splash).toMatchObject({ w: 40, h: 30, rev: 1, hist: [] });
  expect(byId.splash?.sha).toMatch(/^[0-9a-f]{16}$/);
  expect(byId.account).toBeUndefined();
  expect(byId.notify).toBeUndefined();
  // 残りの画像を置いて apply：splash は同じ画像（rev 1 のまま）・ほかは初めて asset が付く
  putAsset(p, 'bd', 'a1.png', solidPng(40, 30, [40, 50, 60]));
  putAsset(p, 'bd', 'n1.png', solidPng(40, 30, [70, 80, 90]));
  p.agent.cmdApply('bd', { revisions: [{ page: 'root', board: BOARD3 }] });
  const v2 = readBoard(fs.readFileSync(p.store.pageFileOf(p.store.loadMeta('bd'), 'root', 2), 'utf8'));
  expect(v2?.frames.map((f) => f.asset?.rev)).toEqual([1, 1, 1]);
  expect(v2?.frames[0]?.asset?.sha).toBe(byId.splash?.sha);
});

test('newTopic（board）：assets/ にある画像が不正（SVG の偽装・形式と拡張子の不一致）なら、apply と同じ文言で 400。meta.json は作らない', () => {
  putAsset(p, 'bd', 's1.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  putAsset(p, 'bd', 'a1.png', solidPng(40, 30, [40, 50, 60]));
  let msg = '';
  try {
    p.store.newTopic('bd', '題', '', boardText, 'board');
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    expect((e as HttpError).status).toBe(400);
    msg = (e as Error).message;
  }
  expect(msg.split('\n')).toEqual([
    'board.frames[0].image: 画像の形式が読めません（png・jpeg・gif・webp だけ。SVG は使えません）（s1.png）',
  ]);
  expect(fs.existsSync(path.join(dirOf('bd'), 'meta.json'))).toBe(false);
  putAsset(p, 'bd', 's1.png', REAL_JPEG_EXIF.data); // .png なのに JPEG
  expect(() => p.store.newTopic('bd', '題', '', boardText, 'board')).toThrow(
    /画像の形式が、拡張子と合いません（s1.png）/,
  );
  expect(fs.existsSync(path.join(dirOf('bd'), 'meta.json'))).toBe(false);
});

test('newTopic（board）：誤りは、すべて集めて 400。何も作らない（フォルダも）。空・JSON でない・オブジェクトでない・名前の規則（SVG の拡張子・assets の外）', () => {
  assert.throws(() => p.store.newTopic('bd', '題', '', '', 'board'), httpError(400, /資料\(Board JSON\)が空/));
  assert.throws(() => p.store.newTopic('bd', '題', '', '  \n', 'board'), httpError(400, /資料\(Board JSON\)が空/));
  assert.throws(() => p.store.newTopic('bd', '題', '', '{', 'board'), httpError(400, /Board JSON が不正です/));
  assert.throws(() => p.store.newTopic('bd', '題', '', '[]', 'board'), httpError(400, /JSON のオブジェクトで指定/));
  assert.throws(
    () => p.store.newTopic('bd', '題', '', JSON.stringify(JSON.stringify(BOARD3)), 'board'),
    httpError(400, /JSON を文字にしたものは不可/),
  );
  const bad = JSON.stringify({
    frames: [
      { id: 'a', image: 'a.svg', title: 't' },
      { id: 'b', image: '../b.png', title: 't', x: 1 },
    ],
  });
  let msg = '';
  try {
    p.store.newTopic('bd', '題', '', bad, 'board');
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    msg = (e as Error).message;
  }
  expect(msg.split('\n')).toEqual([
    'board.frames[0].image: 名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）: a.svg',
    'board.frames[1].x は使えません（座標・印は書けません。印は、人が画面で書きます）',
    'board.frames[1].image: 名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）: ../b.png',
  ]);
  expect(fs.existsSync(dirOf('bd'))).toBe(false);
});

test('newTopic：同じ名前は 409（種類によらない）。Markdown の new は、いままでどおり', () => {
  p.store.newTopic('bd', '題', '', boardText, 'board');
  assert.throws(() => p.store.newTopic('bd', '題', '', boardText, 'board'), httpError(409, /既にあります/));
  assert.throws(() => p.store.newTopic('bd', '題', '', '# 題', 'md'), httpError(409, /既にあります/));
  makeTopic(p, 'md');
  expect(metaOf('md').schema).toBe(1);
});

test('データの版：4 まで読める。5（廃止した動画ボード）は廃止の案内、6 以上は更新の案内で 409。ボードのトピックは、保存し直しても 4（下げない）', () => {
  p.store.newTopic('bd', '題', '', boardText, 'board');
  expect(isSupported({ schema: 4 })).toBe(true);
  expect(isSupported({ schema: SCHEMA + 1 })).toBe(false);
  p.store.mutate('bd', () => ({}));
  expect(metaOf('bd').schema).toBe(4);
  const file = path.join(dirOf('bd'), 'meta.json');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.schema = 5;
  fs.writeFileSync(file, JSON.stringify(m));
  assert.throws(() => p.store.loadMeta('bd'), httpError(409, /動画ボードは 0\.9\.0 で廃止/));
  m.schema = 6;
  fs.writeFileSync(file, JSON.stringify(m));
  assert.throws(() => p.store.loadMeta('bd'), httpError(409, /版 4 までです。新しい rikai に更新/));
});

test('古い rikai（版 3 まで）は、ボードのトピックを断る：ボードのトピックの schema は 3 より大きい。ほかのトピックは、3 以下のまま', () => {
  const OLD_SCHEMA = 3; // ボードを足す前の rikai の `SCHEMA`
  p.store.newTopic('bd', '題', '', boardText, 'board');
  p.store.newTopic('md', '題', '', '# 題\n');
  p.store.newTopic('fl', '題', '', JSON.stringify({ cards: [{ id: 'a', title: 'a' }] }), 'flow');
  expect(metaOf('bd').schema).toBeGreaterThan(OLD_SCHEMA);
  expect(metaOf('md').schema).toBeLessThanOrEqual(OLD_SCHEMA);
  expect(metaOf('fl').schema).toBeLessThanOrEqual(OLD_SCHEMA);
});

test('ボードのページが足されると、そのトピックだけ 4 になる（apply）。Markdown のままのトピックは 1・フローのページがあっても下がらない', () => {
  makeTopic(p, 'md');
  p.store.newTopic('other', '題', '', '# 題\n');
  expect(metaOf('md').schema).toBe(1);
  putBoard3Images(p, 'md');
  p.agent.cmdApply('md', { pages: [{ id: 'board', title: 'ボード', board: BOARD3 }] });
  expect(metaOf('md').schema).toBe(4);
  expect(metaOf('other').schema).toBe(1);
  expect(p.store.pageFileOf(p.store.loadMeta('md'), 'board', 1)).toBe(
    path.join(dirOf('md'), 'pages', 'board', 'v1.board.json'),
  );
  expect(p.store.pageFileOf(p.store.loadMeta('md'), 'root', 1)).toBe(path.join(dirOf('md'), 'pages', 'root', 'v1.md'));
});

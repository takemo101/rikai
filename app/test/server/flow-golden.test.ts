// フローモード（F77）を足しても、**Markdown・HTML のトピックの保存形が、1 バイトも変わらない**ことの golden。
// 基準（`test/support/golden-before-flow.json`）は、フローを足す前の実装が、同じ場面（`runGoldenScenario`）で出した文字（時刻は固定・一時の場所は `<ROOT>`）。
// 場面：Markdown のトピック（コメント・返信・新しい版・子ページ・AI のスレッド）と、HTML のトピック（スライド・要素のコメント・新しい版・子ページ）の、meta.json・threads.json・rounds・版のファイル。
// もう 1 つ：フローのトピックの保存形（meta.json のキーの順・版 3）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createStore } from '../../src/server/store';
import { goldenFiles, runGoldenScenario } from '../support/golden-scenario';

const BEFORE = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '..', 'support', 'golden-before-flow.json'), 'utf8'),
) as { md: Record<string, string>; html: Record<string, string> };

let root: string;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-02T03:04:05.678Z'));
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-golden-'));
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

test('golden：Markdown のトピックの保存形（meta.json・threads.json・rounds・版のファイル）は、1 バイトも変わらない（schema は 1・kind は現れない）', () => {
  const r = runGoldenScenario(root);
  expect(Object.keys(r.md)).toEqual(Object.keys(BEFORE.md));
  for (const [file, text] of Object.entries(BEFORE.md)) expect(r.md[file], file).toBe(text);
  expect(JSON.parse(r.md['meta.json'] as string).schema).toBe(1);
});

test('golden：HTML のトピックの保存形は、1 バイトも変わらない（schema は 2・kind は html・スライド・要素の印はそのまま）', () => {
  const r = runGoldenScenario(root);
  expect(Object.keys(r.html)).toEqual(Object.keys(BEFORE.html));
  for (const [file, text] of Object.entries(BEFORE.html)) expect(r.html[file], file).toBe(text);
  expect(JSON.parse(r.html['meta.json'] as string).schema).toBe(2);
});

test('同じプロジェクトに、フローのトピックがあっても、Markdown・HTML のトピックの保存形は、変わらない（トピックごとに、版が決まる）', () => {
  const store = createStore(root);
  store.newTopic('flowing', 'フロー', '試験', JSON.stringify({ cards: [{ id: 'a', title: '始まり' }] }), 'flow');
  const r = runGoldenScenario(root);
  for (const [file, text] of Object.entries(BEFORE.md)) expect(r.md[file], file).toBe(text);
  for (const [file, text] of Object.entries(BEFORE.html)) expect(r.html[file], file).toBe(text);
});

test('フローのトピックの保存形：meta.json のキーの順・schema 3・ページの kind・版のファイルは、保存する形の JSON', () => {
  const store = createStore(root);
  store.newTopic(
    'flowing',
    'フロー',
    '試験',
    JSON.stringify({ cards: [{ id: 'a', title: '始まり', tone: 'neutral' }] }),
    'flow',
  );
  const files = goldenFiles(root, 'flowing');
  expect(Object.keys(files)).toEqual(['meta.json', 'pages/root/v1.flow.json', 'threads.json']);
  expect(files['meta.json']).toBe(`{
  "slug": "flowing",
  "title": "フロー",
  "source": "試験",
  "createdAt": "2026-01-02T03:04:05.678Z",
  "rev": 1,
  "round": 0,
  "closed": false,
  "pending": [],
  "pages": {
    "root": {
      "title": "フロー",
      "parent": null,
      "versions": 1,
      "createdAt": "2026-01-02T03:04:05.678Z",
      "kind": "flow"
    }
  },
  "schema": 3
}`);
  expect(files['pages/root/v1.flow.json']).toBe(`{
  "direction": "TB",
  "cards": [
    {
      "id": "a",
      "kind": "step",
      "title": "始まり"
    }
  ],
  "edges": []
}
`);
});

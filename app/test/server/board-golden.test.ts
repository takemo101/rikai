// ボードモード（F78）を足しても、**Markdown・HTML・フローのトピックの保存形と、読み取りの応答が、1 バイトも変わらない**ことの golden。
// 基準（`test/support/golden-before-board.json`）は、ボードを足す前の実装が、同じ場面（`runBoardGoldenScenario`）で出した文字（時刻は固定・一時の場所は `<ROOT>`）：
// Markdown・HTML・フローのトピックの、meta.json・threads.json・rounds・版のファイルと、`GET /api/page/…`・`GET /api/topic/…` の応答の本文。
// もう 1 つ：ボードのトピックの保存形（meta.json のキーの順・版 4・版のファイルは、保存する形の JSON）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createStore } from '../../src/server/store';
import { type BoardGoldenResult, runBoardGoldenScenario } from '../support/golden-board-scenario';
import { goldenFiles } from '../support/golden-scenario';

const BEFORE = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '..', 'support', 'golden-before-board.json'), 'utf8'),
) as BoardGoldenResult;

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

/** 場面を動かして、一時の場所を `<ROOT>` に置き換えた結果 */
async function run(): Promise<BoardGoldenResult> {
  const r = await runBoardGoldenScenario(root);
  return JSON.parse(JSON.stringify(r).split(root).join('<ROOT>')) as BoardGoldenResult;
}

function expectUnchanged(r: BoardGoldenResult): void {
  for (const group of ['md', 'html', 'flow', 'api'] as const) {
    expect(Object.keys(r[group]), group).toEqual(Object.keys(BEFORE[group]));
    for (const [file, text] of Object.entries(BEFORE[group])) expect(r[group][file], `${group} ${file}`).toBe(text);
  }
}

test('golden：Markdown・HTML・フローのトピックの保存形と、読み取りの応答は、1 バイトも変わらない（schema は 1・2・3。ボードの kind・キーは現れない）', async () => {
  const r = await run();
  expectUnchanged(r);
  expect(JSON.parse(r.md['meta.json'] as string).schema).toBe(1);
  expect(JSON.parse(r.html['meta.json'] as string).schema).toBe(2);
  expect(JSON.parse(r.flow['meta.json'] as string).schema).toBe(3);
  for (const group of ['md', 'html', 'flow'] as const)
    for (const text of Object.values(r[group])) expect(text, group).not.toMatch(/"board"/);
  for (const text of Object.values(r.api)) expect(text).not.toMatch(/"board"/);
});

test('同じプロジェクトに、ボードのトピックがあっても、ほかのトピックの保存形・応答は変わらない（トピックごとに、版が決まる）', async () => {
  createStore(root).newTopic(
    'boarding',
    'ボード',
    '試験',
    JSON.stringify({ frames: [{ id: 'a', image: 'a.png', title: '最初' }] }),
    'board',
  );
  expectUnchanged(await run());
});

test('ボードのトピックの保存形：meta.json のキーの順・schema 4・ページの kind・版のファイルは、保存する形の JSON（asset は、画像がないので付かない）', () => {
  const store = createStore(root);
  store.newTopic(
    'boarding',
    'ボード',
    '試験',
    JSON.stringify({
      frames: [{ title: '最初', id: 'a', image: 'assets/a.png', caption: '  説明\n', asset: { sha: 'x' } }],
    }),
    'board',
  );
  const files = goldenFiles(root, 'boarding');
  expect(Object.keys(files)).toEqual(['meta.json', 'pages/root/v1.board.json', 'threads.json']);
  expect(files['meta.json']).toBe(`{
  "slug": "boarding",
  "title": "ボード",
  "source": "試験",
  "createdAt": "2026-01-02T03:04:05.678Z",
  "rev": 1,
  "round": 0,
  "closed": false,
  "pending": [],
  "pages": {
    "root": {
      "title": "ボード",
      "parent": null,
      "versions": 1,
      "createdAt": "2026-01-02T03:04:05.678Z",
      "kind": "board"
    }
  },
  "schema": 4
}`);
  expect(files['pages/root/v1.board.json']).toBe(`{
  "aspect": "4:3",
  "frames": [
    {
      "id": "a",
      "image": "a.png",
      "title": "最初",
      "caption": "説明"
    }
  ]
}
`);
});

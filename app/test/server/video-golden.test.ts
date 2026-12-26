// 動画ボード（F82〜F88）を足しても、**Markdown と、画像だけのボードの、保存形・応答・poll が、1 バイトも変わらない**ことの golden。
// 基準（`test/support/golden-before-video.json`）は、動画ボードを足す前の実装が、同じ場面（`runVideoGoldenScenario`）で出した文字。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runVideoGoldenScenario, type VideoGoldenResult } from '../support/golden-video-scenario';

const BEFORE_FILE = path.resolve(import.meta.dirname, '..', 'support', 'golden-before-video.json');

let root: string;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-02T03:04:05.678Z'));
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-golden-video-'));
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

test('golden：Markdown・画像だけのボードの、保存形・読み取りの応答・apply・poll は、1 バイトも変わらない（schema は 1・4。frames・locked は現れない）', async () => {
  const r = await runVideoGoldenScenario(root);
  const before = JSON.parse(fs.readFileSync(BEFORE_FILE, 'utf8')) as VideoGoldenResult;
  for (const group of ['md', 'board', 'out'] as const) {
    expect(Object.keys(r[group]), group).toEqual(Object.keys(before[group]));
    for (const [file, text] of Object.entries(before[group])) expect(r[group][file], `${group} ${file}`).toBe(text);
  }
  expect(JSON.parse(r.board['meta.json'] as string).schema).toBe(4);
});

// @vitest-environment jsdom
// 動画ボードの「HTML を保存」（F88）：動画・音楽は入れず、見せている素材の中央のコマの静止画（`load` が返す JPEG）と注記。状態（テイク・採用した版）に従う。コマの取り出し（実際の `<video>`）は `e2e/video-export.spec.ts`。
import { expect, test } from 'vitest';
import type { Board } from '../../../src/shared/board';
import type { FrameState } from '../../../src/shared/types';
import { auditBoardExport } from '../../../src/web/doc/export/auditBoardExport';
import { assembleBoardDoc, loadBoardImages } from '../../../src/web/doc/export/exportBoard';

const asset = (frames: number, hist: unknown[] = []) => ({
  w: 128,
  h: 72,
  sha: '0123456789abcdef',
  rev: 1,
  fps: 24,
  frames,
  hist,
});
const BOARD = {
  aspect: '16:9',
  music: 'song.m4a',
  frames: [
    { id: 'drop', video: 'drop.mp4', title: '一', asset: asset(96) },
    {
      id: 'signal',
      takes: [
        { id: 'A', video: 'a.mp4', asset: asset(48) },
        { id: 'B', video: 'b.mp4', asset: asset(72) },
      ],
      title: '二',
    },
    { id: 'stairs', image: 's.png', sec: 3, title: '三' },
  ],
} as unknown as Board;
const STATES: Record<string, FrameState> = { signal: { status: 'review', take: 'B' } };
const INFO = { title: 't', version: 1 };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');

test('見せているテイクの静止画と注記・音楽の注記。素材の名前は読むのも出すのも見せている分だけ。検査は状態と合うときだけ通る', async () => {
  const asked: string[] = [];
  const images = await loadBoardImages(
    'mv',
    BOARD,
    async (_slug, name) => {
      asked.push(name);
      return { kind: 'jpeg', b64: JPEG };
    },
    STATES,
  );
  expect(asked.sort()).toEqual(['b.mp4', 'drop.mp4', 's.png']);
  const { html, problems, lost } = assembleBoardDoc(BOARD, INFO, images, undefined, STATES);
  expect(problems).toEqual([]);
  expect(lost).toEqual([]);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelector('.bd-xmusic')?.textContent).toBe('音楽：入っていません');
  expect([...doc.querySelectorAll('li.bd-card')].map((c) => c.querySelector('.bd-xv')?.textContent ?? null)).toEqual([
    '動画 0:04（この HTML は静止画だけ。再生は rikai の画面で）',
    'テイク B の静止画・動画 0:03（この HTML は静止画だけ。再生は rikai の画面で）',
    null,
  ]);
  expect(doc.querySelectorAll('.bd-cap .bd-xv')).toHaveLength(2);
  expect(html).not.toContain('song.m4a');
  expect(auditBoardExport(html, BOARD, INFO)).not.toEqual([]); // 状態を渡さない検査は、テイク A の注記を期待する
});

test('取り出せなかった動画は、札と lost。注記は残る', () => {
  const images = new Map([['s.png', { kind: 'jpeg' as const, b64: JPEG }]]);
  const { html, problems, lost } = assembleBoardDoc(BOARD, INFO, images);
  expect(problems).toEqual([]);
  expect(lost).toEqual([1, 2]);
  expect(html).toContain('画像がありません（assets/a.mp4）');
  expect(html).toContain('テイク A の静止画');
});

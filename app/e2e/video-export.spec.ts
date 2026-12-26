// 動画ボードの「HTML を保存」（F88）。実際の Chrome（H.264 を読めるもの）・本物のサーバー・本物のダウンロードと `file://`。
// 確かめること：動画の中身が入らない・外への要求 0・各フレームは見せているテイクの中央のコマの静止画と注記・音楽の注記。撮影は `RIKAI_SHOTS=<dir>`。
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { openBoard, screenPng } from './board-ui';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { shot } from './ui';

test.afterAll(removeSaved);

const SLUG = 'bd';
const TITLE = '雨上がりの MV';
const FRAMES = [
  { id: 'drop', video: 'drop.mp4', title: '雨どいの雫', caption: 'イントロ。' },
  {
    id: 'signal',
    takes: [
      { id: 'A', video: 'signal-a.mp4' },
      { id: 'B', video: 'signal-b.mp4' },
    ],
    title: '水たまりの信号',
  },
  { id: 'stairs', image: 'stairs.png', sec: 3, title: '濡れた階段' },
];

/** 16kHz・モノラル・1 秒の無音の WAV */
function wav(): Buffer {
  const b = Buffer.alloc(44 + 32000);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + 32000, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(32000, 40);
  return b;
}

test('静止画と注記だけの 1 枚の HTML：外への要求 0・動画と音楽は入らない', async ({ app, page, browser }) => {
  const board = { aspect: '16:9', music: 'song.wav', frames: FRAMES };
  const made = await app.cli(
    ['new', SLUG, '--board', '--title', TITLE],
    JSON.stringify({ aspect: '16:9', frames: FRAMES }),
  );
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  const assets = {
    'drop.mp4': V.cfr24A.data,
    'signal-a.mp4': V.cfr24B.data,
    'signal-b.mp4': V.audio.data,
    'stairs.png': screenPng(3, { w: 640, h: 360 }),
    'song.wav': wav(),
  };
  for (const [name, data] of Object.entries(assets)) app.writeAsset(name, data, SLUG);
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: SLUG });
  await openBoard(page, { slug: SLUG, title: TITLE });

  const saved = await download(page);
  await expect(page.locator('#toast')).toContainText('HTML を保存しました');
  await expect(page.locator('#toast')).not.toHaveClass(/err/);
  for (const data of [V.cfr24A.data, V.cfr24B.data, V.audio.data, wav()])
    expect(saved.html).not.toContain(data.toString('base64').slice(0, 64));
  expect(saved.html).not.toMatch(/data:(video|audio)|<video|<audio|\/asset\//);

  const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
  try {
    const p = o.page;
    await expect(p.locator('.bd-xmusic')).toHaveText('音楽：入っていません');
    await expect(p.locator('li.bd-card[data-frame=drop] .bd-xv')).toHaveText(
      '動画 0:02（この HTML は静止画だけ。再生は rikai の画面で）',
    );
    await expect(p.locator('li.bd-card[data-frame=signal] .bd-xv')).toContainText('テイク A の静止画・動画 0:02');
    await expect(p.locator('li.bd-card[data-frame=stairs] .bd-xv')).toHaveCount(0);
    await expect(p.locator('.bd-imgmsg')).toHaveCount(0);
    // 静止画は、中央のコマ（24 コマ目）：上端の 8 ビット
    const no = await p.locator('li.bd-card[data-frame=drop] .bd-fimg').evaluate(async (el) => {
      const url = getComputedStyle(el).backgroundImage.slice(5, -2);
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0);
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const [r = 0] = ctx.getImageData(((16 * i + 8) * c.width) / 128, (8 * c.height) / 72, 1, 1).data;
        n = n * 2 + (r > 128 ? 1 : 0);
      }
      return n;
    });
    expect(no).toBe(24);
    await shot(p, 'export-grid');
    await p.locator('li.bd-card[data-frame=signal] .bd-card-main').click();
    await p.locator('.bd-seg [data-view=strip]').click();
    await expect(p.locator('.bd-cap:not([hidden]) .bd-xv')).toContainText('テイク A の静止画');
    await shot(p, 'export-strip');
    await p.setViewportSize({ width: 390, height: 800 });
    await p.locator('.bd-seg [data-view=grid]').click();
    await shot(p, 'export-grid-390');
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
  } finally {
    await o.close();
  }
});

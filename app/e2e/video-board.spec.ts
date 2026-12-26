// 動画ボードの表示と再生（F82）。実際の Chrome（H.264 を再生・コマ単位でシークできるもの）で確かめる。素材は `test/support/video-fixtures.ts` の小さな MP4（上端の 8 ビットがコマ番号）。
// 確かめること：サムネイル（中央のコマ）・尺・view・再生／停止／タイムライン／`,` `.`（画面の時刻と、映っているコマの番号が一致）・速度・ループ・ミュート・全画面・← → と Space の効く／効かない・
// 素材がないときの札・新しい版で素材が替わる（静止画 → 動画の差し替えも、前の版を辿れる）。撮影は `RIKAI_SHOTS=<dir>`（一覧・詳細 × ライト／ダーク × 窓 1360／900／390）。
import type { Page } from '@playwright/test';
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { cardOf, openBoard, screenPng, viewBtn } from './board-ui';
import { expect, type RikaiApp, test } from './fixtures';
import { SHOTS, shot } from './ui';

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
const ASSETS: Record<string, Buffer> = {
  'drop.mp4': V.cfr24A.data,
  'signal-a.mp4': V.cfr24B.data,
  'signal-b.mp4': V.audio.data,
  'stairs.png': screenPng(3, { w: 640, h: 360 }),
};

async function makeVideoBoard(app: RikaiApp, { assets = true } = {}): Promise<void> {
  const board = { aspect: '16:9', frames: FRAMES };
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(board));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  if (!assets) return;
  for (const [name, data] of Object.entries(ASSETS)) app.writeAsset(name, data, SLUG);
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: SLUG });
}

const open = (page: Page): Promise<void> => openBoard(page, { slug: SLUG, title: TITLE });

/** 上端の 8 ビット（左が上位）：描いた要素（`<video>`・`<img>`）から読む */
const readNo = (page: Page, selector: string): Promise<number> =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const media = el as HTMLVideoElement | HTMLImageElement;
      const w = 'videoWidth' in media ? media.videoWidth : media.naturalWidth;
      const h = 'videoHeight' in media ? media.videoHeight : media.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(media, 0, 0);
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const [r = 0] = ctx.getImageData(Math.round(((16 * i + 8) * w) / 128), Math.round((8 * h) / 72), 1, 1).data;
        n = n * 2 + (r > 128 ? 1 : 0);
      }
      return n;
    });

const video = (page: Page) => page.locator('#article .bd-world video');
const shownNo = async (page: Page): Promise<number> =>
  Number(await page.locator('#article .vd-tc').getAttribute('data-frame-no'));
const btn = (page: Page, act: string) => page.locator(`#article .vd-controls [data-act="${act}"]`);
const paused = (page: Page): Promise<boolean> => video(page).evaluate((v: HTMLVideoElement) => v.paused);

/** 画面の番号と、映っているコマが `n` になるまで待つ */
async function expectFrame(page: Page, n: number): Promise<void> {
  await expect.poll(() => shownNo(page)).toBe(n);
  await expect
    .poll(async () =>
      (await video(page).evaluate((v: HTMLVideoElement) => v.seeking)) ? -1 : readNo(page, '#article .bd-world video'),
    )
    .toBe(n);
}

async function openDetail(page: Page, id: string): Promise<void> {
  await cardOf(page, id).locator('.bd-card-main').dblclick();
  await expect(viewBtn(page, 'draw')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.locator('#article .bd-world').getAttribute('data-frame')).toBe(id);
}

/** タイムラインの、コマ `n` の位置を押す */
async function clickTimeline(page: Page, n: number, frames = 48): Promise<void> {
  const r = await page.locator('#article [data-timeline]').boundingBox();
  if (!r) throw new Error('タイムラインがありません');
  await page.mouse.click(r.x + (r.width * n) / (frames - 1), r.y + r.height - 14);
}

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('一覧：中央のコマのサムネイル・尺の札・全体の尺・view はグリッド／詳細／比較／通し再生', async ({ app, page }) => {
  await makeVideoBoard(app);
  await open(page);
  await expect(cardOf(page, 'drop').locator('[data-vthumb="ready"] img')).toBeVisible();
  expect(await readNo(page, '#article li.bd-card[data-frame="drop"] [data-vthumb] img')).toBe(24);
  await expect(page.locator('nav.bd-list [data-frame="signal"] [data-vthumb="ready"]')).toBeVisible();
  await expect(cardOf(page, 'drop').locator('.vd-dur')).toHaveText('0:02');
  await expect(cardOf(page, 'stairs').locator('.vd-dur')).toHaveText('静止画・3 秒');
  await expect(cardOf(page, 'signal').locator('[data-chip="take"]')).toHaveText('テイク A');
  await expect(page.locator('#article .bd-info')).toHaveText('フレーム 3・全体 0:07');
  await expect(page.locator('#article .bd-seg button')).toHaveCount(4);
  await expect(page.locator('#article .bd-seg [data-view="strip"]')).toHaveCount(0);
});

test('詳細：再生・停止・タイムライン・1 コマ・速度・ループ・ミュート・全画面（表示の番号と映るコマが一致）', async ({
  app,
  page,
}) => {
  await makeVideoBoard(app);
  await open(page);
  await openDetail(page, 'drop');
  await expectFrame(page, 0);

  await clickTimeline(page, 30);
  await expectFrame(page, 30);
  await page.keyboard.press('.');
  await expectFrame(page, 31);
  await page.keyboard.press(',');
  await page.keyboard.press(',');
  await expectFrame(page, 29);
  await btn(page, 'forward').click();
  await expectFrame(page, 30);
  await btn(page, 'back').click();
  await expectFrame(page, 29);
  await expect(page.locator('#article .vd-tc')).toContainText('00:01:05');
  await expect(page.locator('#article .vd-tc')).toContainText('コマ 29 / 47');

  // 再生 → コマが進む。停止すると、表示していたコマで止まる
  await clickTimeline(page, 0);
  await page.locator('#article .vd-controls .bd-vseg button', { hasText: '0.5×' }).click();
  await btn(page, 'play').click();
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(0.5);
  await expect.poll(() => shownNo(page)).toBeGreaterThan(5);
  await btn(page, 'play').click();
  expect(await paused(page)).toBe(true);
  await expectFrame(page, await shownNo(page));

  // ミュート
  await btn(page, 'mute').click();
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);

  // ループ：末尾を越えると頭へ戻り、再生が続く。切なら最後のコマで止まる
  await page.locator('#article .vd-controls .bd-vseg button', { hasText: '2×' }).click();
  await clickTimeline(page, 44);
  await btn(page, 'play').click();
  await expect.poll(() => shownNo(page), { intervals: [50] }).toBeLessThan(30);
  expect(await paused(page)).toBe(false);
  await btn(page, 'play').click();
  await btn(page, 'loop').click();
  await clickTimeline(page, 40);
  await btn(page, 'play').click();
  await expect(btn(page, 'play')).toHaveAttribute('aria-label', '再生（Space）');
  await expectFrame(page, 47);

  await btn(page, 'full').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className)).toBe('vd-screen');
  await btn(page, 'full').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

test('キー：Space は再生・停止（外のボタン・入力欄では奪わない）・← → は前後のシーン・静止画に帯はない', async ({
  app,
  page,
}) => {
  await makeVideoBoard(app);
  await open(page);
  await openDetail(page, 'drop');
  await expectFrame(page, 0);
  await page.keyboard.press('Space');
  await expect.poll(() => paused(page)).toBe(false);
  await page.keyboard.press('Space');
  await expect.poll(() => paused(page)).toBe(true);

  // 操作帯のボタンにフォーカスがあるときも、Space は再生（ボタンを押さない）
  await btn(page, 'loop').focus();
  await page.keyboard.press('Space');
  await expect.poll(() => paused(page)).toBe(false);
  await expect(btn(page, 'loop')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect.poll(() => paused(page)).toBe(true);

  // 舞台の外のボタンでは、ボタンの標準のまま
  await page.locator('#article .bd-seg [data-view="draw"]').focus();
  await page.keyboard.press('Space');
  expect(await paused(page)).toBe(true);

  // → で次のシーン（頭から・止まって）。テイク A の素材
  await clickTimeline(page, 20);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => video(page).getAttribute('aria-label')).toBe('水たまりの信号');
  await expectFrame(page, 0);
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.src)).toContain('signal-a.mp4');

  // 静止画のシーン：帯はない。Space・, . は何もしない
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#article .bd-world img')).toBeVisible();
  await expect(page.locator('#article [data-timeline]')).toHaveCount(0);
  await expect(page.locator('#article .vd-controls')).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await expectFrame(page, 0);

  // 入力欄の中の Space・, . は、文字
  await page.locator('#article .bd-seg [data-view="grid"]').click();
  await cardOf(page, 'drop').hover();
  await cardOf(page, 'drop').locator('[data-act="comment"]').click();
  await viewBtn(page, 'draw').click();
  await expectFrame(page, 0);
  const box = page.locator('#threads .thread.composer textarea');
  await box.click();
  await page.keyboard.type('a ,.');
  await expect(box).toHaveValue('a ,.');
  expect(await paused(page)).toBe(true);
  await expectFrame(page, 0);
});

test('素材がないときは札を出す', async ({ app, page }) => {
  await makeVideoBoard(app, { assets: false });
  await open(page);
  await expect(cardOf(page, 'drop')).toContainText('動画がありません（assets/drop.mp4）');
  await openDetail(page, 'drop');
  await expect(page.locator('#article .bd-world')).toContainText('動画がありません（assets/drop.mp4）');
  await expect(page.locator('#article [data-timeline]')).toHaveCount(0);
});

test('新しい版で素材が替わる：静止画 → 動画の差し替え後も、前の静止画の版を辿れる', async ({ app, page }) => {
  await makeVideoBoard(app);
  await open(page);
  await openDetail(page, 'drop');
  await clickTimeline(page, 10);
  await expectFrame(page, 10);

  app.writeAsset('drop2.mp4', V.cfr24B.data, SLUG);
  app.writeAsset('stairs.mp4', V.moovEnd.data, SLUG);
  const frames = [
    { ...FRAMES[0], video: 'drop2.mp4' },
    FRAMES[1],
    { id: 'stairs', video: 'stairs.mp4', title: '濡れた階段' },
  ];
  await app.apply({ revisions: [{ page: 'root', board: { aspect: '16:9', frames } }] }, { topic: SLUG });
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.src)).toContain('drop2.mp4');
  await expectFrame(page, 10);
  // 版の切り替えは、動画では再生の操作帯の中（ボードの帯は、重ねない）
  await expect(page.locator('#article .vd-controls .bd-vseg button', { hasText: /^v/ })).toHaveText(['v1', 'v2']);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expectFrame(page, 0);
  await page.locator('#article .vd-controls .bd-vseg button', { hasText: 'v1' }).click();
  await expect(page.locator('#article .bd-world img')).toHaveAttribute('src', /stairs\.png/);
  await expect(page.locator('#article [data-timeline]')).toHaveCount(0);
});

test('撮影：一覧・詳細 × ライト／ダーク × 窓 1360／900／390', async ({ app, page }) => {
  test.skip(!SHOTS, 'RIKAI_SHOTS を指定したときだけ');
  await makeVideoBoard(app);
  await open(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1360, 900, 390]) {
      await page.setViewportSize({ width, height: 860 });
      await viewBtn(page, 'grid').click();
      await expect(cardOf(page, 'drop').locator('[data-vthumb="ready"]')).toBeVisible();
      await shot(page, `grid-${scheme}-${width}`);
      await openDetail(page, 'drop');
      await clickTimeline(page, 24);
      await expectFrame(page, 24);
      await shot(page, `detail-${scheme}-${width}`);
    }
  }
});

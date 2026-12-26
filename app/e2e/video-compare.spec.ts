// テイク・版の 2 つ並べ比較（F86）。実際の Chrome（H.264 を再生・コマ単位でシークできるもの）で確かめる。素材は `test/support/video-fixtures.ts`（上端の 8 ビットがコマ番号）。
// 確かめること：停止時の 2 本のコマの一致（タイムライン・`,` `.`・再生のあと）・消音・尺と fps の違う組・印は該当コマだけ・採用で固定・相手なしの案内・静止画の版が混ざる組・狭い窓の縦 2 段。撮影は `RIKAI_SHOTS=<dir>`。
import type { Page } from '@playwright/test';
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { openBoard, screenPng, viewBtn } from './board-ui';
import { expect, type RikaiApp, test } from './fixtures';
import { SHOTS, shot } from './ui';

const SLUG = 'bd';
const TITLE = '雨上がりの MV';
const FRAMES = [
  {
    id: 'signal',
    takes: [
      { id: 'A', video: 'signal-a.mp4' },
      { id: 'B', video: 'signal-b.mp4' },
    ],
    title: '水たまりの信号',
  },
  { id: 'drop', video: 'drop.mp4', title: '雨どいの雫' },
  { id: 'stairs', image: 'stairs.png', sec: 3, title: '濡れた階段' },
];
/** A は 29.97fps の 1.6 秒・B は 24fps の 2 秒（尺も fps も違う） */
const ASSETS: Record<string, Buffer> = {
  'signal-a.mp4': V.ntsc600.data,
  'signal-b.mp4': V.cfr24B.data,
  'drop.mp4': V.cfr24A.data,
  'stairs.png': screenPng(3, { w: 640, h: 360 }),
};
const FPS_A = 29.968119;

async function makeBoard(app: RikaiApp): Promise<void> {
  const board = { aspect: '16:9', frames: FRAMES };
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(board));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  for (const [name, data] of Object.entries(ASSETS)) app.writeAsset(name, data, SLUG);
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: SLUG });
}

async function openCompare(page: Page): Promise<void> {
  await openBoard(page, { slug: SLUG, title: TITLE });
  await viewBtn(page, 'compare').click();
  await expect(page.locator('#article .vd-compare')).toBeVisible();
}

const videos = (page: Page) => page.locator('#article .vd-pane video');
/** 2 本の映っているコマ番号（シーク中は -1） */
const numbers = (page: Page): Promise<number[]> =>
  videos(page).evaluateAll((els) =>
    (els as HTMLVideoElement[]).map((v) => {
      if (v.seeking || !v.videoWidth) return -1;
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      const ctx = c.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(v, 0, 0);
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const [r = 0] = ctx.getImageData(((16 * i + 8) * c.width) / 128, (8 * c.height) / 72, 1, 1).data;
        n = n * 2 + (r > 128 ? 1 : 0);
      }
      return n;
    }),
  );
const shownNo = async (page: Page): Promise<number> =>
  Number(await page.locator('#article .vd-tc').getAttribute('data-frame-no'));
/** 左のコマ `f` のとき、右（`fps`）が映すはずのコマ */
const rightOf = (f: number, fps: number, frames = 48): number =>
  Math.min(frames - 1, Math.floor(((f + 0.5) / FPS_A) * fps + 1e-6));
const expectPair = async (page: Page, f: number): Promise<void> => {
  await expect.poll(() => shownNo(page)).toBe(f);
  await expect.poll(() => numbers(page)).toEqual([Math.min(47, f), rightOf(f, 24)]);
};
const act = (page: Page, name: string) => page.locator(`#article .vd-controls [data-act="${name}"]`);

async function clickTimeline(page: Page, n: number, frames: number): Promise<void> {
  const r = await page.locator('#article [data-timeline]').boundingBox();
  if (!r) throw new Error('タイムラインがありません');
  await page.mouse.click(r.x + Math.min(r.width - 1, (r.width * n) / (frames - 1)), r.y + r.height - 14);
}

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('テイク：消音の 2 本が、停止・1 コマ・再生のあとも同じ時刻。尺は長いほう・短いほうは最後のコマ', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openCompare(page);
  await expect(videos(page)).toHaveCount(2);
  await expect(page.locator('#article .vd-controls [data-act="mute"]')).toHaveCount(0);
  await expect
    .poll(() => videos(page).evaluateAll((v) => (v as HTMLVideoElement[]).map((x) => x.muted)))
    .toEqual([true, true]);
  // 長いほう（B の 2 秒）を左の fps で数える
  await expect(page.locator('#article .vd-tc')).toContainText('コマ 0 / 59');
  await expectPair(page, 0);

  await clickTimeline(page, 30, 60);
  await expectPair(page, 30);
  await page.keyboard.press('.');
  await expectPair(page, 31);
  await page.keyboard.press(',');
  await page.keyboard.press(',');
  await expectPair(page, 29);
  await clickTimeline(page, 59, 60);
  await expectPair(page, 59);

  await clickTimeline(page, 0, 60);
  // 上のバーのボタンにフォーカスがあると、Space はそのボタンのもの（`videoKeys`）
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Space');
  await expect.poll(() => shownNo(page)).toBeGreaterThan(8);
  await page.keyboard.press('Space');
  await expect.poll(() => videos(page).evaluateAll((v) => (v as HTMLVideoElement[]).every((x) => x.paused))).toBe(true);
  await expectPair(page, await shownNo(page));

  // 短いほう（A の 1.6 秒）を過ぎて再生しても、A は最後のコマで止まっている
  await act(page, 'loop').click();
  await act(page, 'play').click();
  await expect(act(page, 'play')).toHaveAttribute('aria-label', '再生（Space）');
  await expectPair(page, 59);
});

test('印は該当コマだけ・採用で固定', async ({ app, page }) => {
  await makeBoard(app);
  await app.apply(
    {
      threads: [
        {
          page: 'root',
          body: 'ここを見てください',
          anchor: {
            board: {
              frame: { id: 'signal', take: 'B' },
              at: { from: 12 },
              marks: [
                {
                  kind: 'rect',
                  color: 'red',
                  width: 2,
                  points: [
                    [0.2, 0.4],
                    [0.6, 0.8],
                  ],
                },
              ],
            },
          },
        },
      ],
    },
    { topic: SLUG },
  );
  await openCompare(page);
  const marks = page.locator('#article .vd-pane[data-pane="right"] .bd-marks');
  await expect(marks).toHaveCount(0);
  // B の 12 コマ目 ＝ 左（29.97fps）の 15 コマ目
  await clickTimeline(page, 15, 60);
  await expect.poll(() => numbers(page)).toEqual([15, 12]);
  await expect(marks).toBeVisible();
  await expect(page.locator('#article .vd-pane[data-pane="left"] .bd-marks')).toHaveCount(0);
  await shot(page, 'compare-mark');
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  await expect(marks).toHaveCount(0);

  const right = page.locator('#article .vd-pane[data-pane="right"]');
  await right.getByRole('button', { name: 'このテイクを採用' }).click();
  await expect(right).toHaveClass(/\badopted\b/);
  await expect(right.locator('[data-chip="using"]')).toHaveText('採用中');
  await expect(page.locator('#article .vd-cmp-lock')).toBeVisible();
  for (const b of await page.locator('#article .vd-adopt').all()) await expect(b).toBeDisabled();
  await page.reload();
  await openCompare(page);
  await expect(page.locator('#article [data-chip="status"]')).toHaveText('採用（固定）');
});

test('版：静止画の版と並べられ、左右を選べる。相手がなければ案内して、相手のあるシーンへ移れる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openCompare(page);
  await page.locator('nav.bd-list [data-frame="drop"]').click();
  await expect(page.locator('#article .bd-emptymsg')).toContainText('比べる相手がありません');
  await page.getByRole('button', { name: 'シーン 1 を比較' }).click();
  await expect(videos(page)).toHaveCount(2);

  // drop：静止画 → 動画の差し替え
  app.writeAsset('drop.png', screenPng(5, { w: 640, h: 360 }), SLUG);
  app.writeAsset('drop3.mp4', V.cfr24B.data, SLUG);
  const rev = (drop: object) => ({
    revisions: [{ page: 'root', board: { aspect: '16:9', frames: [FRAMES[0], drop, FRAMES[2]] } }],
  });
  await app.apply(rev({ id: 'drop', image: 'drop.png', title: '雨どいの雫' }), { topic: SLUG });
  await app.apply(rev({ id: 'drop', video: 'drop3.mp4', title: '雨どいの雫' }), { topic: SLUG });
  await page.locator('nav.bd-list [data-frame="drop"]').click();
  await expect(page.locator('#article .vd-pane[data-pane="left"] img')).toBeVisible();
  await expect(videos(page)).toHaveCount(1);
  await expect.poll(() => videos(page).evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  const select = page.getByRole('combobox', { name: '左の版' });
  await select.or(page.locator('#article .vd-pane[data-pane="left"] select')).first().selectOption({ index: 0 });
  await expect(videos(page)).toHaveCount(2);

  // 前の静止画を採用しても、比較は続けて出る
  await page.locator('#article .vd-pane[data-pane="left"] select').selectOption({ index: 1 });
  await page.locator('#article .vd-pane[data-pane="left"] .vd-adopt').click();
  await expect(page.locator('#article .vd-pane[data-pane="left"]')).toHaveClass(/\badopted\b/);
  await expect(page.locator('#article .vd-pane')).toHaveCount(2);
});

test('狭い窓では縦 2 段。撮影', async ({ app, page }) => {
  await makeBoard(app);
  await openCompare(page);
  const box = (side: string) => page.locator(`#article .vd-pane[data-pane="${side}"]`).boundingBox();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1360, 900, 390]) {
      await page.setViewportSize({ width, height: 860 });
      await clickTimeline(page, 24, 60);
      await expectPair(page, 24);
      await expect
        .poll(async () => {
          const [a, b] = [await box('left'), await box('right')];
          return !!a && !!b && b.y > a.y + a.height - 1;
        })
        .toBe(((await page.locator('#article .vd-cmp-box').boundingBox())?.width ?? 0) <= 640);
      const w = await page.locator('#article .vd-pane-world').first().boundingBox();
      expect(w && w.width > 100 && w.height > 50).toBeTruthy();
      if (SHOTS) await shot(page, `compare-${scheme}-${width}`);
      if (!SHOTS && scheme === 'dark') return;
    }
  }
});

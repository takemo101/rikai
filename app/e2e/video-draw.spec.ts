// 止めたコマへの書き込みと、AI に送る画像（F84）。実際の Chrome・本物のマウスで確かめる：印は印のコマだけに出る・区間＋印は `at.mark`・
// 送る画像は指定のコマ（素材の上端の 8 ビット符号）に印が重なる・印のないコメントは静止画（`still`）・取り出せなければ「この画像なしで送る」・固定中は版を切り替えられない。撮影は `RIKAI_SHOTS=<dir>`。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { at, cardOf, openBoard, popup, tool } from './board-ui';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { shot, submitAll, ui } from './ui';

const SLUG = 'bd';
const TITLE = '雨上がりの MV';
const board = (video: string) => ({
  aspect: '16:9',
  frames: [{ id: 'drop', video, title: '雨どいの雫' }],
});

async function setup(app: RikaiApp, page: Page): Promise<void> {
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(board('drop.mp4')));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  app.writeAsset('drop.mp4', V.cfr24A.data, SLUG);
  app.writeAsset('drop2.mp4', V.cfr24B.data, SLUG);
  await app.apply({ revisions: [{ page: 'root', board: board('drop.mp4') }] }, { topic: SLUG });
  await openBoard(page, { slug: SLUG, title: TITLE });
  await openDetail(page);
}

async function openDetail(page: Page): Promise<void> {
  await cardOf(page, 'drop').locator('.bd-card-main').dblclick();
  await expect(page.locator('[data-bd-tools]')).toBeVisible();
  await expectFrame(page, 0);
}

const shownNo = async (page: Page): Promise<number> =>
  Number(await page.locator('#article .vd-tc').getAttribute('data-frame-no'));
async function expectFrame(page: Page, n: number): Promise<void> {
  await expect.poll(() => shownNo(page)).toBe(n);
  await expect.poll(() => page.locator('#article video').evaluate((v: HTMLVideoElement) => v.seeking)).toBe(false);
}

async function tl(page: Page, f: number): Promise<{ x: number; y: number }> {
  const r = await page.locator('#article [data-timeline]').boundingBox();
  if (!r) throw new Error('タイムラインがありません');
  return { x: r.x + (r.width * f) / 47, y: r.y + r.height - 14 };
}
async function seek(page: Page, f: number): Promise<void> {
  const p = await tl(page, f);
  await page.mouse.click(p.x, p.y);
  await expectFrame(page, f);
}

/** 画像の下の方に四角を描く（上端の符号は隠さない） */
async function drawRect(page: Page): Promise<void> {
  await tool(page, 'rect').click();
  const a = await at(page, 0.3, 0.5);
  const b = await at(page, 0.7, 0.85);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

async function commitMark(page: Page, text: string): Promise<void> {
  await popup(page).locator('textarea').fill(text);
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
}

const marks = (page: Page) => page.locator('#article .bd-world .bd-mno[data-tid]');

/** 送った PNG の、上端の 8 ビット符号と、下の辺に赤い画素があるか */
const readSent = (page: Page, file: string): Promise<{ no: number; red: boolean; w: number; h: number }> =>
  page.evaluate(
    async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0);
      const px = (x: number, y: number) => ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      let no = 0;
      for (let i = 0; i < 8; i++)
        no = no * 2 + ((px(((16 * i + 8) * c.width) / 128, (8 * c.height) / 72)[0] ?? 0) > 128 ? 1 : 0);
      let red = false;
      for (let dy = -3; dy <= 3; dy++) {
        const [r = 0, g = 0, b = 0] = px(c.width * 0.5, c.height * 0.85 + dy);
        if (r - g > 60 && r - b > 60) red = true; // 素材は青一色：赤が勝つのは印の線だけ
      }
      return { no, red, w: c.width, h: c.height };
    },
    `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`,
  );

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('止めて印→送る：印は印のコマだけに出る。送る画像は指定のコマに印が重なり、印のないコメントは静止画（still）', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await seek(page, 30);
  await drawRect(page);
  await expect(popup(page)).toBeVisible();
  await expect(popup(page).locator('[data-time-chip]')).toHaveText('00:01:06・コマ 30');
  await shot(page, 'v8-composer');
  await commitMark(page, 'ここに水はね');
  await tool(page, 'select').click();
  await expect(marks(page)).toHaveCount(1);
  await seek(page, 31);
  await expect(marks(page)).toHaveCount(0);
  await seek(page, 30);
  await expect(marks(page)).toHaveCount(1);
  // 再生中は隠す
  await page.locator('#article .vd-controls [data-act="play"]').click();
  await expect(marks(page)).toHaveCount(0);
  await page.locator('#article .vd-controls [data-act="play"]').click();

  // 書きかけの印が別のコマにあると、描けない
  await seek(page, 5);
  await drawRect(page);
  await expect(popup(page)).toBeVisible();
  await seek(page, 9);
  await drawRect(page);
  await expect(page.locator('#toast')).toContainText('コマ 5');
  await popup(page).locator('[data-act="cancel"]').click();
  await tool(page, 'select').click();

  // 印のない時刻つきコメント
  await seek(page, 12);
  const composer = page.locator('#threads .thread.composer');
  await composer.locator('textarea').click();
  await composer.locator('textarea').fill('雫の形');
  await composer.getByRole('button', { name: 'コメントを追加' }).click();
  await expect(ui(page).threads).toHaveCount(2);
  await page.locator('details[data-bd-prev] > summary').click();
  await expect(page.locator('[data-bd-prev-img]')).toBeVisible();

  await ui(page).submit.click();
  await expect(ui(page).submitdlg.locator('[data-bd-send-img]')).toHaveCount(2);
  await shot(page, 'v8-dialog');
  await ui(page).submitdlg.locator('#submitdlg-ok').click();
  const r = await app.nextRound(SLUG);
  const [marked, plain] = r.items.map((i: Json) => i.anchor.board);
  expect(marked.at).toEqual({ from: 30 });
  expect(marked.still).toBeUndefined();
  expect(await readSent(page, marked.composite)).toEqual({ no: 30, red: true, w: 128, h: 72 });
  expect(plain.composite).toBeUndefined();
  expect(await readSent(page, plain.still)).toEqual({ no: 12, red: false, w: 128, h: 72 });
});

test('区間があるまま描くと at.mark。付箋の欄と入力カードに区間と印の時刻が出る', async ({ app, page }) => {
  await setup(app, page);
  const a = await tl(page, 12);
  const b = await tl(page, 36);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await seek(page, 20);
  await drawRect(page);
  await expect(popup(page).locator('[data-time-chip]')).toContainText('00:00:12 – 00:01:12（1.0 秒）・印 00:00:20');
  await shot(page, 'v8-range');
  await commitMark(page, 'この間の波紋');
  await submitAll(page);
  const r = await app.nextRound(SLUG);
  const got = r.items[0].anchor.board;
  expect(got.at).toEqual({ from: 12, to: 36, mark: 20 });
  expect((await readSent(page, got.composite)).no).toBe(20);
});

test('コマを取り出せなければ、理由を出し「この画像なしで送る」まで送れない。固定中は版を切り替えられない', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await seek(page, 7);
  await drawRect(page);
  await page.route('**/asset/**', (route) => route.abort());
  await commitMark(page, '取り出せない');
  await ui(page).submit.click();
  const dlg = ui(page).submitdlg;
  await expect(dlg.locator('[data-act="skip-image"]')).toBeVisible();
  await expect(dlg).toContainText('コマ 7 を取り出せません');
  await expect(dlg.locator('#submitdlg-ok')).toBeDisabled();
  await dlg.locator('[data-act="skip-image"]').click();
  await dlg.locator('#submitdlg-ok').click();
  const r = await app.nextRound(SLUG);
  expect(r.items[0].anchor.board.composite).toBeUndefined();
  await page.unroute('**/asset/**');

  await app.apply({ revisions: [{ page: 'root', board: board('drop2.mp4') }] }, { topic: SLUG });
  const v1 = page.locator('#article .vd-controls .bd-vseg button', { hasText: 'v1' });
  await expect(v1).toBeEnabled();
  await page.locator('.vd-status [data-status="adopted"]').click();
  await expect(v1).toBeDisabled();
});

test('止めたコマの範囲を切り抜いて添付し、そのコマの印が付く。「全体」で拡大を戻せる', async ({ app, page }) => {
  await setup(app, page);
  await seek(page, 30);
  const pct = page.locator('#article .vd-controls .bd-pct');
  const fitted = await pct.textContent();
  await page.locator('#article .vd-controls').getByRole('button', { name: '拡大' }).click();
  await expect(pct).not.toHaveText(fitted ?? '');
  await page.locator('#article .vd-controls').getByRole('button', { name: '全体に合わせる' }).click();
  await expect(pct).toHaveText(fitted ?? '');

  await page.locator('#article .bd-regbtn').click();
  const a = await at(page, 0.3, 0.5);
  const b = await at(page, 0.7, 0.85);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await expect(popup(page).locator('[data-time-chip]')).toHaveText('00:01:06・コマ 30');
  await commitMark(page, 'ここの水はね');

  const res = await page.request.get(`${app.origin}/api/topic/${SLUG}`);
  const th = ((await res.json()) as { threads: Json[] }).threads.at(-1);
  expect(th?.anchor?.board?.at?.from).toBe(30);
  expect(th?.anchor?.board?.marks?.[0]?.kind).toBe('rect');
  expect(th?.messages?.[0]?.images).toHaveLength(1);
});

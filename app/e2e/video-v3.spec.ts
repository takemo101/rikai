// 時刻と区間のコメント（F83）。UX 1〜5・7・8（`VideoUX`）を 1 件ずつ、実際の Chrome で確かめる：入力欄は常に出る・タイムラインのクリックはシーク／ドラッグは区間（端を直す・`,` `.`・ループ・解除・Esc）・
// 時刻の札・フォーカスで一時停止して固定・送信（ボタンと ⌘/Ctrl+Enter。変換中は送らない）と `poll`・点と区間の帯／カードから移る・全体コメントとラベル。撮影は `RIKAI_SHOTS=<dir>`。
import type { Page } from '@playwright/test';
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { cardOf, openBoard, screenPng } from './board-ui';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { SHOTS, shot, submitAll, ui } from './ui';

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

async function setup(app: RikaiApp, page: Page, id = 'drop'): Promise<void> {
  const board = { aspect: '16:9', frames: FRAMES };
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(board));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  for (const [name, data] of Object.entries(ASSETS)) app.writeAsset(name, data, SLUG);
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: SLUG });
  await openBoard(page, { slug: SLUG, title: TITLE });
  await openDetail(page, id);
}

async function openDetail(page: Page, id: string): Promise<void> {
  await cardOf(page, id).locator('.bd-card-main').dblclick();
  await expect.poll(() => page.locator('#article .bd-world').getAttribute('data-frame')).toBe(id);
}

const video = (page: Page) => page.locator('#article .bd-world video');
const composer = (page: Page) => page.locator('#threads .thread.composer');
const area = (page: Page) => composer(page).locator('textarea');
const chip = (page: Page) => composer(page).locator('[data-time-chip]');
const marker = (page: Page, no: number) =>
  page.locator('#article [data-timeline] button[data-tid]', { hasText: String(no) });
const shownNo = async (page: Page): Promise<number> =>
  Number(await page.locator('#article .vd-tc').getAttribute('data-frame-no'));
const paused = (page: Page): Promise<boolean> => video(page).evaluate((v: HTMLVideoElement) => v.paused);

/** 映っているコマ（上端の 8 ビット） */
const readNo = (page: Page): Promise<number> =>
  video(page).evaluate((el) => {
    const v = el as HTMLVideoElement;
    if (v.seeking) return -1;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.drawImage(v, 0, 0);
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const [r = 0] = ctx.getImageData(
        Math.round(((16 * i + 8) * v.videoWidth) / 128),
        Math.round((8 * v.videoHeight) / 72),
        1,
        1,
      ).data;
      n = n * 2 + (r > 128 ? 1 : 0);
    }
    return n;
  });

async function expectFrame(page: Page, n: number): Promise<void> {
  await expect.poll(() => shownNo(page)).toBe(n);
  await expect.poll(() => readNo(page)).toBe(n);
}

/** タイムラインの、コマ `f` の画面の点（下の段） */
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

async function drag(page: Page, from: number, to: number): Promise<void> {
  const a = await tl(page, from);
  const b = await tl(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

async function addComment(page: Page, text: string): Promise<void> {
  const before = await ui(page).threads.count();
  await area(page).click();
  await area(page).fill(text);
  await composer(page).getByRole('button', { name: 'コメントを追加' }).click();
  await expect(ui(page).threads).toHaveCount(before + 1);
}

/** 画面の API（合言葉の Cookie つき） */
async function frameState(page: Page, app: RikaiApp, body: Record<string, unknown>): Promise<void> {
  const res = await page.request.post(`${app.origin}/api/frameState`, {
    headers: { origin: app.origin },
    data: { topic: SLUG, page: 'root', version: 2, frame: 'signal', ...body },
  });
  expect(res.status(), await res.text()).toBe(200);
}

const threads = async (page: Page, app: RikaiApp): Promise<Json[]> =>
  ((await (await page.request.get(`${app.origin}/api/topic/${SLUG}`)).json()) as Json).threads;

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('UX1：「ここから」「ここまで」はなく、入力欄は詳細に常に出て、札は表示のコマに追従する（静止画は「静止画」）', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await expect(page.getByRole('button', { name: /ここから|ここまで/ })).toHaveCount(0);
  await expect(composer(page)).toHaveAttribute('data-idle', '');
  await expect(chip(page)).toHaveText('00:00:00・コマ 0');
  await seek(page, 30);
  await expect(chip(page)).toHaveText('00:01:06・コマ 30');
  // 動画の帯は 1 本：ボードの帯は出さず、操作帯に前後のシーン
  await expect(page.locator('#article .bd-controls')).toHaveCount(0);
  await expect(page.locator('#article .vd-controls [data-pos]')).toHaveText('1 / 3');
  await page.locator('#article .vd-controls').getByRole('button', { name: '次のフレーム' }).click();
  await page.locator('#article .vd-controls').getByRole('button', { name: '次のフレーム' }).click();
  await expect(page.locator('#article .bd-controls')).toHaveCount(1); // 静止画は、ボードの帯のまま
  await expect(chip(page)).toHaveText('静止画');
});

test('UX2：クリックはシーク・ドラッグは区間。端をつまんで直し、つまみの , . 、区間のループ、×・Esc', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await seek(page, 6);
  await expect(page.locator('#article [data-sel]')).toHaveCount(0);

  await drag(page, 12, 36);
  await expect(chip(page)).toHaveText('00:00:12 – 00:01:12（1.0 秒）');
  await expect(area(page)).not.toBeFocused(); // 自動でフォーカスしない：Space で区間を試聴できる
  await expectFrame(page, 36);

  // 区間の再生はループする
  await page.keyboard.press(' ');
  const seen: number[] = [];
  for (let i = 0; i < 30; i++) {
    seen.push(await shownNo(page));
    await page.waitForTimeout(80);
  }
  await page.keyboard.press(' ');
  expect(
    seen.every((f) => f >= 12 && f <= 36),
    seen.join(','),
  ).toBe(true);
  expect(
    seen.some((f, i) => i > 0 && f < (seen[i - 1] as number)),
    seen.join(','),
  ).toBe(true);

  // 端（終わり）をつまんで直す：直している間、そのコマが舞台に出る
  const to = page.locator('#article [data-timeline] [data-end="to"]');
  const hb = await to.boundingBox();
  if (!hb) throw new Error('つまみがありません');
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move((await tl(page, 40)).x, hb.y + hb.height / 2, { steps: 5 });
  await expectFrame(page, 40);
  await expect(chip(page)).toHaveText('00:00:12 – 00:01:16（1.2 秒）');
  await page.mouse.up();

  // つまみのキーは 1 コマ
  await to.focus();
  await page.keyboard.press('.');
  await expectFrame(page, 41);
  await expect(to).toHaveAttribute('aria-valuenow', '41');
  await page.keyboard.press(',');
  await page.keyboard.press(',');
  await expectFrame(page, 39);

  // ドラッグの途中の Esc は、元の区間へ
  const from = page.locator('#article [data-timeline] [data-end="from"]');
  const fb = await from.boundingBox();
  if (!fb) throw new Error('つまみがありません');
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.mouse.move((await tl(page, 2)).x, fb.y + fb.height / 2, { steps: 5 });
  await expect(from).toHaveAttribute('aria-valuenow', '2');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(from).toHaveAttribute('aria-valuenow', '12');

  // Esc で区間を外す（文がなければ欄も閉じる）。view は詳細のまま
  await page.keyboard.press('Escape');
  await expect(page.locator('#article [data-sel]')).toHaveCount(0);
  await expect(composer(page)).toHaveAttribute('data-idle', '');
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'draw');

  // × でも解除できる
  await drag(page, 10, 20);
  await chip(page).getByRole('button', { name: '区間を解除' }).click();
  await expect(page.locator('#article [data-sel]')).toHaveCount(0);
  await expect(composer(page)).toHaveAttribute('data-idle', '');
});

test('UX3：札は 1 つ。区間がなければ現在のコマ・区間があれば範囲と ×（打った文は区間を外しても残る）', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await seek(page, 24);
  await expect(chip(page)).toHaveText('00:01:00・コマ 24');
  await drag(page, 24, 36);
  await expect(chip(page)).toHaveText('00:01:00 – 00:01:12（0.5 秒）');
  await area(page).click();
  await area(page).fill('ここが速い');
  await chip(page).getByRole('button', { name: '区間を解除' }).click();
  await expect(chip(page)).toHaveText(/^00:01:00・コマ 24/);
  await expect(area(page)).toHaveValue('ここが速い');
  await shot(page, 'v3-chip');
});

test('UX4：打ち始めると一時停止し、札の時刻は固定。表示が変わったら「いまのコマに付け直す」', async ({ app, page }) => {
  await setup(app, page);
  await seek(page, 16);
  await page.locator('#article .vd-controls [data-act="play"]').click();
  await expect.poll(() => paused(page)).toBe(false);
  await area(page).focus();
  await expect.poll(() => paused(page)).toBe(true);
  const pinned = await shownNo(page);
  await expect(chip(page)).toHaveText(new RegExp(`コマ ${pinned}$`));
  await area(page).pressSequentially('波紋を少し弱く ,.');
  await expect(area(page)).toHaveValue('波紋を少し弱く ,.'); // 欄の中の Space・, . は文字
  const forward = page.locator('#article .vd-controls [data-act="forward"]');
  await forward.click();
  await forward.click();
  await expectFrame(page, pinned + 2);
  await expect(chip(page)).toContainText(`コマ ${pinned}表示はコマ ${pinned + 2}`);
  await shot(page, 'v3-pinned');
  await chip(page).getByRole('button', { name: 'いまのコマに付け直す' }).click();
  await expect(chip(page)).toHaveText(new RegExp(`コマ ${pinned + 2}$`));
  await expect(area(page)).toHaveValue('波紋を少し弱く ,.');
  // 何も書かずに離れたら、また表示に追従する
  await composer(page).getByRole('button', { name: 'やめる' }).click();
  await seek(page, 5);
  await area(page).focus();
  await page.locator('#threads .panel-h').click();
  await expect(composer(page)).toHaveAttribute('data-idle', '');
  await seek(page, 8);
  await expect(chip(page)).toHaveText('00:00:08・コマ 8');
});

test('UX5：送信はボタンと ⌘/Ctrl+Enter（変換中は送らない）。送ると poll に時刻と区間が出る', async ({ app, page }) => {
  await setup(app, page);
  await seek(page, 12);
  await area(page).click();
  await area(page).fill('雫の形');
  await area(page).evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, isComposing: true, bubbles: true })),
  );
  await page.waitForTimeout(300);
  expect(await threads(page, app)).toHaveLength(0);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(ui(page).threads).toHaveCount(1);
  await expect(composer(page)).toHaveAttribute('data-idle', '');
  await expect(area(page)).not.toBeFocused();
  await expect(ui(page).threads.first().locator('[data-bd-when]')).toHaveText('00:00:12・コマ 12');
  await expect(ui(page).threads.first().locator('[data-bd-kinds]')).toHaveText('時刻');

  await drag(page, 24, 36);
  await addComment(page, '区間が速い');
  await expect(ui(page).threads.nth(1).locator('[data-bd-when]')).toHaveText('00:01:00 – 00:01:12（0.5 秒）');
  await shot(page, 'v3-cards');

  await submitAll(page);
  const r = await app.nextRound(SLUG);
  const [point, range] = r.items.map((i: Json) => i.anchor.board);
  expect(point.at).toEqual({ from: 12 });
  expect(point.time).toMatchObject({ from: '00:00:12', fromSec: 0.5, fps: 24 });
  expect(point.no).toBe(1);
  expect(range.at).toEqual({ from: 24, to: 36 });
  expect(range.time).toMatchObject({ from: '00:01:00', to: '00:01:12', fromSec: 1, toSec: 1.5 });
  expect(range.no).toBe(2);
});

test('UX7：点と区間の帯に番号。押すと移ってカードが選ばれ、カードを押すと移る（別のテイクは切り替える）', async ({
  app,
  page,
}) => {
  await setup(app, page);
  await seek(page, 10);
  await addComment(page, '一つ目');
  await drag(page, 24, 36);
  await addComment(page, '二つ目');
  await expect(marker(page, 1)).toHaveClass(/vd-mk unsent/);
  await expect(marker(page, 2)).toHaveClass(/vd-band unsent/);
  await shot(page, 'v3-markers');

  await seek(page, 2);
  await marker(page, 2).click();
  await expectFrame(page, 24);
  await expect(ui(page).threads.filter({ hasText: '二つ目' })).toHaveClass(/active/);
  await ui(page).threads.filter({ hasText: '一つ目' }).locator('.th-head').click();
  await expectFrame(page, 10);

  // グリッドからでも、詳細へ移ってそのコマへ
  await page.locator('#article .bd-seg [data-view="grid"]').click();
  await ui(page).threads.filter({ hasText: '二つ目' }).locator('.th-head').click();
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'draw');
  await expectFrame(page, 24);

  // テイク B のコメントは、B の素材を指し、A を見ているときに押すと B へ切り替えて移る
  await openDetailByNav(page);
  await frameState(page, app, { status: 'review', take: 'B' });
  await expect(video(page)).toHaveAttribute('src', /signal-b\.mp4/);
  await seek(page, 5);
  await addComment(page, 'B の指摘');
  const b = (await threads(page, app)).find((t) => t.messages[0].text === 'B の指摘');
  expect(b.anchor.board.frame).toMatchObject({ id: 'signal', video: 'signal-b.mp4', take: 'B' });
  // ラベルも、見せているテイク（B）を指す
  await page.locator('#threads [data-label="confused"]').click();
  await expect
    .poll(async () => (await threads(page, app)).at(-1)?.anchor.board.frame)
    .toMatchObject({ video: 'signal-b.mp4', take: 'B' });
  await frameState(page, app, { status: 'review', take: 'A' });
  await expect(video(page)).toHaveAttribute('src', /signal-a\.mp4/);
  await expect(marker(page, 1)).toHaveCount(0); // 表示中の素材の点だけ
  await ui(page).threads.filter({ hasText: 'B の指摘' }).locator('.th-head').click();
  await expect(video(page)).toHaveAttribute('src', /signal-b\.mp4/);
  await expectFrame(page, 5);

  // 固定中は切り替えられない：知らせる
  await frameState(page, app, { status: 'adopted', take: 'A' });
  await expect(video(page)).toHaveAttribute('src', /signal-a\.mp4/);
  await ui(page).threads.filter({ hasText: 'B の指摘' }).locator('.th-head').click();
  await expect(ui(page).toast).toContainText('固定中');
  await expect(video(page)).toHaveAttribute('src', /signal-a\.mp4/);
});

async function openDetailByNav(page: Page): Promise<void> {
  await page.locator('#article .vd-controls').getByRole('button', { name: '次のフレーム' }).click();
  await expect.poll(() => page.locator('#article .bd-world').getAttribute('data-frame')).toBe('signal');
}

test('UX8：全体へのコメントとラベルは、ボードと同じ位置で、時刻なし', async ({ app, page }) => {
  await setup(app, page);
  await seek(page, 20);
  await expect(page.locator('#threads [data-label="confused"]')).toBeVisible();
  await page.locator('#threads [data-act="frame-comment"]').click();
  await expect(chip(page)).toHaveText('フレーム 1 全体時刻なし× 外す');
  await area(page).fill('全体の雰囲気');
  await composer(page).getByRole('button', { name: 'コメントを追加' }).click();
  await expect(ui(page).threads).toHaveCount(1);
  await page.locator('#threads [data-label="confused"]').click();
  await expect(ui(page).threads).toHaveCount(2);
  const all = await threads(page, app);
  expect(all.map((t) => t.anchor.board.at)).toEqual([undefined, undefined]);
  await expect(ui(page).threads.first().locator('[data-bd-kinds]')).toHaveText('フレーム全体');
  await expect(page.locator('#article [data-timeline] button[data-tid]')).toHaveCount(0);
  // 全体の欄の × 外すは、いまのコマの札へ
  await page.locator('#threads [data-act="frame-comment"]').click();
  await chip(page).getByRole('button', { name: '× 外す' }).click();
  await expect(chip(page)).toHaveText('00:00:20・コマ 20');
});

test('最大表示：操作帯の「コメント」で同じ欄が浮かび、タイムラインを操作しても閉じない', async ({ app, page }) => {
  await setup(app, page);
  await expect(page.locator('#article .vd-controls [data-act="comment"]')).toHaveCount(0);
  await seek(page, 18);
  await page.locator('#btn-max').click();
  await page.locator('#article .vd-controls [data-act="comment"]').click();
  const pop = page.locator('.max-pop-composer');
  await expect(pop.locator('[data-time-chip]')).toHaveText('00:00:18・コマ 18');
  await pop.locator('textarea').fill('最大表示から');
  await seek(page, 30);
  await expect(pop).toBeVisible();
  await shot(page, 'v3-max');
  await pop.getByRole('button', { name: 'コメントを追加' }).click();
  await expect.poll(async () => (await threads(page, app)).map((t) => t.anchor.board.at)).toEqual([{ from: 18 }]);
});

test('撮影と狭い窓：390px で欄とタイムラインが使え、横にはみ出さない', async ({ app, page }) => {
  await setup(app, page);
  await seek(page, 10);
  await addComment(page, '雫の落ち方');
  await drag(page, 24, 36);
  await addComment(page, '区間の指摘');
  await drag(page, 14, 30);
  for (const [w, h] of [
    [1360, 860],
    [900, 760],
    [390, 780],
  ]) {
    await page.setViewportSize({ width: w as number, height: h as number });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
      .toBeLessThanOrEqual(0);
    await expect(page.locator('#article [data-timeline]')).toBeVisible();
    if (SHOTS) await shot(page, `v3-range-${w}`);
  }
  if (SHOTS) {
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await shot(page, 'v3-range-dark');
  }
});

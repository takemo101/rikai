// ボードの「範囲を選ぶ」：コマの一部を元の解像度で切り抜いてコメントに添付し、四角の印を付ける。画像は作り物。
import { at, cardOf, makeBoard, openBoard, openDraw, popup, SLUG, threadsOf, tool, viewBtn } from './board-ui';
import { expect, type Json, test } from './fixtures';
import { readPng } from './png';
import { submitAll, ui } from './ui';

async function select(page: Parameters<typeof at>[0], a: [number, number], b: [number, number]): Promise<void> {
  await page.locator('#article .bd-regbtn').click();
  await expect(page.locator('#article .bd-regsel')).toBeVisible();
  const p = await at(page, ...a);
  const q = await at(page, ...b);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 5 });
  await page.mouse.up();
}

test('囲んだ所を元の解像度で切り抜いて添付し、四角の印が付く。Esc でやめる。取り消すと切り抜きも外れる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await page.locator('#article .bd-regbtn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#article .bd-regsel')).toHaveCount(0);

  await select(page, [0.25, 0.25], [0.75, 0.5]);
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('textarea').fill('ここが読みにくい');
  await expect(popup(page).locator('[data-act="submit"]')).toBeEnabled();
  await expect(popup(page).locator('.imgbar img')).toHaveCount(1);
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);

  const [th] = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  const mark = (th?.anchor?.board?.marks as Json[] | undefined)?.[0];
  expect(mark?.kind).toBe('rect');
  const images = (th?.messages?.[0] as Json)?.images as string[];
  expect(images).toHaveLength(1);
  const res = await page.request.get(`${app.origin}/asset/${SLUG}/${images[0]}`);
  const crop = readPng(Buffer.from(await res.body()));
  const source = await page
    .locator('#article .bd-world img')
    .first()
    .evaluate((i: HTMLImageElement) => ({ w: i.naturalWidth, h: i.naturalHeight }));
  expect(Math.abs(crop.width - source.w * 0.5)).toBeLessThanOrEqual(source.w * 0.01);
  expect(Math.abs(crop.height - source.h * 0.25)).toBeLessThanOrEqual(source.h * 0.01);

  // AI が受け取るもの：コマ全体の合成（composite）と、切り抜き（images）の両方
  await submitAll(page);
  const round = await app.poll(SLUG, 15);
  const item = (round.items as Json[])[0];
  expect(item?.anchor?.board?.composite).toMatch(/c-[0-9a-f]{16}\.png$/);
  expect(JSON.stringify(item?.new)).toContain(images[0]);

  // ストリップで押すと、書き込みの表示に切り替わって撮れる。撮ったものは「やめる」で捨てる
  await page.locator('#article [data-view="strip"]').click();
  await select(page, [0.55, 0.55], [0.85, 0.8]);
  const card = page.locator('[data-bd-mcomp]');
  await expect(card.locator('.imgbar img')).toHaveCount(1);
  await card.locator('[data-act="cancel"]').click();
  await expect(card).toHaveCount(0);
  await expect(viewBtn(page, 'draw')).toHaveAttribute('aria-pressed', 'true');

  // 取り消すと、印と一緒に切り抜きも外れ、次のコメントに持ち越さない
  await select(page, [0.1, 0.6], [0.4, 0.9]);
  await expect(popup(page)).toBeVisible();
  await tool(page, 'select').click();
  await page.locator('[data-bd-tools] [data-act="undo"]').click();
  await expect(popup(page)).toHaveCount(0);
  await page.locator('#article [data-view="grid"]').click();
  await cardOf(page, 'task').hover();
  await cardOf(page, 'task').getByRole('button', { name: 'コメント', exact: true }).click();
  await expect(ui(page).composer).toBeVisible();
  await expect(ui(page).composer.locator('img')).toHaveCount(0);
});

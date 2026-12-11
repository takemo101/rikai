// スライド表示（F73）の、**範囲のコメント**の e2e：実際の Chrome・本物の隔離した枠（舞台は 1920×1080 を縮小）・本物のマウスのドラッグ。資料は、作り物（3 枚：赤・緑・紺の地。上に見出し、下は広い空き）。
// 確かめること：スライドの**空いた背景**をドラッグしても（本文のブロックに重ならない範囲）、現在のスライドの、いちばん近いブロックを基準に、範囲のコメントができる
//   （以前は、枠が「基準なし」と答え、「ページの読み込みが終わっていません」と出ていた）／入力欄・範囲の画像（画素：範囲の内容と一致）・範囲の枠・番号の丸（2px 以内）／
//   送信 → `poll` に `anchor.region`・`anchor.slide`／別のスライドへ移ると印が消え、戻ると出る／枠の外のドラッグは「そこには本文がありません」／
//   最大表示の浮かぶカード・1360／760・ライト／ダーク。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { articleFrame, openHtml, screenRect } from './page-ui';
import { near, readPng } from './png';
import { box, dragBox, fillAndAdd, settled, stableBox, submitAll, ui } from './ui';

const SLUG = 'dk';
const SHOTS = '/tmp/RegionDeck-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const RED: [number, number, number] = [225, 29, 72]; // #e11d48
const GREEN: [number, number, number] = [22, 163, 74]; // #16a34a
const NAVY: [number, number, number] = [30, 41, 91]; // #1e295b
const BLUE: [number, number, number] = [37, 99, 235]; // #2563eb

const DECK = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>範囲の見本</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font: 44px/1.6 sans-serif; color: #fff; }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: flex-start; gap: 28px; }
  h2 { font-size: 72px; line-height: 1.2; margin: 0; }
  p { margin: 0; }
  #s1 { background: #e11d48; } #s2 { background: #16a34a; } #s3 { background: #1e295b; }
  #blue { width: 900px; height: 240px; background: #2563eb; margin-top: 40px; }
</style></head>
<body><main>
<section class="slide" id="s1" data-slide-id="r1" data-title="赤の一枚目"><h2>赤の一枚目</h2><p>この下は、広い空きです。</p><div id="blue">青い箱</div></section>
<section class="slide" id="s2" data-slide-id="r2" data-title="緑の二枚目"><h2>緑の二枚目</h2><p>ここも、下は空きです。</p></section>
<section class="slide" id="s3" data-slide-id="r3" data-title="紺の三枚目"><h2>紺の三枚目</h2><p>最後の一枚。</p></section>
</main></body></html>
`;

const count = (page: Page) => page.locator('.deckbar .dk-count');
const goTo = async (page: Page, n: number): Promise<void> => {
  await page
    .locator('.slide-list .sl-card')
    .nth(n - 1)
    .click();
  await expect(count(page)).toHaveText(new RegExp(`^${n} / \\d+$`));
};

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1]): Promise<void> {
  await app.open(page);
  await openHtml(page, app, DECK, SLUG, '範囲の見本');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
  await stableBox(articleFrame(page));
}

/** 舞台（枠）の中の、比率（0〜1）の矩形を、画面の座標で */
async function stageRect(page: Page, fx: number, fy: number, fw: number, fh: number) {
  const b = await box(articleFrame(page));
  return { x: b.x + b.width * fx, y: b.y + b.height * fy, w: b.width * fw, h: b.height * fh };
}

/** 「範囲を選ぶ」→ ドラッグ（左上から右下）。入力欄（最大表示は、浮かぶカード）が開くまで */
async function dragRegion(page: Page, r: { x: number; y: number; w: number; h: number }, max = false): Promise<void> {
  await ui(page).regbtn.click();
  await dragBox(page, { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h });
  const card = max ? page.locator('.max-pop-composer') : ui(page).composer;
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(ui(page).toast).not.toContainText('ページの読み込みが終わっていません');
}

async function pngOf(msg: { images: string[] }) {
  expect(msg.images).toHaveLength(1);
  return readPng(fs.readFileSync(msg.images[0]));
}
const at = (png: ReturnType<typeof readPng>, fx: number, fy: number) =>
  png.pixel(Math.floor(png.width * fx), Math.floor(png.height * fy));

test.use({ reducedMotion: 'reduce' });

test.describe('スライド表示：範囲のコメント', () => {
  test('スライドの空いた背景（本文のブロックの外）をドラッグ → 入力欄・画像（画素が、地の色）・枠と丸が同じ位置 → 送信 → poll に region・slide・画像。別のスライドでは印が消え、戻ると出る', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    const region = await stageRect(page, 0.3, 0.62, 0.4, 0.25); // 緑の地の、空いた所（見出し・段落の下）
    await dragRegion(page, region);
    await settled(page);
    await expect(u.composer).toContainText('範囲：');
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    await expect(u.bno).toHaveText(['新']);
    const pending = u.badges.locator('.regionbox.pending');
    await expect(pending).toBeVisible();
    const pb = await box(pending);
    expect(Math.abs(pb.x - region.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(pb.y - region.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(pb.width - region.w)).toBeLessThanOrEqual(2);
    expect(Math.abs(pb.height - region.h)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/blank-pending.png` });

    await fillAndAdd(page, '何も書いていない所です');
    await expect(u.bno).toHaveText(['1']);
    const placed = u.badges.locator('.regionbox:not(.pending)');
    await expect(placed).toHaveCount(1);
    const rb = await box(placed);
    expect(Math.abs(rb.x - pb.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(rb.y - pb.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(rb.width - pb.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(rb.height - pb.height)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/blank-placed.png` });

    // 別のスライドでは、印（枠・丸）が出ない。戻ると、同じ位置に出る
    await goTo(page, 3);
    await expect(u.bno).toHaveCount(0);
    await expect(u.badges.locator('.regionbox')).toHaveCount(0);
    await goTo(page, 2);
    await expect(u.bno).toHaveCount(1);
    const back = await box(u.badges.locator('.regionbox:not(.pending)'));
    expect(Math.abs(back.x - rb.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.y - rb.y)).toBeLessThanOrEqual(2);

    await submitAll(page);
    const r = await app.nextRound(SLUG);
    const a = r.items[0].anchor;
    expect(a.region).toBeTruthy();
    expect(a.slide).toMatchObject({ id: 'r2', n: 2 });
    expect(a.label).toContain('範囲：');
    const msg = r.items[0].new[0];
    const png = await pngOf(msg);
    expect(png.width / png.height).toBeGreaterThan((region.w / region.h) * 0.95);
    expect(png.width / png.height).toBeLessThan((region.w / region.h) * 1.05);
    expect(near(at(png, 0.5, 0.5), GREEN), `緑：${at(png, 0.5, 0.5)}`).toBe(true);
    expect(near(at(png, 0.05, 0.95), GREEN)).toBe(true);
    expect(msg.frameMeta.imageFromFrame).toBe(true);
  });

  test('どのスライドでも（1・2・3 枚目）、空いた背景のドラッグで入力欄が開き、画像は、そのスライドの地の色。別のスライドの部品の上でも、現在のスライドの基準になる', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    const u = ui(page);
    for (const [n] of [[1], [2], [3]] as const) {
      await goTo(page, n);
      await dragRegion(page, await stageRect(page, 0.55, 0.7, 0.3, 0.2));
      await settled(page);
      await expect(u.composer.locator('.thumb img')).toHaveCount(1);
      await fillAndAdd(page, `${n} 枚目の空き`);
      await expect(u.bno).toHaveCount(1);
    }
    await submitAll(page);
    const r = await app.nextRound(SLUG);
    expect(r.items.map((i: { anchor: { slide: { id: string } } }) => i.anchor.slide.id).sort()).toEqual([
      'r1',
      'r2',
      'r3',
    ]);
    for (const it of r.items) {
      const want = it.anchor.slide.id === 'r1' ? RED : it.anchor.slide.id === 'r2' ? GREEN : NAVY;
      const png = await pngOf(it.new[0]);
      expect(near(at(png, 0.5, 0.5), want), `${it.anchor.slide.id}：${at(png, 0.5, 0.5)}`).toBe(true);
    }
  });

  test('青い箱の上をドラッグ：基準は、その箱（sel）・画像の左が青・右が赤の地（範囲が、箱の端をまたぐ）。比率は、箱に対する割合（2%以内）', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    const blue = await screenRect(page, '#blue');
    const region = { x: blue.x + blue.w * 0.5, y: blue.y + blue.h * 0.25, w: blue.w * 0.8, h: blue.h * 0.5 };
    await dragRegion(page, region);
    await settled(page);
    await fillAndAdd(page, '箱の端です');
    await submitAll(page);
    const r = await app.nextRound(SLUG);
    const a = r.items[0].anchor;
    expect(a.sel).toContain('#blue');
    expect(Math.abs(a.region.x - 0.5)).toBeLessThan(0.02);
    expect(Math.abs(a.region.y - 0.25)).toBeLessThan(0.02);
    expect(Math.abs(a.region.w - 0.8)).toBeLessThan(0.02);
    expect(Math.abs(a.region.h - 0.5)).toBeLessThan(0.02);
    fs.copyFileSync(r.items[0].new[0].images[0], `${SHOTS}/blue-region.png`);
    const png = await pngOf(r.items[0].new[0]);
    expect(near(at(png, 0.1, 0.5), BLUE), `左は青：${at(png, 0.1, 0.5)}`).toBe(true);
    expect(near(at(png, 0.9, 0.5), RED), `右は赤の地：${at(png, 0.9, 0.5)}`).toBe(true);
  });

  test('舞台の外（枠の外）から始めるドラッグ：「そこには本文がありません」と断り、入力欄は開かない（「読み込みが終わっていません」とは出さない）', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    const u = ui(page);
    const fb = await box(articleFrame(page));
    await u.regbtn.click();
    await dragBox(page, { x: fb.x + 40, y: fb.y - 60 }, { x: fb.x + 200, y: fb.y - 15 }); // 上のバーの上：舞台の外
    await expect(u.toast).toContainText('そこには本文がありません');
    await expect(u.toast).not.toContainText('読み込みが終わっていません');
    await expect(u.composer).toHaveCount(0);
  });

  test('最大表示：空いた背景をドラッグ → 浮かぶカード → 追加 → 通常へ戻ると、右のパネルにある', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await stableBox(articleFrame(page));
    await dragRegion(page, await stageRect(page, 0.3, 0.6, 0.4, 0.25), true);
    const pop = page.locator('.max-pop-composer');
    await pop.locator('textarea').fill('最大表示の範囲');
    await page.screenshot({ path: `${SHOTS}/max-pop.png` });
    await pop.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(pop).toHaveCount(0);
    await page.locator('.max-bar').getByRole('button', { name: '通常へ' }).click();
    await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
    await expect(u.threads.filter({ hasText: '最大表示の範囲' })).toHaveCount(1);
  });

  for (const [w, h, scheme] of [
    [1360, 900, 'light'],
    [760, 800, 'dark'],
  ] as const) {
    test(`窓 ${w}×${h}・${scheme}：縮小率が違っても、空いた背景の範囲が、画像・枠・丸まで通る（2px 以内）`, async ({
      page,
      app,
    }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await openDeck(page, app);
      const u = ui(page);
      const region = await stageRect(page, 0.25, 0.65, 0.5, 0.25);
      await dragRegion(page, region);
      await settled(page);
      await fillAndAdd(page, `${w}px の範囲`);
      const placed = u.badges.locator('.regionbox:not(.pending)');
      await expect(placed).toHaveCount(1);
      const rb = await box(placed);
      expect(Math.abs(rb.x - region.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(rb.y - region.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(rb.width - region.w)).toBeLessThanOrEqual(2);
      expect(Math.abs(rb.height - region.h)).toBeLessThanOrEqual(2);
      await page.screenshot({ path: `${SHOTS}/${w}-${scheme}.png` });
      await submitAll(page);
      const r = await app.nextRound(SLUG);
      const png = await pngOf(r.items[0].new[0]);
      expect(near(at(png, 0.5, 0.5), RED), `赤：${at(png, 0.5, 0.5)}`).toBe(true);
    });
  }
});

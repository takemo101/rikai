// 左の一覧の幅を変える（F23(7)）：取っ手のドラッグ（本物のマウス）・矢印キー・ダブルクリック・狭めすぎると畳む・保存（リロード）・1100px 以下では出ない・本文の範囲コメントの枠が追従する・右のコメントの幅と干渉しない。実際の Chrome。資料は、作り物。
import type { Page } from '@playwright/test';
import { contrast } from './color';
import { expect, test } from './fixtures';
import { makePng } from './samples';
import { blockRef, box, postComment, stableBox, ui } from './ui';

const handle = (page: Page) => page.locator('#side-resizer');
const sideW = async (page: Page) => (await ui(page).side.boundingBox())?.width ?? 0;
const panelW = async (page: Page) => (await ui(page).panel.boundingBox())?.width ?? 0;
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as { sideW?: number; sideOpen?: boolean });

/** 取っ手を、本物のマウスで、x まで引く（離さない：途中の状態を見るため） */
async function dragTo(page: Page, x: number, release = true): Promise<void> {
  const b = await box(handle(page));
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  if (release) await page.mouse.up();
}

test.describe('左の一覧の幅', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 800 });
  });

  test('既定は 230px（これまでと同じ）。取っ手は、一覧の右端の線の上（separator・縦・値・名前・Tab で届く）', async ({
    page,
  }) => {
    expect(await sideW(page)).toBe(230);
    const h = handle(page);
    await expect(h).toHaveAttribute('role', 'separator');
    await expect(h).toHaveAttribute('aria-orientation', 'vertical');
    await expect(h).toHaveAttribute('aria-valuemin', '200');
    await expect(h).toHaveAttribute('aria-valuemax', '480');
    await expect(h).toHaveAttribute('aria-valuenow', '230');
    await expect(h).toHaveAttribute('aria-label', /左の一覧の幅/);
    const b = await box(h);
    expect(b.x + b.width / 2).toBeCloseTo(230, 0); // 線の真上
    expect(b.width).toBeGreaterThanOrEqual(8);
    // Tab で届く（右のコメントの取っ手とは、別の止まり）
    await page.locator('#btn-side').focus();
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      if (await h.evaluate((e) => e === document.activeElement)) break;
    }
    await expect(h).toBeFocused();
  });

  test('ドラッグで幅が変わる：一覧は 360px・本文が動く・右のコメントの幅は、そのまま。離したとき保存され、リロードしても同じ', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1800, height: 800 }); // 本文の最大幅（760px）より、列が広い窓：左の幅で、本文の幅は変わらない
    await stableBox(ui(page).panel); // 窓を替えた直後：列の幅が落ち着いてから測る
    const p0 = await panelW(page);
    const art0 = await box(ui(page).article);
    await dragTo(page, 360, false);
    expect(await sideW(page)).toBe(360); // 途中も、ポインターに付いてくる
    expect((await saved(page)).sideW, '途中は、保存しない').toBeUndefined();
    await page.mouse.up();
    expect(await sideW(page)).toBe(360);
    expect((await saved(page)).sideW).toBe(360);
    expect(await panelW(page)).toBe(p0); // 右は、動かない
    const art1 = await box(ui(page).article);
    expect(art1.width, '本文の幅（最大幅）は、左の幅で変わらない').toBe(art0.width);
    expect(art1.x - art0.x, '本文は、余った幅の中で、動く（左の増えた分の半分）').toBeCloseTo((360 - 230) / 2, 0);
    await page.reload();
    await ui(page).article.waitFor();
    expect(await sideW(page)).toBe(360);
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '360');
  });

  test('幅の範囲：200〜480。200 と 140 の間は、200 で止まる（畳まない）。上限は 480', async ({ page }) => {
    await dragTo(page, 900);
    expect(await sideW(page)).toBe(480);
    await dragTo(page, 170);
    expect(await sideW(page)).toBe(200);
    await expect(ui(page).side).toBeVisible();
    expect((await saved(page)).sideOpen).not.toBe(false);
    await expect(page.locator('#side-resizer.willfold')).toHaveCount(0);
  });

  test('狭めすぎる（140px 未満）：ドラッグ中に「離すと畳まれます」の印。離すと畳む。☰ で開き直すと、ドラッグを始める前の幅に戻る。リロードしても、畳んだまま・幅は保たれる', async ({
    page,
  }) => {
    await dragTo(page, 340);
    expect(await sideW(page)).toBe(340);
    await dragTo(page, 90, false);
    const h = handle(page);
    await expect(h).toHaveClass(/willfold/);
    await expect(h).toHaveAttribute('aria-valuetext', /離すと畳まれます/);
    expect(await h.evaluate((e) => getComputedStyle(e, '::after').content)).toContain('離すと畳まれます'); // 色だけにしない
    expect(await sideW(page), '離すまでは、畳まない（下限で止まる）').toBe(200);
    // 戻せば、畳まない
    await page.mouse.move(300, 400, { steps: 4 });
    await expect(h).not.toHaveClass(/willfold/);
    await page.mouse.move(90, 400, { steps: 4 });
    await expect(h).toHaveClass(/willfold/);
    await page.mouse.up();
    await expect(page.locator('#app')).toHaveClass(/side-collapsed/);
    await expect(handle(page)).toHaveCount(0);
    await expect(page.locator('#btn-side')).toBeFocused(); // 焦点は、失われない
    expect(await saved(page)).toMatchObject({ sideOpen: false, sideW: 340 }); // 畳む直前の幅
    await page.reload();
    await ui(page).article.waitFor();
    await expect(page.locator('#app')).toHaveClass(/side-collapsed/);
    await page.locator('#btn-side').click();
    await expect(page.locator('#app')).not.toHaveClass(/side-collapsed/);
    expect(await sideW(page)).toBe(340);
  });

  test('ダブルクリックで、既定の 230px に戻る（保存される）', async ({ page }) => {
    await dragTo(page, 420);
    expect(await sideW(page)).toBe(420);
    const b = await box(handle(page));
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    expect(await sideW(page)).toBe(230);
    expect((await saved(page)).sideW).toBe(230);
  });

  test('キーボード：← → で 24px ずつ・下限 200・上限 480 で止まる（畳まない）。Tab で届く取っ手の上で', async ({
    page,
  }) => {
    await handle(page).focus();
    await page.keyboard.press('ArrowRight');
    expect(await sideW(page)).toBe(254);
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '254');
    expect((await saved(page)).sideW).toBe(254);
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
    expect(await sideW(page)).toBe(200);
    await page.keyboard.press('ArrowLeft');
    expect(await sideW(page)).toBe(200);
    await expect(ui(page).side).toBeVisible();
    for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowRight');
    expect(await sideW(page)).toBe(480);
  });

  test('狭い幅（200px）でも、崩れない・横スクロールしない（長い題は省略・トピック・ページ・目次・札）。広い幅（480px）でも、間延びしない（行が、一覧の幅に収まる）', async ({
    page,
    app,
  }) => {
    await app.cli(
      [
        'new',
        'long',
        '--title',
        'とても長い題のトピック：これは、一覧の幅に収まらないくらい、長い題で、五十文字を超えるような作り物のタイトルです',
      ],
      '# 長い\n\n本文です。猫は朝によく鳴きます。\n\n## 長い見出しの節：これも、一覧の幅に収まらないくらい長い見出しです\n\n本文。\n\n## 二つ目\n\n本文。\n',
    );
    await app.cli(['new', 'wait', '--title', '待ちのトピック'], '# 待ち\n\n猫は朝によく鳴きます。\n');
    await app.http('/api/comment', {
      method: 'POST',
      auth: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic: 'wait',
        page: 'root',
        version: 1,
        anchor: {
          blockId: 'b0',
          blockHash: 'h',
          blockTag: 'P',
          blockText: '猫',
          quote: '猫は朝によく鳴きます',
          prefix: '',
          suffix: '',
          label: '',
        },
        text: '質問です',
      }),
    });
    await app.http('/api/submit', {
      method: 'POST',
      auth: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topic: 'wait' }),
    });
    await app.open(page, '#/long/root');
    for (const w of [200, 480]) {
      await dragTo(page, w);
      expect(await sideW(page)).toBe(w);
      const m = await page.evaluate(() => {
        const side = document.querySelector('#side') as HTMLElement;
        const s = side.getBoundingClientRect();
        const rows = [...side.querySelectorAll<HTMLElement>('li, .toc-row, .grp-h, .side-hb')];
        return {
          sideOver: side.scrollWidth - side.clientWidth,
          pageOver: document.documentElement.scrollWidth - window.innerWidth,
          rowsOut: rows.filter((e) => e.getBoundingClientRect().right > s.right + 0.5).length,
          rows: rows.length,
        };
      });
      expect(m.sideOver, `${w}px：横スクロールなし`).toBe(0);
      expect(m.pageOver).toBe(0);
      expect(m.rowsOut, `${w}px：行が一覧からはみ出さない`).toBe(0);
      expect(m.rows).toBeGreaterThan(4);
      // 長い題は、省略（title に全文）
      const cur = page.locator('#side li.cur a.topic-link');
      await expect(cur).toHaveAttribute('title', /五十文字を超える/);
      expect(await cur.locator('.t').evaluate((e) => e.scrollWidth > e.clientWidth), '長い題は、省略（…）').toBe(true);
    }
    // 200px：AI の返信待ちは、アイコンだけ（名前は title・題を縮めすぎない）
    await dragTo(page, 200);
    const wait = page.locator('#side li', { hasText: '待ちのトピック' }).locator('.chip.wait');
    await expect(wait).toHaveAttribute('title', 'AI の返信待ち');
    await expect(wait.locator('.chip-t')).toBeHidden();
  });

  test('1100px 以下では、取っ手を出さない（自動で隠れる）。ドロワーの幅は、固定（230px）。保存した幅は、書き換えない', async ({
    page,
  }) => {
    await dragTo(page, 360);
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(handle(page)).toHaveCount(0);
    await page.locator('#btn-side').click();
    await expect(ui(page).side).toBeVisible();
    expect(await sideW(page)).toBe(230);
    expect((await saved(page)).sideW).toBe(360);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 800 });
    await expect(handle(page)).toHaveCount(1);
    expect(await sideW(page)).toBe(360); // 広い窓へ戻れば、保存した幅
  });

  test('右のコメントの幅と干渉しない：右を広げても左は動かない・左を広げても右は動かない。窓が狭くても、本文は 360px 以上残る', async ({
    page,
  }) => {
    const rh = page.locator('#panel-resizer');
    const rb = await box(rh);
    await page.mouse.move(rb.x + rb.width / 2, rb.y + 200);
    await page.mouse.down();
    await page.mouse.move(rb.x - 120, rb.y + 200, { steps: 6 });
    await page.mouse.up();
    const p1 = await panelW(page);
    expect(p1, '右のコメントが、広がった').toBeGreaterThan(480);
    expect(await sideW(page)).toBe(230);
    await dragTo(page, 400);
    expect(await sideW(page)).toBe(400);
    expect(await panelW(page)).toBe(p1);
    // 窓を狭める（1101px）：右 500 ＋ 左 400 は収まらない：本文は、360px 以上残る。保存した幅は、書き換えない
    await page.setViewportSize({ width: 1101, height: 800 });
    await expect
      .poll(async () => (await box(ui(page).doc)).width, { message: '本文の領域は、360px 以上' })
      .toBeGreaterThanOrEqual(359.5);
    expect(await sideW(page)).toBeGreaterThanOrEqual(200);
    expect((await saved(page)).sideW).toBe(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBe(0);
  });

  test('本文の範囲コメントの枠が、左の幅の変更に追従する：目印（画像）の矩形に、2px 以内で重なる（200・360・480px・畳んだあと）', async ({
    page,
    app,
  }) => {
    await app.switchTopic(
      page,
      'pic',
      '画像の資料',
      '# 画像の資料\n\n前の段落です。\n\n![赤と青](assets/sample.png)\n\n後の段落です。\n',
      { 'sample.png': makePng(400, 240) },
    );
    const img = page.locator('#article img');
    await expect(img).toHaveJSProperty('complete', true);
    const block = await blockRef(page, { sel: '#article .blk:has(> img), #article p.blk:has(img)' });
    await postComment(page, app, {
      topic: 'pic',
      block,
      text: '範囲のコメント',
      anchor: { label: '範囲', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
    });
    await expect(ui(page).threads).toHaveCount(1);
    const region = page.locator('#badges .regionbox:not(.pending)');
    await expect(region).toHaveCount(1);
    const gap = async (): Promise<number> => {
      await page.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      const i = await box(img);
      const r = await box(region);
      return Math.max(
        Math.abs(r.x - (i.x + 0.1 * i.width)),
        Math.abs(r.y - (i.y + 0.2 * i.height)),
        Math.abs(r.width - 0.3 * i.width),
        Math.abs(r.height - 0.4 * i.height),
      );
    };
    expect(await gap(), '既定').toBeLessThanOrEqual(2);
    for (const w of [200, 360, 480]) {
      await dragTo(page, w);
      expect(await sideW(page)).toBe(w);
      await expect.poll(gap, { message: `${w}px` }).toBeLessThanOrEqual(2);
    }
    await dragTo(page, 80); // 畳む
    await expect(page.locator('#app')).toHaveClass(/side-collapsed/);
    await expect.poll(gap, { message: '畳んだあと' }).toBeLessThanOrEqual(2);
    // 番号の丸・関連の線も、ある
    await expect(page.locator('#badges .bno')).toHaveCount(1);
  });

  test('ダーク：取っ手（ホバー）と「離すと畳まれます」の文字が、AA（4.5:1）', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await dragTo(page, 80, false);
    const c = await page.evaluate(() => {
      const after = getComputedStyle(document.querySelector('#side-resizer') as Element, '::after');
      return { fg: after.color, bg: after.backgroundColor };
    });
    expect(contrast(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
    await page.mouse.up();
  });
});

test('左の一覧をしまっても（☰）、幅は覚えている。開くと同じ幅', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  await dragTo(page, 300);
  await page.locator('#btn-side').click();
  await expect(page.locator('#app')).toHaveClass(/side-collapsed/);
  await page.locator('#btn-side').click();
  expect(await sideW(page)).toBe(300);
});

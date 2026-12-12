// 「PowerPoint で保存」の画面の撮影（目で確かめる用：ダークの進み具合・エラー・狭い窓のメニュー）。assert は最小。`RIKAI_SHOTS=<dir>` のときだけ動く（置き場に書く）。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from '../../e2e/fixtures';
import { articleFrame, openHtml } from '../../e2e/page-ui';
import { deckOf, SLIDE_1, SLIDE_2, SLIDE_HEAVY, SLOW_DECK, SLOW_N } from '../../e2e/slide-fixtures';
import { openDeck, SHOTS, shot } from '../../e2e/slide-ui';
import { stableBox } from '../../e2e/ui';

const progress = (page: Page): Locator => page.locator('#pptx-progress');
const toastEl = (page: Page): Locator => page.locator('#toast');
const saveBtn = (page: Page): Locator => page.locator('#btn-save-pptx');

async function openPptx(page: Page, app: RikaiApp, html: string, n: number): Promise<void> {
  await openDeck(page, app, html, { slug: 'pp', title: 'PowerPoint の見本', n });
  await stableBox(articleFrame(page));
}

test.describe('画面の撮影（RIKAI_SHOTS）', () => {
  test.skip(!SHOTS, 'RIKAI_SHOTS が未指定');

  test('ダーク：進み具合・エラーのトースト（1360）・狭い窓（375）のメニュー・進み具合・エラー', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openPptx(page, app, SLOW_DECK, SLOW_N);
    await saveBtn(page).click();
    await expect(progress(page)).toBeVisible();
    await shot(page, 'progress-1360-dark');
    await page.getByRole('button', { name: 'PowerPoint の作成をやめる' }).click();
    await expect(toastEl(page)).toContainText('やめました');
    await shot(page, 'cancelled-1360-dark');
    await page.setViewportSize({ width: 375, height: 800 });
    await page.locator('#btn-view').click();
    await shot(page, 'menu-375-dark');
    await page.locator('#btn-pptx-menu').click();
    await expect(progress(page)).toBeVisible();
    await shot(page, 'progress-375-dark');
    await page.getByRole('button', { name: 'PowerPoint の作成をやめる' }).click();
    await expect(progress(page)).toHaveCount(0);
    // エラー（撮れないスライド）
    await app.addTopic('bad', '撮れないデッキ', '# 見出し');
    await openHtml(page, app, deckOf(SLIDE_1, SLIDE_2, SLIDE_HEAVY), 'bd', '撮れないデッキ');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await page.locator('#btn-view').click();
    await page.locator('#btn-pptx-menu').click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-375-dark');
    await page.setViewportSize({ width: 1360, height: 900 });
    await saveBtn(page).click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-1360-dark');
  });

  test('ライト：狭い窓（375）のエラー・取り消し', async ({ page, app }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openPptx(page, app, deckOf(SLIDE_1, SLIDE_2, SLIDE_HEAVY), 3);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.locator('#btn-view').click();
    await page.locator('#btn-pptx-menu').click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-375-light');
  });
});

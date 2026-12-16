// スライドの概観（`layout/SlideOverview.tsx`）の、窓の後ろ：開いている間は `inert`（拡大表示・フローの詳細と同じ）。
// 窓の中の押せない所（見出し・凡例）を押すと、フォーカスは `body` に落ちる。そこから Tab・Shift+Tab を押しても、背景（上のバー・左の一覧・枠）へは届かない。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { THUMB_DECK } from './slide-fixtures';
import { openDeck } from './slide-ui';

const overview = (page: Page): Locator => page.locator('#slide-overview');
const openBtn = (page: Page): Locator => page.getByRole('button', { name: 'スライドの一覧（概観）を開く' });
/** 背景（`#root`：窓〔`document.body` へのポータル〕の外）に、フォーカスがあるか */
const inBackground = (page: Page): Promise<boolean> => page.evaluate(() => !!document.activeElement?.closest('#root'));

test.use({ reducedMotion: 'reduce' });

test('概観を開いている間、背景は inert：窓の中の押せない所を押したあとの Tab・Shift+Tab も、背景へ届かない。閉じたら戻る', async ({
  page,
  app,
}) => {
  await app.open(page);
  await openDeck(page, app, THUMB_DECK, { slug: 'th', title: '縮小図の見本' });
  await openBtn(page).click();
  await expect(overview(page)).toBeVisible();
  await expect(page.locator('#root')).toHaveAttribute('inert', '');

  for (const target of ['#slide-overview .ov-head strong', '#slide-overview .ov-legend']) {
    for (const key of ['Shift+Tab', 'Tab']) {
      await page.locator(target).click(); // 押せない所：フォーカスは body へ
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press(key);
        expect(await inBackground(page), `${target} を押したあと ${key} ${i + 1} 回`).toBe(false);
      }
    }
  }

  await page.keyboard.press('Escape');
  await expect(overview(page)).toHaveCount(0);
  await expect(page.locator('#root')).not.toHaveAttribute('inert', /.*/);
  await expect(openBtn(page)).toBeFocused(); // 開いたボタンへ戻る（`inert` を外したあとに、戻す）
});

// 実物の資料（環境変数 `RICH_DECK=<.html のパス>`：作者の手元の資料。リポジトリには入れない）で見る確認。環境変数がなければ skip。
//   ① 解説欄を広げて、全部のスライドを移っても、舞台の矩形が変わらない（`e2e/slide-notes-resize.spec.ts` の作り物の 18 枚と同じ確認を、実物で）
//   ② 「PowerPoint で保存」が成功する：`RIKAI_SHOTS=<dir>` があれば、保存した .pptx をそこへ残す（Keynote・python-pptx で目で確かめる用）
// 文字の取りこぼし・背景のインク（テキストボックスの検査）は、`e2e/slide-pptx.spec.ts` が、作り物の 18 枚（`RICH_DECK` 見本）で行う。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '../../e2e/fixtures';
import { openHtmlTopic } from '../../e2e/page-ui';
import { count, nextBtn, openDeck, SHOTS, stage } from '../../e2e/slide-ui';
import { box, stableBox } from '../../e2e/ui';

const FILE = process.env.RICH_DECK ?? '';
const html = FILE && fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '';
test.skip(!html, 'RICH_DECK が未指定（または、ファイルがない）');

const total = async (page: Page): Promise<number> =>
  Number((((await count(page).textContent()) ?? '').match(/\/ (\d+)/) ?? [])[1]);

test('解説欄を広げて、全部のスライドを移っても、舞台の矩形が変わらない', async ({ page, app }) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  await app.open(page);
  await openDeck(page, app, html, { slug: 'real', title: '実物の資料', open: openHtmlTopic });
  const head = page.locator('.slide-notes').getByRole('button', { name: /解説（AI の補足）/ });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await stableBox(stage(page));
  const wrap = await box(stage(page));
  const n = await total(page);
  for (let i = 2; i <= n; i++) {
    await nextBtn(page).click();
    await expect(count(page)).toHaveText(new RegExp(`^${i} / `));
    await stableBox(stage(page));
    const b = await box(stage(page));
    for (const k of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(b[k] - wrap[k]), `${i} 枚目：${k}`).toBeLessThan(0.6);
  }
});

test('「PowerPoint で保存」が成功する（.pptx を残す：`RIKAI_SHOTS`）', async ({ page, app }) => {
  await app.open(page);
  await openDeck(page, app, html, { slug: 'real', title: '実物の資料' });
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await page.locator('#btn-save-pptx').click();
  await expect(page.locator('#toast')).toContainText('PowerPoint を保存しました');
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await (await download).saveAs(`${SHOTS}/real-deck.pptx`);
  }
});

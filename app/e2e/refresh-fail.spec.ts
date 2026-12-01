// 追加（POST）が成功しても、直後の取り直しが失敗したとき：通知（SSE）がつながっていても、画面が古いまま止まらない。
// 通知で起きた取り直し（`since` 付き）の応答を遅らせ、操作のあとの取り直し（`since` なし）を失敗させる（`page.route`）。資料・コメントは、作り物。
import { expect, test } from './fixtures';
import { openComposerOnText, ui } from './ui';

test('追加の直後の取り直しが失敗し、通知で起きた取り直しが取り消されても：新しいコメントが、画面に出る', async ({
  page,
  app,
}) => {
  const u = ui(page);
  const { promise: release, resolve } = Promise.withResolvers<void>();
  let holdNotified = true;
  await page.route(`**/api/topic/${app.slug}?since=*`, async (route) => {
    if (!holdNotified) return route.continue();
    holdNotified = false;
    const res = await route.fetch();
    await release; // 取り消されたあとに、届く
    await route.fulfill({ response: res }).catch(() => undefined);
  });
  let failNext = true;
  await page.route(`**/api/topic/${app.slug}`, async (route) => {
    if (!failNext) return route.continue();
    failNext = false;
    await route.abort('failed'); // 操作のあとの取り直しが、失敗する
  });
  await openComposerOnText(page, '猫は朝によく鳴きます');
  await u.composer.locator('textarea').fill('取り直しが失敗するコメント');
  await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
  await expect(u.threads.first()).toContainText('取り直しが失敗するコメント', { timeout: 8000 });
  resolve();
});

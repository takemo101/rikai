// 送っている間・取り直している間の競合（サーバーの応答が遅い）：入力を失わない・古い応答が新しい表示を上書きしない・別の画面へ移ったあとの完了処理が移った先を変えない。
// 応答は、`page.route` で遅らせる（サーバーへは、すぐ送る：保存は、すぐ終わり、画面が受け取るのだけが遅れる）。資料・コメントは、作り物。
import { expect, test } from './fixtures';
import { addTextComment, openComposerOnText, selectCard, ui } from './ui';

/** 開けるまで、応答を渡さない入れ物 */
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { closed: promise, open: () => resolve() };
}

test.describe('競合（応答が遅い）', () => {
  test('コメントを送っている間に、同じ欄へ続けて打った文は、保存できたあとも残る（送った分だけが取り除かれる）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const g = gate();
    await page.route('**/api/comment', async (route) => {
      const res = await route.fetch(); // サーバーへは、すぐ送る
      await g.closed; // 画面が受け取るのは、あと
      await route.fulfill({ response: res });
    });
    await openComposerOnText(page, '猫は朝によく鳴きます');
    const ta = u.composer.locator('textarea');
    await ta.fill('送った文');
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await ta.pressSequentially('、続けた文'); // 応答を待つ間に、続けて打つ
    await expect(ta).toHaveValue('送った文、続けた文');
    g.open();
    await expect(u.threads.first()).toContainText('送った文'); // 追加したカードが、届く
    await expect(ta).toHaveValue('、続けた文'); // 送った分は取り除かれ、続けた分は残る
    await expect(u.composer).toHaveCount(1); // 入力欄は、残りがあるので閉じない
    // 保存されたのは、送った文だけ（続けた文は、まだ保存していない）
    const saved = JSON.parse((await app.http(`/api/topic/${app.slug}`, { auth: true })).body);
    expect(saved.threads).toHaveLength(1);
    expect(saved.threads[0].messages[0].text).toBe('送った文');
  });

  test('別々のカードへ、続けて返信しても：先の取り直しの応答が、あとから届いて（古い）、新しい表示を上書きしない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.apply({
      threads: [
        { page: 'root', body: '確認一です。' },
        { page: 'root', body: '確認二です。' },
      ],
    });
    const one = u.threads.filter({ hasText: '確認一です。' });
    const two = u.threads.filter({ hasText: '確認二です。' });
    await expect(one).toHaveCount(1);
    await expect(two).toHaveCount(1);

    // 操作のあとの取り直し（`since` なし）の、最初の 1 回だけ、応答を遅らせる（取った時点の、古い状態のまま）
    const g = gate();
    const { promise: captured, resolve: onCaptured } = Promise.withResolvers<void>();
    const { promise: delivered, resolve: onDelivered } = Promise.withResolvers<void>();
    let armed = false;
    await page.route(`**/api/topic/${app.slug}`, async (route) => {
      if (!armed) return route.continue(); // `since` 付きの取得（通知・ポーリング）の URL には、一致しない
      armed = false;
      const res = await route.fetch(); // 1 つ目の返信だけが入った状態
      onCaptured();
      await g.closed;
      await route.fulfill({ response: res });
      onDelivered();
    });

    await selectCard(one); // 返信欄は、選んでいないカードでは畳まれている（P5）
    armed = true;
    await one.locator('textarea').fill('一つ目の返信');
    await one.getByRole('button', { name: '追加', exact: true }).click();
    await captured; // 1 つ目の取り直しが、保留された
    await selectCard(two);
    await two.locator('textarea').fill('二つ目の返信');
    await two.getByRole('button', { name: '追加', exact: true }).click();
    await expect(two.locator('.msg.user')).toHaveCount(1); // 2 つ目の取り直しで、新しい表示になる
    g.open(); // 古い応答（二つ目の返信を含まない）が、あとから届く
    await delivered; // 古い応答が、画面に渡された
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); // 画面が、それを受けて描き直す 2 フレームぶん
    // 待ち直さずに見る（古い表示が入っても、次の通知・取得で、すぐ直ってしまうので）
    expect(await two.locator('.msg.user').count()).toBe(1); // 古い表示に、戻らない
    await expect(two).toContainText('二つ目の返信');
    await expect(one).toContainText('一つ目の返信');
  });

  test('コメントを追加した直後に別のトピックへ移っても：4 秒後の完了処理が、移った先の「1 枚だけ見る」状態を変えない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const g = gate();
    const first = app.slug; // `switchTopic` で、あとから変わる
    await page.route('**/api/comment', async (route) => {
      const res = await route.fetch();
      if (JSON.parse(route.request().postData() ?? '{}').topic === first) await g.closed; // 最初のトピックの追加だけ、遅らせる
      await route.fulfill({ response: res });
    });
    await openComposerOnText(page, '猫は朝によく鳴きます');
    await u.composer.locator('textarea').fill('最初のトピックの文');
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    // 応答が届く前に、別のトピックへ移る
    await app.switchTopic(page, 'other', '別のトピック', '# 別の資料\n\n別のトピックの本文です。\n');
    await addTextComment(page, '別のトピックの本文', '移った先のコメント');
    await u.bno.first().click();
    await expect(page.locator('.solobar')).toBeVisible(); // 1 枚だけ見る
    g.open(); // 最初のトピックの追加が、いま、画面に届く
    await page.waitForTimeout(4600); // 起きないことの確認：最初のトピックの追加の、4 秒後の完了処理（4 秒より少し長く）が、移った先を変えない
    await expect(page.locator('.solobar')).toBeVisible();
    await expect(u.threads).toHaveCount(1);
  });
});

// プロジェクトごとの、決まったポート：サーバーを止めて起こし直しても、同じポート（＝同じオリジン）。ブラウザの設定（localStorage の rikai-ui）が、引き継がれる。
// 合言葉は、起動ごとに変わる（古い URL は、通らない）。違うプロジェクトは、同時に起こしても、違うポート。
// ポートは、ルートのパスから決まるので、一時のプロジェクトだけを使う（利用者の実際のプロジェクトの、ポートを決めない）。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type Page, request } from '@playwright/test';
import { CLI } from './env';
import { expect, type RikaiApp, test } from './fixtures';
import { openComposerOnText, ui } from './ui';

/** そのポートに、つながるか（サーバーが、まだポートを持っているか） */
function canConnect(port: number): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => {
    s.destroy();
    resolve(true);
  });
  s.once('error', () => resolve(false));
  return promise;
}

/** 別のプロジェクト（ルート）の CLI。出力の JSON を返す */
function cliAt(root: string, args: string[], stdin = ''): Promise<{ url?: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{ url?: string }>();
  const child = execFile(
    process.execPath,
    [CLI, ...args, '--root', root],
    { encoding: 'utf8', env: { ...process.env, NO_OPEN: '1' } },
    (err, stdout) => {
      if (err) reject(new Error(`rikai ${args[0]} が失敗しました`));
      else {
        const out: { url?: string } = JSON.parse(stdout);
        resolve(out);
      }
    },
  );
  child.stdin?.end(stdin);
  return promise;
}

const uiPrefs = (page: Page): Promise<{ theme?: string }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('rikai-ui') ?? '{}'));

/** いま動いているサーバー（なければ起こす）の、合言葉つきの URL */
async function urlOf(app: RikaiApp): Promise<string> {
  const url: string = (await app.cli(['open', 'demo', '--no-open'])).json.url;
  return url;
}

test.describe('決まったポート', () => {
  test('止めて起こし直しても、同じポート：外観が引き継がれる。合言葉は変わり、古い URL は通らない', async ({
    page,
    app,
  }) => {
    test.setTimeout(90_000);
    const origin = app.origin;
    const oldUrl = await urlOf(app);

    // 外観を、ダークにする（システム → ライト → ダーク）：rikai-ui に保存される
    const btn = page.locator('#btn-theme');
    await btn.click();
    await btn.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect((await uiPrefs(page)).theme).toBe('dark');

    // 止める。サーバーが、ポートを手放すまで待つ
    await app.stopServer();
    await expect.poll(() => canConnect(Number(new URL(origin).port)), { timeout: 15_000 }).toBe(false);

    // 起こし直す：同じポート（同じオリジン）・新しい合言葉
    const newUrl = await urlOf(app);
    expect(new URL(newUrl).origin).toBe(origin);
    const oldToken = new URL(oldUrl).searchParams.get('t');
    expect(new URL(newUrl).searchParams.get('t') === oldToken, '合言葉は、起動ごとに変わる').toBe(false);

    // 古い URL は通らない（Cookie なしの、新しい接続）。新しい URL は通る（Cookie を付けて、画面へ送る）
    const fresh = await request.newContext();
    try {
      expect((await fresh.get(oldUrl, { maxRedirects: 0 })).status(), '古い合言葉').toBe(403);
      expect((await fresh.get(newUrl)).status(), '新しい合言葉').toBe(200);
    } finally {
      await fresh.dispose();
    }

    // 同じブラウザ（同じオリジンの localStorage）で、新しい URL を開く：外観が、そのまま
    const next = await page.context().newPage();
    await next.goto(newUrl);
    await next.locator('#article .blk').first().waitFor();
    await expect(next.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect((await uiPrefs(next)).theme, '外観の保存が、引き継がれた').toBe('dark');
    await expect(ui(next).article).toContainText('猫は朝によく鳴きます');
    await next.close();
  });

  test('起こし直したあとの古い画面：何が起きたか・次にすることを言い、新しい URL を開くと、書きかけを残したまま使える', async ({
    page,
    app,
  }) => {
    test.setTimeout(90_000);
    const u = ui(page);
    const origin = app.origin;
    await app.stopServer();
    await expect.poll(() => canConnect(Number(new URL(origin).port)), { timeout: 15_000 }).toBe(false);
    const newUrl = await urlOf(app); // 同じポート・新しい合言葉。古い画面には、まだ渡さない

    // 古い画面は、「合言葉」ではなく、起きたこと（起動し直された）と、やること（新しい URL）を言う
    await expect(u.top).toContainText('サーバーが起動し直されました', { timeout: 15_000 });
    await expect(u.top).not.toContainText('合言葉');

    // 書こうとしても、断られる：理由と次にすることがトーストに出て、書きかけは、消えない
    await openComposerOnText(page, '猫は朝によく鳴きます');
    await u.composer.locator('textarea').fill('古い画面で書いたコメント');
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(u.toast).toContainText('新しい URL');
    await expect(u.toast).not.toContainText('合言葉');
    await expect(u.composer.locator('textarea')).toHaveValue('古い画面で書いたコメント');

    // 同じブラウザで、新しい URL を開く（別のタブ）：古い画面が、そのまま使える。書きかけを、そのまま追加できる
    const next = await page.context().newPage();
    await next.goto(newUrl);
    await next.locator('#article .blk').first().waitFor();
    await next.close();
    await expect(u.top).not.toContainText('サーバーが起動し直されました', { timeout: 15_000 });
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(u.composer).toHaveCount(0);
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first()).toContainText('古い画面で書いたコメント');
  });

  test('違うプロジェクト（--root）を、同時に起こすと、違うポート。それぞれ、自分の画面が開く', async ({ app }) => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-e2e-port-'));
    try {
      await cliAt(other, ['new', 'other', '--title', '別のプロジェクト'], '# 別の資料\n\n作り物の本文です。\n');
      const otherUrl = (await cliAt(other, ['open', 'other', '--no-open'])).url ?? '';
      const mineUrl = await urlOf(app);
      expect(
        new URL(otherUrl).port === new URL(mineUrl).port,
        '同時に動いている 2 つのプロジェクトは、違うポート',
      ).toBe(false);
      expect(new URL(mineUrl).origin).toBe(app.origin);
      for (const url of [otherUrl, mineUrl]) {
        const res = await fetch(url, { redirect: 'manual' });
        expect(res.status, '合言葉つきの URL は、Cookie を付けて、画面へ送る').toBe(302);
      }
    } finally {
      await cliAt(other, ['stop']).catch(() => {});
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});

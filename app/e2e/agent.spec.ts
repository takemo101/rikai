// 画面のエージェント（F89〜F92）：AI の会話なしで開いた画面から、新しい資料 → 許可 → トピック → コメント → 返信。狭い窓の上のバー。
// サーバーは、このプロセスで `startServer` し、偽のエージェント（test/support/fakeAgent.mjs）のプロファイルを渡す（製品のコードに、試験用の口はない）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { RIKAI_VERSION } from '../scripts/version';
import { AGENT_PROFILES, type AgentProfile } from '../src/server/acp/profiles';
import { createStore, type Store } from '../src/server/store';
import { CHROME } from './env';
import { addTextComment, box, submitAll, ui } from './ui';

const here = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(here, '../test/support/fakeAgent.mjs');
const PUBLIC_DIR = path.join(here, '../../skills/rikai/public');

interface Running {
  readonly store: Store;
  readonly url: string;
  readonly external: string[];
  close(): Promise<void>;
}

async function start(act: string, page: Page): Promise<Running> {
  // ソースの版は、ビルドで置き換わる定数。server を読み込む前に定義するので、静的 import にできない（値は、ビルドした画面と同じ）
  Object.assign(globalThis, { __RIKAI_VERSION__: RIKAI_VERSION });
  const { startServer } = await import('../src/server/serve');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-e2e-agent-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.ts'), 'export const a = 1;\n');
  const claude = AGENT_PROFILES.find((p) => p.id === 'claude') as AgentProfile;
  const { adapter: _, ...rest } = claude;
  const profile: AgentProfile = { ...rest, command: 'node', args: [FAKE, act, path.join(root, 'fake.log')] };
  const store = createStore(root);
  const { server, port, token, agent } = await startServer(store, {
    publicDir: PUBLIC_DIR,
    agent: { profiles: [profile], dirs: [path.dirname(process.execPath)], sandbox: false },
  });
  const external: string[] = [];
  page.context().on('request', (req) => {
    const u = req.url();
    if (/^(data|blob|about):/i.test(u)) return;
    if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) external.push(new URL(u).origin);
  });
  return {
    store,
    url: `http://127.0.0.1:${port}/?t=${token}`,
    external,
    async close() {
      agent?.stop();
      await expect.poll(() => agent?.busy).toBe(false);
      server.closeAllConnections();
      const { promise, resolve } = Promise.withResolvers<void>();
      server.close(() => resolve());
      await promise;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** 「新しい資料」のダイアログで、偽のエージェントを選んで頼む */
async function requestNewDoc(page: Page, text: string): Promise<void> {
  await page.locator('#article').getByRole('button', { name: '新しい資料' }).click();
  const dlg = page.locator('#newdlg');
  await dlg.getByRole('textbox').fill(text);
  await dlg.getByRole('radio', { name: /Claude Code/ }).check();
  await expect(dlg.getByRole('region', { name: 'Claude Code を使う前の確認' })).toBeVisible();
  await dlg.locator('#newdlg-ok').click();
}

test.skip(!fs.existsSync(CHROME), 'Chrome がありません（RIKAI_CHROME で指定する）');
test.skip(process.platform === 'win32', '画面のエージェントは Windows では出さない');

test('新しい資料 → 許可 → トピック → コメント → 返信（F89・F90・F92）', async ({ page }) => {
  const app = await start('permit', page);
  try {
    await page.goto(app.url);
    await requestNewDoc(page, 'src/a.ts を理解したい');

    const perm = page.locator('#permdlg');
    await expect(perm).toBeVisible();
    await expect(perm.locator('pre')).toContainText('wc -l src/a.ts');
    await perm.getByRole('button', { name: '今回だけ許可' }).click();

    await expect(page).toHaveURL(/#\/fresh-doc\/root$/);
    await expect(ui(page).article).toContainText('本文です。');

    await page.keyboard.press('Escape'); // AI の欄を閉じる
    await addTextComment(page, '本文です', 'どういう意味ですか');
    await submitAll(page);
    await expect(ui(page).threads.first()).toContainText('返事です');
    expect(app.store.loadMeta('fresh-doc').pending ?? []).toEqual([]);
    expect(app.external).toEqual([]);
  } finally {
    await app.close();
  }
});

for (const width of [560, 420, 360]) {
  test(`狭い窓（${width}px）：動いている札は印だけで、題と状態の札を押し出さない`, async ({ page }) => {
    const app = await start('hang', page);
    try {
      app.store.newTopic('demo', '猫の観察日記', '試験', '# 猫の観察日記\n\n猫は朝によく鳴きます。\n');
      await page.goto(app.url);
      await page.locator('#article .blk').first().waitFor();
      await page.locator('#btn-agent').click();
      await page.getByRole('radio', { name: /Claude Code/ }).check();
      await page.getByRole('button', { name: 'このエージェントを使う' }).click();
      await expect(page.locator('#btn-agent')).toHaveAttribute('aria-label', 'AI：Claude Code・待機中');
      await page.keyboard.press('Escape');
      await addTextComment(page, '猫は朝によく鳴きます', '理由は？');
      await submitAll(page);

      await page.setViewportSize({ width, height: 800 });
      const chip = page.getByRole('button', { name: 'AI：Claude Code・作業中' });
      await expect(chip).toBeVisible();
      await expect(chip.locator('.ag-chip-t')).toBeHidden();

      // 題と状態の札の幅は、札のないとき（止めたあと）と同じ。上のバーはあふれない
      const widths = async () => ({
        title: (await box(page.locator('#top-title'))).width,
        status: (await box(page.locator('#top-status'))).width,
        pill: (await box(page.locator('#turn .turn-btn'))).width,
      });
      const active = await widths();
      expect(await page.locator('#top').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
      await chip.click();
      await page.getByRole('button', { name: '止める' }).click();
      await page.keyboard.press('Escape');
      await expect(page.locator('#btn-agent')).toBeHidden();
      expect(active).toEqual(await widths());
    } finally {
      await app.close();
    }
  });
}

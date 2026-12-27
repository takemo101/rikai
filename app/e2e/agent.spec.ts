// 画面のエージェント（F89〜F92）：AI の会話なしで開いた画面から、新しい資料 → 許可 → トピック → コメント → 返信。狭い窓の上のバー。
// サーバーは、このプロセスで `startServer` し、偽のエージェント（test/support/fakeAgent.mjs）のプロファイルを渡す（製品のコードに、試験用の口はない）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { RIKAI_VERSION } from '../scripts/version';
import { AGENT_PROFILES, type AgentProfile } from '../src/server/acp/profiles';
import { createAgent } from '../src/server/agent';
import { createStore, type Store } from '../src/server/store';
import { CHROME } from './env';
import { makePng } from './samples';
import { addTextComment, box, dragSelect, submitAll, ui } from './ui';

const here = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(here, '../test/support/fakeAgent.mjs');
const PUBLIC_DIR = path.join(here, '../../skills/rikai/public');

interface Running {
  readonly store: Store;
  readonly url: string;
  readonly external: string[];
  /** 偽のエージェントに起きたこと */
  log(): unknown[][];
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
    log: () =>
      fs
        .readFileSync(path.join(root, 'fake.log'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as unknown[]),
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

test('AI に聞く：引用して聞く → 反映 → コメント返信と同じ会話 → 全体は別 → 新しい会話（F93）', async ({ page }) => {
  const app = await start('answer', page);
  try {
    app.store.newTopic('demo', '猫の観察日記', '試験', '# 猫の観察日記\n\n猫は朝によく鳴きます。\n');
    await page.goto(app.url);
    await page.locator('#article .blk').first().waitFor();
    await page.locator('#btn-agent').click();
    await page.getByRole('radio', { name: /Claude Code/ }).check();
    await page.getByRole('button', { name: 'このエージェントを使う' }).click();
    await expect(page.locator('#btn-agent')).toHaveAttribute('aria-label', 'AI：Claude Code・待機中');
    await page.keyboard.press('Escape');

    // 文を選んで聞く
    await dragSelect(page, '猫は朝によく鳴きます');
    await page.locator('#actbar').getByRole('button', { name: 'AI に聞く' }).click();
    const panel = page.locator('#threads');
    await expect(panel.locator('.chat-box .chat-quote')).toContainText('猫は朝');
    const input = panel.getByRole('textbox', { name: 'この資料について聞く' });
    await input.fill('どういう意味？');
    await input.press('ControlOrMeta+Enter');
    await expect(panel.locator('.chat-ai').last()).toContainText('答え：どういう意味？');
    await expect(panel.locator('.chat-me')).toContainText('猫は朝');
    await expect(input).toHaveValue('');

    // 反映：版が進み、変わった所を見られる
    await input.fill('反映して');
    await panel.getByRole('button', { name: '送る', exact: true }).click();
    await expect(panel.locator('.chat-updated')).toContainText('資料を v2 に更新');
    await expect(ui(page).article).toContainText('直した本文です。');
    await panel.getByRole('button', { name: '変わった所を見る' }).click();
    await expect(page).toHaveURL(/#\/demo\/root$/);

    // コメント返信は同じ会話（新しい session を作らない）
    await panel.getByRole('tab', { name: /コメント/ }).click();
    await addTextComment(page, '直した本文です', 'ここは？');
    await submitAll(page);
    await expect(ui(page).threads.first()).toContainText('返事です');
    const started = () => app.log().filter((l) => l[0] === 'session/prompt').length;
    expect(started()).toBe(3);
    expect(app.log().filter((l) => l[0] === 'mcp')).toHaveLength(1);

    // 全体は別の会話
    await panel.getByRole('tab', { name: 'AI に聞く' }).click();
    await panel.getByRole('button', { name: '全体', exact: true }).click();
    await expect(panel.locator('.chat-me')).toHaveCount(0);
    await panel.getByRole('button', { name: 'このプロジェクトは何をするもの？' }).click();
    await expect(panel.locator('.chat-ai')).toContainText('答え：このプロジェクトは何をするもの？');
    await expect(panel.getByRole('button', { name: '資料に反映して' })).toHaveCount(0);

    // 新しい会話と、元に戻す
    await panel.getByRole('button', { name: '新しい会話' }).click();
    await expect(panel.locator('.chat-ai')).toHaveCount(0);
    await panel.getByRole('button', { name: '元に戻す' }).click();
    await expect(panel.locator('.chat-ai')).toHaveCount(1);

    // 再読み込みしても残る
    await page.reload();
    await page.locator('#threads').getByRole('tab', { name: 'AI に聞く' }).click();
    await expect(page.locator('#threads .chat-updated')).toContainText('v2');
    expect(app.external).toEqual([]);
  } finally {
    await app.close();
  }
});

test('ボード：チャットで直す →「変わった所を見る」→ コマの印と前の値／コマとフローのカードから聞く（F93）', async ({
  page,
}) => {
  const app = await start('answer', page);
  try {
    const frames = [
      { id: 'list', image: 'a.png', title: '一覧', caption: '前の説明' },
      { id: 'done', image: 'b.png', title: '完了' },
    ];
    app.store.newTopic('shots', '画面', '試験', JSON.stringify({ frames }), 'board');
    const assets = app.store.tfile('shots', 'assets');
    fs.mkdirSync(assets, { recursive: true });
    for (const name of ['a.png', 'b.png']) fs.writeFileSync(path.join(assets, name), makePng(120, 90));
    createAgent(app.store).cmdApply('shots', { revisions: [{ page: 'root', board: { frames } }] });
    const cards = [
      { id: 'apply', kind: 'start', title: '申請する' },
      { id: 'pay', kind: 'end', title: '支払う' },
    ];
    app.store.newTopic(
      'steps',
      '流れ',
      '試験',
      JSON.stringify({ cards, edges: [{ from: 'apply', to: 'pay' }] }),
      'flow',
    );

    await page.goto(`${app.url}#/shots/root`);
    const panel = page.locator('#threads');
    const card = (id: string) => page.locator(`#article li.bd-card[data-frame="${id}"]`);
    await card('list').waitFor();
    // 画面の AI を使う前は、入口を出さない
    await expect(card('list').locator('[data-act="ask"]')).toHaveCount(0);
    await page.locator('#btn-agent').click();
    await page.getByRole('radio', { name: /Claude Code/ }).check();
    await page.getByRole('button', { name: 'このエージェントを使う' }).click();
    await page.keyboard.press('Escape');

    await card('list').hover();
    await card('list').getByRole('button', { name: 'AI に聞く' }).click();
    await expect(panel.locator('.chat-box .chat-quote')).toHaveText('コマ 1「一覧」（id: list）');
    await panel.getByRole('textbox', { name: 'この資料について聞く' }).fill('コマの説明を直して');
    await panel.getByRole('button', { name: '送る', exact: true }).click();
    await expect(panel.locator('.chat-updated')).toContainText('資料を v3 に更新');

    await panel.getByRole('button', { name: '変わった所を見る' }).click();
    await expect(page.locator('#article .bd-changes')).toContainText('変更 1・追加 0・削除 0');
    await expect(card('list')).toHaveAttribute('data-change', 'changed');
    await expect(card('list')).toContainText('説明：前は「前の説明」');
    await expect(card('done')).not.toHaveAttribute('data-change');
    await page.locator('#docbar').getByRole('button', { name: '通常', exact: true }).click();
    await expect(page.locator('#article .bd-changes')).toHaveCount(0);
    await expect(card('list')).not.toHaveAttribute('data-change');

    // フロー：選んだカードから（操作帯と詳細）
    await page.goto(`${app.url}#/steps/root`);
    await page.locator('#article').getByText('申請する').first().click();
    await page.locator('.flowstrip').getByRole('button', { name: 'AI に聞く' }).click();
    await expect(panel.locator('.chat-box .chat-quote')).toHaveText('カード「申請する」（id: apply）');
    await panel.getByRole('button', { name: '引用を外す' }).click();
    await page.locator('.flowstrip .fs-detail').click();
    await page.locator('.flmodal').getByRole('button', { name: 'AI に聞く' }).click();
    await expect(page.locator('.flmodal')).toHaveCount(0);
    await expect(panel.locator('.chat-box .chat-quote')).toHaveText('カード「申請する」（id: apply）');
    await expect(panel.getByRole('textbox', { name: 'この資料について聞く' })).toBeFocused();
    expect(app.external).toEqual([]);
  } finally {
    await app.close();
  }
});

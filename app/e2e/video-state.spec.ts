// 動画ボードのシーンの状態（F85）。実際の Chrome で確かめる：状態 3 つとテイクは再読み込み後も残る・固定中はテイクを切り替えられない・未送信の数と送るダイアログ・
// 固定したシーンを変える `apply` は断られる・終了したトピック／過去の版では操作できない。撮影は `RIKAI_SHOTS=<dir>`。
import type { Page } from '@playwright/test';
import { VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { cardOf, listOf, openBoard, screenPng, viewBtn } from './board-ui';
import { expect, type RikaiApp, test } from './fixtures';
import { SHOTS, shot, submitAll, ui } from './ui';

const SLUG = 'bd';
const TITLE = '雨上がりの MV';

const FRAMES = [
  { id: 'drop', video: 'drop.mp4', title: '雨どいの雫' },
  {
    id: 'signal',
    takes: [
      { id: 'A', video: 'signal-a.mp4' },
      { id: 'B', video: 'signal-b.mp4' },
    ],
    title: '水たまりの信号',
  },
  { id: 'stairs', image: 'stairs.png', sec: 3, title: '濡れた階段' },
];
const BOARD = { aspect: '16:9', frames: FRAMES };

async function makeVideoBoard(app: RikaiApp): Promise<void> {
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(BOARD));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  app.writeAsset('drop.mp4', V.cfr24A.data, SLUG);
  app.writeAsset('signal-a.mp4', V.cfr24B.data, SLUG);
  app.writeAsset('signal-b.mp4', V.audio.data, SLUG);
  app.writeAsset('stairs.png', screenPng(3, { w: 640, h: 360 }), SLUG);
  await app.apply({ revisions: [{ page: 'root', board: BOARD }] }, { topic: SLUG });
}

const open = (page: Page, hash?: string): Promise<void> =>
  openBoard(page, { slug: SLUG, title: TITLE, ...(hash ? { hash } : {}) });

async function openDetail(page: Page, id: string): Promise<void> {
  await viewBtn(page, 'grid').click();
  await cardOf(page, id).locator('.bd-card-main').dblclick();
  await expect.poll(() => page.locator('#article .bd-world').getAttribute('data-frame')).toBe(id);
}

const statusBtn = (page: Page, s: 'review' | 'redo' | 'adopted') =>
  page.locator(`#article .vd-status [data-status="${s}"]`);
const takeBtn = (page: Page, id: 'A' | 'B') => page.locator(`#article .vd-status [data-take="${id}"]`);
const chip = (page: Page, id: string) => cardOf(page, id).locator('[data-chip="state"]');
const videoSrc = (page: Page) => page.locator('#article .bd-world video').evaluate((v: HTMLVideoElement) => v.src);

/** 「AI に送る」を開いて、件数と状態の一覧を読んで、閉じる */
async function expectDialog(page: Page, count: number, lines: string[], locked: number): Promise<void> {
  const u = ui(page);
  await u.submit.click();
  await expect(u.submitdlg.locator('#submitdlg-summary')).toContainText(`${count} 件`);
  await expect(u.submitdlg.locator('[data-vd-sendstates] li')).toHaveText(lines);
  if (locked)
    await expect(u.submitdlg.locator('[data-vd-sendstates] p')).toHaveText(
      `固定中 ${locked} シーン（AI は変更できません）`,
    );
  else await expect(u.submitdlg.locator('[data-vd-sendstates] p')).toHaveCount(0);
  await shot(page, `state-dialog-${count}`);
  await u.submitdlg.getByRole('button', { name: 'キャンセル' }).click();
}

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('状態 3 つ・テイク：再読み込み後も残る・固定中は切り替え不可・未送信の数とダイアログ・固定を変える apply は断る', async ({
  app,
  page,
}) => {
  await makeVideoBoard(app);
  await open(page);
  await expect(chip(page, 'drop')).toHaveText('確認中');
  await expect(ui(page).submit).toBeDisabled();

  // テイク B → 作り直し → 確認中に戻す（戻せば未送信は 0）
  await openDetail(page, 'signal');
  await expect(statusBtn(page, 'review')).toHaveAttribute('aria-pressed', 'true');
  await takeBtn(page, 'B').click();
  await expect.poll(() => videoSrc(page)).toContain('signal-b.mp4');
  await statusBtn(page, 'redo').click();
  await expect(statusBtn(page, 'redo')).toHaveAttribute('aria-pressed', 'true');
  await expectDialog(page, 1, ['フレーム 2：水たまりの信号：状態 確認中 → 作り直し・テイク A → テイク B'], 0);
  await statusBtn(page, 'review').click();
  await takeBtn(page, 'A').click();
  await expect(ui(page).submit).toBeDisabled();

  // テイク B を採用して固定
  await takeBtn(page, 'B').click();
  await expect(takeBtn(page, 'B')).toHaveAttribute('aria-pressed', 'true');
  await statusBtn(page, 'adopted').click();
  await expect(page.locator('#article .vd-lockbar')).toHaveText(
    '固定中：AI は変更できません（テイク・版の切り替えもできません）',
  );
  await expect(takeBtn(page, 'A')).toBeDisabled();
  await expect(takeBtn(page, 'B')).toBeDisabled();
  await openDetail(page, 'stairs');
  await statusBtn(page, 'redo').click();
  await expect(statusBtn(page, 'redo')).toHaveAttribute('aria-pressed', 'true');

  // 再読み込み後も残る。一覧の札と鍵
  await page.reload();
  await open(page);
  await viewBtn(page, 'grid').click();
  await expect(chip(page, 'signal')).toHaveText('採用（固定）');
  await expect(chip(page, 'stairs')).toHaveText('作り直し');
  await expect(chip(page, 'drop')).toHaveText('確認中');
  await expect(cardOf(page, 'signal').locator('[data-chip="take"]')).toHaveText('テイク B');
  await expect(listOf(page, 'signal').locator('[data-state="adopted"]')).toBeVisible();
  await expect(listOf(page, 'stairs').locator('[data-state="redo"]')).toBeVisible();
  await expect(listOf(page, 'drop').locator('[data-state]')).toHaveCount(0);

  // 固定したシーンを変える apply は断られる（未送信でも）
  const changed = { aspect: '16:9', frames: [FRAMES[0], { ...FRAMES[1], title: '別の題' }, FRAMES[2]] };
  const refused = await app.apply({ revisions: [{ page: 'root', board: changed }] }, { topic: SLUG, expectFail: true });
  expect(JSON.stringify(refused)).toContain('利用者が採用して固定しています。title を変えられません');

  await expectDialog(
    page,
    2,
    [
      'フレーム 2：水たまりの信号：状態 確認中 → 採用（固定）・テイク A → テイク B',
      'フレーム 3：濡れた階段：状態 確認中 → 作り直し',
    ],
    1,
  );
  await submitAll(page);
  await expect(ui(page).submit).toBeDisabled();

  // 固定を外すと、切り替えられる。送ったものとの違いとして数える
  await openDetail(page, 'signal');
  await statusBtn(page, 'review').click();
  await expect(takeBtn(page, 'A')).toBeEnabled();
  await expect(page.locator('#article .vd-lockbar')).toHaveCount(0);
  await expectDialog(page, 1, ['フレーム 2：水たまりの信号：状態 採用（固定） → 確認中'], 0);
});

test('過去の版・終了したトピック：状態とテイクは押せない', async ({ app, page }) => {
  await makeVideoBoard(app);
  await open(page, `#/${SLUG}/root/v1`);
  await openDetail(page, 'signal');
  for (const s of ['review', 'redo', 'adopted'] as const) await expect(statusBtn(page, s)).toBeDisabled();
  await expect(takeBtn(page, 'B')).toBeDisabled();

  await open(page);
  await openDetail(page, 'signal');
  await expect(statusBtn(page, 'redo')).toBeEnabled();
  await ui(page).end.click();
  await ui(page).enddlg.getByRole('button', { name: '終了する' }).click();
  await expect(statusBtn(page, 'redo')).toBeDisabled();
  await expect(takeBtn(page, 'B')).toBeDisabled();
});

test('撮影：一覧・詳細の状態 × ライト／ダーク × 窓 1360／900／390', async ({ app, page }) => {
  test.skip(!SHOTS, 'RIKAI_SHOTS を指定したときだけ');
  await makeVideoBoard(app);
  await open(page);
  await openDetail(page, 'stairs');
  await statusBtn(page, 'redo').click();
  await openDetail(page, 'signal');
  await takeBtn(page, 'B').click();
  await statusBtn(page, 'adopted').click();
  await expect(page.locator('#article .vd-lockbar')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1360, 900, 390]) {
      await page.setViewportSize({ width, height: 860 });
      await viewBtn(page, 'grid').click();
      await expect(cardOf(page, 'drop').locator('[data-vthumb="ready"]')).toBeVisible();
      await shot(page, `state-grid-${scheme}-${width}`);
      await openDetail(page, 'signal');
      await expect(page.locator('#article .vd-lockbar')).toBeVisible();
      await shot(page, `state-detail-${scheme}-${width}`);
    }
  }
});

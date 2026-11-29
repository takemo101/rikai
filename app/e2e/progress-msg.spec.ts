// AI の進捗メッセージ（`rikai progress`）：上のバーの「AI：…」。実際の Chrome・バンドルした CLI。資料・進捗の文は、作り物。
// 出る・`apply` で消える・見ているトピックだけ・長ければ省略（全文は title）・狭い窓（760px）で崩れない・ダークでも AA・文字として出す（`<b>` がタグにならない）・印を隠していても出る。
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';

const note = (page: Page) => page.locator('#top-ai');
const progress = async (app: RikaiApp, topic: string, text: string) => {
  const r = await app.cli(['progress', topic, text]);
  expect(r.code, r.stdout).toBe(0);
  expect(r.json.shown).toBe(true);
};

const lum = ([r, g, b]: number[]): number => {
  const f = (v: number) => {
    const c = (v ?? 0) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r as number) + 0.7152 * f(g as number) + 0.0722 * f(b as number);
};
const rgb = (s: string): number[] => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);

test('出る → apply で消える。見えるのは「AI：」＋文。読み上げの領域は、role=status で、文を持つ', async ({
  page,
  app,
}) => {
  await app.open(page);
  await expect(note(page)).toHaveCount(0);
  await progress(app, 'demo', '認証の節を書き直しています');
  await expect(note(page)).toHaveText('AI：認証の節を書き直しています');
  await expect(page.locator('#top-ai-live')).toHaveText('AI：認証の節を書き直しています');
  await expect(page.locator('#top-ai-live')).toHaveAttribute('role', 'status');
  // 次の progress で置き換わる
  await progress(app, 'demo', '図を直しています');
  await expect(note(page)).toHaveText('AI：図を直しています');
  // 失敗した apply では、消えない（検査で断られて、何も書かれていない）
  await app.apply({ replies: [{ thread: 'none', body: 'x' }] }, { expectFail: true });
  await expect(note(page)).toHaveText('AI：図を直しています');
  // 成功した apply で、消える
  await app.apply({ revisions: [{ page: 'root', markdown: '# 猫の観察日記\n\n直した本文です。\n' }] });
  await expect(note(page)).toHaveCount(0);
  await expect(page.locator('#top-ai-live')).toHaveText('');
});

test('見ているトピックのときだけ出る：別のトピックの文は出ない。そのトピックへ移ると出る', async ({ page, app }) => {
  await app.open(page);
  await app.addTopic('other', '別の資料', '# 別の資料\n\n本文です。\n');
  await progress(app, 'other', '別の資料を直しています');
  await expect(note(page)).toHaveCount(0); // 見ているのは demo
  await page.evaluate(() => {
    location.hash = '#/other/root';
  });
  await expect(page.locator('#top-title')).toHaveText('別の資料');
  await expect(note(page)).toHaveText('AI：別の資料を直しています');
  await page.evaluate(() => {
    location.hash = '#/demo/root';
  });
  await expect(page.locator('#top-title')).toHaveText('猫の観察日記');
  await expect(note(page)).toHaveCount(0);
});

test('文字として出す：<b> や <img> は、タグにならない（textContent・title も、そのまま）', async ({ page, app }) => {
  await app.open(page);
  const text = '<b>太字</b><img src=x onerror=alert(1)>';
  await progress(app, 'demo', text);
  await expect(note(page)).toHaveText(`AI：${text}`);
  await expect(page.locator('#top b, #top img')).toHaveCount(0);
  await expect(note(page)).toHaveAttribute('title', `AI：${text}`);
});

test('長い文（60 字）：1 行で省略され、全文は title。1360px でも 760px でも、上のバーからはみ出さず、題・Submit・終了が、見えたまま', async ({
  page,
  app,
}) => {
  const long = '長い修正の途中経過をお知らせします。'.repeat(4).slice(0, 60);
  expect([...long]).toHaveLength(60);
  await app.open(page);
  await progress(app, 'demo', long);
  await expect(note(page)).toBeVisible();
  for (const width of [1360, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(note(page)).toBeVisible();
    const m = await page.evaluate(() => {
      const r = (s: string) => (document.querySelector(s) as HTMLElement).getBoundingClientRect();
      const t = document.querySelector('#top-ai .chip-t') as HTMLElement;
      const root = document.scrollingElement as HTMLElement;
      return {
        truncated: t.scrollWidth > t.clientWidth,
        height: r('#top-ai').height,
        chip: r('#top-ai'),
        title: r('#top-title'),
        submit: r('#btn-submit'),
        end: r('#btn-end'),
        top: r('#top'),
        overflowX: root.scrollWidth - window.innerWidth,
        topOverflowX:
          (document.querySelector('#top') as HTMLElement).scrollWidth -
          (document.querySelector('#top') as HTMLElement).clientWidth,
      };
    });
    expect(m.truncated, `${width}px：省略されている`).toBe(true);
    expect(m.height, `${width}px：1 行`).toBeLessThan(30);
    expect(m.overflowX, `${width}px：横にはみ出さない`).toBeLessThanOrEqual(0);
    expect(m.topOverflowX, `${width}px：上のバーの中も`).toBeLessThanOrEqual(0);
    expect(m.chip.right, `${width}px：進捗は Submit に重ならない`).toBeLessThanOrEqual(m.submit.left + 0.5);
    expect(m.end.right, `${width}px：終了が窓の中`).toBeLessThanOrEqual(width);
    expect(m.title.width, `${width}px：題が潰れない`).toBeGreaterThan(60);
    await expect(note(page)).toHaveAttribute('title', `AI：${long}`);
  }
});

test('文がないとき、上のバーの並びは、変わらない（進捗が出て、消えたあと、元の位置に戻る）', async ({ page, app }) => {
  await app.open(page);
  const boxes = () =>
    page.evaluate(() =>
      ['#btn-side', '#top-title', '#btn-theme', '#btn-submit', '#btn-end'].map((s) => {
        const r = (document.querySelector(s) as HTMLElement).getBoundingClientRect();
        return [s, r.x, r.y, r.width, r.height];
      }),
    );
  const before = await boxes();
  await progress(app, 'demo', '直しています');
  await expect(note(page)).toBeVisible();
  await app.apply({ revisions: [{ page: 'root', markdown: '# 猫の観察日記\n\n直した本文です。\n' }] });
  await expect(note(page)).toHaveCount(0);
  expect(await boxes()).toEqual(before);
});

test('ダーク・ライトとも、進捗の文字は、背景に対して AA（4.5:1）以上', async ({ page, app }) => {
  await app.open(page);
  await progress(app, 'demo', '節を書き直しています');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(note(page)).toBeVisible();
    const c = await page.evaluate(() => ({
      fg: getComputedStyle(document.querySelector('#top-ai .chip-t') as HTMLElement).color,
      bg: getComputedStyle(document.querySelector('#top') as HTMLElement).backgroundColor,
    }));
    const [a, b] = [lum(rgb(c.fg)), lum(rgb(c.bg))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, `${scheme}：${c.fg} / ${c.bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('コメントの印を隠していても、進捗は出る（印ではない）', async ({ page, app }) => {
  await app.open(page);
  await page.locator('#marks-toggle').click();
  await expect(page.locator('body')).toHaveClass(/hide-marks/);
  await progress(app, 'demo', '直しています');
  await expect(note(page)).toBeVisible();
});

test('再読み込みしても、出ている文は、サーバーのメモリから、また届く。サーバーを起こし直すと、消えている（保存しない）', async ({
  page,
  app,
}) => {
  await app.open(page);
  await progress(app, 'demo', '直しています');
  await expect(note(page)).toBeVisible();
  await page.reload();
  await expect(note(page)).toHaveText('AI：直しています');
  await app.stopServer();
  const opened = await app.cli(['open', 'demo', '--no-open']);
  const url = new URL(opened.json.url);
  const res = await fetch(`${url.origin}/api/topics`, {
    headers: { 'x-rikai-token': url.searchParams.get('t') ?? '' },
  });
  const topics = (await res.json()) as { slug: string; aiNote?: string }[];
  expect(topics.find((t) => t.slug === 'demo')?.aiNote).toBeUndefined();
  expect(fs.readdirSync(app.root).includes('.rikai')).toBe(true);
  // ファイルにも、書いていない
  const dir = path.join(app.root, '.rikai', 'demo');
  for (const f of fs.readdirSync(dir)) {
    if (fs.statSync(path.join(dir, f)).isFile())
      expect(fs.readFileSync(path.join(dir, f), 'utf8')).not.toContain('直しています');
  }
});

test('700px 以下の窓では、見える進捗は出さない（題を潰さない：出る前と、題の幅が同じ）。読み上げの領域には、文が残る', async ({
  page,
  app,
}) => {
  await app.open(page);
  await page.setViewportSize({ width: 700, height: 900 });
  const width = async () => (await page.locator('#top-title').boundingBox())?.width;
  const before = await width();
  await progress(app, 'demo', '直しています');
  await expect(note(page)).toBeHidden();
  await expect(page.locator('#top-ai-live')).toHaveText('AI：直しています');
  expect(await width()).toBe(before);
  await page.setViewportSize({ width: 761, height: 900 });
  await expect(note(page)).toBeVisible();
});

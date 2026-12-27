// ボードの説明欄の高さ（F78：舞台の下の、フレームの題・説明・メモの欄）：スライドの解説欄（F73）と同じ操作で、高さを変えられる。実際の Chrome・本物のマウス・キーで確かめる。画像・文は、作り物。
// 確かめること：変えていないときの高さが、既定の高さ（CSS の 168px・≤560px では 124px）・仕切りが説明欄の上端にある・ドラッグで、説明欄が上へ伸び、画像の窓が、同じ分だけ縮む・
// フレームを移っても、高さも画像の窓の高さも変わらない（説明が長くても：あふれた分は、欄の中でスクロール）・キー（↑ ↓ PageUp PageDown Home End）・ダブルクリックでもとの高さ・再読み込みで戻る（`rikai-ui` の `boardCapH`）・
// 保存した高さが大きすぎる窓では、範囲に収める（保存した値は書き換えない：画像の窓は 280px を割らない）・狭い窓（375px）・最大表示・ストリップ／書き込み／比較で共通・スライドの解説欄の高さ（`notesH`）とは別・ライト／ダーク・外への通信 0。
import type { Locator, Page } from '@playwright/test';
import { FRAMES, type FrameSpec, makeBoard, makeWithV2, openBoard, viewBtn } from './board-ui';
import { contrast } from './color';
import { expect, test } from './fixtures';
import { shot, stable } from './ui';

const LONG: FrameSpec = {
  id: 'long',
  title: '長い説明のフレーム',
  caption: 'とても長い説明が続きます。'.repeat(22), // 286 字（上限 300）
  note: '長いメモです。'.repeat(27), // 189 字（上限 200）
  change: '長い変更の説明です。'.repeat(28), // 280 字（上限 300）
};
/** 短い・長い・短い */
const MIXED: FrameSpec[] = [FRAMES[0] as FrameSpec, LONG, FRAMES[1] as FrameSpec];

const cap = (page: Page): Locator => page.locator('#article .bd-cap');
const vp = (page: Page): Locator => page.locator('#article .bd-vp');
const sep = (page: Page): Locator => page.getByRole('separator', { name: '説明欄の高さ' });
const next = (page: Page): Locator => page.getByRole('button', { name: /^次のフレーム/ });
const hOf = (loc: Locator): Promise<number> => loc.evaluate((e) => e.getBoundingClientRect().height);
const settled = (loc: Locator): Promise<number> => stable(() => hOf(loc));
const attr = async (loc: Locator, name: string): Promise<number> => Number(await loc.getAttribute(name));
const aria = async (page: Page): Promise<{ now: number; min: number; max: number }> => ({
  now: await attr(sep(page), 'aria-valuenow'),
  min: await attr(sep(page), 'aria-valuemin'),
  max: await attr(sep(page), 'aria-valuemax'),
});
const stored = (page: Page): Promise<{ boardCapH: unknown; notesH: unknown }> =>
  page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as { boardCapH?: unknown; notesH?: unknown };
    return { boardCapH: v.boardCapH ?? null, notesH: v.notesH ?? null };
  });

/** 仕切りを、中央から縦に `dy` だけドラッグする（取り込み：窓の外へ出ても続く） */
async function drag(page: Page, dy: number): Promise<void> {
  const b = await sep(page).boundingBox();
  if (!b) throw new Error('仕切りがありません');
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
}

/** ボードを作って、ストリップ（先頭のフレーム）まで開く */
async function openStrip(page: Page, view: 'strip' | 'draw' = 'strip'): Promise<void> {
  await openBoard(page);
  await viewBtn(page, view).click();
  await expect(page.locator('#article .bd-stage')).toBeVisible();
  await expect(sep(page)).toBeVisible();
  await settled(cap(page));
  await settled(vp(page));
}

test('変えていないとき：説明欄の高さは、既定の高さ（168px・≤560px では 124px）。仕切りは、説明欄の上端にあり、値は、いまの高さ。保存は、まだない', async ({
  app,
  page,
}) => {
  await makeBoard(app, { frames: MIXED });
  await openStrip(page);
  expect(await cap(page).evaluate((e) => getComputedStyle(e).height)).toBe('168px');
  expect(await cap(page).evaluate((e) => (e as HTMLElement).style.height)).toBe(''); // 高さを、決めていない（CSS のまま）
  const a = await aria(page);
  expect(a.now).toBe(168);
  expect(a.min).toBe(64);
  const [s, c] = [await sep(page).boundingBox(), await cap(page).boundingBox()];
  if (!s || !c) throw new Error('箱がありません');
  expect(Math.abs(s.y + s.height / 2 - c.y)).toBeLessThan(1.5); // 説明欄の上端をまたぐ
  expect(s.height).toBeGreaterThanOrEqual(12);
  expect((await stored(page)).boardCapH).toBeNull();
  // 仕切りは、場所を取らない：画像の窓の高さは、仕切りがなかったときと同じ（舞台 − 操作帯 − 説明欄）
  await page.setViewportSize({ width: 540, height: 800 });
  await expect.poll(() => cap(page).evaluate((e) => getComputedStyle(e).height)).toBe('124px');
  await expect.poll(async () => (await aria(page)).now).toBe(124); // 測りは、窓の大きさの変化のあとで追いつく
});

test('ドラッグ：上へ動かすと、説明欄が伸び、画像の窓が、同じ分だけ縮む。離したとき保存。フレームを移っても（説明が長くても）、高さは動かない。長い説明は、欄の中でスクロール', async ({
  app,
  page,
}) => {
  await makeBoard(app, { frames: MIXED });
  await openStrip(page);
  const v0 = await settled(vp(page));
  const c0 = await settled(cap(page));
  await shot(page, 'cap-default');
  await drag(page, -80);
  const c1 = await settled(cap(page));
  const v1 = await settled(vp(page));
  await shot(page, 'cap-dragged');
  expect(Math.abs(c1 - (c0 + 80))).toBeLessThan(1.5);
  expect(Math.abs(v0 - v1 - 80)).toBeLessThan(1.5);
  expect((await aria(page)).now).toBe(Math.round(c1));
  expect((await stored(page)).boardCapH).toBe(Math.round(c1));
  // フレームを移る：高さも、画像の窓の高さも、変わらない
  for (const title of [LONG.title, (FRAMES[1] as FrameSpec).title]) {
    await next(page).click();
    await expect(cap(page)).toHaveAttribute('aria-label', title);
    expect(Math.abs((await settled(cap(page))) - c1)).toBeLessThan(0.6);
    expect(Math.abs((await settled(vp(page))) - v1)).toBeLessThan(0.6);
  }
  // 長い説明：欄の中だけがスクロールする（本文の列・ページは、伸びない）
  await page.getByRole('button', { name: /^前のフレーム/ }).click();
  await expect(cap(page)).toHaveAttribute('aria-label', LONG.title);
  const over = await cap(page).evaluate((e) => ({
    scroll: e.scrollHeight,
    client: e.clientHeight,
    y: getComputedStyle(e).overflowY,
  }));
  expect(over.scroll).toBeGreaterThan(over.client);
  expect(over.y).toBe('auto');
  expect(Math.abs((await settled(vp(page))) - v1)).toBeLessThan(0.6);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
  expect(app.external).toEqual([]);
});

test('キー：仕切りにフォーカスして、↑ ↓ で 16px・PageUp／PageDown で 64px・Home／End で最小（64px）／最大（画像の窓が 280px を割らない高さ）。ダブルクリックで、もとの高さ（保存も戻る）', async ({
  app,
  page,
}) => {
  await makeBoard(app, { frames: MIXED });
  await openStrip(page);
  await sep(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(184, 0);
  await page.keyboard.press('PageUp');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(248, 0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('PageDown');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(168, 0);
  expect((await stored(page)).boardCapH).toBe(168);
  await page.keyboard.press('Home');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(64, 0);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(64, 0); // 最小で止まる
  await page.keyboard.press('End');
  const max = (await aria(page)).max;
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(max, 0);
  expect(await settled(vp(page))).toBeGreaterThanOrEqual(279); // 画像の窓は、280px を割らない
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(max, 0); // 最大で止まる
  // ← → は、仕切りにフォーカスがある間は、フレームを移さない（標準のウィジェット）
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#article .bd-pos')).toHaveText('1 / 3');
  await sep(page).dblclick();
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(168, 0);
  expect(await cap(page).evaluate((e) => (e as HTMLElement).style.height)).toBe('');
  expect((await stored(page)).boardCapH).toBeNull();
});

test('再読み込み：変えた高さが戻る（`rikai-ui` の `boardCapH`）。スライドの解説欄の高さ（`notesH`）は、別の項目。範囲外・数でない保存値は、もとの高さ', async ({
  app,
  page,
}) => {
  await makeBoard(app, { frames: MIXED });
  await openStrip(page);
  await drag(page, -60);
  const h = Math.round(await settled(cap(page)));
  expect(h).toBeGreaterThan(150);
  const s = await stored(page);
  expect(s.boardCapH).toBe(h);
  expect(s.notesH).toBe(0.26); // スライドの高さは、触らない（既定のまま）
  await page.reload();
  await openStrip(page);
  expect(Math.round(await settled(cap(page)))).toBe(h);
  expect((await aria(page)).now).toBe(h);
  for (const bad of [10, 5000, '120', null, true]) {
    await page.evaluate((v) => {
      const cur = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as Record<string, unknown>;
      localStorage.setItem('rikai-ui', JSON.stringify({ ...cur, boardCapH: v }));
    }, bad);
    await page.reload();
    await openStrip(page);
    expect(Math.round(await settled(cap(page))), JSON.stringify(bad)).toBe(168);
  }
});

test('ストリップ・書き込み・比較・最大表示で、同じ高さ。書き込みで変えた高さが、ほかでも効く', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openStrip(page, 'draw');
  await drag(page, -50);
  const h = Math.round(await settled(cap(page)));
  expect(h).toBeGreaterThan(140);
  await viewBtn(page, 'strip').click();
  await expect(sep(page)).toBeVisible();
  expect(Math.round(await settled(cap(page)))).toBe(h);
  // 比較（画像の版が 2 つあるフレーム）
  await page.locator('#article nav.bd-film [data-frame="notify"]').click();
  await viewBtn(page, 'compare').click();
  await expect(page.locator('#article .bd-compare')).toBeVisible();
  await expect(sep(page)).toBeVisible();
  expect(Math.round(await settled(cap(page)))).toBe(h);
  await drag(page, 30);
  const h2 = Math.round(await settled(cap(page)));
  expect(Math.abs(h2 - (h - 30))).toBeLessThan(2);
  await viewBtn(page, 'draw').click();
  expect(Math.round(await settled(cap(page)))).toBe(h2);
  // 最大表示
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/max/);
  await expect(sep(page)).toBeVisible();
  expect(Math.round(await settled(cap(page)))).toBe(h2);
  await sep(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(h2 + 16, 0);
});

test('窓が小さい・狭い：保存した高さが大きすぎても、範囲に収める（画像の窓は 280px を割らない）。保存した値は、書き換えない。375px の窓でも、ドラッグ・キーが効く', async ({
  app,
  page,
}) => {
  await makeBoard(app, { frames: MIXED });
  await openBoard(page);
  await page.evaluate(() => {
    const cur = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as Record<string, unknown>;
    localStorage.setItem('rikai-ui', JSON.stringify({ ...cur, boardCapH: 900 }));
  });
  await page.setViewportSize({ width: 1360, height: 720 });
  await page.reload();
  await openStrip(page);
  const a = await aria(page);
  expect(Math.round(await settled(cap(page)))).toBe(a.max);
  expect(a.max).toBeLessThan(900);
  expect(await settled(vp(page))).toBeGreaterThanOrEqual(279);
  expect((await stored(page)).boardCapH).toBe(900); // 読むだけでは、書き換えない
  // 狭い窓：変えた高さが、そのまま効く（124px の既定ではなく）
  await page.evaluate(() => {
    const cur = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as Record<string, unknown>;
    localStorage.setItem('rikai-ui', JSON.stringify({ ...cur, boardCapH: null }));
  });
  await page.setViewportSize({ width: 375, height: 830 }); // 版が 2 つ以上のボードは、この幅で上のバーが 2 段
  await page.reload();
  await openStrip(page);
  expect(Math.round(await settled(cap(page)))).toBe(124);
  await sep(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(140, 0); // 124 + 16（375×830 の窓の最大は 162px：PageUp の 64px は、最大で止まる）
  await drag(page, -10);
  await expect.poll(() => hOf(cap(page))).toBeCloseTo(150, 0);
  const box = await page.locator('#article .bd-stage').boundingBox();
  expect((box?.width ?? 0) <= 375).toBe(true); // はみ出さない
  expect((await stored(page)).boardCapH).toBe(150);
});

test.describe('見た目・通信', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`配色（${scheme}）：仕切りのつまみが見える（欄の面と区別がつく）。フォーカスで、アクセント色の背景。動き（transition・animation）はない。外への通信は 0`, async ({
      app,
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await makeBoard(app, { frames: MIXED });
      await openStrip(page);
      const grip = await sep(page).evaluate((e) => ({
        bg: getComputedStyle(e.nextElementSibling as Element).backgroundColor,
        on: getComputedStyle(e, '::after').backgroundColor,
        move: [
          getComputedStyle(e).transitionDuration,
          getComputedStyle(e).animationName,
          getComputedStyle(e, '::after').transitionDuration,
        ],
      }));
      expect(grip.on).not.toBe(grip.bg);
      expect(contrast(grip.on, grip.bg)).toBeGreaterThanOrEqual(1.3); // 装飾の線：位置は、カーソル・名前でも分かる
      expect(grip.move).toEqual(['0s', 'none', '0s']);
      await page.keyboard.press('Tab'); // キーボードで操作している状態にして、フォーカスを置く（`:focus-visible`）
      await sep(page).focus();
      expect(await sep(page).evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      expect(app.external).toEqual([]);
    });
  }

  test('AI の文字は、文字として出る：高さを変えても、説明の HTML は解釈されない', async ({ app, page }) => {
    const evil: FrameSpec = {
      id: 'evil',
      title: '題',
      caption: '<img src=x onerror=window.__xss=1>説明',
      note: '<b>メモ</b>',
    };
    await makeBoard(app, { frames: [evil, FRAMES[1] as FrameSpec] });
    await openStrip(page);
    await drag(page, -40);
    await expect(cap(page)).toContainText('<img src=x onerror=window.__xss=1>説明');
    await expect(cap(page).locator('img, b')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });
});

// 書き出した HTML の 1 枚表示と、アプリの舞台で、同じスライドが同じ見た目になる e2e：実際の Chrome・本物の隔離した枠。
// 資料は、複雑な実物に近い 5 枚（`slide-still-samples.ts`）。同じ大きさで撮った画素を比べる（縮小の仕方の違いによる 1〜3px のずれ・縁の濃さは吸収し、部品が見えない・位置が大きくずれる・色が違う、は捕まえる）。
// 「全部を縦に並べる」の 1 枚のカードも、1 枚表示と同じ中身。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';
import { articleFrame } from './page-ui';
import { readPng } from './png';
import { STILL_DECK, STILL_N } from './slide-still-samples';
import { goTo, openDeck, pngDiff, saveShot } from './slide-ui';
import { stableBox } from './ui';

test.afterAll(removeSaved);

const save = (name: string, png: Buffer): void => saveShot(`${name}.png`, (path) => fs.writeFileSync(path, png));

// 書き出した文書の操作帯。右上の外観ボタン（固定表示：スライドの絵ではない）は、撮るときに隠す
const HIDE_THEME_BTN = '#rk-theme{visibility:hidden!important}';
const xCount = (p: Page): Locator => p.locator('#rk-deck-count');
const xNext = (p: Page): Locator => p.locator('#rk-deck-next');
const xAll = (p: Page): Locator => p.locator('#rk-deck-all');

async function openStill(page: Page, app: RikaiApp): Promise<void> {
  await openDeck(page, app, STILL_DECK, { slug: 'st', title: '静止したスライド', n: STILL_N });
  await stableBox(articleFrame(page));
}

// 許容：見つからない画素の割合の上限（`MAX_RATIO`）・色の差の閾値（`TOL`）・周りを探す範囲（`REACH`）。実測（5 枚・ライト）で決めた：
// 同じスライドなら、枠（iframe の拡大）と書き出し（`transform: scale`）の差は、1px 前後のずれ・縁の濃さだけ（実測：5 枚とも 0.000%）。
// 縦に並べるカードは、枠線の分だけ、中身の幅がわずかに狭い（最大 3px のずれ。実測：最大 0.18%）。上限 1% は、その 5 倍以上の余裕。スライドが違えば（部品が見えない・動いてずれる・配色が違う）、これを大きく超える（壊して確かめた）。
const TOL = 48;
const REACH = 3;
const MAX_RATIO = 0.01;

test.describe('書き出した HTML と、アプリの舞台で、同じスライドが同じ見た目', () => {
  test('同じ資料の 5 枚：アプリの舞台（枠）と、書き出した HTML の 1 枚表示を、同じ大きさで撮って比べる（違う画素の割合が小さい）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    await app.open(page);
    await openStill(page, app);
    const saved = await download(page);
    // アプリの舞台の大きさ（枠）。書き出しの窓は、1 枚が、これと同じ大きさになるように決める（操作帯 44px の分を足す）
    const fb = await articleFrame(page).boundingBox();
    if (!fb) throw new Error('枠が見えません');
    const w = Math.round(fb.width);
    const h = Math.round((w * 9) / 16);
    const o = await openFile(browser, saved.file, { ready: 'body', width: w, height: h + 44, reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await expect(xCount(p)).toHaveText(`1 / ${STILL_N}`);
      for (let n = 1; n <= STILL_N; n++) {
        if (n > 1) {
          await xNext(p).click();
          await expect(xCount(p)).toHaveText(`${n} / ${STILL_N}`);
        }
        await goTo(page, n, STILL_N);
        await page.mouse.move(2, 2); // マウスは、舞台の外
        const cur = p.locator('section.slide[data-rk-cur]');
        const [appPng, expPng] = [
          await articleFrame(page).screenshot(),
          await cur.screenshot({ style: HIDE_THEME_BTN }),
        ];
        save(`app-${n}`, appPng);
        save(`export-${n}`, expPng);
        const d = pngDiff(readPng(appPng), readPng(expPng), TOL, REACH);
        // 大きさも、ほぼ同じ（1px の丸めの差まで）
        expect(Math.abs(readPng(appPng).width - readPng(expPng).width), `${n} 枚目：幅`).toBeLessThanOrEqual(2);
        expect(Math.abs(readPng(appPng).height - readPng(expPng).height), `${n} 枚目：高さ`).toBeLessThanOrEqual(2);
        expect(d.ratio, `${n} 枚目：違う画素の割合（${d.w}×${d.h}）`).toBeLessThan(MAX_RATIO);
      }
      expect(o.requests).toEqual([]);
      expect(o.pageErrors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('「全部を縦に並べる」の 1 枚のカードは、1 枚表示と同じ中身（崩れない）。カードと同じ大きさで撮った 1 枚表示と、画素を比べる', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    await app.open(page);
    await openStill(page, app);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await expect(xCount(p)).toHaveText(`1 / ${STILL_N}`);
      for (const n of [1, 2, 3, 4, 5]) {
        // 縦に並べて、n 枚目のカードを撮る
        await p.setViewportSize({ width: 1360, height: 900 });
        if ((await xAll(p).getAttribute('aria-pressed')) !== 'true') await xAll(p).click();
        await expect(xAll(p)).toHaveAttribute('aria-pressed', 'true');
        const slide = p.locator('section.slide').nth(n - 1);
        await slide.scrollIntoViewIfNeeded();
        const cb = await slide.boundingBox();
        if (!cb) throw new Error('カードが見えません');
        expect(cb.width).toBeLessThanOrEqual(1100.5); // 読み物のカード：最大幅 1100
        const cardPng = await slide.screenshot({ style: HIDE_THEME_BTN });
        save(`all-card-${n}`, cardPng);
        // 1 枚表示へ戻し、窓を、カードと同じ大きさ（＋操作帯）にして、同じ番号のスライドを撮る
        await xAll(p).click();
        await expect(xAll(p)).toHaveAttribute('aria-pressed', 'false');
        await p.setViewportSize({ width: Math.round(cb.width), height: Math.round((cb.width * 9) / 16) + 44 });
        for (let i = 0; i < STILL_N && !((await xCount(p).textContent()) ?? '').startsWith(`${n} /`); i++)
          await xNext(p).click();
        const one = p.locator('section.slide[data-rk-cur]');
        await expect(one).toBeVisible();
        const onePng = await one.screenshot({ style: HIDE_THEME_BTN });
        save(`all-single-${n}`, onePng);
        // カードの縁（枠線・角丸・影）は、スライドの外：四辺の 12px を除いて比べる
        const d = pngDiff(readPng(cardPng), readPng(onePng), TOL, REACH, 12);
        expect(d.ratio, `${n} 枚目のカード：違う画素の割合（${d.w}×${d.h}）`).toBeLessThan(MAX_RATIO);
      }
    } finally {
      await o.close();
    }
  });
});

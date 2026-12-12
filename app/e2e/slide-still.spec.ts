// スライドは「静止した 1 枚の絵」（段階・動き・遷移はない）の e2e：実際の Chrome・本物の隔離した枠・本物のマウスで確かめる。
// 資料は、複雑な実物（`slide-still-samples.ts`：5 枚）。昔の「段階・動き」の属性（`data-step`・`data-anim`・`data-no-anim`・`data-delay`）が残っているが、いまは**ただの属性**（無視される）。
// 確かめること：(a) 最初から、全部の部品が見える／▶ は次のスライドへ進む（段階では止まらない）・◀ は前へ・端で無効／動き・遷移が起きない（`getAnimations()` が空・`transition-duration` が 0s・動きの印が 1 つもない）
// (b) 「表示」のメニューに、動きの設定がない（本文の幅・書体・文字サイズの 3 つだけ）
// (c) 書き出した HTML と、アプリの舞台で、同じスライドが同じ見た目（同じ大きさで撮った画素を比べる）／「全部を縦に並べる」の 1 枚のカードも、1 枚表示と同じ中身。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { articleFrame, innerFrame, openHtml } from './page-ui';
import { type Png, readPng } from './png';
import { STILL_DECK, STILL_N } from './slide-still-samples';
import { stableBox } from './ui';

test.afterAll(removeSaved);

const SHOTS = process.env.STILL_SHOTS ?? '';
const save = (name: string, png: Buffer): void => {
  if (SHOTS) fs.writeFileSync(`${SHOTS}/${name}.png`, png);
};

const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
const prevBtn = (page: Page): Locator => page.getByRole('button', { name: '前へ戻る' });
const card = (page: Page, n: number): Locator => page.locator('.slide-list .sl-card').nth(n - 1);

// 書き出した文書の操作帯。右上の外観ボタン（固定表示：スライドの絵ではない）は、撮るときに隠す
const HIDE_THEME_BTN = '#rk-theme{visibility:hidden!important}';
const xCount = (p: Page): Locator => p.locator('#rk-deck-count');
const xNext = (p: Page): Locator => p.locator('#rk-deck-next');
const xAll = (p: Page): Locator => p.locator('#rk-deck-all');

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1]): Promise<void> {
  await openHtml(page, app, STILL_DECK, 'st', '静止したスライド');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(`1 / ${STILL_N}`);
  await stableBox(articleFrame(page));
}

/** n 枚目へ（左の一覧）。位置・枠が落ち着くまで待つ */
async function goTo(page: Page, n: number): Promise<void> {
  await card(page, n).click();
  await expect(count(page)).toHaveText(`${n} / ${STILL_N}`);
  await expect(innerFrame(page).locator(`section.slide[data-rk-cur]`)).toHaveCount(1);
  await stableBox(articleFrame(page));
}

/** 枠の中（現在のスライド）の観測：昔の動きの属性を持つ部品・動き・遷移・動きの印 */
const observe = (page: Page) =>
  innerFrame(page).evaluate(() => {
    const cur = document.querySelector('section.slide[data-rk-cur]') as HTMLElement;
    const parts = [...cur.querySelectorAll<HTMLElement | SVGElement>('[data-step],[data-anim],[data-delay]')];
    const all = [cur, ...cur.querySelectorAll<Element>('*')];
    const zero = (v: string): boolean => v.split(',').every((s) => Number.parseFloat(s) === 0);
    return {
      id: cur.id || cur.getAttribute('data-slide-id') || '',
      parts: parts.length,
      invisible: parts
        .filter(
          (e) =>
            !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || getComputedStyle(e).opacity !== '1',
        )
        .map((e) => e.tagName.toLowerCase()),
      noAnimSlide: cur.hasAttribute('data-no-anim'),
      animations: document.getAnimations().length,
      transitioning: all.filter((e) => !zero(getComputedStyle(e).transitionDuration)).map((e) => e.tagName),
      animated: all.filter((e) => getComputedStyle(e).animationName !== 'none').map((e) => e.tagName),
      marks: document.querySelectorAll('[data-rk-in],[data-rk-hide],[data-rk-tr],[data-rk-pulse]').length,
      rootMarks: ['data-rk-motion', 'data-rk-tr-kind'].filter((a) => document.documentElement.hasAttribute(a)),
      // 動きの属性を持つ文字は、そのまま読める（`count-up` の最終値・`stagger` の項目）
      texts: parts.map((e) => (e.textContent ?? '').trim()).filter(Boolean).length,
    };
  });

test.describe('静止した 1 枚：資料に残った「段階・動き」の属性は、ただの属性', () => {
  test('最初から、全部の部品が見える（5 枚とも）。動き・遷移・動きの印が、枠の中に 1 つもない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    let parts = 0;
    for (let n = 1; n <= STILL_N; n++) {
      await goTo(page, n);
      const o = await observe(page);
      parts += o.parts;
      expect(o.invisible, `${n} 枚目：見えない部品`).toEqual([]);
      expect(o.animations, `${n} 枚目：動き`).toBe(0);
      expect(o.transitioning, `${n} 枚目：遷移`).toEqual([]);
      expect(o.animated, `${n} 枚目：animation`).toEqual([]);
      expect(o.marks, `${n} 枚目：動きの印`).toBe(0);
      expect(o.rootMarks).toEqual([]);
    }
    expect(parts).toBeGreaterThanOrEqual(10); // 資料に、昔の属性が、確かに残っている（見本が、空でない）
    // 昔の属性は、そのまま残る（書き換えない・取り除かない）
    expect(
      await innerFrame(page).evaluate(
        () => document.querySelectorAll('[data-step],[data-anim],[data-no-anim],[data-delay]').length,
      ),
    ).toBeGreaterThanOrEqual(10);
  });

  test('▶ は次のスライドへ（段階では止まらない：1 回押すと n が 1 増える）・◀ は前のスライドへ・端で無効。切り替えで動き・遷移は起きない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await expect(prevBtn(page)).toBeDisabled();
    for (let n = 2; n <= STILL_N; n++) {
      await nextBtn(page).click();
      await expect(count(page)).toHaveText(`${n} / ${STILL_N}`);
      const o = await observe(page);
      expect(o.invisible).toEqual([]);
      expect(o.animations).toBe(0);
      expect(o.marks).toBe(0);
    }
    await expect(nextBtn(page)).toBeDisabled();
    for (let n = STILL_N - 1; n >= 1; n--) {
      await prevBtn(page).click();
      await expect(count(page)).toHaveText(`${n} / ${STILL_N}`);
    }
    await expect(prevBtn(page)).toBeDisabled();
    expect(await observe(page)).toMatchObject({ animations: 0, marks: 0, transitioning: [], animated: [] });
    // 進み具合の線の塗りは、(現在 + 1) / n（段階の分は、割らない）
    const fill = await page.locator('.dk-fill').evaluate((e) => ({
      w: e.getBoundingClientRect().width,
      of: (e.parentElement as HTMLElement).getBoundingClientRect().width,
    }));
    expect(fill.w / fill.of).toBeCloseTo(1 / STILL_N, 1);
  });

  test('「表示」のメニューに、動きの設定がない（本文の幅・書体・文字サイズの 3 つだけ）', async ({ page, app }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.locator('#btn-view').click();
    const pop = page.locator('#view-menu .viewpop');
    await expect(pop).toBeVisible();
    for (const key of ['width', 'font', 'size'])
      await expect(pop.locator(`fieldset[data-key="${key}"]`)).toHaveCount(1);
    await expect(pop.locator('fieldset[data-key]')).toHaveCount(3);
    await expect(pop.locator('select')).toHaveCount(0);
    await expect(pop.locator('[data-key="slide-fx"]')).toHaveCount(0);
    await expect(pop).not.toContainText('スライドの動き');
    await expect(pop).not.toContainText('切り替え');
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    // 古い保存（`motion`・`transition`）があっても、読まずに捨てる：再読み込みしても、保存に残らない形で、設定は 3 つのまま
    await page.evaluate(() => {
      const v = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}');
      localStorage.setItem('rikai-ui', JSON.stringify({ ...v, motion: 'full', transition: 'slide' }));
    });
    await page.reload();
    await expect(count(page)).toHaveText(`1 / ${STILL_N}`);
    expect(await observe(page)).toMatchObject({ animations: 0, marks: 0, transitioning: [] });
    await page.locator('#btn-view').click();
    await expect(page.locator('#view-menu .viewpop select')).toHaveCount(0);
  });
});

// ---- (c) 書き出しとアプリで、同じ見た目 ----

/**
 * 2 つの PNG（同じ大きさに切り揃える：`inset`＝四辺を除く px）の、「相手に見つからない画素」の割合（両方向の大きい方）。
 * 画素 (x, y) は、相手の (x, y) の周り `reach` px 以内に、色の差が `tol`（0〜255）以下の画素があれば、「見つかった」。
 * 縮小の仕方（枠の拡大・`transform: scale`・`zoom`）の違いで、文字や線が 1〜3px ずれる・縁の濃さが違うのは、見た目の違いではない：これを吸収する。
 * 部品が見えない・位置が大きくずれる・色が違う、は、周りに見つからない画素の塊になる：割合が大きく出る。
 */
function diff(a: Png, b: Png, tol: number, reach: number, inset = 0): { ratio: number; w: number; h: number } {
  const w = Math.min(a.width, b.width) - inset * 2;
  const h = Math.min(a.height, b.height) - inset * 2;
  const near = (p: [number, number, number], q: [number, number, number]): boolean =>
    Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol && Math.abs(p[2] - q[2]) <= tol;
  const lost = (from: Png, to: Png): number => {
    let bad = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = from.pixel(x + inset, y + inset);
        let found = near(p, to.pixel(x + inset, y + inset));
        for (let dy = -reach; dy <= reach && !found; dy++)
          for (let dx = -reach; dx <= reach && !found; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            found = near(p, to.pixel(xx + inset, yy + inset));
          }
        if (!found) bad++;
      }
    return bad / (w * h);
  };
  return { ratio: Math.max(lost(a, b), lost(b, a)), w, h };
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
    await openDeck(page, app);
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
        await goTo(page, n);
        await page.mouse.move(2, 2); // マウスは、舞台の外
        const cur = p.locator('section.slide[data-rk-cur]');
        const [appPng, expPng] = [
          await articleFrame(page).screenshot(),
          await cur.screenshot({ style: HIDE_THEME_BTN }),
        ];
        save(`app-${n}`, appPng);
        save(`export-${n}`, expPng);
        const d = diff(readPng(appPng), readPng(expPng), TOL, REACH);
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
    await openDeck(page, app);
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
        const d = diff(readPng(cardPng), readPng(onePng), TOL, REACH, 12);
        expect(d.ratio, `${n} 枚目のカード：違う画素の割合（${d.w}×${d.h}）`).toBeLessThan(MAX_RATIO);
      }
    } finally {
      await o.close();
    }
  });
});

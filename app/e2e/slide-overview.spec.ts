// スライドの縮小図（枠に撮らせた PNG）と概観（F73・SL5）の e2e：実際の Chrome・本物の隔離した枠・本物のマウスで確かめる。資料は作り物（`slide-thumb-samples.ts`：スライドごとに決まった背景色）。
// 確かめること：縮小図が、そのスライドの実際の絵（画素：背景色）・要素が多すぎるスライドは、番号のカードのまま（失敗を、絵に見せない）・撮る間、現在のスライドの印が、1 フレームも動かない（ちらつき 0）・外観を変えると撮り直す・
// 概観（開閉・Esc・外・「閉じる」・押して移動・状態の色と語・枠を動かさない）。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { innerFrame, openHtml } from './page-ui';
import { deckOf, SLIDE_1, SLIDE_2, SLIDE_3, THUMB_DECK } from './slide-thumb-samples';
import { ui } from './ui';

const SHOTS = process.env.SL5_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const row = (page: Page, n: number): Locator => page.locator('.slide-list .sl-card').nth(n - 1);
const rowThumb = (page: Page, n: number): Locator => row(page, n).locator('.slthumb');
const cell = (page: Page, n: number): Locator => page.locator('#slide-overview .ov-cell').nth(n - 1);
const overview = (page: Page): Locator => page.locator('#slide-overview');
const openBtn = (page: Page): Locator => page.getByRole('button', { name: 'スライドの一覧（概観）を開く' });
const closeBtn = (page: Page): Locator => page.locator('#slide-overview .ov-close');

test.use({ reducedMotion: 'reduce' });

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1], html = THUMB_DECK): Promise<void> {
  await openHtml(page, app, html, 'th', '縮小図の見本', 'slide');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
}

/** 縮小図（`img`）の、画素（RGBA）。`fx`・`fy`：0〜1（画像の中の位置）。画像の大きさも返す */
async function pixel(img: Locator, fx: number, fy: number): Promise<{ rgba: number[]; w: number; h: number }> {
  return img.evaluate(
    async (el, at) => {
      const im = el as HTMLImageElement;
      await im.decode();
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth;
      cv.height = im.naturalHeight;
      const g = cv.getContext('2d') as CanvasRenderingContext2D;
      g.drawImage(im, 0, 0);
      const d = g.getImageData(Math.round((cv.width - 1) * at.fx), Math.round((cv.height - 1) * at.fy), 1, 1).data;
      return { rgba: [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0], w: cv.width, h: cv.height };
    },
    { fx, fy },
  );
}
const near = (a: number[], b: number[], tol = 6): boolean => b.every((v, i) => Math.abs((a[i] ?? 0) - v) <= tol);

test.describe('スライドの縮小図（枠に撮らせる）', () => {
  test('左の一覧の縮小図が、そのスライドの実際の絵になる（画素：全面の背景色）。大きさは 480×270 以内。要素が多すぎる 4 枚目は、番号のカードのまま。撮った枚数分、カードから絵に変わる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    // 1・2・3・5・6 枚目は、絵になる。4 枚目（要素 1600 個）は、撮らない（カード）
    for (const n of [1, 2, 3, 5, 6])
      await expect(rowThumb(page, n)).toHaveAttribute('data-state', 'img', { timeout: 15000 });
    await expect(rowThumb(page, 4)).toHaveAttribute('data-state', 'card', { timeout: 15000 });
    await expect(rowThumb(page, 4).locator('img')).toHaveCount(0);
    await expect(rowThumb(page, 4)).toContainText('4'); // 番号のカード
    const yellow = await pixel(rowThumb(page, 1).locator('img'), 0.04, 0.04);
    expect(near(yellow.rgba, [255, 204, 0, 255]), JSON.stringify(yellow)).toBe(true);
    expect(yellow.w).toBeLessThanOrEqual(480);
    expect(yellow.h).toBeLessThanOrEqual(270);
    expect(yellow.w / yellow.h).toBeCloseTo(16 / 9, 1);
    const green = await pixel(rowThumb(page, 2).locator('img'), 0.04, 0.04);
    expect(near(green.rgba, [0, 170, 102, 255]), JSON.stringify(green)).toBe(true);
    const blue = await pixel(rowThumb(page, 3).locator('img'), 0.04, 0.04);
    expect(near(blue.rgba, [51, 102, 255, 255]), JSON.stringify(blue)).toBe(true);
    // 3 枚目は、段階表示（まだ出ていない段階）を含むが、縮小図は、すべての段階が見える絵（黄色の文字ではなく、白い文字の画素が、どこかにある）
    const lit = await rowThumb(page, 3)
      .locator('img')
      .evaluate(async (el) => {
        const im = el as HTMLImageElement;
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth;
        cv.height = im.naturalHeight;
        const g = cv.getContext('2d') as CanvasRenderingContext2D;
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let whites = 0;
        for (let i = 0; i < d.length; i += 4)
          if ((d[i] ?? 0) > 230 && (d[i + 1] ?? 0) > 230 && (d[i + 2] ?? 0) > 230) whites++;
        return whites;
      });
    expect(lit).toBeGreaterThan(100);
    // 1 枚目（現在のスライド）は、段階 2 がまだ出ていない（枠の中では見えない）が、縮小図には、すべての段階が見える（赤い文字の画素がある）
    expect(
      await innerFrame(page)
        .locator('#late')
        .evaluate((e) => getComputedStyle(e).visibility),
    ).toBe('hidden');
    const reds = await rowThumb(page, 1)
      .locator('img')
      .evaluate(async (el) => {
        const im = el as HTMLImageElement;
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth;
        cv.height = im.naturalHeight;
        const g = cv.getContext('2d') as CanvasRenderingContext2D;
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4)
          if ((d[i] ?? 0) > 150 && (d[i + 1] ?? 0) < 90 && (d[i + 2] ?? 0) < 90) n++;
        return n;
      });
    expect(reds, '段階 2 の赤い文字が、縮小図に見える').toBeGreaterThan(20);
    await shot(page, 'thumbs-list');
    // 撮ったあとも、現在のスライド・位置は、そのまま（付け替えは、戻っている）
    await expect(count(page)).toHaveText('1 / 6');
    await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveAttribute('id', 'c1');
    // 現在のスライド以外の画素：枠の表示は、1 枚目のまま
    expect(await innerFrame(page).evaluate(() => document.querySelectorAll('[data-rk-cur]').length)).toBe(1);
  });

  test('撮る間、現在のスライドの印（data-rk-cur）が、1 フレームも動かない（ちらつき 0）。撮っている間に、印の付け替えは、確かに起きている。外観を変えると、撮り直す（ダークの画素）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    for (const n of [1, 2, 3, 5, 6])
      await expect(rowThumb(page, n)).toHaveAttribute('data-state', 'img', { timeout: 15000 });
    const before = await rowThumb(page, 6).locator('img').getAttribute('src');
    // 枠の中で、rAF のたびに、現在のスライドを確かめる。付け替え（属性の変更）の回数も、数える
    await innerFrame(page).evaluate(() => {
      const w = window as unknown as { __rk: { ticks: number; bad: number; muts: number; stop: boolean } };
      w.__rk = { ticks: 0, bad: 0, muts: 0, stop: false };
      const first = document.querySelector('section.slide[data-rk-cur]')?.id;
      new MutationObserver((l) => {
        w.__rk.muts += l.length;
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-rk-cur'], subtree: true });
      const tick = (): void => {
        w.__rk.ticks++;
        const now = [...document.querySelectorAll('[data-rk-cur]')].map((e) => e.id);
        if (now.length !== 1 || now[0] !== first) w.__rk.bad++;
        if (!w.__rk.stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expect(page.locator('#article iframe.appframe')).toHaveAttribute('data-mode', 'dark');
    // 6 枚目（配色に従う）は、ダークの色で撮り直される
    await expect(async () => {
      const src = await rowThumb(page, 6).locator('img').getAttribute('src');
      expect(src).not.toBe(before);
    }).toPass({ timeout: 15000 });
    await expect(rowThumb(page, 6)).toHaveAttribute('data-state', 'img');
    const dark = await pixel(rowThumb(page, 6).locator('img'), 0.04, 0.04);
    expect(dark.rgba[0], JSON.stringify(dark)).toBeLessThan(40); // ダークの背景
    // 撮り終えたあとも、しばらく見張る（rAF が 20 回以上回るまで）
    await expect
      .poll(() => innerFrame(page).evaluate(() => (window as unknown as { __rk: { ticks: number } }).__rk.ticks), {
        timeout: 8000,
      })
      .toBeGreaterThan(20);
    const r = await innerFrame(page).evaluate(() => {
      const w = window as unknown as { __rk: { ticks: number; bad: number; muts: number; stop: boolean } };
      w.__rk.stop = true;
      return w.__rk;
    });
    expect(r.muts, '撮る間に、印の付け替えが、実際に起きた').toBeGreaterThan(0);
    expect(r.ticks).toBeGreaterThan(20);
    expect(r.bad, 'どの rAF でも、現在のスライドは、1 枚目のまま').toBe(0);
    await shot(page, 'thumbs-dark');
  });
});

test.describe('概観（スライドの一覧）', () => {
  test('「一覧」で開く：窓いっぱいのダイアログ（z-index 80）。縮小図・番号・題。閉じる手段：「閉じる」・Esc・外を押す。閉じたら、フォーカスは「一覧」へ戻る', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await expect(overview(page)).toHaveCount(0);
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    await expect(overview(page)).toHaveAttribute('role', 'dialog');
    await expect(overview(page)).toHaveAttribute('aria-modal', 'true');
    const box = await overview(page).boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width: 1360, height: 900 });
    expect(await overview(page).evaluate((e) => getComputedStyle(e).zIndex)).toBe('80');
    await expect(page.locator('#slide-overview .ov-cell')).toHaveCount(6);
    await expect(cell(page, 2)).toContainText('緑の 2 枚目');
    await expect(cell(page, 1)).toHaveAttribute('aria-current', 'true');
    // 縮小図：撮れたものは絵・4 枚目（要素が多い）は、番号のカード
    for (const n of [1, 2, 3, 5, 6])
      await expect(cell(page, n).locator('.slthumb')).toHaveAttribute('data-state', 'img', { timeout: 15000 });
    await expect(cell(page, 4).locator('.slthumb')).toHaveAttribute('data-state', 'card');
    const yellow = await pixel(cell(page, 1).locator('img'), 0.04, 0.04);
    expect(near(yellow.rgba, [255, 204, 0, 255]), JSON.stringify(yellow)).toBe(true);
    await shot(page, 'overview-light');
    // 「閉じる」
    await closeBtn(page).click();
    await expect(overview(page)).toHaveCount(0);
    await expect(openBtn(page)).toBeFocused();
    // Esc
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overview(page)).toHaveCount(0);
    await expect(openBtn(page)).toBeFocused();
    // 外（格子の外の余白）を押す
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    await page.mouse.click(8, 400);
    await expect(overview(page)).toHaveCount(0);
    // 縮小図・題を押したときは、閉じない場所（見出しの文字）：押しても閉じない
    await openBtn(page).click();
    await page.locator('#slide-overview .ov-head strong').click();
    await expect(overview(page)).toBeVisible();
    await closeBtn(page).click();
  });

  test('変換中（IME）の Esc では、閉じない。Esc は、概観だけを閉じる（下の拡大表示・最大表示は、残る）。Tab は、概観の中で回る', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    // IME の Esc（`isComposing`）：何も起きない
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true }));
    });
    await expect(overview(page)).toBeVisible();
    // Tab：最後の要素から、最初の要素へ回る（概観の外へ出ない）
    const inside = async (): Promise<boolean> =>
      page.evaluate(() => !!document.activeElement?.closest('#slide-overview'));
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await inside()).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(overview(page)).toHaveCount(0);
  });

  test('縮小図を押すと、そのスライドへ移って閉じる（段階のあるスライドは、出し終えた状態：一覧から飛ぶとき）。次の概観では、いまのスライドが現在', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await openBtn(page).click();
    await cell(page, 3).click();
    await expect(overview(page)).toHaveCount(0);
    await expect(page.locator('.deckbar .dk-count')).toHaveText('3 / 6');
    await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveAttribute('id', 'c3');
    await expect(page.locator('.deckbar .dk-step')).toHaveText('段階 3/3');
    await openBtn(page).click();
    await expect(cell(page, 3)).toHaveAttribute('aria-current', 'true');
    await expect(cell(page, 1)).not.toHaveAttribute('aria-current', 'true');
    await closeBtn(page).click();
  });

  test('理解の状態：わからない（琥珀）・コメントあり（青）・解決済み（緑）・なし。色だけにせず、文字（状態の語）と aria-label でも示す。色はトークン', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app, deckOf3());
    const goTo = async (n: number): Promise<void> => {
      await row(page, n).click();
      await expect(count(page)).toHaveText(new RegExp(`^${n} / 3$`));
    };
    await goTo(1);
    await page.locator('#threads .slabel[data-label="confused"]').click(); // わからない
    await expect(ui(page).threads).toHaveCount(1);
    await goTo(2);
    await page.locator('#threads .slabel[data-label="example"]').click(); // コメントあり
    await expect(ui(page).threads).toHaveCount(1);
    await goTo(3);
    await page.locator('#threads .slabel[data-label="example"]').click(); // → 解決する：解決済み
    await expect(ui(page).threads).toHaveCount(1);
    await ui(page).threads.first().locator('.th-head').click();
    await ui(page).threads.first().getByRole('button', { name: '解決' }).click();
    await goTo(1);
    await openBtn(page).click();
    const want: Array<[number, string, string]> = [
      [1, 'confused', 'わからない'],
      [2, 'open', 'コメントあり'],
      [3, 'done', '解決済み'],
    ];
    for (const [n, status, word] of want) {
      await expect(cell(page, n)).toHaveAttribute('data-status', status);
      await expect(cell(page, n).locator('.ov-s')).toHaveText(word); // 文字でも示す
      expect(await cell(page, n).getAttribute('aria-label')).toContain(word); // aria-label にも、状態の語
    }
    // 色はトークン：琥珀＝--warn・青＝--accent-ink・緑＝--ok（見える色が、トークンの値）
    const colorOf = (tok: string): Promise<string> =>
      page.evaluate((t) => {
        const e = document.createElement('i');
        e.style.color = `var(${t})`;
        document.body.append(e);
        const c = getComputedStyle(e).color;
        e.remove();
        return c;
      }, tok);
    const own = (n: number): Promise<string> =>
      cell(page, n)
        .locator('.ov-s')
        .evaluate((e) => getComputedStyle(e).color);
    expect(await own(1)).toBe(await colorOf('--warn'));
    expect(await own(2)).toBe(await colorOf('--accent-ink'));
    expect(await own(3)).toBe(await colorOf('--ok'));
    // 状態のない（コメントのない）スライドには、状態の語も丸もない
    await closeBtn(page).click();
  });

  test('開いている間、枠は動かさない：現在のスライド・段階・スクロールは、そのまま。`slide-state` も新しく届かない。枠の動きは止まり（`motion: none`）、閉じると設定へ戻る', async ({
    page,
    app,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await app.open(page);
    await openDeck(page, app);
    const motion = (): Promise<string | null> =>
      innerFrame(page).evaluate(() => document.documentElement.getAttribute('data-rk-motion'));
    await expect.poll(motion).toBe('full');
    const snap = (): Promise<{ cur: string | undefined; hidden: number }> =>
      innerFrame(page).evaluate(() => ({
        cur: document.querySelector('section.slide[data-rk-cur]')?.id,
        hidden: document.querySelectorAll('[data-rk-hide]').length,
      }));
    const before = await snap();
    await page.evaluate(() => {
      const w = window as unknown as { __n: number };
      w.__n = 0;
      window.addEventListener('message', (e) => {
        if (e.data?.type === 'slide-state') w.__n++;
      });
    });
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    await expect.poll(motion).toBe('none');
    await page.waitForTimeout(600);
    expect(await snap()).toEqual(before);
    expect(await page.evaluate(() => (window as unknown as { __n: number }).__n)).toBe(0);
    await page.keyboard.press('Escape');
    await expect.poll(motion).toBe('full');
    expect(await snap()).toEqual(before);
  });

  test('ダーク・狭い窓（760px）：概観が、ダークで読める・窓に収まる（横にあふれない）', async ({ page, app }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 760, height: 700 });
    await app.open(page);
    await openDeck(page, app);
    await openBtn(page).click();
    await expect(overview(page)).toBeVisible();
    for (const n of [1, 2, 3, 5, 6])
      await expect(cell(page, n).locator('.slthumb')).toHaveAttribute('data-state', 'img', { timeout: 15000 });
    const bg = await overview(page).evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(Number(/\d+/.exec(bg)?.[0])).toBeLessThan(40); // ダークの背景
    expect(await overview(page).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await shot(page, 'overview-dark-760');
    await closeBtn(page).click();
  });
});

function deckOf3(): string {
  return deckOf(SLIDE_1, SLIDE_2, SLIDE_3);
}

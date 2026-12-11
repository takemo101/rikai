// スライドのあるページの書き出し・印刷（F73・SL5）の e2e：実際の Chrome。「HTML を保存」で落ちたファイルを `file://` で開く。
// 確かめること：現在の 1 枚だけが出る（1920×1080 を窓に縮める：1360・760）・◀ ▶・段階・「n / N」・端で無効・「全部を縦に並べる」・タッチのスワイプ・キーボードのショートカットがない・ライト／ダーク・OS の「視差効果を減らす」・
// JavaScript なしでは資料のまま（縦に並ぶ）・外へ出られない（資料の試みを、CSP が止める：外のサーバーへの要求 0）・`page.pdf()` のページ数＝スライド数（全段階が見える・操作帯が出ない）・**スライドのないページの書き出しは変わらない**。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { STANDALONE_DECK_STYLE } from '../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_DECK_SCRIPT } from '../src/web/doc/export/exportStandaloneScript';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { openHtmlTopic } from './page-ui';
import { probe, readRes, startEvil } from './standalone-probe';

test.afterAll(removeSaved);

const SHOTS = process.env.SL5_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** 3 枚（1 枚目は段階 2・入場の動きつき・解説つき）。配色の変数を使う（配色への対応を示す）。`extra`：資料自身のスクリプトなど */
const deck = (extra = ''): string => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>書き出しの見本</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px; }
  section.slide:nth-of-type(2) { background: var(--color-surface); }
  h1 { font-size: 96px; margin: 0; }
  h2 { font-size: 72px; margin: 0; }
  p { margin: 0; }
  aside.notes { font-size: 28px; }
</style>
</head>
<body>
<main>
  <section class="slide" id="s1" data-title="一枚目">
    <h1 id="h1">一枚目</h1>
    <p id="a" data-step="1">段階 1</p>
    <p id="b" data-step="2" data-anim="zoom">段階 2</p>
    <aside class="notes" id="note">解説は、スライドの中に出さない。</aside>
  </section>
  <section class="slide" id="s2" data-title="二枚目"><h2 id="h2">二枚目</h2><p>本文</p></section>
  <section class="slide" id="s3" data-title="三枚目"><h2 id="h3">三枚目</h2></section>
</main>
${extra}
</body>
</html>
`;

const bar = (p: Page) => p.locator('#rk-deck-bar');
const count = (p: Page) => p.locator('#rk-deck-count');
const next = (p: Page) => p.locator('#rk-deck-next');
const prev = (p: Page) => p.locator('#rk-deck-prev');
const allBtn = (p: Page) => p.locator('#rk-deck-all');
const shown = (p: Page): Promise<string[]> =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section.slide')]
      .filter((e) => e.getBoundingClientRect().width > 0)
      .map((e) => e.id),
  );
const hiddenSteps = (p: Page): Promise<string[]> =>
  p.evaluate(() => [...document.querySelectorAll('[data-rk-hide]')].map((e) => e.id));

test.describe('スライドのあるページの書き出し', () => {
  test('書き出し：実行部（定数と一致）・<style id="rk-deck">・操作帯が入る。`file://` で開くと、現在の 1 枚だけ・段階 1・「1 / 3（段階 1/2）」。解説はスライドの中に出ない。◀ は押せない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    expect(saved.html).toContain('<style id="rk-deck">');
    expect(saved.html).toContain(STANDALONE_DECK_SCRIPT);
    expect(saved.html).toContain(STANDALONE_DECK_STYLE);
    const o = await openFile(browser, saved.file, { ready: 'body' });
    try {
      const p = o.page;
      await expect(p.locator('html')).toHaveAttribute('data-rk-deck', '');
      await expect(bar(p)).toBeVisible();
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
      expect(await shown(p)).toEqual(['s1']);
      expect(await hiddenSteps(p)).toEqual(['b']);
      await expect(p.locator('#note')).toBeHidden(); // 解説は、1 枚表示の中に出さない
      await expect(prev(p)).toBeDisabled();
      await expect(next(p)).toBeEnabled();
      // 1920×1080 を、窓（操作帯の 44px を除く）に縮める：幅 1360・高さ 856 → 縮小率 min(0.708, 0.793) = 0.708
      const box = (await p.locator('#s1').boundingBox()) as { x: number; y: number; width: number; height: number };
      expect(box.width).toBeCloseTo(1360, 0);
      expect(box.height).toBeCloseTo(765, 0);
      expect(box.x).toBeCloseTo(0, 0);
      await shot(p, 'export-light');
      expect(o.requests).toEqual([]); // 外への要求は、0
      expect(o.pageErrors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('◀ ▶：段階を先に進め、出し終えたら次のスライドへ。最後で ▶ は押せない。戻ると、前のスライドの出し終えた状態。「全部を縦に並べる」で全部が縦に・もう一度で 1 枚表示へ。キーボードのショートカットはない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await next(p).click();
      await expect(count(p)).toHaveText('1 / 3（段階 2/2）');
      expect(await hiddenSteps(p)).toEqual([]);
      await next(p).click();
      await expect(count(p)).toHaveText('2 / 3');
      expect(await shown(p)).toEqual(['s2']);
      await next(p).click();
      await expect(count(p)).toHaveText('3 / 3');
      await expect(next(p)).toBeDisabled();
      await prev(p).click();
      await prev(p).click();
      await expect(count(p)).toHaveText('1 / 3（段階 2/2）'); // 戻ると、出し終えた状態
      await prev(p).click();
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
      expect(await hiddenSteps(p)).toEqual(['b']);
      // キーボードのショートカットはない
      for (const key of ['ArrowRight', 'ArrowLeft', 'Space', 'PageDown', 'Home', 'End', 'n', 'p'])
        await p.keyboard.press(key);
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
      // 全部を縦に並べる
      await allBtn(p).click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'true');
      expect(await shown(p)).toEqual(['s1', 's2', 's3']);
      expect(await hiddenSteps(p)).toEqual([]);
      const ys = await p.evaluate(() =>
        [...document.querySelectorAll('section.slide')].map((e) => Math.round(e.getBoundingClientRect().top)),
      );
      expect(ys[1] as number).toBeGreaterThan(ys[0] as number);
      expect(ys[2] as number).toBeGreaterThan(ys[1] as number);
      // 縦に並べるとき、スライドは、窓の幅に合わせて縮む（横にあふれない）
      const w1 = (await p.locator('#s1').boundingBox())?.width ?? 0;
      expect(w1).toBeLessThanOrEqual(1360.5);
      expect(w1).toBeGreaterThan(1300);
      await shot(p, 'export-all');
      await allBtn(p).click();
      expect(await shown(p)).toEqual(['s1']);
      expect(await hiddenSteps(p)).toEqual(['b']);
    } finally {
      await o.close();
    }
  });

  test('タッチのスワイプ：左へ払うと次・右へ払うと前（40px 以上の水平の移動）。縦の動き・短い動きでは動かない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const ctx = await browser.newContext({
      hasTouch: true,
      viewport: { width: 1000, height: 700 },
      reducedMotion: 'reduce',
    });
    try {
      const p = await ctx.newPage();
      await p.goto(`file://${saved.file}`);
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
      const cdp = await ctx.newCDPSession(p);
      const swipe = async (x0: number, y0: number, x1: number, y1: number): Promise<void> => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }],
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1, y: y1 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await swipe(600, 300, 400, 300); // 左へ：次（段階）
      await expect(count(p)).toHaveText('1 / 3（段階 2/2）');
      await swipe(600, 300, 560, 500); // 縦の成分が大きい：動かない
      await swipe(600, 300, 580, 300); // 短い：動かない
      await p.waitForTimeout(150);
      await expect(count(p)).toHaveText('1 / 3（段階 2/2）');
      await swipe(300, 300, 500, 300); // 右へ：前（段階）
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
    } finally {
      await ctx.close();
    }
  });

  for (const [w, h] of [
    [1360, 760],
    [760, 700],
  ] as const) {
    test(`窓 ${w}×${h}：スライドは窓に収まる（操作帯と重ならない）。操作帯は、窓の下に固定`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(120_000);
      await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
      const saved = await download(page);
      const o = await openFile(browser, saved.file, { ready: 'body', width: w, height: h });
      try {
        const p = o.page;
        await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
        const s = (await p.locator('#s1').boundingBox()) as { x: number; y: number; width: number; height: number };
        const b = (await bar(p).boundingBox()) as { y: number; height: number };
        expect(s.x + s.width).toBeLessThanOrEqual(w + 0.5);
        expect(s.y + s.height).toBeLessThanOrEqual(b.y + 0.5);
        expect(s.width / s.height).toBeCloseTo(16 / 9, 2);
        expect(b.y + b.height).toBeCloseTo(h, 0);
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await shot(p, `export-${w}`);
      } finally {
        await o.close();
      }
    });
  }

  test('ダーク：操作帯・スライドが、ダークで読める（OS の外観に追従）。外観のボタンは、操作帯と重ならない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', scheme: 'dark' });
    try {
      const p = o.page;
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
      const bg = await bar(p).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(Number(/\d+/.exec(bg)?.[0])).toBeLessThan(40);
      await expect(p.locator('#rk-theme')).toBeVisible();
      await shot(p, 'export-dark');
      // 外観のボタンで、ライトへ：操作帯も、ライトになる
      await p.locator('#rk-theme').click();
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'light');
      const bg2 = await bar(p).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(Number(/\d+/.exec(bg2)?.[0])).toBeGreaterThan(200);
    } finally {
      await o.close();
    }
  });

  test('OS の「視差効果を減らす」：入場の動きが付かない（`animation: none`）。標準では、新しく出る部品に、動きが付く', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const animOf = (p: Page): Promise<string> => p.locator('#b').evaluate((e) => getComputedStyle(e).animationName);
    const calm = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      await next(calm.page).click();
      await expect(count(calm.page)).toHaveText('1 / 3（段階 2/2）');
      expect(await animOf(calm.page)).toBe('none');
    } finally {
      await calm.close();
    }
    const full = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'no-preference' });
    try {
      await next(full.page).click();
      expect(await animOf(full.page)).toBe('rk-zoom');
      // 動きが終わると、印は外れる（残らない）
      await expect(full.page.locator('#b')).not.toHaveAttribute('data-rk-in', /.*/, { timeout: 5000 });
    } finally {
      await full.close();
    }
  });

  test('JavaScript なし：資料のまま（スライドが縦に並ぶ・操作帯は出ない）。通常のページと同じ読み方', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', js: false });
    try {
      const p = o.page;
      await expect(p.locator('html')).not.toHaveAttribute('data-rk-deck', /.*/);
      await expect(bar(p)).toBeHidden();
      expect(await shown(p)).toEqual(['s1', 's2', 's3']);
      expect(await hiddenSteps(p)).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('外へ出られない：資料自身のスクリプトが外へ出ようとしても、CSP が止める（外のサーバーへの要求 0・接続 0）。実行部は、外へ通信しない（動く）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    const evil = await startEvil();
    try {
      await openHtmlTopic(page, app, deck(`<pre id="res"></pre>${probe(evil.origin)}`), 'ex', '書き出しの見本');
      const saved = await download(page);
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
      try {
        const p = await ctx.newPage();
        await p.goto(`file://${saved.file}`);
        const res = await readRes(p);
        await p.waitForTimeout(1000);
        expect(evil.requests, '外のサーバーへの要求').toEqual([]);
        expect(evil.connections(), '外のサーバーへの TCP 接続').toBe(0);
        expect(new Set(res.viol)).toContain('connect-src');
        await next(p).click(); // 実行部は、動く
        await expect(count(p)).toHaveText('1 / 3（段階 2/2）');
      } finally {
        await ctx.close();
      }
    } finally {
      await evil.close();
    }
  });

  test('印刷：`page.pdf()` のページ数＝スライド数（1 スライド 1 ページ・1920×1080）。すべての段階が見える・操作帯・外観ボタン・解説は出ない。画面の表示（1 枚だけ）は、印刷の規則に影響されない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, deck(), 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await expect(count(p)).toHaveText('1 / 3（段階 1/2）');
      const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: true });
      const text = pdf.toString('latin1');
      const pages = (text.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
      expect(pages).toBe(3);
      if (SHOTS) fs.writeFileSync(`${SHOTS}/export-print.pdf`, pdf);
      // 1920×1080 px = 1440×810 pt
      const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
      expect(Number(box?.[1])).toBeCloseTo(1440, 0);
      expect(Number(box?.[2])).toBeCloseTo(810, 0);
      // 印刷の見た目（emulateMedia）：段階が見える・操作帯・外観ボタン・解説は出ない・スライドは 3 枚とも、1920×1080
      await p.emulateMedia({ media: 'print' });
      expect(await shown(p)).toEqual(['s1', 's2', 's3']);
      expect(await p.locator('#b').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
      expect(await p.locator('#b').evaluate((e) => getComputedStyle(e).visibility)).toBe('visible');
      await expect(bar(p)).toBeHidden();
      await expect(p.locator('#rk-theme')).toBeHidden();
      await expect(p.locator('#note')).toBeHidden();
      const sizes = await p.evaluate(() =>
        [...document.querySelectorAll('section.slide')].map((e) => [
          e.getBoundingClientRect().width,
          e.getBoundingClientRect().height,
        ]),
      );
      expect(sizes).toEqual([
        [1920, 1080],
        [1920, 1080],
        [1920, 1080],
      ]);
      await p.emulateMedia({ media: 'screen' });
      expect(await shown(p)).toEqual(['s1']);
    } finally {
      await o.close();
    }
  });

  test('スライドのないページの書き出しは、変わらない：実行部・<style id="rk-deck">・操作帯が、入らない。1 枚だけのページ・`data-no-deck` も同じ', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER, 'pg', '図解');
    const saved = await download(page);
    expect(saved.html).not.toContain('rk-deck');
    expect(saved.html).not.toContain(STANDALONE_DECK_SCRIPT);
  });
});

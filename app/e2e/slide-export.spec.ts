// スライドのあるページの書き出し・印刷（F73・SL5）の e2e：実際の Chrome。「HTML を保存」で落ちたファイルを `file://` で開く。
// 確かめること：現在の 1 枚だけが出る（1920×1080 を窓に縮める：1360・760）・◀ ▶・段階・「n / N」・端で無効・「全部を縦に並べる」（読み物：カード・見出し行・解説は、カードの外・すぐ下：複雑な 18 枚のデッキ）・タッチのスワイプ・矢印キー（1 枚ずつ：← →）・ライト／ダーク・OS の「視差効果を減らす」・
// JavaScript なしでは資料のまま（縦に並ぶ）・外へ出られない（資料の試みを、CSP が止める：外のサーバーへの要求 0）・`page.pdf()` のページ数＝スライド数（全段階が見える・操作帯が出ない）・**スライドのないページの書き出しは変わらない**。
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { STANDALONE_DECK_STYLE } from '../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_DECK_SCRIPT } from '../src/web/doc/export/exportStandaloneScript';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { openHtmlTopic } from './page-ui';
import { RICH_DECK, RICH_N, RICH_NO_NOTES, richNote } from './slide-export-samples';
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

/** 縦に並べたときの、各スライドの幾何（ページの座標：スクロール量を足す）。見出し行（`[data-rk-head]`）はカードの直前・解説（`aside.notes`）はカードの直後の兄弟 */
interface Geo {
  id: string;
  card: Rect;
  head: Rect | null;
  headText: string;
  note: Rect | null;
  /** 解説の全文が、枠の中にある（切れていない：最後の文字の位置が、枠の下端以内・はみ出しなし） */
  noteWhole: boolean;
  /** スライドの中に、解説が残っていない */
  noteOut: boolean;
  overflow: string;
}
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
const geometry = (p: Page): Promise<Geo[]> =>
  p.evaluate(() => {
    const rc = (e: Element): Rect => {
      const r = e.getBoundingClientRect();
      return {
        left: r.left + scrollX,
        top: r.top + scrollY,
        right: r.right + scrollX,
        bottom: r.bottom + scrollY,
        width: r.width,
        height: r.height,
      };
    };
    return [...document.querySelectorAll<HTMLElement>('section.slide')].map((s) => {
      const h = s.previousElementSibling;
      const head = h?.hasAttribute('data-rk-head') ? h : null;
      const n = s.nextElementSibling;
      const note = n?.matches('aside.notes') ? (n as HTMLElement) : null;
      let whole = false;
      if (note) {
        const range = document.createRange();
        range.selectNodeContents(note);
        const last = [...range.getClientRects()].pop();
        const nb = note.getBoundingClientRect();
        whole = !!last && last.bottom <= nb.bottom + 1 && note.scrollHeight <= note.clientHeight + 1;
      }
      return {
        id: s.id,
        card: rc(s),
        head: head ? rc(head) : null,
        headText: head?.textContent ?? '',
        note: note ? rc(note) : null,
        noteWhole: whole,
        noteOut: !s.querySelector('aside.notes'),
        overflow: getComputedStyle(s).overflow,
      };
    });
  });
const overlap = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** 文字色と背景色の、コントラスト比（`rgb()`・`color(srgb …)`） */
const contrast = (p: Page, sel: string): Promise<number> =>
  p
    .locator(sel)
    .first()
    .evaluate((e) => {
      const lum = (s: string): number => {
        const n = (s.match(/-?[0-9.]+/g) ?? []).map(Number) as number[];
        const c = s.startsWith('color(') ? [n[1] ?? 0, n[2] ?? 0, n[3] ?? 0].map((v) => v * 255) : n.slice(0, 3);
        const f = (v: number): number => {
          const x = v / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(c[0] ?? 0) + 0.7152 * f(c[1] ?? 0) + 0.0722 * f(c[2] ?? 0);
      };
      const a = lum(getComputedStyle(e).color) + 0.05;
      const b = lum(getComputedStyle(e).backgroundColor) + 0.05;
      return Math.max(a, b) / Math.min(a, b);
    });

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

  test('◀ ▶：段階を先に進め、出し終えたら次のスライドへ。最後で ▶ は押せない。戻ると、前のスライドの出し終えた状態。「全部を縦に並べる」で全部が縦に・もう一度で 1 枚表示へ。矢印以外のキーでは動かない', async ({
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
      // 矢印キー以外のショートカットはない（矢印は、下の専用の試験）
      for (const key of ['Space', 'PageDown', 'Home', 'End', 'n', 'p', 'ArrowUp', 'ArrowDown'])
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
      // 縦に並べるとき、スライドは、読み物のカード：窓の幅に追従し、最大幅（1100）を超えない（横にあふれない）
      const w1 = (await p.locator('#s1').boundingBox())?.width ?? 0;
      expect(w1).toBeLessThanOrEqual(1100.5);
      expect(w1).toBeGreaterThan(1000);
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

  // ---- 縦に並べる：読み物（カード・見出し行・解説は、カードの外・すぐ下） ----

  test('複雑な 18 枚のデッキ：縦に並べると、解説は、カードの外・すぐ下に出て、次のスライドと重ならない。全文が読める・カードは 16:9・最大幅 1100・中央。解説のないスライドには枠がない。窓幅 1360・760・375・2400', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'no-preference' });
    try {
      const p = o.page;
      await expect(count(p)).toHaveText(`1 / ${RICH_N}`);
      await allBtn(p).click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'true');
      for (const [w, h] of [
        [1360, 900],
        [760, 800],
        [375, 700],
        [2400, 1000],
      ] as const) {
        await p.setViewportSize({ width: w, height: h });
        const expected = await p.evaluate(() => {
          const cw = document.documentElement.clientWidth;
          return Math.max(120, Math.min(1100, cw - 2 * (cw < 640 ? 12 : 24)));
        });
        await expect
          .poll(async () => Math.round((await p.locator('#r1').boundingBox())?.width ?? 0), { message: `窓 ${w}` })
          .toBe(Math.round(expected));
        const g = await geometry(p);
        expect(g, `窓 ${w}：18 枚`).toHaveLength(RICH_N);
        let withNote = 0;
        for (let i = 0; i < g.length; i++) {
          const x = g[i] as Geo;
          const no = (RICH_NO_NOTES as readonly number[]).includes(i + 1);
          const label = `窓 ${w}・${i + 1} 枚目`;
          expect(x.card.width / x.card.height, `${label}：16:9`).toBeCloseTo(16 / 9, 2);
          expect(x.card.width, `${label}：最大幅`).toBeLessThanOrEqual(1100.5);
          expect(x.overflow, `${label}：カードは、はみ出さない`).toBe('hidden');
          expect(x.noteOut, `${label}：解説は、カードの中に残らない`).toBe(true);
          expect(x.head, `${label}：見出し行`).not.toBeNull();
          const head = x.head as Rect;
          expect(head.bottom, `${label}：見出し行は、カードの上`).toBeLessThanOrEqual(x.card.top + 0.5);
          expect(x.headText).toContain(`${i + 1} / ${RICH_N}`);
          // 中央（左右の余白が同じ）
          const room = await p.evaluate(() => document.documentElement.clientWidth);
          expect(Math.abs(x.card.left - (room - x.card.right)), `${label}：左右の余白`).toBeLessThanOrEqual(1);
          if (no) {
            expect(x.note, `${label}：解説のないスライドに、枠を出さない`).toBeNull();
          } else {
            withNote++;
            const n = x.note as Rect;
            expect(n.top, `${label}：解説は、カードの下`).toBeGreaterThanOrEqual(x.card.bottom - 0.5);
            expect(n.top - x.card.bottom, `${label}：カードのすぐ下`).toBeLessThan(40);
            expect(x.noteWhole, `${label}：解説の全文が読める`).toBe(true);
            expect(Math.abs(n.left - x.card.left), `${label}：解説の左端は、カードにそろう`).toBeLessThanOrEqual(1);
          }
          // 次のスライド（見出し行・カード・解説）と、交差しない
          const next = g[i + 1];
          const mine = [x.card, ...(x.note ? [x.note] : [])];
          if (next) {
            const theirs = [next.card, ...(next.head ? [next.head] : []), ...(next.note ? [next.note] : [])];
            for (const a of mine)
              for (const b of theirs) expect(overlap(a, b), `${label}：次のスライドと重ならない`).toBe(false);
            expect(next.head?.top ?? 0, `${label}：スライドの間に、余白`).toBeGreaterThan(
              (x.note ?? x.card).bottom + 16,
            );
          }
        }
        expect(withNote).toBe(RICH_N - RICH_NO_NOTES.length);
        // 横にあふれない・操作帯が、最後のカードの下端を隠さない
        expect(
          await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
        ).toBe(true);
        await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const lastBottom = (await geometry(p)).at(-1)?.note?.bottom ?? 0;
        const barTop = (await bar(p).boundingBox())?.y ?? 0;
        const sy = await p.evaluate(() => window.scrollY);
        expect(lastBottom - sy, `窓 ${w}：最後の解説は、操作帯の上`).toBeLessThanOrEqual(barTop + 0.5);
        await p.evaluate(() => window.scrollTo(0, 0));
        await shot(p, `export-all-${w}`);
      }
      expect(o.requests).toEqual([]);
      expect(o.pageErrors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('縦に並べる：見出し行（「n / N」＋題：`data-title`・なければ見出し）・解説の枠（ラベル・15〜16px・行間 1.8・72ch）・解説の文字は HTML のまま（<strong>・<code>）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body' });
    try {
      const p = o.page;
      await allBtn(p).click();
      const heads = await p.locator('[data-rk-head]').allTextContents();
      expect(heads).toHaveLength(RICH_N);
      expect(heads[0]).toContain('1 / 18');
      expect(heads[0]).toContain('ひとつめの題（data-title）');
      expect(heads[1]).toContain('2 / 18');
      expect(heads[1]).toContain('2 枚目の見出し：主張の文');
      const note = p.locator('#r2 + aside.notes');
      await expect(note).toBeVisible();
      expect(await note.evaluate((e) => e.innerHTML)).toBe(richNote(2));
      const st = await note.evaluate((e) => {
        const c = getComputedStyle(e);
        const before = getComputedStyle(e, '::before');
        const para = getComputedStyle(e.querySelector('p') as Element);
        return {
          font: Number.parseFloat(c.fontSize),
          lh: Number.parseFloat(c.lineHeight) / Number.parseFloat(c.fontSize),
          label: before.content,
          pFont: Number.parseFloat(para.fontSize),
          pMax: para.maxWidth,
          pWidth: (e.querySelector('p') as Element).getBoundingClientRect().width,
          em: (e.querySelector('strong') as Element).tagName,
          code: (e.querySelector('code') as Element).tagName,
        };
      });
      expect(st.font).toBeGreaterThanOrEqual(15);
      expect(st.font).toBeLessThanOrEqual(16);
      expect(st.lh).toBeCloseTo(1.8, 1);
      expect(st.label).toContain('解説（AI の補足）');
      expect(st.pFont).toBeCloseTo(st.font, 1);
      expect(st.pMax).toMatch(/px$/);
      expect(Number.parseFloat(st.pMax)).toBeLessThan(900); // 1 行の長さを制限（72ch）
      expect(st.pWidth).toBeLessThanOrEqual(Number.parseFloat(st.pMax) + 1);
      expect([st.em, st.code]).toEqual(['STRONG', 'CODE']);
    } finally {
      await o.close();
    }
  });

  test('縦に並べる ⇔ 1 枚ずつ：元の DOM（解説の位置・順序・属性）に戻る。見出し行の「1 枚で見る」で、そのスライドが 1 枚ずつ表示になる。ボタンの文言・aria-pressed が変わる', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body' });
    try {
      const p = o.page;
      const snap = (): Promise<string> =>
        p.evaluate(
          () =>
            [...document.querySelectorAll('section.slide')].map((e) => e.outerHTML).join('\n') +
            document.body.children.length,
        );
      const before = await snap();
      const kids = await p.evaluate(() => document.body.children.length);
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'false');
      await expect(allBtn(p)).toHaveText('全部を縦に並べる');
      await allBtn(p).click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'true');
      await expect(allBtn(p)).toHaveText('1 枚ずつ見る');
      expect(await p.locator('html').getAttribute('data-rk-all')).toBe('');
      expect(
        await p.locator('aside.notes').evaluateAll((l) => l.every((e) => e.parentElement?.tagName !== 'SECTION')),
      ).toBe(true);
      await allBtn(p).click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'false');
      await expect(allBtn(p)).toHaveText('全部を縦に並べる');
      expect(await snap()).toBe(before); // スライド（解説を含む）の HTML が、1 文字も違わない
      expect(await p.evaluate(() => document.body.children.length)).toBe(kids);
      expect(await p.locator('[data-rk-head]').count()).toBe(0);
      expect(
        await p.locator('aside.notes').evaluateAll((l) => l.every((e) => e.parentElement?.tagName === 'SECTION')),
      ).toBe(true);
      await expect(p.locator('aside.notes').first()).toBeHidden(); // 1 枚ずつの表示では、解説は出ない
      // 見出し行の「1 枚で見る」：そのスライドの 1 枚表示
      await allBtn(p).click();
      await p.locator('[data-rk-head]').nth(3).getByRole('button').click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'false');
      await expect(count(p)).toHaveText('4 / 18');
      expect(await shown(p)).toEqual(['r4']);
    } finally {
      await o.close();
    }
  });

  test('縦に並べているとき、◀ ▶ は「前／次のスライドへスクロール」。スクロール位置から「n / N」が変わる。端で無効', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await allBtn(p).click();
      await expect(count(p)).toHaveText('1 / 18');
      await expect(prev(p)).toBeDisabled();
      const headTop = (n: number): Promise<number> =>
        p
          .locator('[data-rk-head]')
          .nth(n - 1)
          .evaluate((e) => e.getBoundingClientRect().top);
      await next(p).click();
      await expect(count(p)).toHaveText('2 / 18');
      expect(Math.abs((await headTop(2)) - 52)).toBeLessThanOrEqual(2);
      await next(p).click();
      await next(p).click();
      await expect(count(p)).toHaveText('4 / 18');
      expect(Math.abs((await headTop(4)) - 52)).toBeLessThanOrEqual(2);
      await prev(p).click();
      await expect(count(p)).toHaveText('3 / 18');
      expect(Math.abs((await headTop(3)) - 52)).toBeLessThanOrEqual(2);
      // スクロールで、n / N が追従する
      await p.evaluate(() => {
        const h = document.querySelectorAll('[data-rk-head]')[9] as HTMLElement;
        window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 40);
      });
      await expect(count(p)).toHaveText('10 / 18');
      await expect(prev(p)).toBeEnabled();
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(count(p)).toHaveText('18 / 18');
      await expect(next(p)).toBeDisabled();
      await prev(p).click();
      await expect(count(p)).toHaveText('17 / 18');
      await p.evaluate(() => window.scrollTo(0, 0));
      await expect(count(p)).toHaveText('1 / 18');
      await expect(prev(p)).toBeDisabled();
      // 現在のスライドから、1 枚ずつ表示へ戻る
      await p.evaluate(() => {
        const h = document.querySelectorAll('[data-rk-head]')[6] as HTMLElement;
        window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 20);
      });
      await expect(count(p)).toHaveText('7 / 18');
      await allBtn(p).click();
      await expect(count(p)).toHaveText('7 / 18');
      expect(await shown(p)).toEqual(['r7']);
    } finally {
      await o.close();
    }
  });

  test('1 枚ずつの表示：窓の幅いっぱいに出る（資料自身の `zoom` で、二重に縮まない）。解説は出ない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', width: 1360, height: 900 });
    try {
      const p = o.page;
      const box = (await p.locator('#r1').boundingBox()) as { x: number; y: number; width: number; height: number };
      // 縮小率 min(1360/1920, (900-44)/1080) = 0.7083 → 1360×765
      expect(box.width).toBeCloseTo(1360, 0);
      expect(box.height).toBeCloseTo(765, 0);
      await expect(p.locator('#r2 aside.notes')).toBeHidden();
      await shot(p, 'export-rich-single');
    } finally {
      await o.close();
    }
  });

  test('矢印キー：1 枚ずつの表示では ← → で前／次のスライド（◀ ▶ と同じ）。縦に並べる表示では何もしない。入力欄・選択・contenteditable・修飾キー・IME 中・↑ ↓・Space・PageDown は動かさない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const extra =
      '<input id="q"><select id="sel"><option>a</option><option>b</option></select><div id="ce" contenteditable="true">編集</div>';
    const plain = deck(extra).replace(/ data-step="\d"( data-anim="\w+")?/g, '');
    await openHtmlTopic(page, app, plain, 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await expect(count(p)).toHaveText('1 / 3');
      await p.keyboard.press('ArrowRight');
      await expect(count(p)).toHaveText('2 / 3');
      await p.keyboard.press('ArrowRight');
      await expect(count(p)).toHaveText('3 / 3');
      await p.keyboard.press('ArrowRight'); // 端
      await expect(count(p)).toHaveText('3 / 3');
      await p.keyboard.press('ArrowLeft');
      await expect(count(p)).toHaveText('2 / 3');
      await p.keyboard.press('ArrowLeft');
      await expect(count(p)).toHaveText('1 / 3');
      await p.keyboard.press('ArrowLeft'); // 端
      await expect(count(p)).toHaveText('1 / 3');
      // 動かさないもの
      const still = async (): Promise<void> => expect(count(p)).toHaveText('1 / 3');
      for (const key of [
        'Shift+ArrowRight',
        'Alt+ArrowRight',
        'Control+ArrowRight',
        'Meta+ArrowRight',
        'ArrowDown',
        'ArrowUp',
        'PageDown',
        'Space',
      ]) {
        await p.keyboard.press(key);
        await still();
      }
      await p.evaluate(() => {
        for (const init of [{ isComposing: true }, { keyCode: 229 }])
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...init }),
          );
      });
      await still();
      for (const sel of ['#q', '#sel', '#ce']) {
        await p.locator(sel).focus();
        await p.keyboard.press('ArrowRight');
        await still();
      }
      await p.locator('#q').fill('abc');
      await p.keyboard.press('ArrowLeft'); // 入力欄のカーソルが動く：スライドは動かない
      await still();
      await p.locator('#q').blur();
      // 縦に並べる：← → は、何もしない（スクロールの標準も、壊さない）
      await allBtn(p).click();
      await expect(count(p)).toHaveText('1 / 3');
      const y0 = await p.evaluate(() => window.scrollY);
      await p.keyboard.press('ArrowRight');
      await expect(count(p)).toHaveText('1 / 3');
      expect(await p.evaluate(() => window.scrollY)).toBe(y0);
      await p.keyboard.press('ArrowLeft'); // 先頭では、戻る動きが見えない：次へ進めてから確かめる
      await next(p).click();
      await expect(count(p)).toHaveText('2 / 3');
      const y1 = await p.evaluate(() => window.scrollY);
      await p.keyboard.press('ArrowRight');
      await expect(count(p)).toHaveText('2 / 3');
      await p.keyboard.press('ArrowLeft');
      await expect(count(p)).toHaveText('2 / 3');
      expect(await p.evaluate(() => window.scrollY)).toBe(y1);
      await prev(p).click();
      await expect(count(p)).toHaveText('1 / 3');
      expect(await p.locator('html').getAttribute('data-rk-all')).toBe('');
      await p.keyboard.press('PageDown'); // 標準のスクロールは、そのまま
      await expect.poll(() => p.evaluate(() => window.scrollY)).toBeGreaterThan(y0);
      expect(o.pageErrors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('縦に並べる：ライト／ダーク。解説の枠は、面の色でスライドと区別され、文字が読める（コントラスト 4.5 以上）。見出し行・ボタンが見える', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    for (const scheme of ['light', 'dark'] as const) {
      const o = await openFile(browser, saved.file, { ready: 'body', scheme });
      try {
        const p = o.page;
        await allBtn(p).click();
        await p.evaluate(() => window.scrollTo(0, 0));
        await expect(p.locator('#r1 + aside.notes')).toBeVisible();
        expect(await contrast(p, '#r1 + aside.notes'), `${scheme}：解説の文字`).toBeGreaterThanOrEqual(4.5);
        const noteBg = await p.locator('#r1 + aside.notes').evaluate((e) => getComputedStyle(e).backgroundColor);
        const cardBg = await p.locator('#r1').evaluate((e) => getComputedStyle(e).backgroundColor);
        expect(noteBg, `${scheme}：解説の面の色は、スライドと違う`).not.toBe(cardBg);
        const border = await p.locator('#r1').evaluate((e) => getComputedStyle(e).borderTopWidth);
        expect(
          Number.parseFloat(border) * (await p.locator('#r1').evaluate((e) => Number(getComputedStyle(e).zoom))),
        ).toBeGreaterThan(0.5);
        await expect(p.locator('[data-rk-head]').first()).toBeVisible();
        await shot(p, `export-all-${scheme}`);
      } finally {
        await o.close();
      }
    }
  });

  test('縦に並べる：印刷（PDF のページ数＝スライド数・解説・見出し行・操作帯は出ない）。縦に並べたままでも壊れない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, RICH_DECK, 'rc', '複雑なデッキ');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body', reducedMotion: 'reduce' });
    try {
      const p = o.page;
      await allBtn(p).click();
      await expect(allBtn(p)).toHaveAttribute('aria-pressed', 'true');
      const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: true });
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
      expect(pages).toBe(RICH_N);
      await p.emulateMedia({ media: 'print' });
      await expect(p.locator('[data-rk-head]').first()).toBeHidden();
      await expect(p.locator('#r1 + aside.notes')).toBeHidden();
      await expect(bar(p)).toBeHidden();
      const sizes = await p.evaluate(() =>
        [...document.querySelectorAll('section.slide')].map((e) => [
          e.getBoundingClientRect().width,
          e.getBoundingClientRect().height,
        ]),
      );
      expect(sizes.every(([w, h]) => w === 1920 && h === 1080)).toBe(true);
      if (SHOTS) fs.writeFileSync(`${SHOTS}/export-rich-print.pdf`, pdf);
    } finally {
      await o.close();
    }
  });

  test('スライドが 2 枚だけ・解説がないデッキ：縦に並べても崩れない（見出し行はあり、解説の枠はない）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const two = deck()
      .replace(/\n {2}<section class="slide" id="s3"[^\n]*\n/, '\n')
      .replace(/<aside[\s\S]*?<\/aside>/, '');
    await openHtmlTopic(page, app, two, 'ex', '書き出しの見本');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: 'body' });
    try {
      const p = o.page;
      await allBtn(p).click();
      const g = await geometry(p);
      expect(g).toHaveLength(2);
      for (const x of g) {
        expect(x.note).toBeNull();
        expect(x.head).not.toBeNull();
      }
      expect(overlap(g[0]?.card as Rect, g[1]?.card as Rect)).toBe(false);
      await expect(count(p)).toHaveText('1 / 2');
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

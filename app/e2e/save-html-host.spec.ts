// 書き出した HTML の、ホストのスクリプト（定数の 1 つだけ：`exportScript.ts`）の e2e：実際の Chrome で、書き出したファイルを `file://` で開く。
// (A) 枠の自動の高さが、状態の切り替え・窓の幅の変更に追従する（下の余白・枠の中のスクロールが出ない）・偽の知らせ（枠以外の source・巨大な高さ）で壊れない
// (B) ライト／ダークの切り替えボタン：本文・表・コード・図・数式・アラート・枠の中・ボタンが、どちらでも AA・OS の設定との組み合わせ・リロードで保たれる・キーボード・印刷で隠れる
// (C) 安全：スクリプトは定数の 1 つだけ・外への通信 0（ホストのスクリプトからも、止まる）・CSP 違反 0・枠から外へ出られない 6 種は、引き続き止まる。資料は作り物。
import type { Frame, Locator, Page } from '@playwright/test';
import { HOST_SCRIPT } from '../src/web/doc/export/exportScript';
import { contrastOf, download, EXPECTED_BLOCKED, openFile, removeSaved, seed } from './export-helpers';
import { expect, test } from './fixtures';
import { decodePng } from './samples';

test.afterAll(removeSaved);

/** 書き出した文書の枠（文書の順：0＝固定の高さ・探りの枠／1＝自動の高さ／2＝状態で高さが変わる枠） */
const framesOf = (p: Page): Frame[] => p.frames().filter((f) => f !== p.mainFrame());
const hostFrame = (p: Page, i: number): Locator => p.locator('#article iframe').nth(i);

/** 枠の中身の下端（`body` の下端＋下の余白：橋が測るものと同じ）。高さの追従の、正解 */
const contentBottom = (f: Frame): Promise<number> =>
  f.evaluate(() =>
    Math.ceil(
      document.body.getBoundingClientRect().bottom +
        scrollY +
        (parseFloat(getComputedStyle(document.body).marginBottom) || 0),
    ),
  );
/** 枠の中の、縦スクロールの量（出ない：0） */
const innerScroll = (f: Frame): Promise<number> =>
  f.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
const heightAttr = async (p: Page, i: number): Promise<number> => Number(await hostFrame(p, i).getAttribute('height'));

/** 枠の高さが、中身の下端に合う（余白・枠の中のスクロールがない）まで待つ。許す差は、数 px */
async function expectFits(p: Page, i: number, where: string): Promise<void> {
  const f = framesOf(p)[i] as Frame;
  await expect
    .poll(async () => Math.abs((await heightAttr(p, i)) - (await contentBottom(f))), {
      message: where,
      timeout: 10_000,
    })
    .toBeLessThanOrEqual(6);
  expect(await innerScroll(f), `${where}：枠の中のスクロール`).toBeLessThanOrEqual(1);
}

async function exported(
  page: Page,
  app: Parameters<typeof seed>[1],
  browser: Parameters<typeof openFile>[0],
  o: Parameters<typeof openFile>[2] = {},
) {
  await seed(page, app, false);
  const saved = await download(page);
  const opened = await openFile(browser, saved.file, o);
  return { saved, ...opened };
}

test.describe('(A) 枠の自動の高さ：状態の切り替え・窓の幅の変更に追従する', () => {
  for (const width of [1360, 420]) {
    test(`窓 ${width}：増やす・減らすで、枠の高さが追従する（下の余白・枠の中のスクロールがない）`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(120_000);
      const o = await exported(page, app, browser, { width });
      const p = o.page;
      const f = framesOf(p)[2] as Frame;
      await hostFrame(p, 2).scrollIntoViewIfNeeded();
      await expectFits(p, 2, `${width}：最初`);
      const h0 = await heightAttr(p, 2);
      // 増やす（高くなる）
      await expect(async () => {
        await f.locator('#grow').click({ timeout: 2000 });
        expect(await heightAttr(p, 2)).toBeGreaterThan(h0 + 100);
      }).toPass({ timeout: 20_000 });
      await expectFits(p, 2, `${width}：増やしたあと`);
      const h1 = await heightAttr(p, 2);
      // 減らす（低くなる：下に余白が残らない）
      await expect(async () => {
        await f.locator('#shrink').click({ timeout: 2000 });
        expect(await heightAttr(p, 2)).toBeLessThan(h1 - 100);
      }).toPass({ timeout: 20_000 });
      await expectFits(p, 2, `${width}：減らしたあと`);
      expect(o.requests).toEqual([]);
      await o.close();
    });
  }

  test('窓の幅を変えると（折り返しが変わる）、枠の高さが追従する：1360 → 420 → 1360', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser, { width: 1360 });
    const p = o.page;
    await hostFrame(p, 2).scrollIntoViewIfNeeded();
    await expectFits(p, 2, '1360');
    const wide = await heightAttr(p, 2);
    await p.setViewportSize({ width: 420, height: 900 });
    await expectFits(p, 2, '420');
    expect(await heightAttr(p, 2)).toBeGreaterThan(wide); // 狭いと、文が折り返して、高くなる
    await p.setViewportSize({ width: 1360, height: 900 });
    await expectFits(p, 2, '1360 に戻す');
    expect(await heightAttr(p, 2)).toBeLessThanOrEqual(wide + 6);
    await o.close();
  });

  test('偽の知らせでは、壊れない：枠でない窓（この文書）・別の枠から・固定の高さの枠・巨大・NaN・負・文字・形の違う知らせ。巨大な値は、上限（画面の枠と同じ）に丸める', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser);
    const p = o.page;
    await hostFrame(p, 2).scrollIntoViewIfNeeded();
    await expectFits(p, 2, '最初');
    await expectFits(p, 1, '最初（もう 1 つの自動の枠）'); // どの枠も、落ち着いてから、基準を取る
    const before = [await heightAttr(p, 0), await heightAttr(p, 1), await heightAttr(p, 2)];
    // 枠でない窓（この文書自身）からの知らせ：無視
    await p.evaluate(() => {
      window.postMessage({ __rikai: 1, type: 'resize', height: 5000 }, '*');
      window.postMessage({ __rikai: 1, type: 'resize', height: 130 }, '*');
    });
    // 枠の中から：自分の枠だけが変わる。値の検査（NaN・負・文字・null・形違い）は、無視
    const [fixed, auto, dyn] = framesOf(p) as [Frame, Frame, Frame];
    await dyn.evaluate(() => {
      for (const h of [Number.NaN, -10, 0, '999', null, Number.POSITIVE_INFINITY])
        parent.postMessage({ __rikai: 1, type: 'resize', height: h }, '*');
      parent.postMessage({ __rikai: 2, type: 'resize', height: 999 }, '*');
      parent.postMessage({ type: 'resize', height: 999 }, '*');
      parent.postMessage('resize', '*');
    });
    await fixed.evaluate(() => parent.postMessage({ __rikai: 1, type: 'resize', height: 900 }, '*')); // 固定の高さの枠：無視
    await p.waitForTimeout(600);
    expect([await heightAttr(p, 0), await heightAttr(p, 1), await heightAttr(p, 2)]).toEqual(before);
    // 巨大な高さ（自動の枠が送る）：上限に丸める。別の枠は、変わらない
    await auto.evaluate(() => parent.postMessage({ __rikai: 1, type: 'resize', height: 1e12 }, '*'));
    await expect.poll(() => heightAttr(p, 1)).toBe(2400);
    expect([await heightAttr(p, 0), await heightAttr(p, 2)]).toEqual([before[0], before[2]]);
    // 小さい値は、下限（120）に丸める
    await auto.evaluate(() => parent.postMessage({ __rikai: 1, type: 'resize', height: 3 }, '*'));
    await expect.poll(() => heightAttr(p, 1)).toBe(120);
    // 枠は、壊れていない：枠の中の UI が、操作できる
    await expect(async () => {
      await dyn.locator('#grow').click({ timeout: 2000 });
      expect(await heightAttr(p, 2)).toBeGreaterThan(before[2] as number);
    }).toPass({ timeout: 20_000 });
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });
});

// ---- (B) 外観 ----

/** 図（Mermaid・draw.io）の、見えている方の、画素：地（いちばん多い色）と、いちばん離れた色（文字・線）のコントラスト・地の明るさ */
async function diagramPixels(loc: Locator): Promise<{ bgLum: number; contrast: number }> {
  const img = decodePng(await loc.screenshot());
  const lum = ([r, g, b]: number[]): number => {
    const f = (v: number): number => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const counts = new Map<string, number>();
  for (let y = 0; y < img.h; y += 2)
    for (let x = 0; x < img.w; x += 2) {
      const k = img.at(x, y).slice(0, 3).join(',');
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  const [bgKey] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] as [string, number];
  const bg = bgKey.split(',').map(Number);
  let contrast = 1;
  for (const k of counts.keys()) {
    const a = lum(bg);
    const b = lum(k.split(',').map(Number));
    contrast = Math.max(contrast, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
  }
  return { bgLum: lum(bg), contrast };
}

const themeBtn = (p: Page): Locator => p.getByRole('button', { name: 'ライトとダークを切り替える' });

/** 画面の状態（`data-theme`・背景・どちらの図が見えているか・太陽／月） */
const state = (p: Page) =>
  p.evaluate(() => {
    const vis = (e: Element): boolean => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none';
    return {
      attr: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
      light: [...document.querySelectorAll('.rk-light')].every(vis),
      dark: [...document.querySelectorAll('.rk-dark')].every(vis),
      sun: vis(document.querySelector('.rk-sun') as Element),
      moon: vis(document.querySelector('.rk-moon') as Element),
    };
  });

/** 枠（画面の配色への対応を示す枠：`<meta name="color-scheme">`）の中の、地と文字のコントラスト。`#note`・ボタン */
const frameContrast = (f: Frame) =>
  f.evaluate(() => {
    const parse = (s: string): number[] => {
      const n = (s.match(/-?[0-9.]+/g) || []).map(Number);
      return s.startsWith('color(')
        ? [(n[1] as number) * 255, (n[2] as number) * 255, (n[3] as number) * 255]
        : n.slice(0, 3);
    };
    const lum = ([r, g, b]: number[]): number => {
      const q = (v: number): number => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * q(r as number) + 0.7152 * q(g as number) + 0.0722 * q(b as number);
    };
    const ratio = (fg: string, bg: string): number => {
      const a = lum(parse(fg));
      const b = lum(parse(bg));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const bg = getComputedStyle(document.body).backgroundColor;
    const note = document.getElementById('note') as HTMLElement;
    const btn = document.getElementById('grow') as HTMLElement;
    const btnCs = getComputedStyle(btn);
    return {
      bg,
      note: Math.round(ratio(getComputedStyle(note).color, bg) * 100) / 100,
      button: Math.round(ratio(btnCs.color, btnCs.backgroundColor) * 100) / 100,
    };
  });

test.describe('(B) ライト／ダークの切り替え', () => {
  for (const [os, other] of [
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const) {
    test(`OS が ${os}：既定は ${os}。ボタンで ${other}・もう一度で ${os}。本文・表・コード・アラート・図・数式・枠の中・ボタンが、どちらも AA（4.5:1）`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(150_000);
      const o = await exported(page, app, browser, { scheme: os });
      const p = o.page;
      const check = async (mode: 'light' | 'dark', via: string): Promise<void> => {
        const s = await state(p);
        const dark = mode === 'dark';
        expect(s.bg, `${via}：背景`).toBe(dark ? 'rgb(9, 9, 11)' : 'rgb(255, 255, 255)');
        expect([s.light, s.dark], `${via}：図は、${mode} 用だけ`).toEqual([!dark, dark]);
        expect([s.sun, s.moon], `${via}：太陽／月`).toEqual([!dark, dark]);
        // 本文（段落・リンク・表・コード・見出し・アラート・代わりの文字）
        const { min, worst } = await contrastOf(p);
        expect(min, `${via}：本文の AA（最低は ${worst}）`).toBeGreaterThanOrEqual(4.5);
        // ボタン自身
        const btn = await themeBtn(p).evaluate((e) => {
          const parse = (s: string): number[] => (s.match(/-?[0-9.]+/g) || []).map(Number);
          const lum = ([r, g, b]: number[]): number => {
            const q = (v: number): number => {
              const c = v / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * q(r as number) + 0.7152 * q(g as number) + 0.0722 * q(b as number);
          };
          const cs = getComputedStyle(e);
          const a = lum(parse(cs.color));
          const b = lum(parse(cs.backgroundColor));
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        expect(btn, `${via}：ボタンの AA`).toBeGreaterThanOrEqual(4.5);
        // 数式（文字の色が、本文の色：KaTeX は、currentColor）
        const math = await p.locator('#article .math-block .katex').evaluate((e) => getComputedStyle(e).color);
        expect(math, `${via}：数式の色`).toBe(dark ? 'rgb(250, 250, 250)' : 'rgb(24, 24, 27)');
        // 図（見えている方）：地の明るさが、いまの外観・文字・線が読める
        for (const sel of ['#article .mermaid-block:not(.mermaid-error)', '#article .drawio-block']) {
          const vis = p.locator(`${sel}:visible`).first();
          await vis.scrollIntoViewIfNeeded();
          const d = await diagramPixels(vis);
          expect(d.bgLum > 0.5, `${via}：${sel} の地は ${mode}`).toBe(!dark);
          expect(d.contrast, `${via}：${sel} の文字・線のコントラスト`).toBeGreaterThanOrEqual(4.5);
        }
        // 枠の中：画面の配色への対応を示す枠（2 つ）は、いまの外観。示さない従来の枠（0 番）は、常にライト
        const [legacy, auto, dyn] = framesOf(p) as [Frame, Frame, Frame];
        for (const fr of [auto, dyn]) {
          await expect
            .poll(() => fr.evaluate(() => getComputedStyle(document.body).backgroundColor), {
              message: `${via}：枠の地`,
            })
            .toBe(dark ? 'rgb(9, 9, 11)' : 'rgb(255, 255, 255)');
        }
        const c = await frameContrast(dyn);
        expect(c.note, `${via}：枠の中の文字`).toBeGreaterThanOrEqual(4.5);
        expect(c.button, `${via}：枠の中のボタン`).toBeGreaterThanOrEqual(4.5);
        expect(await legacy.evaluate(() => getComputedStyle(document.body).backgroundColor)).toMatch(
          /^(rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\))$/,
        );
        expect(await hostFrame(p, 0).getAttribute('data-mode')).toBe('light');
      };
      await check(os, `OS が ${os}（既定）`);
      expect((await state(p)).attr).toBeNull(); // 既定は、OS の設定に従う（属性なし）
      await themeBtn(p).click();
      expect((await state(p)).attr).toBe(other);
      await check(other, `ボタンで ${other}`);
      await themeBtn(p).click();
      expect((await state(p)).attr).toBe(os);
      await check(os, `もう一度で ${os}`);
      expect(o.requests).toEqual([]);
      expect(o.errors).toEqual([]);
      expect(o.pageErrors).toEqual([]);
      await o.close();
    });
  }

  test('選びは、リロードで保たれる（localStorage）。ほかの書き出しにも効く（同じキー）。使えない環境（保存に失敗）でも、切り替えは動く', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser, { scheme: 'light' });
    const p = o.page;
    await themeBtn(p).click();
    expect((await state(p)).attr).toBe('dark');
    await p.reload();
    await p.locator('#article').waitFor();
    expect((await state(p)).attr).toBe('dark'); // 描く前に付く（スクリプトは head）
    expect((await state(p)).bg).toBe('rgb(9, 9, 11)');
    // 枠にも、リロードのあと、伝わる（読み込み後に送り直す）
    await expect
      .poll(() => (framesOf(p)[2] as Frame).evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(9, 9, 11)');
    await themeBtn(p).click();
    await p.reload();
    await p.locator('#article').waitFor();
    expect((await state(p)).attr).toBe('light');
    // 保存できない環境（localStorage が例外）
    const ctx2 = await browser.newContext({ colorScheme: 'light' });
    await ctx2.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('denied');
        },
      });
    });
    const p2 = await ctx2.newPage();
    const errors: string[] = [];
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(`file://${o.page.url().replace('file://', '')}`);
    await p2.locator('#article').waitFor();
    await themeBtn(p2).click();
    expect((await state(p2)).attr).toBe('dark');
    expect(errors).toEqual([]);
    await ctx2.close();
    await o.close();
  });

  test('キーボード：Tab で、先頭の操作に届く・Enter・Space で切り替わる・フォーカスの輪がある。押す場所は 32×32px 以上・右上に固定（スクロールしても動かない）。aria-label・title', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser, { scheme: 'light' });
    const p = o.page;
    const btn = themeBtn(p);
    await expect(btn).toHaveAttribute('title', 'ライトとダークを切り替える');
    // 先頭から Tab：本文へ移動（目次があるとき）・目次のボタン・外観のボタン。外観のボタンへ届くまで
    for (let i = 0; i < 4 && !(await btn.evaluate((e) => e === document.activeElement)); i++)
      await p.keyboard.press('Tab');
    await expect(btn).toBeFocused();
    const ring = await btn.evaluate((e) => {
      const cs = getComputedStyle(e);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
    });
    expect(ring.style).toBe('solid');
    expect(ring.width).toBeGreaterThanOrEqual(2);
    await p.keyboard.press('Enter');
    expect((await state(p)).attr).toBe('dark');
    await p.keyboard.press('Space');
    expect((await state(p)).attr).toBe('light');
    const box = await btn.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(32);
    expect(box?.height).toBeGreaterThanOrEqual(32);
    const vp = p.viewportSize() as { width: number; height: number };
    expect(Math.round(vp.width - ((box?.x ?? 0) + (box?.width ?? 0)))).toBe(12);
    expect(Math.round(box?.y ?? -1)).toBe(12);
    await p.evaluate(() => window.scrollTo(0, 1200));
    const moved = await btn.boundingBox();
    expect([moved?.x, moved?.y]).toEqual([box?.x, box?.y]);
    await o.close();
  });

  test('印刷では、ボタンが隠れる（@media print）。画面では出ている', async ({ page, app, browser }) => {
    const o = await exported(page, app, browser);
    const p = o.page;
    await expect(themeBtn(p)).toBeVisible();
    await p.emulateMedia({ media: 'print' });
    await expect(themeBtn(p)).toBeHidden();
    await p.emulateMedia({ media: 'screen' });
    await expect(themeBtn(p)).toBeVisible();
    await o.close();
  });

  test('狭い窓（420・760）でも、ボタンは本文に重ならない（本文の上の余白の分）', async ({ page, app, browser }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser);
    const p = o.page;
    for (const width of [1360, 760, 420]) {
      await p.setViewportSize({ width, height: 900 });
      const b = (await themeBtn(p).boundingBox()) as { y: number; height: number };
      const h1 = (await p.locator('#article h1').boundingBox()) as { y: number };
      expect(h1.y, `${width}：見出しは、ボタンの下`).toBeGreaterThanOrEqual(b.y + b.height);
    }
    await o.close();
  });
});

// ---- (C) 安全 ----

test.describe('(C) ホストのスクリプトを足しても：安全は、そのまま', () => {
  test('スクリプトは定数の 1 つだけ・外への要求 0・CSP 違反 0・ページエラー 0。ホストの文書から、fetch・画像・WebSocket・sendBeacon を試しても、止まる（CSP）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser);
    const p = o.page;
    await p.waitForTimeout(500);
    expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.textContent))).toEqual([HOST_SCRIPT]);
    expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.getAttributeNames().length))).toEqual([0]);
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors, 'CSP 違反・読み込みエラー（枠の中の試みを除く）').toEqual([]);
    expect(o.pageErrors).toEqual([]);
    // ホストの文書の中から（スクリプトが、あるとして）外へ出ようとする：すべて、CSP が止める（違反の記録は、この試みのもの）
    const origin = app.origin;
    const tried = await p.evaluate(async (origin) => {
      const r: Record<string, string> = {};
      try {
        await fetch(`${origin}/host-fetch`);
        r.fetch = 'LEAK';
      } catch {
        r.fetch = 'blocked';
      }
      r.img = await new Promise<string>((resolve) => {
        const i = new Image();
        i.onload = () => resolve('LEAK');
        i.onerror = () => resolve('blocked');
        i.src = `${origin}/host-img`;
      });
      try {
        const ws = new WebSocket(`${origin.replace('http', 'ws')}/host-ws`);
        r.ws = await new Promise<string>((resolve) => {
          ws.onopen = () => resolve('LEAK');
          ws.onerror = () => resolve('blocked');
          ws.onclose = () => resolve('blocked');
        });
      } catch {
        r.ws = 'blocked';
      }
      try {
        // 戻り値は、「送る列に入れた」だけ（CSP は、送る時に止める）。実際に出たかは、下の「外への要求 0」と、違反の記録で確かめる
        r.beacon = navigator.sendBeacon(`${origin}/host-beacon`, 'x') ? 'queued' : 'blocked';
      } catch {
        r.beacon = 'blocked';
      }
      try {
        const x = new XMLHttpRequest();
        x.open('GET', `${origin}/host-xhr`);
        r.xhr = await new Promise<string>((resolve) => {
          x.onload = () => resolve('LEAK');
          x.onerror = () => resolve('blocked');
          x.send();
        });
      } catch {
        r.xhr = 'blocked';
      }
      return r;
    }, origin);
    expect(tried).toEqual({ fetch: 'blocked', img: 'blocked', ws: 'blocked', beacon: 'queued', xhr: 'blocked' });
    await p.waitForTimeout(500);
    expect(o.requests, '試みのあとも、外への要求は 0（sendBeacon も、出ない）').toEqual([]);
    // 違反の記録（CSP が止めた）：試みの種類ごとに、ある
    for (const what of ['host-fetch', 'host-img', 'host-ws', 'host-beacon', 'host-xhr'])
      expect(
        o.errors.some((e) => e.includes(what) || e.includes('connect-src')),
        `${what} は、CSP が止めた`,
      ).toBe(true);
    expect(
      o.errors.some((e) => /host-beacon/.test(e)),
      'sendBeacon：CSP の違反の記録',
    ).toBe(true);
    await o.close();
  });

  test('枠から外へ出られない 6 種（fetch・xhr・img・parentDoc・top・open）は、引き続き blocked。ボタンで外観を切り替えたあとも', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await exported(page, app, browser);
    const p = o.page;
    await themeBtn(p).click();
    const first = framesOf(p)[0] as Frame;
    await expect(first.locator('#probe')).toHaveAttribute('data-result', /.+/);
    const result = JSON.parse((await first.locator('#probe').getAttribute('data-result')) as string);
    expect(result).toEqual({
      fetch: 'blocked',
      xhr: 'blocked',
      img: 'blocked',
      parentDoc: 'blocked',
      top: 'blocked',
      open: 'blocked',
    });
    expect(await p.title()).not.toBe('pwn');
    expect(p.url().startsWith('file://')).toBe(true);
    expect(o.requests).toEqual([]);
    expect(o.errors.filter((e) => !EXPECTED_BLOCKED.some((re) => re.test(e)))).toEqual([]);
    await o.close();
  });
});

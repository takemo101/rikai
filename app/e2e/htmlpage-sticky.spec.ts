// 完全な HTML のページ（`rikai new --html`）の、上のバー（`.pagebar`：幅・外観・要素を選ぶ）は、スクロールしても、本文の容器（`#docscroll`）の上端に張りついている（固定）。実際の Chrome・本物の枠（iframe）・本物のマウスで確かめる。資料は、作り物。
// 確かめること：下までスクロールしても、バーが容器の上端に見える（版が 2 つのときは、上の `docbar` の下端）・高さは変わらない（折り返さない：1360／760／375・案内文が出ても）・
// 下の方で「要素を選ぶ」を押して、要素を選べる（poll に anchor.sel）・幅・外観を切り替えられる（スクロールの位置は、そのまま）・
// 目次の見出し・カードを押すと、動かした先が、バーの下（隠れない）・コメントの外枠・番号の丸が、バーに重ならない（バーの下に潜る）・入口のバー（「コメント」）が、バーに隠れない・範囲を選べる（上端付近から。選んでいる間も、バーは押せる）。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickUntilPicked, dragBox, fillAndAdd, settled, submitAll, ui } from './ui';

/** 14 の節（それぞれ 560px 以上）の長いページ。約 9,000px。各節：見出し `#h<n>`・段落 `#p<n>`・カード `#c<n>`・ボタン `#g<n>` */
const SECTIONS = 14;
const PAGE = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>長いページ</title>',
  '<style>body{margin:0;font:16px/1.7 sans-serif;color:var(--color-ink);background:var(--color-bg)}main{padding:16px}section{min-height:560px;margin:0 0 40px}.card{border:1px solid #888;border-radius:8px;padding:12px;margin:12px 0}</style>',
  '</head><body><main>',
  '<h1 id="top">長いページの先頭</h1>',
  ...Array.from(
    { length: SECTIONS },
    (_, i) =>
      `<section id="s${i + 1}"><h2 id="h${i + 1}">第 ${i + 1} 節の見出し</h2><p id="p${i + 1}">第 ${i + 1} 節の本文です。ここに説明が入ります。</p><div class="card" id="c${i + 1}">第 ${i + 1} 節のカード</div><button id="g${i + 1}">試す ${i + 1}</button></section>`,
  ),
  '</main></body></html>',
].join('\n');

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const inner = (page: Page) => page.frameLocator('#article iframe.appframe');
const bar = (page: Page): Locator => page.locator('#article .pagebar');
const pickBtn = (page: Page): Locator => page.locator('#article .pagebar button[data-pick]');
const toc = (page: Page): Locator => page.getByRole('navigation', { name: 'この資料の見出し' });
const blkMarks = (page: Page, cls = ''): Locator => page.locator(`#article .pgmarks .pgmk.pgblk${cls}`);

interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function openLong(
  page: Page,
  app: { cli(a: string[], s?: string): Promise<{ code: number; stdout: string }> },
  html = PAGE,
) {
  const made = await app.cli(['new', 'lg', '--html', '--title', '長い'], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, '#/lg/root');
  await expect(page.locator('#top-title')).toHaveText('長い');
  await articleFrame(page).waitFor();
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/);
  await expect(bar(page)).toBeVisible();
  await page.waitForTimeout(700); // 文字の索引（page-doc）が届き、位置づけが済むまで
}

/** 枠の中の要素の矩形（画面の座標）。枠の左上 ＋ 座標 × 縮小率。`firstLine`：文字の、最初の行の矩形（動かす先は、文の最初の行：枠が返す位置） */
async function rectOf(page: Page, selector: string, firstLine = false): Promise<R> {
  const f = articleFrame(page);
  const b = await f.boundingBox();
  if (!b) throw new Error('枠が見えません');
  const w = await f.evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  const k = w ? b.width / w : 1;
  const r = await inner(page)
    .locator(selector)
    .evaluate((e, line) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const q = line ? (range.getClientRects()[0] ?? e.getBoundingClientRect()) : e.getBoundingClientRect();
      return { x: q.left, y: q.top, w: q.width, h: q.height };
    }, firstLine);
  return { x: b.x + r.x * k, y: b.y + r.y * k, w: r.w * k, h: r.h * k };
}

const scrollTopOf = (page: Page): Promise<number> => page.locator('#docscroll').evaluate((e) => e.scrollTop);

/** 本文を、直接（滑らかにでなく）スクロールする */
async function scrollDoc(page: Page, y: number | 'end'): Promise<void> {
  await page.locator('#docscroll').evaluate((e, to) => {
    e.scrollTop = to === 'end' ? e.scrollHeight : to;
  }, y);
  await page.waitForTimeout(250);
}

/** 枠の中の要素の上端が、本文の容器の上端から `offset`（px）の所に来るよう、本文をスクロールする */
async function scrollElementTo(page: Page, selector: string, offset: number): Promise<void> {
  const r = await rectOf(page, selector);
  const sc = await page.locator('#docscroll').boundingBox();
  await page.locator('#docscroll').evaluate(
    (e, dy) => {
      e.scrollTop += dy;
    },
    r.y - ((sc?.y ?? 0) + offset),
  );
  await page.waitForTimeout(300);
}

/** 本物のマウスで、要素の中央を押す（Playwright の `click` は、押す前に、要素を見える所へスクロールしようとする：バーが、すでに見えているかを確かめるには、実際のマウスで） */
async function mouseClick(page: Page, loc: Locator): Promise<void> {
  const b = await loc.boundingBox();
  if (!b) throw new Error('要素が見えません');
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

const intersects = (a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** バーが、本文の容器の上端に張りついている（2px 以内）・高さが一定 */
async function expectBarPinned(page: Page): Promise<void> {
  const b = await bar(page).boundingBox();
  const sc = await page.locator('#docscroll').boundingBox();
  expect(b && sc && Math.abs(b.y - sc.y) <= 2, `バー ${b?.y} と 容器 ${sc?.y}`).toBe(true);
}

test.describe('完全な HTML のページ：上のバーの固定', () => {
  for (const [vw, vh] of [
    [1360, 900],
    [760, 900],
    [375, 800],
  ] as const) {
    test(`${vw}px：下までスクロールしても、バーは容器の上端に見える。高さは一定で（折り返さない）、窓の高さの 6% 以下。要素を選ぶ案内文が出ても、高さも枠の位置も変わらない`, async ({
      page,
      app,
    }) => {
      await page.setViewportSize({ width: vw, height: vh });
      await openLong(page, app);
      const u = ui(page);
      const h0 = (await bar(page).boundingBox())?.height ?? 0;
      expect(h0).toBeGreaterThan(0);
      expect(h0 / vh).toBeLessThanOrEqual(0.06);
      expect(await bar(page).evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
      expect(await bar(page).evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true); // 縦に、あふれない
      for (const y of [600, 3000, 'end'] as const) {
        await scrollDoc(page, y);
        await expectBarPinned(page);
        expect((await bar(page).boundingBox())?.height).toBe(h0);
        // 全部のボタンが、1 行に並ぶ（バーの縦の範囲の中）
        const bb = await bar(page).boundingBox();
        for (const b of await bar(page).locator('button').all()) {
          const r = await b.boundingBox();
          expect(r && bb && r.y >= bb.y - 1 && r.y + r.height <= bb.y + bb.height + 1).toBe(true);
        }
        // バーが、本文の上に重なる：本文の上端のバーの位置を、押せる（要素が、バーに覆われても、バー自身が押せる）
        const c = await bar(page).boundingBox();
        const top = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x as number, y as number)?.closest('.pagebar') !== null,
          [(c?.x ?? 0) + 4, (c?.y ?? 0) + 4],
        );
        expect(top).toBe(true);
      }
      // 案内文：同じ行の中。バーの高さも、枠の位置も変わらない
      await scrollDoc(page, 0);
      await bar(page).evaluate((e) => {
        e.scrollLeft = e.scrollWidth; // 狭いとき（バーが横にスクロールする）は、「要素を選ぶ」が見える所まで
      });
      const f0 = (await articleFrame(page).boundingBox())?.y;
      await mouseClick(page, pickBtn(page).first());
      await expect(pickBtn(page).first()).toHaveAttribute('aria-pressed', 'true');
      await expect(bar(page).locator('.apppick')).toContainText('要素を押してください');
      expect((await bar(page).boundingBox())?.height).toBe(h0);
      expect((await articleFrame(page).boundingBox())?.y).toBe(f0);
      await mouseClick(page, pickBtn(page).first()); // 中止
      await expect(pickBtn(page).first()).toHaveAttribute('aria-pressed', 'false');
      expect(await u.docscroll.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    });
  }

  test('版が 2 つ（上の docbar が出る）：バーは、docbar の下端（本文の容器の上端）に張りつく。docbar は固定のまま', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    await app.apply(
      { revisions: [{ page: 'root', html: PAGE.replace('長いページの先頭', '長いページの先頭（改）') }] },
      { topic: 'lg' },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(articleFrame(page)).toBeVisible();
    await page.waitForTimeout(900);
    await scrollDoc(page, 4000);
    const d = await ui(page).docbar.boundingBox();
    const b = await bar(page).boundingBox();
    expect(d && b && Math.abs(b.y - (d.y + d.height)) <= 2, `docbar 下端 ${d && d.y + d.height}・バー ${b?.y}`).toBe(
      true,
    );
    await expectBarPinned(page);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：バーの地は、不透明（下を通る枠の中身が、透けない）。上端に張りつく`, async ({ page, app }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openLong(page, app);
      await scrollDoc(page, 3000);
      const bg = await bar(page).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(bg).toMatch(/^rgb\(/); // rgba(…, 0) でない
      await expectBarPinned(page);
    });
  }

  test('下の方で「要素を選ぶ」を押して、要素を選べる（スクロールで動かずに、押せる）。poll に anchor.sel', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    await scrollElementTo(page, '#g12', 400);
    const before = await scrollTopOf(page);
    expect(before).toBeGreaterThan(5000);
    await mouseClick(page, pickBtn(page));
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
    expect(Math.abs((await scrollTopOf(page)) - before)).toBeLessThanOrEqual(1); // 押しても、本文は動かない
    await clickUntilPicked(inner(page).locator('#g12'), u.composer);
    await fillAndAdd(page, '下の方のボタン');
    await submitAll(page);
    const round = await app.nextRound('lg');
    expect(round.items[0].anchor.sel).toBe('button#g12');
  });

  test('幅・外観：下の方で切り替えられる。本文のスクロール位置は、そのまま（px）：枠の高さが変わっても、バーは上端に張りついたまま', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openLong(page, app);
    await scrollDoc(page, 4000);
    const f = articleFrame(page);
    for (const w of [768, 375, 1280]) {
      await mouseClick(page, bar(page).locator(`button[data-width="${w}"]`));
      await expect(f).toHaveCSS('width', `${w}px`);
      expect(await scrollTopOf(page)).toBe(4000);
      await expectBarPinned(page);
    }
    await mouseClick(page, bar(page).locator('button[data-width="auto"]'));
    const mode = await f.getAttribute('data-mode');
    await mouseClick(page, bar(page).locator('button[data-frame-mode]'));
    await expect(f).toHaveAttribute('data-mode', mode === 'dark' ? 'light' : 'dark');
    expect(await scrollTopOf(page)).toBe(4000);
  });

  // 1360：上の余白 32px。「20px」：狭い窓（〜900px）の上の余白（バーの高さ 31px より浅い：余白の下ではなく、バーの下にそろえる）。左の目次は、狭い窓では隠れるので、広い窓で、上の余白だけを、狭い窓の値にする
  for (const pad of [32, 20]) {
    test(`上の余白 ${pad}px：目次の見出しを押すと、見出しは、バーの下（隠れず・2px 以内）に来る`, async ({
      page,
      app,
    }) => {
      await openLong(page, app);
      await page.addStyleTag({ content: `#docscroll { --doc-pad-t: ${pad}px; padding-top: ${pad}px; }` });
      for (const n of [9, 3, 14, 6]) {
        await toc(page)
          .locator('.toc-item', { hasText: `第 ${n} 節の見出し` })
          .click();
        await page.waitForTimeout(500);
        const h = await rectOf(page, `#h${n}`);
        const b = await bar(page).boundingBox();
        const bottom = (b?.y ?? 0) + (b?.height ?? 0);
        // 見出しの上端 ≒ バーの下端（2px 以内）。ただし、いちばん下までスクロールして、それ以上は上がらないとき（最後の節）は、バーの下にあること
        const atEnd = await page
          .locator('#docscroll')
          .evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 1);
        expect(h.y, `第 ${n} 節：見出し ${h.y}・バーの下端 ${bottom}`).toBeGreaterThanOrEqual(bottom - 2);
        if (!atEnd) expect(h.y).toBeLessThanOrEqual(bottom + 2);
        await expectBarPinned(page);
      }
    });
  }

  test('カードを押すと、その位置が、本文の見える範囲（バーの下〜下端）の中央に来る。バーの下に隠れない', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    await scrollElementTo(page, '#c11', 300);
    await mouseClick(page, pickBtn(page));
    await clickUntilPicked(inner(page).locator('#c11'), u.composer);
    await fillAndAdd(page, '11 番のカード');
    await expect(u.threads).toHaveCount(1);
    await scrollDoc(page, 0);
    await u.threads.first().locator('.th-head').click();
    await expect
      .poll(
        async () => {
          const r = await rectOf(page, '#c11');
          const sc = await page.locator('#docscroll').boundingBox();
          const b = await bar(page).boundingBox();
          const top = (b?.y ?? 0) + (b?.height ?? 0);
          const mid = top + ((sc?.y ?? 0) + (sc?.height ?? 0) - top) / 2;
          return Math.abs(r.y + r.h / 2 - mid) <= 3 && r.y >= top;
        },
        { timeout: 8000 },
      )
      .toBe(true);
  });

  test('要確認の「本文で見る」：候補の文が、本文の見える範囲（バーの下〜下端）の中央に来る。バーの下に隠れない', async ({
    page,
    app,
  }) => {
    const FULL = '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。';
    const REVIEW = '認証ミドルウェアは、リクエストのトークンを確認してから、ハンドラーへ渡す。';
    const src = (s: string): string => PAGE.replace('第 12 節の本文です。ここに説明が入ります。', s);
    await openLong(page, app, src(FULL));
    const u = ui(page);
    await scrollElementTo(page, '#p12', 300);
    const r = await rectOf(page, '#p12');
    const y = r.y + 14;
    await page.mouse.move(r.x + 1, y);
    await page.mouse.down();
    await page.mouse.move(r.x + 300, y, { steps: 6 });
    await page.mouse.move(r.x + 560, y, { steps: 6 });
    await page.mouse.up();
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await fillAndAdd(page, '12 節の文');
    await submitAll(page);
    await app.apply({ revisions: [{ page: 'root', html: src(REVIEW) }] }, { topic: 'lg' });
    await expect(page.locator('#docbar')).toContainText('v2');
    await expect(page.locator('.follow-note.review')).toBeVisible({ timeout: 15_000 });
    await scrollDoc(page, 0);
    await page.locator('.follow-note.review button', { hasText: '本文で見る' }).first().click();
    await expect
      .poll(
        async () => {
          const p = await rectOf(page, '#p12', true);
          const sc = await page.locator('#docscroll').boundingBox();
          const b = await bar(page).boundingBox();
          const top = (b?.y ?? 0) + (b?.height ?? 0);
          const mid = top + ((sc?.y ?? 0) + (sc?.height ?? 0) - top) / 2;
          return Math.abs(p.y + p.h / 2 - mid) <= 4 && p.y >= top;
        },
        { timeout: 8000 },
      )
      .toBe(true);
  });

  test('上端付近のコメント：外枠・番号の丸が、バーの上に重ならない（バーの下に潜る）。丸は、バーの左の余白にある', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    await scrollElementTo(page, '#c3', 300);
    await mouseClick(page, pickBtn(page));
    await clickUntilPicked(inner(page).locator('#c3'), u.composer);
    await fillAndAdd(page, '3 番のカード');
    await expect(blkMarks(page)).toHaveCount(1);
    // カードの上半分が、バーの下に隠れる位置へ：上端が、バーの中ほど
    await scrollElementTo(page, '#c3', 12);
    await expect
      .poll(
        async () =>
          (await rectOf(page, '#c3')).y <
          (await bar(page)
            .boundingBox()
            .then((b) => (b?.y ?? 0) + (b?.height ?? 0))),
      )
      .toBe(true);
    const b = await bar(page).boundingBox();
    const mk = await blkMarks(page).first().boundingBox();
    expect(b && mk && intersects(b, mk), '外枠が、バーに重なる位置（検査の前提）').toBe(true);
    // バーの帯の中の、外枠と重なる点を押す：先頭に来るのは、バー（外枠でない）
    const hit = await page.evaluate(
      ([bx, by, bw, bh, mx, my, mw, mh]) => {
        const x = Math.max(bx, mx) + Math.min(bw, mw) / 4;
        const y = Math.max(by, my) + 2;
        const e = document.elementFromPoint(x, y);
        return {
          pagebar: !!e?.closest('.pagebar'),
          mark: !!e?.closest('.pgmarks'),
          y,
          bottom: by + bh,
          mbottom: my + mh,
        };
      },
      [b?.x ?? 0, b?.y ?? 0, b?.width ?? 0, b?.height ?? 0, mk?.x ?? 0, mk?.y ?? 0, mk?.width ?? 0, mk?.height ?? 0],
    );
    expect(hit.pagebar).toBe(true);
    expect(hit.mark).toBe(false);
    // 描画の順（層）：外枠は、バーより下
    const z = await page.evaluate(() => {
      const mark = document.querySelector('#article .pgmarks');
      const pb = document.querySelector('#article .pagebar');
      return {
        mark: Number(mark ? getComputedStyle(mark).zIndex : 0),
        bar: Number(pb ? getComputedStyle(pb).zIndex : 0),
        regsel: 3,
      };
    });
    expect(z.bar).toBeGreaterThan(z.mark);
    expect(z.bar).toBeGreaterThan(z.regsel);
    // 丸：バーの左の余白（バーと重ならない）
    const badge = await u.bno.first().boundingBox();
    expect(badge && b && !intersects(badge, b)).toBe(true);
  });

  test('関連の線：対象が、バーの下に隠れたら、線を引かない（バーの上に、線が出ない）。バーの下に出れば、引く', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    for (const id of ['c4', 'c8']) {
      await scrollElementTo(page, `#${id}`, 300);
      await mouseClick(page, pickBtn(page));
      await clickUntilPicked(inner(page).locator(`#${id}`), u.composer);
      await fillAndAdd(page, `${id} のカード`);
    }
    await expect(u.threads).toHaveCount(2);
    const t4 = await u.threads.nth(0).evaluate((e) => (e as HTMLElement).dataset.tid ?? '');
    const line = (tid: string): Locator => page.locator(`#links g[data-tid="${tid}"]`);
    // c8 を選んだまま、c4 の中央が、バーの帯の中に来る位置へ：c4（選んでいない）の線は、引かない
    await scrollElementTo(page, '#c4', -10);
    await expect
      .poll(async () => (await rectOf(page, '#c4')).y + (await rectOf(page, '#c4')).h / 2)
      .toBeLessThan(((await page.locator('#docscroll').boundingBox())?.y ?? 0) + 31);
    await expect(line(t4)).toHaveCount(0);
    // バーの下に出れば、引く
    await scrollElementTo(page, '#c4', 120);
    await expect(line(t4)).toHaveCount(1);
  });

  test('選んだ文の入口のバー（「コメント」）が、上端のバーに隠れない・重ならない（バーのすぐ下の文でも）', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    await scrollElementTo(page, '#p5', 40); // 段落の上端が、バーの下端のすぐ下
    const r = await rectOf(page, '#p5');
    // 段落の文字を、本物のマウスでドラッグして選ぶ（文の左端 → 右へ）
    const y = r.y + 14;
    await page.mouse.move(r.x + 2, y);
    await page.mouse.down();
    await page.mouse.move(r.x + 200, y, { steps: 6 });
    await page.mouse.up();
    await expect(u.actbar).toBeVisible();
    const a = await u.actbar.boundingBox();
    const b = await bar(page).boundingBox();
    expect(a && b && !intersects(a, b), `入口 ${JSON.stringify(a)}・バー ${JSON.stringify(b)}`).toBe(true);
    await u.actComment.click();
    await expect(u.composer).toBeVisible();
  });

  test('範囲を選ぶ（上端付近から）：バーのすぐ下から、枠の中をドラッグして選べる。選んでいる間も、バーは押せる（範囲の重ねより上）', async ({
    page,
    app,
  }) => {
    await openLong(page, app);
    const u = ui(page);
    await scrollElementTo(page, '#c2', 50);
    const r = await rectOf(page, '#c2');
    await u.regbtn.click();
    await expect(u.regsel).toBeVisible();
    // 選んでいる間、バーの上のほうの点を押すと、先頭に来るのは、バー（範囲の重ねでない）
    const b = await bar(page).boundingBox();
    const top = await page.evaluate(
      ([x, y]) => {
        const e = document.elementFromPoint(x as number, y as number);
        return { pagebar: !!e?.closest('.pagebar'), regsel: e?.id === 'regsel' };
      },
      [(b?.x ?? 0) + (b?.width ?? 0) - 30, (b?.y ?? 0) + 15],
    );
    expect(top).toEqual({ pagebar: true, regsel: false });
    await dragBox(page, { x: r.x + 10, y: r.y + 4 }, { x: r.x + 200, y: r.y + r.h - 4 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    const pending = u.badges.locator('.regionbox.pending');
    await expect(pending).toBeVisible();
    const pb = await pending.boundingBox();
    expect(pb && b && !intersects(pb, b), '範囲の枠が、バーに重ならない').toBe(true);
    // 範囲を選んでいる間に、バーの「要素を選ぶ」を押すと、範囲の選択は止まる（同時に ON にしない）
    await fillAndAdd(page, '範囲');
    await u.regbtn.click();
    await expect(u.regsel).toBeVisible();
    await mouseClick(page, pickBtn(page));
    await expect(u.regsel).toBeHidden();
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
  });

  test('Markdown のページには、バーが出ない。目次の見出しは、従来どおり、上の余白（32px）の下にそろう', async ({
    page,
    app,
  }) => {
    const md = [
      '# 題',
      '',
      ...Array.from({ length: 12 }, (_, i) => `## 節${i + 1}\n\n${'本文です。'.repeat(80)}\n`),
    ].join('\n');
    await app.switchTopic(page, 'mdp', '平文', md);
    await expect(page.locator('.pagebar')).toHaveCount(0);
    await toc(page).locator('.toc-item', { hasText: '節8' }).click();
    await page.waitForTimeout(500);
    const h = await ui(page).article.locator('h2', { hasText: '節8' }).boundingBox();
    const sc = await ui(page).docscroll.boundingBox();
    expect(h && sc && Math.abs(h.y - (sc.y + 32)) <= 2, `見出し ${h?.y}・容器 ${sc?.y}`).toBe(true);
  });
});

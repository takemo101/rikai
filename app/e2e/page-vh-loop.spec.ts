// 完全な HTML のページの、`100vh` の循環：枠の高さを中身に合わせる（自動の高さ）と、`100vh`・`min-height: 100vh` が枠の高さを参照して、枠が伸び続け（上限 30000px）、中身が真っ白になっていた。
// 橋が循環を検出したら、枠を「本文の見える高さ（− 上のバー）」に固定する：`100vh` が窓の高さに解決され、スライドは、枠の中をスクロールして見る（`htmlpage/pageFit.ts`・`server/appframe-bridge.ts`）。
// 実際の Chrome・本物の隔離した枠・本物のマウスで確かめる。資料は、作り物（AI が書くのと同じ作り方：`var(--color-*)`）。
// 確かめること：枠が窓の高さ（±バー）で、スライド 1 が見える（真っ白でない）・枠の中をスクロールすると、スライド 2〜4 が見える・スクロール後に、文を選んでコメント（選択・番号の丸・強調が、枠の中のスクロールに追従）・
// 目次の見出しを押すと、その節へスクロール・窓の大きさ（1360→760→375）・幅ボタンの縮小・ダーク・循環でないページは自動の高さのまま・循環でなくなったら固定を解く・版を並べて比べる。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { EXPLAINER, noDeck, SLIDES } from './page-samples';
import {
  articleFrame,
  type Box,
  calm,
  dragInFrame,
  frameRect,
  innerFrame,
  locateSettled,
  openHtml,
  shot,
  textRects,
  toc,
  wheelFrame,
} from './page-ui';
import { readPng } from './png';
import { fillAndAdd, selectCard, stableBox, submitAll, ui } from './ui';

/** 4 つの節（それぞれ `height: 100vh`）。各節：見出し `#h<n>`・文 `#p<n>`。`snap`：`scroll-snap`（資料が書く：AI がよく書く）。`minOnly`：`min-height: 100vh` だけ */
const slidesVh = (snap: boolean, minOnly = false): string =>
  [
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>全画面のスライド</title>',
    `<style>*{box-sizing:border-box}${snap ? 'html{scroll-snap-type:y mandatory}' : ''}body{margin:0;font:16px/1.7 sans-serif;background:var(--color-bg);color:var(--color-ink)}`,
    `.slide{${minOnly ? '' : 'height:100vh;'}min-height:100vh;${snap ? 'scroll-snap-align:start;' : ''}display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;padding:0 8vw;text-align:center}`,
    '.slide:nth-child(even){background:var(--color-surface)}h1{font-size:40px;margin:0}</style></head><body data-no-deck>',
    ...[1, 2, 3, 4].map(
      (n) =>
        `<section class="slide" id="s${n}"><h1 id="h${n}">全画面 ${n}</h1><p id="p${n}">第 ${n} 節の本文です。</p></section>`,
    ),
    '</body></html>',
  ].join('\n');

/** ボタンで、`100vh` の最小を、付ける・外す資料（循環になる・ならない）。外すと、中身は、枠より低い */
const TOGGLE = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>切り替え</title>',
  '<style>body{margin:0;font:16px/1.7 sans-serif;background:var(--color-bg);color:var(--color-ink)}.loop .slide{min-height:100vh}.slide{padding:16px}</style></head><body data-no-deck>',
  '<button id="tg" type="button">切り替え</button><div id="root" class="loop">',
  '<section class="slide"><h1 id="h1">一つ目</h1><p>本文です。</p></section><section class="slide"><h1 id="h2">二つ目</h1><p>本文です。</p></section>',
  '</div><script>document.getElementById("tg").onclick=function(){document.getElementById("root").classList.toggle("loop")}</script></body></html>',
].join('\n');

interface Metrics {
  /** 枠の高さの属性（枠の座標） */
  attr: number;
  /** 枠の、画面の高さ */
  shown: number;
  fit: string | null;
  /** 本文の容器の、見える高さ・スクロールできる高さ */
  clientH: number;
  scrollH: number;
  /** 上のバーの高さ */
  bar: number;
  frameBottom: number;
  scrollerBottom: number;
}

const metrics = (page: Page): Promise<Metrics> =>
  page.evaluate(() => {
    const f = document.querySelector('#article iframe.appframe') as HTMLIFrameElement;
    const sc = document.getElementById('docscroll') as HTMLElement;
    const bar = document.querySelector('#article .pagebar') as HTMLElement;
    const fr = f.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    return {
      attr: Number(f.getAttribute('height')),
      shown: fr.height,
      fit: f.getAttribute('data-fit'),
      clientH: sc.clientHeight,
      scrollH: sc.scrollHeight,
      bar: bar.offsetHeight,
      frameBottom: fr.bottom,
      scrollerBottom: sr.top + sc.clientHeight,
    };
  });

/** 枠が、本文の見える高さ（− バー）に固定されている：高さ・位置が、容器にぴったり収まり、容器自身は、スクロールしない */
async function expectFitted(page: Page): Promise<Metrics> {
  await expect
    .poll(
      async () => {
        const m = await metrics(page);
        return m.fit === 'window' && Math.abs(m.shown - (m.clientH - m.bar)) <= 2;
      },
      { timeout: 8000 },
    )
    .toBe(true);
  await locateSettled(page); // 目次・枠の位置が、固定した高さのものになるまで
  const m = await metrics(page);
  expect(m.scrollH, '本文の容器は、スクロールしない（枠の中が、スクロールする）').toBeLessThanOrEqual(m.clientH + 1);
  expect(Math.abs(m.frameBottom - m.scrollerBottom), '枠の下端が、容器の下端').toBeLessThanOrEqual(2);
  return m;
}

/** 枠の中の文書の、スクロールの量・窓の高さ・文書の高さ */
const frameScroll = (page: Page): Promise<{ y: number; h: number; doc: number; overflow: string }> =>
  innerFrame(page).evaluate(() => ({
    y: Math.round(scrollY),
    h: innerHeight,
    doc: document.documentElement.scrollHeight,
    overflow: getComputedStyle(document.documentElement).overflowY,
  }));

/** 枠の画面の部分が、真っ白でない：色の種類が、いくつかある（背景・節の地・文字） */
async function notBlank(page: Page, frame: Locator = articleFrame(page)): Promise<boolean> {
  const b = await frame.boundingBox();
  if (!b) return false;
  const png = readPng(
    await page.screenshot({ clip: { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, 700) } }),
  );
  const seen = new Set<string>();
  for (let y = 0; y < png.height; y += 5) for (let x = 0; x < png.width; x += 5) seen.add(png.pixel(x, y).join(','));
  return seen.size >= 3;
}

/** 本文の番号の丸が、`b`（文の矩形）の高さに重なる（2px 以内） */
function overlapsRow(badge: { y: number; height: number } | null, b: Box | undefined): boolean {
  if (!badge || !b) return false;
  return badge.y <= b.bottom + 2 && badge.y + badge.height >= b.top - 2;
}

test.describe('100vh の循環：枠を、窓の高さに固定する', () => {
  test.use({ viewport: { width: 1360, height: 900 } });

  test('4 つの 100vh の節：枠は、窓の高さ（− バー）で、スライド 1 が見える。真っ白でない。本文の容器は、スクロールしない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    const m = await expectFitted(page);
    expect(m.shown, '枠は、30000px にならない').toBeLessThan(m.clientH);
    const s = await frameScroll(page);
    expect(s.h, '枠の窓の高さ＝枠の高さ').toBe(m.attr);
    expect(s.doc, '文書の高さ＝4 つの節').toBeGreaterThanOrEqual(4 * s.h);
    expect(s.overflow).toBe('auto');
    const h1 = await frameRect(page, '#h1');
    expect(h1.y).toBeGreaterThan(0);
    expect(h1.y + h1.h).toBeLessThan(s.h);
    expect(await notBlank(page), '真っ白でない').toBe(true);
    await expect(page.locator('#article .pagebar')).toBeVisible();
    await shot(page, 'vh-1360-slide1');
  });

  test('枠の中を、ホイールでスクロールすると、スライド 2〜4 が見える（節は、窓の高さ）', async ({ page, app }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    const m = await expectFitted(page);
    for (const n of [2, 3, 4]) {
      await wheelFrame(page, 1);
      const r = await frameRect(page, `#s${n}`);
      expect(Math.abs(r.y), `スライド ${n} の上端が、枠の上端`).toBeLessThanOrEqual(2);
      expect(Math.abs(r.h - m.attr), '節の高さ＝窓の高さ').toBeLessThanOrEqual(1);
      expect(await notBlank(page)).toBe(true);
    }
    const s = await frameScroll(page);
    expect(s.y).toBeGreaterThan(2.5 * s.h);
    expect((await metrics(page)).scrollH, '本文の容器は、動かない').toBeLessThanOrEqual(m.clientH + 1);
  });

  test('scroll-snap のない min-height だけの節でも、固定される。スクロールして、全部読める', async ({ page, app }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(false, true), 'vh', '全画面');
    await expectFitted(page);
    await innerFrame(page).evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await calm(async () => (await frameScroll(page)).y, 100); // 末尾まで動いて、止まるまで
    const r = await frameRect(page, '#h4');
    const s = await frameScroll(page);
    expect(r.y).toBeGreaterThan(0);
    expect(r.y).toBeLessThan(s.h);
  });

  test('スクロールしたあとに、文を選んでコメント：入口のバー・番号の丸・強調が、文の位置に重なる（2px 以内）。枠の中を動かすと、丸は、文に追従する。カードを押すと、枠の中の文へ動く', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    const m0 = await expectFitted(page);
    await wheelFrame(page, 2); // スライド 3
    const u = ui(page);
    const rs = await dragInFrame(page, '第 3 節の本文です。', false);
    const first = rs[0];
    if (!first) throw new Error('矩形がありません');
    await expect(u.actbar).toBeVisible();
    const ab = await u.actbar.boundingBox();
    expect(Math.abs((ab?.y ?? 0) + (ab?.height ?? 0) - first.top), '選んだ文の上（−38px 付近）').toBeLessThan(60);
    await u.actComment.click();
    await expect(u.composer).toBeVisible();
    await fillAndAdd(page, '三枚目の指摘');
    await expect(u.bno).toHaveCount(1);
    await expect
      .poll(async () => overlapsRow(await u.bno.first().boundingBox(), first), {
        message: '番号の丸が、文の行に重なる',
      })
      .toBe(true);
    // 強調（枠の中）：選んだ文
    const lit = await innerFrame(page).evaluate(() =>
      [...(CSS.highlights.get('rk-active') ?? []), ...(CSS.highlights.get('rk-live') ?? [])].map((r) => String(r)),
    );
    expect(lit.join('')).toContain('第 3 節の本文です。');
    await submitAll(page);
    expect(JSON.stringify(await app.poll('vh'))).toContain('第 3 節の本文です。');
    // 枠の中を、スライド 2 へ戻す：文は、枠の外へ出る：丸は、出さない（見えない所を指さない）
    await innerFrame(page).evaluate(() => document.getElementById('s2')?.scrollIntoView());
    await expect(u.bno).toHaveCount(0, { timeout: 5000 });
    // スライド 3 へ戻す：丸が、文に追従して戻る
    await innerFrame(page).evaluate(() => document.getElementById('s3')?.scrollIntoView());
    await expect(u.bno).toHaveCount(1, { timeout: 5000 });
    await expect
      .poll(async () =>
        overlapsRow(await u.bno.first().boundingBox(), (await textRects(page, '第 3 節の本文です。', false))[0]),
      )
      .toBe(true);
    // 右のカードを押すと、枠の中の文へスクロールする（本文の容器は、動かない）
    await innerFrame(page).evaluate(() => document.getElementById('s1')?.scrollIntoView());
    await expect(u.bno).toHaveCount(0, { timeout: 5000 });
    await selectCard(u.threads.first());
    await expect
      .poll(async () => Math.abs((await frameRect(page, '#p3')).y - (await frameScroll(page)).h / 2), { timeout: 6000 })
      .toBeLessThan(80);
    await expect(u.bno).toHaveCount(1, { timeout: 5000 });
    expect((await metrics(page)).scrollH).toBeLessThanOrEqual(m0.clientH + 1);
  });

  test('目次の見出し（全画面 1〜4）を押すと、その節へ、枠の中がスクロールする。読んでいる見出しが追従する', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(false), 'vh', '全画面');
    const m = await expectFitted(page);
    const nav = toc(page);
    for (const n of [3, 2, 4, 1]) {
      await nav.getByRole('button', { name: `全画面 ${n}` }).click();
      if (n !== 4) {
        // 見出しの上端が、枠の上端（バーの下）にそろう（資料が scroll-snap を書いていないので、節の上端ではない）
        await expect
          .poll(async () => Math.abs((await frameRect(page, `#h${n}`)).y), { timeout: 5000 })
          .toBeLessThanOrEqual(4);
      } else {
        // 末尾の見出しは、節の中ほどにある：文書の端まで動く（それ以上は、動かせない）
        await expect
          .poll(
            async () => {
              const f = await frameScroll(page);
              return f.doc - f.h - f.y;
            },
            { timeout: 5000 },
          )
          .toBeLessThanOrEqual(1);
      }
      await expect(nav.getByRole('button', { name: `全画面 ${n}` })).toHaveAttribute('aria-current', 'location', {
        timeout: 5000,
      });
    }
    expect((await metrics(page)).scrollH, '本文の容器は、動かない').toBeLessThanOrEqual(m.clientH + 1);
    // ホイールで動かしても、読んでいる見出しが追従する（押した見出しに、留まらない）
    await wheelFrame(page, 2);
    await expect(nav.getByRole('button', { name: '全画面 3' })).toHaveAttribute('aria-current', 'location', {
      timeout: 5000,
    });
  });

  test('窓の大きさを変える（1360 → 760 → 375・高さ）：固定の高さが、追従する', async ({ page, app }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    await expectFitted(page);
    for (const [w, h] of [
      [760, 800],
      [375, 700],
      [1360, 640],
      [1360, 900],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      const m = await expectFitted(page);
      expect(await notBlank(page), `${w}x${h}`).toBe(true);
      expect((await frameScroll(page)).h, `${w}x${h}：窓の高さ＝枠の高さ`).toBe(m.attr);
    }
  });

  test('幅ボタン（1280・375）：枠は縮小して見える。縮小後の高さが、見える高さに収まる。自動へ戻すと、元の高さ', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    await expectFitted(page);
    for (const label of ['1280', '375', 'auto']) {
      const button = page.locator(`#article .pagebar button[data-width="${label}"]`);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await stableBox(articleFrame(page)); // 縮小・拡大のあと、枠の位置が落ち着くまで
      await expectFitted(page);
      expect(await notBlank(page), label).toBe(true);
    }
  });

  test('ダーク：スライドが見える', async ({ page, app }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    await expectFitted(page);
    const f = articleFrame(page);
    const mode = await f.getAttribute('data-mode');
    await page
      .locator('#article .pagebar')
      .getByRole('button', { name: /ライト|ダーク/ })
      .first()
      .click();
    await expect(f).toHaveAttribute('data-mode', mode === 'dark' ? 'light' : 'dark');
    await expectFitted(page);
    expect(await notBlank(page)).toBe(true);
  });

  test('循環でないページは、自動の高さのまま：aspect-ratio のスライド・説明ページ', async ({ page, app }) => {
    await app.open(page);
    for (const [slug, html] of [
      ['ex', EXPLAINER],
      ['sl', noDeck(SLIDES)],
    ] as const) {
      await openHtml(page, app, html, slug, `図 ${slug}`);
      await page.waitForTimeout(1500); // 否定の確認：循環でないページは、時間がたっても「固定されない」こと（橋の測りの予定：100・500・1500ms）
      const m = await metrics(page);
      expect(m.fit, `${slug}：固定しない`).toBeNull();
      expect(m.attr, `${slug}：中身の高さに合わせる`).not.toBe(200);
      expect(m.scrollH, `${slug}：本文の容器が、スクロールする`).toBeGreaterThan(m.clientH);
    }
  });

  test('循環でなくなったら（中身が枠より低くなる）、固定を解いて、自動の高さへ戻る。もう一度循環になれば、また固定する', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, TOGGLE, 'vh', '全画面');
    await expectFitted(page);
    await innerFrame(page).locator('#tg').click(); // `min-height: 100vh` を外す：中身は、枠より低い
    await expect.poll(async () => (await metrics(page)).fit, { timeout: 8000 }).toBeNull();
    const low = await metrics(page);
    expect(low.attr).toBeLessThan(low.clientH / 2);
    await innerFrame(page).locator('#tg').click(); // また、付ける
    await expectFitted(page);
  });
});

test.describe('版を並べて比べる', () => {
  test.use({ viewport: { width: 1360, height: 900 } });

  test('100vh の版を並べても、枠が真っ白・30000px にならない（欄の高さに固定する）', async ({ page, app }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(true), 'vh', '全画面');
    await app.apply(
      { revisions: [{ page: 'root', html: slidesVh(true).replace('全画面 1', '全画面 一') }] },
      { topic: 'vh' },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await page.locator('#btn-compare').click();
    const frames = page.locator('#compare iframe.appframe');
    await expect(frames).toHaveCount(2, { timeout: 10_000 });
    await expect(frames.nth(0)).toHaveAttribute('data-fit', 'window', { timeout: 8000 });
    await expect(frames.nth(1)).toHaveAttribute('data-fit', 'window', { timeout: 8000 });
    await stableBox(frames.nth(0));
    await stableBox(frames.nth(1));
    const sc = await page.locator('#docscroll').evaluate((e) => e.clientHeight);
    for (let i = 0; i < 2; i++) {
      const h = await frames.nth(i).evaluate((e) => e.getBoundingClientRect().height);
      expect(h, `枠 ${i}：欄の高さ以下`).toBeLessThanOrEqual(sc);
      expect(h, `枠 ${i}：見える高さ`).toBeGreaterThan(300);
      expect(await notBlank(page, frames.nth(i)), `枠 ${i}：真っ白でない`).toBe(true);
    }
    await shot(page, 'vh-compare');
  });
});

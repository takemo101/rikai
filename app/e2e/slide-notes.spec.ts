// スライド表示（F73）の解説欄（AI の補足）の e2e：実際の Chrome・本物の隔離した枠で、見え方を**実測**する。資料は、作り物（`slides-samples.ts` の 10 枚の、1 枚目と 9 枚目の解説を長くしたもの）。
// 確かめること：解説の領域が、**舞台の下**に出て、文が切れずに読める（領域の中でスクロールすれば、最後の文まで見える）・領域は、本文の領域（`#article.deck`）の 60% 以下（高さは固定：既定は約 26%：`slide-notes-resize.spec.ts`）・窓が低いときは、畳んだ状態で始まる（舞台が 360px 未満にならない）・
// 見出し行は、ボタン（`aria-expanded`）で、畳む／広げるができ、スライドを移っても、その選びを保つ・解説のないスライドでは、欄は残って「解説がありません」（同じ高さ）・スライドを移ると、解説の先頭に戻る・
// **浮かぶ「範囲を選ぶ」（`#regbtn`）が、解説・操作帯・上のバーと、矩形で重ならない**（窓 1360×800・1360×600・760×800・375×700：通常・最大表示）・最大表示では、解説は、小さな帯の「解説」で開くシート（Esc で閉じる）・
// 文字（15px 以上・行間 1.8・1 行の長さの上限）・ライト／ダークの配色（AA）・外への通信 0。
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { articleFrame, openHtmlTopic } from './page-ui';
import { DECK } from './slides-samples';

/** 解説の文（作り物）：1 文が 40 字ほど・全部で、600 字ほど（窓によっては、領域の中でスクロールが要る長さ） */
const SENTENCES = Array.from(
  { length: 15 },
  (_, i) =>
    `${i + 1} 番目の補足です。この資料の用語と、判断の理由を、順に説明します。数値は作り物で、実測ではありません。`,
);
const LONG = SENTENCES.join('');
const LAST = SENTENCES[SENTENCES.length - 1] as string;
const LONG2 = LONG.replace(/番目/g, '番');

const DECK_LONG = DECK.replace('トークンの検証は、ハンドラーの手前で行います。', LONG).replace(
  '2 枚目の ID は、重なったので、後ろに -2 が付きます。',
  LONG2,
);

const SHOTS = process.env.NOTES_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const WINDOWS = [
  { w: 1360, h: 800, folded: false },
  { w: 1360, h: 600, folded: true },
  { w: 760, h: 800, folded: false },
  { w: 375, h: 700, folded: true },
] as const;

const region = (page: Page): Locator => page.locator('.slide-notes');
const head = (page: Page): Locator => region(page).getByRole('button', { name: /解説（AI の補足）/ });
const body = (page: Page): Locator => region(page).locator('.sn-body');
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
const prevBtn = (page: Page): Locator => page.getByRole('button', { name: '前へ戻る' });
const stage = (page: Page): Locator => page.locator('#article.deck .stagewrap');
const regbtn = (page: Page): Locator => page.locator('#regbtn');
const appEl = (page: Page): Locator => page.locator('#app');

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const rectOf = async (loc: Locator): Promise<Rect> => {
  const r = await loc.evaluate((e) => {
    const b = e.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  });
  return r;
};
const overlap = (a: Rect, b: Rect): boolean =>
  a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
const inside = (a: Rect, b: Rect): boolean =>
  a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;

async function openDeck(page: Page, app: RikaiApp, w = 1360, h = 800, html = DECK_LONG): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await app.open(page);
  await openHtmlTopic(page, app, html, 'dk', '認証のスライド');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
  await expect(region(page)).toBeVisible();
  await settle(page);
}

/** 舞台の枠・解説の領域が、窓に合わせた大きさで落ち着くまで */
async function settle(page: Page): Promise<void> {
  const f = articleFrame(page);
  await expect(async () => {
    const snap = async (): Promise<string> =>
      JSON.stringify([
        await f.boundingBox(),
        await regbtn(page).boundingBox(),
        (await region(page).count()) ? await region(page).boundingBox() : null,
      ]);
    const a = await snap();
    await page.waitForTimeout(150);
    expect(await snap()).toBe(a);
  }).toPass();
}

/** 解説の領域を、広げた状態にする（畳んでいるときだけ押す） */
async function expand(page: Page): Promise<void> {
  if ((await head(page).getAttribute('aria-expanded')) !== 'true') await head(page).click();
  await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(body(page)).toBeVisible();
  await settle(page);
}

/** 「範囲を選ぶ」が、舞台の領域の中にあり、解説・操作帯・上のバーと重ならない */
async function expectNoOverlap(page: Page): Promise<void> {
  const btn = await rectOf(regbtn(page));
  expect(inside(btn, await rectOf(stage(page))), '「範囲を選ぶ」は、舞台の領域の中').toBe(true);
  for (const sel of [
    '.slide-notes',
    '.deckbar',
    '.pagebar',
    '.deck-labels',
    '.max-bar',
    '.max-handle-l',
    '.max-handle-r',
  ]) {
    const loc = page.locator(sel);
    if ((await loc.count()) === 0 || !(await loc.first().isVisible())) continue;
    expect(overlap(btn, await rectOf(loc.first())), `「範囲を選ぶ」は、${sel} に重ならない`).toBe(false);
  }
}

test.describe('解説欄（AI の補足）', () => {
  for (const { w, h, folded } of WINDOWS) {
    test(`窓 ${w}×${h}：文が切れずに読める・「範囲を選ぶ」が、解説・操作帯に重ならない（${folded ? '畳んで始まる' : '広げて始まる'}）`, async ({
      page,
      app,
    }) => {
      await openDeck(page, app, w, h);
      // 始まりの状態：高い窓は広げて・低い窓は畳んで（舞台が 360px 未満にならない）
      await expect(head(page)).toHaveAttribute('aria-expanded', folded ? 'false' : 'true');
      if (!folded) expect((await stage(page).boundingBox())?.height).toBeGreaterThanOrEqual(360);
      await expectNoOverlap(page); // 始まりの状態
      await shot(page, `${w}x${h}-start`);
      await expand(page); // 広げた状態
      await expectNoOverlap(page);
      await shot(page, `${w}x${h}-open`);

      // 文が切れない：領域は、列の 60% 以下で、はみ出す分は、領域の中でスクロール。最後の文まで、見える所へ持ってこられる
      const col = await rectOf(page.locator('#article.deck'));
      const reg = await rectOf(region(page));
      expect(reg.bottom - reg.top).toBeLessThanOrEqual((col.bottom - col.top) * 0.6 + 2);
      expect(reg.bottom).toBeLessThanOrEqual(col.bottom + 1); // 窓の外へ出ない
      const b = body(page);
      const m = await b.evaluate((e) => ({
        sh: e.scrollHeight,
        ch: e.clientHeight,
        oy: getComputedStyle(e).overflowY,
      }));
      expect(m.sh <= m.ch + 1 || m.oy === 'auto' || m.oy === 'scroll', '長い解説は、領域の中でスクロールできる').toBe(
        true,
      );
      await b.evaluate((e) => e.scrollTo(0, e.scrollHeight));
      const last = b.getByText(LAST.slice(0, 12), { exact: false }).last();
      await expect(last).toBeVisible();
      expect(inside(await rectOf(last), await rectOf(b)), '最後の文が、領域の中に見える').toBe(true);
      expect(await b.textContent()).toContain(LAST.replace(/\s+/g, ' ').slice(-20)); // 文が欠けていない
      await b.evaluate((e) => e.scrollTo(0, 0));
      const first = b.getByText('1 番目の補足です。').first();
      expect(inside(await rectOf(first), await rectOf(b)), '先頭の文が、領域の中に見える').toBe(true);
    });
  }

  test('文字：15px 以上・行間 1.8・1 行の長さに上限（広い窓で延々と長くならない）・見出し行は「解説（AI の補足）」と「n 枚目」', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 900);
    await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(head(page)).toContainText('解説（AI の補足）');
    await expect(head(page)).toContainText('1 枚目');
    const p = body(page).locator('p').first();
    const st = await p.evaluate((e) => {
      const c = getComputedStyle(e);
      return { fs: parseFloat(c.fontSize), lh: parseFloat(c.lineHeight), w: e.getBoundingClientRect().width };
    });
    expect(st.fs).toBeGreaterThanOrEqual(15);
    expect(st.fs).toBeLessThanOrEqual(16);
    expect(st.lh / st.fs).toBeGreaterThanOrEqual(1.79);
    expect(st.w).toBeLessThanOrEqual(st.fs * 42 + 1); // 1 行は、全角 42 字ほどまで
    expect(await body(page).evaluate((e) => e.clientWidth)).toBeGreaterThan(st.w); // 領域は、それより広い（窓は広い）
    // 文は、1 文ずつの段落（`。` の後で分ける：解説は、橋が空白を詰めた 1 行で届く）
    expect(await body(page).locator('p').count()).toBe((LONG.match(/。/g) ?? []).length);
  });

  test('畳む／広げる：見出し行のボタン（aria-expanded）。畳むと本文が消え、舞台が広がる。スライドを移っても、選びを保つ', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    const open = (await stage(page).boundingBox())?.height ?? 0;
    await head(page).click();
    await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(body(page)).toHaveCount(0);
    await settle(page);
    expect((await stage(page).boundingBox())?.height ?? 0).toBeGreaterThan(open + 100);
    await expectNoOverlap(page);
    // 移っても、畳んだまま
    await cardsGo(page, 8); // 9 枚目：解説あり
    await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(body(page)).toHaveCount(0);
    await head(page).click();
    await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
    await nextBtn(page).click(); // 10 枚目：解説なし → 欄は残る（同じ高さで「解説がありません」）
    await expect(count(page)).toHaveText('10 / 10');
    await expect(region(page)).toHaveCount(1);
    await expect(body(page)).toHaveText('このスライドには、解説がありません');
    await prevBtn(page).click(); // 9 枚目へ戻る：広げたまま
    await expect(count(page)).toHaveText('9 / 10');
    await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
    // キーボード：見出し行のボタンは、Enter で切り替わる
    await head(page).focus();
    await page.keyboard.press('Enter');
    await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('解説のないスライドでも、欄は残る（同じ高さ：舞台は揺れない）。操作帯は残り、「範囲を選ぶ」は舞台の隅', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    const withNotes = (await stage(page).boundingBox())?.height ?? 0;
    const reg = await rectOf(region(page));
    await nextBtn(page).click(); // 2 枚目：解説なし
    await expect(count(page)).toHaveText('2 / 10');
    await expect(region(page)).toHaveCount(1);
    await expect(page.locator('.deckbar')).toBeVisible();
    await settle(page);
    expect((await stage(page).boundingBox())?.height ?? 0).toBeCloseTo(withNotes, 0);
    expect(await rectOf(region(page))).toEqual(reg);
    await expectNoOverlap(page);
    // 欄は、本文の領域の最下部に接する
    const col = await rectOf(page.locator('#article.deck'));
    expect(col.bottom - (await rectOf(region(page))).bottom).toBeLessThan(2);
  });

  test('スライドを移ると、解説の先頭に戻る（長い解説を読み進めたあとでも）', async ({ page, app }) => {
    await openDeck(page, app, 1360, 600);
    await expand(page);
    await body(page).evaluate((e) => e.scrollTo(0, e.scrollHeight));
    expect(await body(page).evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await page.locator('.slide-list .sl-card').nth(8).click(); // 9 枚目へ、直接：別の長い解説（間の、解説のないスライドを通らない）
    await expect(count(page)).toHaveText('9 / 10');
    await expect(head(page)).toHaveAttribute('aria-expanded', 'true'); // 選びは保つ
    expect(await body(page).evaluate((e) => e.scrollTop)).toBe(0);
    await expect(body(page)).toContainText(LONG2.slice(0, 10));
    // 同じスライドの中（再描画）では、読み進めた位置を保つ
    await body(page).evaluate((e) => e.scrollTo(0, 80));
    await page.locator('.deckbar').hover();
    expect(await body(page).evaluate((e) => e.scrollTop)).toBe(80);
  });

  test('最大表示：解説は、いつもは畳まれて（舞台が最大）、小さな帯の「解説」で、下のシートに開く。「範囲を選ぶ」は重ならない。Esc で閉じる（最大表示は残る）', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await page.locator('#btn-max').click();
    await expect(appEl(page)).toHaveClass(/\bmax\b/);
    await expect(region(page)).toHaveCount(0); // 最大表示に入ると、解説は畳まれる
    await settle(page);
    await expectNoOverlap(page);
    await shot(page, 'max-closed');
    const maxBar = page.locator('.max-bar');
    const btn = maxBar.getByRole('button', { name: '解説' });
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    const closed = (await stage(page).boundingBox())?.height ?? 0;
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(body(page)).toBeVisible();
    await settle(page);
    expect((await stage(page).boundingBox())?.height ?? 0).toBeLessThan(closed);
    await expectNoOverlap(page);
    await shot(page, 'max-open');
    const col = await rectOf(page.locator('#article.deck'));
    const reg = await rectOf(region(page));
    expect(reg.bottom - reg.top).toBeLessThanOrEqual((col.bottom - col.top) * 0.6 + 2);
    await body(page).evaluate((e) => e.scrollTo(0, e.scrollHeight));
    expect(inside(await rectOf(body(page).getByText(LAST.slice(0, 12)).last()), await rectOf(body(page)))).toBe(true);
    // 見出し行のボタンでも、閉じる
    await head(page).click();
    await expect(region(page)).toHaveCount(0);
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    // Esc：シートだけ閉じる（最大表示は残る）
    await btn.click();
    await expect(body(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(region(page)).toHaveCount(0);
    await expect(appEl(page)).toHaveClass(/\bmax\b/);
    // 通常へ戻ると、通常の状態（広げて始まる）
    await page.locator('.max-bar').getByRole('button', { name: '通常へ' }).click();
    await expect(appEl(page)).not.toHaveClass(/\bmax\b/);
    await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
    await settle(page);
    await expectNoOverlap(page);
  });

  test('最大表示（窓 375px）：「表示」のメニューから入る。解説のシートを開いても、「範囲を選ぶ」は重ならない', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 375, 700);
    await page.locator('#btn-view').click();
    await page.locator('#btn-max-menu').click();
    await expect(appEl(page)).toHaveClass(/\bmax\b/);
    await expect(region(page)).toHaveCount(0);
    await settle(page);
    await expectNoOverlap(page);
    const btn = page.locator('.max-bar').getByRole('button', { name: '解説' });
    await btn.click();
    await expect(body(page)).toBeVisible();
    await settle(page);
    await expectNoOverlap(page);
    await shot(page, 'max-375-open');
    const col = await rectOf(page.locator('#article.deck'));
    expect((await rectOf(region(page))).bottom).toBeLessThanOrEqual(col.bottom + 1);
  });

  test('スライド表示のときだけ：通常のページ（Markdown）の「範囲を選ぶ」は、これまでどおり窓の右下（右 20px・下 20px）。スライドから通常へ移ると、置き場の変数が外れる', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    const doc = page.locator('#doc');
    const under = (): Promise<string> => doc.evaluate((e) => e.style.getPropertyValue('--deck-under'));
    expect(parseFloat(await under())).toBeGreaterThan(100); // スライド表示：解説・操作帯の分だけ上がる
    await app.switchTopic(page, 'md', '普通の資料', '# 普通の資料\n\n本文です。\n');
    await expect(page.locator('#article.deck')).toHaveCount(0);
    expect(await under()).toBe(''); // スライドを離れると、外れる
    await expect(regbtn(page)).toBeVisible();
    const d = await rectOf(doc);
    const b = await rectOf(regbtn(page));
    expect(Math.round(d.bottom - b.bottom)).toBe(20);
    expect(Math.round(d.right - b.right)).toBe(20);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`配色（${scheme}）：本文は AA（4.5 以上）・背景は舞台と区別がつく面・上に細い罫線。外への通信は 0`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openDeck(page, app, 1360, 900);
      await expect(articleFrame(page)).toHaveAttribute('data-mode', scheme);
      const css = (loc: Locator, prop: string): Promise<string> =>
        loc.first().evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
      await shot(page, `scheme-${scheme}`);
      const bg = await css(region(page), 'background-color');
      const fg = await css(body(page).locator('p'), 'color');
      const headFg = await css(head(page), 'color');
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(headFg, bg)).toBeGreaterThanOrEqual(4.5);
      const stageBg = await css(stage(page), 'background-color');
      expect(bg).not.toBe(stageBg); // 舞台の余白と、区別がつく面
      expect(await css(region(page), 'border-top-width')).not.toBe('0px'); // 上に細い罫線
      expect(await css(region(page), 'border-top-style')).toBe('solid');
      expect(app.external).toEqual([]);
    });
  }
});

/** 左の一覧が畳まれている窓でも、操作帯の ◀ ▶ で、`index`（0 始まり）枚目へ移る（解説の切り替えを、続けて確かめる） */
async function cardsGo(page: Page, index: number): Promise<void> {
  for (;;) {
    const cur = Number((((await count(page).textContent()) ?? '').match(/^(\d+)/) ?? [])[1]) - 1;
    if (cur === index) return;
    await (cur < index ? nextBtn(page) : prevBtn(page)).click();
    await expect(count(page)).not.toHaveText(`${cur + 1} / 10`);
  }
}

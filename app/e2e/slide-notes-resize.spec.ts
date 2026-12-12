// スライド表示（F73）の解説欄の**高さの固定**と、**ドラッグで高さを変える仕切り**の e2e：実際の Chrome・本物の隔離した枠で、寸法を**実測**する。
// 利用者の指摘（2026-12-12）：解説の長さ・有無でスライドごとに解説欄の高さが変わり、舞台（縮小した 1920×1080）の大きさも変わって、画面が揺れる。→ 高さを固定し、ドラッグで変えられるようにする。
// 資料は、作り物の 18 枚（解説なし・短い・長い・とても長い、が混ざる：`data-step`・`data-anim` は、ただの属性）。複雑なデッキ（`RICH_DECK`＝`/tmp/RichDeck/page.html` など）で見るときは、環境変数で渡す。
// 確かめること：①全 18 枚を移っても、舞台（`.stagewrap`・枠）の矩形が変わらない ②解説のないスライドで、同じ高さの欄に「解説がありません」 ③どこにも解説がないデッキでは、欄・仕切りが出ない
// ④仕切りのドラッグ（舞台が合わせて縮む・最小／最大で止まる・ダブルクリックで既定・キーボード・←→ を動かさない）⑤窓の大きさを変えても割合を保つ ⑥再読み込みしても保つ（`rikai-ui`）・範囲外の保存値は既定
// ⑦畳む／広げる ⑧最大表示のシート（同じ高さの値）⑨ライト／ダーク・外への通信 0。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { articleFrame, openHtmlTopic } from './page-ui';

const SHOTS = process.env.NOTES_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const N = 18;
const NONE = '';
const sentences = (n: number, tag: string): string =>
  Array.from({ length: n }, (_, i) => `${tag}の${i + 1} 番目の補足です。用語と、判断の理由を、順に説明します。`).join(
    '',
  );
/** 解説の長さ・有無が違う 18 枚：なし・1 文・長い（15 文）・とても長い（40 文）・中くらい（5 文）、の繰り返し */
const NOTE_OF = (i: number): string =>
  [NONE, sentences(1, 'A'), sentences(15, 'B'), sentences(40, 'C'), sentences(5, 'D'), NONE][i % 6] as string;

function deckOf(note: (i: number) => string): string {
  const slides = Array.from({ length: N }, (_, i) => {
    const n = note(i);
    return `  <section class="slide" id="s${i + 1}" data-title="スライド ${i + 1} の題" data-step="${i % 3}">
    <h2 id="h${i + 1}" data-anim="fade">${i + 1} 枚目の見出し</h2>
    <p id="p${i + 1}">${i + 1} 枚目の本文です。</p>${n ? `\n    <aside class="notes">${n}</aside>` : ''}
  </section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>解説の高さの試験（スライド）</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px; background: var(--color-bg); border-bottom: 4px solid var(--color-line); }
  h2 { font-size: 96px; line-height: 1.2; margin: 0; }
  p { margin: 0; color: var(--color-ink-2); }
  aside.notes { font-size: 28px; }
</style>
</head>
<body>
<main>
${slides}
</main>
</body>
</html>
`;
}
const DECK = deckOf(NOTE_OF);
const DECK_NO_NOTES = deckOf(() => NONE);
const RICH =
  process.env.RICH_DECK && fs.existsSync(process.env.RICH_DECK) ? fs.readFileSync(process.env.RICH_DECK, 'utf8') : '';

const WINDOWS = [
  { w: 1360, h: 800 },
  { w: 1360, h: 600 },
  { w: 760, h: 800 },
  { w: 375, h: 700 },
] as const;

const region = (page: Page): Locator => page.locator('.slide-notes');
const head = (page: Page): Locator => region(page).getByRole('button', { name: /解説（AI の補足）/ });
const body = (page: Page): Locator => region(page).locator('.sn-body');
const sep = (page: Page): Locator => page.getByRole('separator', { name: '解説の高さ' });
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
const stage = (page: Page): Locator => page.locator('#article.deck .stagewrap');
const column = (page: Page): Locator => page.locator('#article.deck');
const NONE_TEXT = 'このスライドには、解説がありません';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const boxOf = async (loc: Locator): Promise<Box> => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('boundingBox なし');
  return b;
};
const heightOf = async (loc: Locator): Promise<number> => (await boxOf(loc)).height;
const same = (a: Box, b: Box, what: string): void => {
  for (const k of ['x', 'y', 'width', 'height'] as const)
    expect(Math.abs(a[k] - b[k]), `${what}：${k}`).toBeLessThan(0.6);
};

async function settle(page: Page): Promise<void> {
  await expect(async () => {
    const snap = async (): Promise<string> =>
      JSON.stringify([
        await articleFrame(page).boundingBox(),
        await stage(page).boundingBox(),
        (await region(page).count()) ? await region(page).boundingBox() : null,
      ]);
    const a = await snap();
    await page.waitForTimeout(120);
    expect(await snap()).toBe(a);
  }).toPass();
}

async function openDeck(
  page: Page,
  app: RikaiApp,
  w: number,
  h: number,
  html = DECK,
  slides: number | null = N,
): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await app.open(page);
  await openHtmlTopic(page, app, html, 'dk', '解説の高さ');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(new RegExp(`^1 / ${slides ?? '\\d+'}$`));
  await settle(page);
}

/** 解説の欄を、広げた状態にする（畳んでいるときだけ押す） */
async function expand(page: Page): Promise<void> {
  if ((await head(page).getAttribute('aria-expanded')) !== 'true') await head(page).click();
  await expect(head(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(body(page)).toBeVisible();
  await settle(page);
}

/** 仕切りを、中央から縦に `dy` だけドラッグする（マウス：取り込み・窓の外へ出ても続く） */
async function drag(page: Page, dy: number): Promise<void> {
  const b = await boxOf(sep(page));
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
  await settle(page);
}

const attrNum = async (loc: Locator, name: string): Promise<number> => Number(await loc.getAttribute(name));
/** 仕切りの、いまの高さ・最小・最大（aria） */
const aria = async (page: Page): Promise<{ now: number; min: number; max: number }> => ({
  now: await attrNum(sep(page), 'aria-valuenow'),
  min: await attrNum(sep(page), 'aria-valuemin'),
  max: await attrNum(sep(page), 'aria-valuemax'),
});
const saved = (page: Page): Promise<number | null> =>
  page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as { notesH?: unknown };
    return typeof v.notesH === 'number' ? v.notesH : null;
  });

async function goTo(page: Page, n: number): Promise<void> {
  for (;;) {
    const cur = Number((((await count(page).textContent()) ?? '').match(/^(\d+)/) ?? [])[1]);
    if (cur === n) return;
    await nextBtn(page).click();
    await expect(count(page)).toHaveText(new RegExp(`^${cur + 1} / `));
  }
}

test.describe('解説欄の高さ：固定', () => {
  for (const { w, h } of WINDOWS) {
    for (const folded of [false, true]) {
      test(`窓 ${w}×${h}（${folded ? '畳んだ' : '広げた'}状態）：全 ${N} 枚を移っても、舞台の矩形・解説欄の矩形が変わらない（解説の長さ・有無が違うスライドを含む）`, async ({
        page,
        app,
      }) => {
        await openDeck(page, app, w, h);
        if (folded) {
          if ((await head(page).getAttribute('aria-expanded')) === 'true') await head(page).click();
          await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
        } else await expand(page);
        await settle(page);
        const wrap = await boxOf(stage(page));
        const frame = await boxOf(articleFrame(page));
        const reg = await boxOf(region(page));
        await shot(page, `fixed-${w}x${h}-${folded ? 'folded' : 'open'}-01`);
        for (let i = 2; i <= N; i++) {
          await nextBtn(page).click();
          await expect(count(page)).toHaveText(`${i} / ${N}`);
          same(await boxOf(stage(page)), wrap, `${i} 枚目の舞台の置き場`);
          same(await boxOf(articleFrame(page)), frame, `${i} 枚目の枠`);
          await page.waitForTimeout(40); // 描き終わったあとの、揺り戻しも見る
          same(await boxOf(stage(page)), wrap, `${i} 枚目の舞台の置き場（少し後）`);
          same(await boxOf(region(page)), reg, `${i} 枚目の解説欄`);
          if (i === 3 || i === 4) await shot(page, `fixed-${w}x${h}-${folded ? 'folded' : 'open'}-${i}`);
        }
      });
    }
  }

  test('解説のないスライド：欄は、同じ高さのまま、「解説がありません」（薄い文字）。解説のあるスライドへ移ると、解説', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const reg = await boxOf(region(page));
    // 1 枚目：解説なし（`NOTE_OF(0)`）
    await expect(body(page)).toHaveText(NONE_TEXT);
    await expect(body(page).locator('p.sn-none')).toBeVisible();
    await expect(head(page)).toContainText('1 枚目');
    await nextBtn(page).click(); // 2 枚目：1 文
    await expect(body(page)).toContainText('Aの1 番目の補足です。');
    await expect(body(page)).not.toContainText(NONE_TEXT);
    same(await boxOf(region(page)), reg, '解説のある 2 枚目');
    await goTo(page, 3); // 長い（15 文）
    await expect(body(page)).toContainText('Bの1 番目の補足です。');
    same(await boxOf(region(page)), reg, '長い 3 枚目');
    await goTo(page, 6); // 解説なし（`NOTE_OF(5)`）
    await expect(body(page)).toHaveText(NONE_TEXT);
    same(await boxOf(region(page)), reg, '解説のない 6 枚目');
    // 薄い文字でも、読める（AA）
    const [nc, bg] = await body(page)
      .locator('p.sn-none')
      .evaluate((e) => [
        getComputedStyle(e).color,
        getComputedStyle(e.closest('.slide-notes') as Element).backgroundColor,
      ]);
    expect(contrast(nc as string, bg as string)).toBeGreaterThanOrEqual(4.5);
  });

  test('デッキのどのスライドにも解説がないとき：欄も、見出し行も、仕切りも出ない（常に一定）。全 18 枚で、舞台の矩形が変わらない', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800, DECK_NO_NOTES);
    await expect(region(page)).toHaveCount(0);
    await expect(sep(page)).toHaveCount(0);
    await expect(page.locator('.deck-notes')).toBeHidden(); // 置き場は `:empty`
    const wrap = await boxOf(stage(page));
    const col = await boxOf(column(page));
    const bar = await boxOf(page.locator('.deckbar'));
    expect(col.y + col.height - (bar.y + bar.height)).toBeLessThan(2); // 操作帯が、領域の最下部
    for (let i = 2; i <= N; i += 4) {
      await goTo(page, i);
      same(await boxOf(stage(page)), wrap, `${i} 枚目`);
    }
  });

  if (RICH) {
    test('複雑なデッキ（RICH_DECK）：全部のスライドを移っても、舞台の矩形が変わらない', async ({ page, app }) => {
      await openDeck(page, app, 1360, 800, RICH, null);
      await expand(page);
      const wrap = await boxOf(stage(page));
      const total = Number((((await count(page).textContent()) ?? '').match(/\/ (\d+)/) ?? [])[1]);
      for (let i = 2; i <= total; i++) {
        await goTo(page, i);
        same(await boxOf(stage(page)), wrap, `${i} 枚目`);
      }
    });
  }
});

test.describe('解説欄の高さ：仕切り', () => {
  test('属性：separator・横・名前「解説の高さ」・フォーカスできる・値（既定の高さ・最小 96・最大）・押せる高さは 12px 以上・カーソルは row-resize', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    await expect(sep(page)).toHaveCount(1);
    await expect(sep(page)).toHaveAttribute('aria-orientation', 'horizontal');
    await expect(sep(page)).toHaveAttribute('tabindex', '0');
    const a = await aria(page);
    const total = (await boxOf(column(page))).height;
    expect(a.min).toBe(96);
    expect(a.max).toBeLessThanOrEqual(Math.floor(total * 0.6));
    expect(a.now).toBe(Math.round(0.26 * total)); // 既定：本文の領域の約 26%
    expect(Math.abs((await heightOf(region(page))) - a.now)).toBeLessThan(1);
    const sb = await boxOf(sep(page));
    expect(sb.height).toBeGreaterThanOrEqual(12);
    const reg = await boxOf(region(page));
    expect(Math.abs(sb.y + sb.height / 2 - reg.y)).toBeLessThan(2); // 欄の上端の罫線をまたぐ（舞台・操作帯との境）
    expect(await sep(page).evaluate((e) => getComputedStyle(e).cursor)).toBe('row-resize');
    await sep(page).focus();
    await expect(sep(page)).toBeFocused();
    await shot(page, 'sep-default');
  });

  test('ドラッグ：上へ動かすと高くなり、舞台がその分だけ縮む。下へ動かすと低くなる。最小 96px・最大（本文の領域の 60%・舞台 280px）で止まる。離すと保存', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const total = (await boxOf(column(page))).height;
    const a0 = await aria(page);
    const h0 = await heightOf(region(page));
    const s0 = await heightOf(stage(page));
    await drag(page, -60);
    expect(Math.abs((await heightOf(region(page))) - (h0 + 60))).toBeLessThan(2);
    expect(Math.abs((await heightOf(stage(page))) - (s0 - 60))).toBeLessThan(2); // 舞台が縮む
    await shot(page, 'drag-bigger');
    await drag(page, 100);
    expect(Math.abs((await heightOf(region(page))) - (h0 - 40))).toBeLessThan(2);
    expect(await saved(page)).not.toBeNull(); // 離したとき、保存
    // 最大：下限の舞台 280px を割らない・本文の領域の 60% 以下
    await drag(page, -2000);
    const a1 = await aria(page);
    expect(a1.now).toBe(a0.max);
    expect(a1.max).toBeLessThanOrEqual(Math.floor(total * 0.6));
    expect(await heightOf(region(page))).toBeLessThanOrEqual(total * 0.6 + 1);
    expect(await heightOf(stage(page))).toBeGreaterThanOrEqual(280 - 1);
    await shot(page, 'drag-max');
    // 最小：96px
    await drag(page, 2000);
    expect(Math.abs((await heightOf(region(page))) - 96)).toBeLessThan(1.5);
    expect((await aria(page)).now).toBe(96);
    await shot(page, 'drag-min');
    expect(await heightOf(stage(page))).toBeGreaterThan(s0);
  });

  test('ドラッグは、窓の外へ出ても続く（取り込み）。途中は、1 フレームに 1 回ずつ、舞台が追従する', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const h0 = await heightOf(region(page));
    const b = await boxOf(sep(page));
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 40, { steps: 3 });
    await expect.poll(async () => heightOf(region(page))).toBeGreaterThan(h0 + 30); // 離す前から、追従する
    await page.mouse.move(x, -50, { steps: 4 }); // 窓の外（上）へ
    await page.mouse.move(x + 600, -80, { steps: 3 });
    await page.mouse.up();
    await settle(page);
    expect((await aria(page)).now).toBe((await aria(page)).max); // 外へ出ても、最大まで広がっている
    await expect(page.locator('body')).not.toHaveClass(/resizing-row/); // 終わったら、カーソルの class を外す
  });

  test('ダブルクリックで既定の高さへ戻る（保存も）。ドラッグの前後で、既定は同じ', async ({ page, app }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const total = (await boxOf(column(page))).height;
    const def = (await aria(page)).now;
    await drag(page, -80);
    expect((await aria(page)).now).not.toBe(def);
    await sep(page).dblclick();
    await settle(page);
    expect((await aria(page)).now).toBe(def);
    expect((await saved(page)) as number).toBeCloseTo(0.26, 3);
    expect(def).toBe(Math.round(0.26 * total));
  });

  test('キーボード：↑ ↓ で 16px・PageUp／PageDown で 64px・Home／End で最小／最大。修飾キーつき・変換中は無視。←→ は、スライドを動かさない', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const a0 = await aria(page);
    await sep(page).focus();
    const now = async (): Promise<number> => (await aria(page)).now;
    await page.keyboard.press('ArrowUp');
    expect(await now()).toBe(a0.now + 16);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await now()).toBe(a0.now - 16);
    await page.keyboard.press('PageUp');
    expect(await now()).toBe(a0.now - 16 + 64);
    await page.keyboard.press('PageDown');
    expect(await now()).toBe(a0.now - 16);
    await settle(page);
    expect(Math.abs((await heightOf(region(page))) - (a0.now - 16))).toBeLessThan(1);
    await page.keyboard.press('End');
    expect(await now()).toBe(a0.max);
    await page.keyboard.press('ArrowUp'); // 最大で止まる
    expect(await now()).toBe(a0.max);
    await page.keyboard.press('Home');
    expect(await now()).toBe(96);
    await page.keyboard.press('ArrowDown'); // 最小で止まる
    expect(await now()).toBe(96);
    expect(await saved(page)).not.toBeNull();
    // 修飾キーつき・変換中：無視
    for (const k of ['Shift+ArrowUp', 'Control+ArrowUp', 'Alt+ArrowUp', 'Meta+ArrowUp']) await page.keyboard.press(k);
    expect(await now()).toBe(96);
    await sep(page).evaluate((el) => {
      for (const init of [{ isComposing: true }, { keyCode: 229 }] as Array<Record<string, unknown>>) {
        const e = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true, ...init });
        if (init.keyCode) Object.defineProperty(e, 'keyCode', { value: 229 });
        el.dispatchEvent(e);
      }
    });
    expect(await now()).toBe(96);
    // 仕切りにフォーカスがあるとき、← → は、スライドを動かさない（`slideKeys.ts` の除外）
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    await expect(count(page)).toHaveText(`1 / ${N}`);
    await nextBtn(page).click();
    await expect(count(page)).toHaveText(`2 / ${N}`);
    await sep(page).focus();
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowLeft'); // 2 枚目から、← でも、戻らない
    await page.waitForTimeout(250);
    await expect(count(page)).toHaveText(`2 / ${N}`);
    // 仕切りの外（操作帯の ▶ のあと）では、これまでどおり → で動く
    await nextBtn(page).focus();
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowRight');
    await expect(count(page)).toHaveText(`3 / ${N}`);
  });

  test('キーボードで、スライドを移っても、高さは変わらない（仕切りで決めた高さが、固定）', async ({ page, app }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    await sep(page).focus();
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    await settle(page);
    const reg = await boxOf(region(page));
    const wrap = await boxOf(stage(page));
    for (const n of [3, 4, 5, 6, 7]) {
      await goTo(page, n);
      same(await boxOf(region(page)), reg, `${n} 枚目の解説欄`);
      same(await boxOf(stage(page)), wrap, `${n} 枚目の舞台`);
    }
  });
});

test.describe('解説欄の高さ：割合・保存', () => {
  test('窓の大きさを変えても、割合を保つ（高さ 800 → 1000 → 700）。範囲は、窓の高さに応じて当てる', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    await drag(page, -50); // 既定より少し高く
    const ratio = async (): Promise<number> => (await heightOf(region(page))) / (await boxOf(column(page))).height;
    const r0 = await ratio();
    await page.setViewportSize({ width: 1360, height: 1000 });
    await settle(page);
    expect(Math.abs((await ratio()) - r0)).toBeLessThan(0.006);
    await page.setViewportSize({ width: 1360, height: 700 });
    await settle(page);
    expect(Math.abs((await ratio()) - r0)).toBeLessThan(0.008);
    expect((await saved(page)) as number).toBeCloseTo(r0, 2); // px ではなく割合を、保存している
    expect(await saved(page)).toBeLessThan(1);
  });

  test('再読み込みしても保つ（`rikai-ui` の `notesH`：割合）。範囲外・数でない保存値は、既定へ', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    const def = (await aria(page)).now;
    await drag(page, -70);
    const tall = (await aria(page)).now;
    expect(tall).not.toBe(def);
    await page.reload();
    await expect(count(page)).toHaveText(`1 / ${N}`);
    await expand(page);
    expect((await aria(page)).now).toBe(tall);
    // 範囲外・数でない値：既定。ほかの項目（theme など）は、そのまま
    for (const bad of [5, -1, 0, 0.9, 'abc', null, Number.NaN]) {
      await page.evaluate((v) => {
        const cur = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as Record<string, unknown>;
        localStorage.setItem('rikai-ui', JSON.stringify({ ...cur, notesH: v }));
      }, bad);
      await page.reload();
      await expect(count(page)).toHaveText(`1 / ${N}`);
      await expand(page);
      expect((await aria(page)).now, `保存値 ${String(bad)}`).toBe(def);
    }
    // 保存のキーが、ない（古い版）：既定
    await page.evaluate(() => {
      const cur = JSON.parse(localStorage.getItem('rikai-ui') ?? '{}') as Record<string, unknown>;
      delete cur.notesH;
      localStorage.setItem('rikai-ui', JSON.stringify(cur));
    });
    await page.reload();
    await expect(count(page)).toHaveText(`1 / ${N}`);
    await expand(page);
    expect((await aria(page)).now).toBe(def);
  });

  test('畳む／広げる：畳むと、見出し行だけ（舞台が広がる・仕切りは消える）。広げると、設定した高さに戻る。スライドを移っても、揺れない', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    await drag(page, -40);
    const open = await boxOf(region(page));
    const s0 = await heightOf(stage(page));
    await head(page).click();
    await expect(head(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(body(page)).toHaveCount(0);
    await expect(sep(page)).toHaveCount(0);
    await settle(page);
    const folded = await boxOf(region(page));
    expect(folded.height).toBeLessThan(60);
    expect(await heightOf(stage(page))).toBeGreaterThan(s0 + open.height - 70);
    await shot(page, 'folded');
    const wrap = await boxOf(stage(page));
    await goTo(page, 4);
    same(await boxOf(stage(page)), wrap, '畳んだまま、移る');
    await head(page).click();
    await settle(page);
    expect(Math.abs((await heightOf(region(page))) - open.height)).toBeLessThan(1);
    await expect(sep(page)).toHaveCount(1);
  });

  for (const { w, h, folded } of [
    { w: 1360, h: 800, folded: false },
    { w: 760, h: 800, folded: false },
    { w: 1360, h: 600, folded: true },
    { w: 375, h: 700, folded: true },
  ]) {
    test(`窓 ${w}×${h}：${folded ? '畳んで始まる（設定した高さの欄を出すと、舞台が 360px 未満）' : '広げて始まる（舞台は 360px 以上）'}`, async ({
      page,
      app,
    }) => {
      await openDeck(page, app, w, h);
      await expect(head(page)).toHaveAttribute('aria-expanded', folded ? 'false' : 'true');
      if (!folded) expect(await heightOf(stage(page))).toBeGreaterThanOrEqual(360);
    });
  }
});

test.describe('解説欄の高さ：最大表示のシート', () => {
  test('同じ高さの値（割合）を使う：仕切りもある・スライドを移っても、舞台は揺れない・解説のないスライドでは「解説がありません」・Esc で閉じる', async ({
    page,
    app,
  }) => {
    await openDeck(page, app, 1360, 800);
    await expand(page);
    await drag(page, -50);
    const ratio = (await saved(page)) as number;
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await expect(region(page)).toHaveCount(0); // いつもは畳まれて、舞台が最大
    await settle(page);
    const closedStage = await boxOf(stage(page));
    await page.locator('.max-bar').getByRole('button', { name: '解説' }).click();
    await expect(body(page)).toBeVisible();
    await settle(page);
    const total = (await boxOf(column(page))).height;
    const a = await aria(page);
    expect(a.now).toBe(Math.round(ratio * total)); // 同じ割合
    expect(Math.abs((await heightOf(region(page))) - a.now)).toBeLessThan(1);
    await expect(sep(page)).toHaveCount(1);
    expect(await heightOf(stage(page))).toBeLessThan(closedStage.height);
    await shot(page, 'max-open');
    const wrap = await boxOf(stage(page));
    const reg = await boxOf(region(page));
    for (const n of [2, 3, 4, 6]) {
      await goTo(page, n);
      same(await boxOf(stage(page)), wrap, `最大表示：${n} 枚目の舞台`);
      same(await boxOf(region(page)), reg, `最大表示：${n} 枚目の解説欄`);
    }
    await goTo(page, 6); // 6 枚目：解説なし（NOTE_OF(5)）
    await expect(body(page)).toHaveText(NONE_TEXT);
    await shot(page, 'max-none');
    // 最大表示でも、仕切りで変えられる（通常へ戻っても、同じ割合）
    await drag(page, -40);
    const r2 = (await saved(page)) as number;
    expect(r2).toBeGreaterThan(ratio);
    await page.keyboard.press('Escape'); // フォーカスが仕切りにあっても、Esc でシートが閉じる
    await expect(region(page)).toHaveCount(0);
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    same(await boxOf(stage(page)), closedStage, '閉じると、舞台が最大に戻る');
    await page.locator('.max-bar').getByRole('button', { name: '通常へ' }).click();
    await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
    await expand(page);
    const total2 = (await boxOf(column(page))).height;
    expect((await aria(page)).now).toBe(Math.round(r2 * total2));
  });

  test('最大表示（窓 375×700）：シートを開く・移る・仕切りのキー操作。舞台は揺れない', async ({ page, app }) => {
    await openDeck(page, app, 375, 700);
    await page.locator('#btn-view').click();
    await page.locator('#btn-max-menu').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await page.locator('.max-bar').getByRole('button', { name: '解説' }).click();
    await expect(body(page)).toBeVisible();
    await settle(page);
    await expect(sep(page)).toHaveCount(1);
    const wrap = await boxOf(stage(page));
    await goTo(page, 3);
    same(await boxOf(stage(page)), wrap, '375px：3 枚目');
    await goTo(page, 4);
    same(await boxOf(stage(page)), wrap, '375px：4 枚目');
    await sep(page).focus();
    await page.keyboard.press('End');
    await settle(page);
    expect((await aria(page)).now).toBe((await aria(page)).max);
    await shot(page, 'max-375-end');
  });
});

test.describe('解説欄の高さ：見た目・通信', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`配色（${scheme}）：仕切りのつまみが見える（欄の面と区別がつく）。フォーカスで、アクセント色。外への通信は 0`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openDeck(page, app, 1360, 800);
      await expand(page);
      await expect(articleFrame(page)).toHaveAttribute('data-mode', scheme);
      const grip = (): Promise<{ bg: string; on: string }> =>
        sep(page).evaluate((e) => ({
          bg: getComputedStyle(e.closest('.slide-notes') as Element).backgroundColor,
          on: getComputedStyle(e, '::after').backgroundColor,
        }));
      const g = await grip();
      expect(g.on).not.toBe(g.bg);
      expect(contrast(g.on, g.bg)).toBeGreaterThanOrEqual(1.3); // 見える（装飾の線：非テキストの 3:1 までは求めない。位置は、カーソル・名前でも分かる）
      await sep(page).focus();
      await shot(page, `scheme-${scheme}-focus`);
      const f = await sep(page).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(f).not.toBe('rgba(0, 0, 0, 0)');
      await goTo(page, 6);
      await shot(page, `scheme-${scheme}-none`);
      expect(app.external).toEqual([]);
    });
  }

  test('タッチ：押せる高さは 24px 以上。指でドラッグできる（Pointer Events）', async ({ browser, app }) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 800 }, hasTouch: true });
    const page = await ctx.newPage();
    try {
      await openDeck(page, app, 1360, 800);
      await expand(page);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const b = await boxOf(sep(page));
      expect(b.height).toBeGreaterThanOrEqual(coarse ? 24 : 12);
      const h0 = await heightOf(region(page));
      const cdp = await ctx.newCDPSession(page);
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 10 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle(page);
      expect(Math.abs((await heightOf(region(page))) - (h0 + 60))).toBeLessThan(3);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('通常のページ・Markdown', () => {
  test('スライドのないページ（Markdown）には、仕切りも解説欄も出ない', async ({ page, app }) => {
    await app.open(page);
    await app.switchTopic(page, 'md', '普通の資料', '# 普通の資料\n\n本文です。\n');
    await expect(page.locator('#article.deck')).toHaveCount(0);
    await expect(sep(page)).toHaveCount(0);
    await expect(region(page)).toHaveCount(0);
  });
});

// スライドのある 2 つの版を、並べて比べる（F73・SL5）の e2e：実際の Chrome。両方の版がスライドのあるページのとき、枠はスライド表示（`?deck=1`）・下に「スライドの一覧」（変更・追加・削除・移動の印）。
// 押すと、左右の枠が、同じ `id` のスライドへ（その版にないときは、その枠は動かない）。片方でも違えば、いまの画面のまま（`html-page-compare.spec.ts`）。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { innerFrame, openHtmlTopic } from './page-ui';

const SHOTS = process.env.SL5_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

const HEAD = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>比較の見本</title><style>
  body{margin:0;background:var(--color-bg);color:var(--color-ink);font:44px/1.6 var(--font-sans)}
  section.slide{width:1920px;height:1080px;padding:96px 120px;box-sizing:border-box}
  #A{background:#ffcc00;color:#111}#B{background:#00aa66;color:#fff}#C{background:#aa33cc;color:#fff}#D{background:#3366ff;color:#fff}#E{background:#cc3300;color:#fff}
  h2{font-size:72px;margin:0}
</style></head><body><main>`;
const TAIL = '</main></body></html>';
const slide = (id: string, title: string, body = ''): string =>
  `<section class="slide" id="${id}" data-slide-id="${id}" data-title="${title}"><h2>${title}</h2><p>${body}</p></section>`;

/** v1：A・B・C・D */
const V1 =
  HEAD + slide('A', '導入') + slide('B', '本論', '最初の文') + slide('C', '補足') + slide('D', 'まとめ') + TAIL;
/** v2：D（動いた）・A（同じ）・B（変更）・E（追加）。C は削除 */
const V2 =
  HEAD + slide('D', 'まとめ') + slide('A', '導入') + slide('B', '本論', '直した文') + slide('E', '新しい節') + TAIL;
/** スライドのない版（通常の HTML ページ） */
const PLAIN = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>図</title></head><body><h1>スライドではない版</h1><p>本文</p></body></html>`;

const cframes = (page: Page): Locator => page.locator('#compare iframe.appframe');
const rows = (page: Page): Locator => page.locator('#compare .cs-row');
const rowOf = (page: Page, id: string): Locator => page.locator(`#compare .cs-row[data-id="${id}"]`);
const curOf = (page: Page, i: number): Promise<string | null> =>
  innerFrame(page, i).evaluate(
    () => document.querySelector('section.slide[data-rk-cur]')?.getAttribute('data-slide-id') ?? null,
  );

async function openCompare(page: Page, app: RikaiApp, v1: string, v2: string): Promise<void> {
  await openHtmlTopic(page, app, v1, 'cp', '比較の見本');
  await app.apply({ revisions: [{ page: 'root', html: v2 }] }, { topic: 'cp' });
  await expect(page.locator('#docbar select')).toHaveValue('2');
  await page.locator('#btn-compare').click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(cframes(page)).toHaveCount(2);
}

test.use({ reducedMotion: 'reduce' });

test.describe('スライドのある 2 つの版を比べる', () => {
  test('両方が deck：枠は `?deck=1`・隔離を保つ。スライドの一覧に、変更・追加・削除・移動の印（文字）。同じものは「同じ」。件数の要約', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openCompare(page, app, V1, V2);
    for (const f of [cframes(page).nth(0), cframes(page).nth(1)]) {
      await expect(f).toHaveAttribute('src', /&deck=1$/);
      await expect(f).toHaveAttribute('sandbox', 'allow-scripts'); // allow-same-origin を足さない
    }
    await expect(rows(page)).toHaveCount(5, { timeout: 15000 });
    const kind = async (id: string): Promise<string | null> => rowOf(page, id).getAttribute('data-kind');
    expect(await kind('A')).toBe('same');
    expect(await kind('B')).toBe('changed');
    expect(await kind('C')).toBe('removed');
    expect(await kind('D')).toBe('moved');
    expect(await kind('E')).toBe('added');
    // 印は、文字でも出る
    await expect(rowOf(page, 'B').locator('.cs-mark')).toHaveText('変更');
    await expect(rowOf(page, 'C').locator('.cs-mark')).toHaveText('削除');
    await expect(rowOf(page, 'D').locator('.cs-mark')).toHaveText('移動');
    await expect(rowOf(page, 'E').locator('.cs-mark')).toHaveText('追加');
    await expect(rowOf(page, 'A').locator('.cs-mark')).toHaveText('同じ');
    await expect(page.locator('#compare .cs-sum')).toContainText('変更 1・追加 1・削除 1・移動 1・同じ 1');
    // 追加は右にだけ・削除は左にだけ（空の欄）
    await expect(rowOf(page, 'E').locator('.cs-cell')).toHaveCount(1);
    await expect(rowOf(page, 'C').locator('.cs-cell')).toHaveCount(1);
    await expect(rowOf(page, 'C').locator('.cs-cell')).toHaveAttribute(
      'aria-label',
      /^左（v1）の 3 枚目 補足（削除）$/,
    );
    await expect(rowOf(page, 'E').locator('.cs-cell')).toHaveAttribute(
      'aria-label',
      /^右（v2）の 4 枚目 新しい節（追加）$/,
    );
    // 縮小図：両側とも、実際の絵（画素：A は黄色）
    await expect(rowOf(page, 'A').locator('.slthumb[data-state="img"]')).toHaveCount(2, { timeout: 15000 });
    const px = await rowOf(page, 'A')
      .locator('.slthumb img')
      .first()
      .evaluate(async (el) => {
        const im = el as HTMLImageElement;
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth;
        cv.height = im.naturalHeight;
        const g = cv.getContext('2d') as CanvasRenderingContext2D;
        g.drawImage(im, 0, 0);
        return [...g.getImageData(8, 8, 1, 1).data];
      });
    expect(px.slice(0, 3)).toEqual([255, 204, 0]);
    // ソースの差分は、そのまま（既存）
    await expect(page.locator('#compare details.cmpsrc')).toBeVisible();
    // 幅の切り替えは、効かないので出さない。外観（ライト／ダーク）は、そのまま左右そろう
    await expect(page.locator('#compare .cmptools [data-width]')).toHaveCount(0);
    await expect(page.locator('#compare .cmptools')).toContainText('1920×1080');
    await shot(page, 'compare-deck');
  });

  test('押すと、左右の枠が、同じ id のスライドへ。その版にないスライド（追加・削除）は、あるほうだけ動く。連動のあとも、`rev`・コメントの入口は出ない（読み取り専用）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openCompare(page, app, V1, V2);
    await expect(rows(page)).toHaveCount(5, { timeout: 15000 });
    await expect.poll(() => curOf(page, 0)).toBe('A');
    await expect.poll(() => curOf(page, 1)).toBe('D');
    await rowOf(page, 'B').locator('.cs-cell').first().click(); // 左の縮小図を押しても、両方
    await expect.poll(() => curOf(page, 0)).toBe('B');
    await expect.poll(() => curOf(page, 1)).toBe('B');
    await rowOf(page, 'C').locator('.cs-cell').click(); // 削除：左にだけある
    await expect.poll(() => curOf(page, 0)).toBe('C');
    expect(await curOf(page, 1)).toBe('B'); // 右は、動かない
    await rowOf(page, 'E').locator('.cs-cell').click(); // 追加：右にだけある
    await expect.poll(() => curOf(page, 1)).toBe('E');
    expect(await curOf(page, 0)).toBe('C');
    await rowOf(page, 'D').locator('.cs-cell').last().click(); // 移動：右の縮小図
    await expect.poll(() => curOf(page, 0)).toBe('D');
    await expect.poll(() => curOf(page, 1)).toBe('D');
    await expect(rowOf(page, 'D').locator('.cs-cell[aria-current="true"]')).toHaveCount(2);
    // 読み取り専用：コメントの入口・要素を選ぶ入口・枠の道具は、出ない
    await expect(page.locator('#compare .apptools, #compare .cap, #compare [data-pick]')).toHaveCount(0);
    await expect(page.locator('#regbtn')).toBeHidden();
    await shot(page, 'compare-deck-linked');
  });

  test('deck でない版が混じる：いまの画面のまま（枠は `?deck=1` でない・スライドの一覧は出ない・幅の切り替えがある）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openCompare(page, app, V1, PLAIN);
    for (const f of [cframes(page).nth(0), cframes(page).nth(1)]) await expect(f).not.toHaveAttribute('src', /deck=1/);
    await expect(page.locator('#compare .cmpslides, #compare .cmpslides-host')).toHaveCount(0);
    await expect(page.locator('#compare .cmptools [data-width]').first()).toBeVisible();
    await expect(page.locator('#compare details.cmpsrc')).toBeVisible();
    // 閉じて、もう一度開いても、同じ
    await page.locator('[data-compare-close]').click();
    await expect(page.locator('#compare')).toHaveCount(0);
  });

  test('閉じる・版を選び直す：枠も一覧も、残らない（根が外れる）。Esc で閉じる', async ({ page, app }) => {
    await app.open(page);
    await openCompare(page, app, V1, V2);
    await expect(rows(page)).toHaveCount(5, { timeout: 15000 });
    await page.locator('[data-compare-select="left"]').selectOption('2');
    await expect(rows(page)).toHaveCount(4, { timeout: 15000 }); // v2 と v2：同じ 4 枚
    await expect(page.locator('#compare .cs-sum')).toContainText('同じ 4');
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
    await expect(page.locator('.cmpslides')).toHaveCount(0);
  });
});

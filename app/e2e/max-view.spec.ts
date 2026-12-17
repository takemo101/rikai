// 最大表示（F74：全ページ）：上のバーの「最大表示」→ 左の一覧・右のコメント欄・上のバーを畳み、本文が窓いっぱい。端の取っ手で、欄が、本文の上に重なって開く（**本文の幅は、欄の開閉で変わらない**）。
// 小さな帯（一覧・コメント・印・全画面・通常へ）・**浮かぶ入力カード**（選んだ場所の近く：同じ状態・同じ下書き）・**印・番号の丸を押すと、その場でスレッド**（返信・解決）・全画面・Esc の順序・保存しない（再読み込みで通常へ・`rikai-ui` は不変）。
// Markdown のページ・HTML のページ（F72：枠の中の文・要素・範囲）・拡大表示の上に開ける・ライト／ダーク・窓の幅（1360・1100・760）。実際の Chrome・本物のマウス・キー。
// 位置の確かめは、**実測**：番号の丸・範囲の枠が、通常と最大表示で、対象に重なり続ける（2px 以内）。全画面は、`document.fullscreenElement`（ヘッドレスで動かないときは、`requestFullscreen` の呼び出しまで）。
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { articleFrame, calm, dragInFrame, innerLocator, openHtml, textRects } from './page-ui';
import { makePng } from './samples';
import { flushRender } from './slide-ui';
import {
  addTextComment,
  box,
  clickUntilPicked,
  dragBox,
  dragSelect,
  fillAndAdd,
  settled,
  shot,
  stableBox,
  ui,
} from './ui';

declare global {
  interface Window {
    /** 全画面の要求の呼び出し回数（`requestFullscreen` の呼び出しを数える） */
    __fs?: number;
  }
}

const appEl = (page: Page): Locator => page.locator('#app');
const composerPop = (page: Page): Locator => page.locator('.max-pop-composer');
const threadPop = (page: Page): Locator => page.locator('.max-pop-thread');
const maxBar = (page: Page): Locator => page.locator('.max-bar');
const handleL = (page: Page): Locator => page.locator('.max-handle-l');
const handleR = (page: Page): Locator => page.locator('.max-handle-r');

async function enterMax(page: Page): Promise<void> {
  await page.locator('#btn-max').click();
  await expect(appEl(page)).toHaveClass(/\bmax\b/);
  await expect(maxBar(page)).toBeVisible();
}
async function exitMax(page: Page): Promise<void> {
  await maxBar(page).getByRole('button', { name: '通常へ' }).click();
  await expect(appEl(page)).not.toHaveClass(/\bmax\b/);
}
const stored = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem('rikai-ui'));
const isMax = (page: Page): Promise<boolean> => appEl(page).evaluate((e) => e.classList.contains('max'));

/** 画像のある資料（範囲のコメント用）に移る */
async function openPicDoc(page: Page, app: RikaiApp): Promise<Locator> {
  await app.switchTopic(
    page,
    'pic',
    '画像の資料',
    '# 画像の資料\n\n前の段落です。写真の上の段落です。\n\n![赤と青](assets/sample.png)\n\n後の段落です。写真の下の段落です。\n',
    { 'sample.png': makePng(400, 240) },
  );
  const img = page.locator('#article img');
  await expect(img).toHaveJSProperty('complete', true);
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(400);
  await img.scrollIntoViewIfNeeded();
  return img;
}

test.describe('最大表示（Markdown のページ）', () => {
  test('入ると、上のバー・版の行・左の一覧・右のコメント欄が畳まれ、本文が窓いっぱい。小さな帯が出る。通常へ戻すと、元どおり（保存した値は、書き換えない）', async ({
    page,
  }) => {
    const u = ui(page);
    const before = await stored(page);
    const side0 = await box(u.side);
    const panel0 = await box(u.panel);
    await expect(page.locator('#btn-max')).toBeVisible();
    await enterMax(page);
    await expect(u.top).toBeHidden();
    await expect(u.side).toBeHidden();
    await expect(u.panel).toBeHidden();
    // 本文の容器は、窓いっぱい
    const doc = await box(u.docscroll);
    const vp = page.viewportSize() as { width: number; height: number };
    expect(doc.x).toBe(0);
    expect(doc.y).toBe(0);
    expect(doc.width).toBe(vp.width);
    expect(doc.height).toBe(vp.height);
    // 小さな帯：右上・5 つのボタン（24px 以上）・名前つき
    const bar = await box(maxBar(page));
    expect(bar.y).toBeLessThan(24);
    expect(bar.x + bar.width).toBeGreaterThan(vp.width - 30);
    for (const name of ['一覧', 'コメント欄', 'コメントの印を隠す', '全画面', '通常へ']) {
      const b = await box(maxBar(page).getByRole('button', { name: new RegExp(`^${name}`) }));
      expect(b.width, name).toBeGreaterThanOrEqual(24);
      expect(b.height, name).toBeGreaterThanOrEqual(24);
    }
    // 取っ手：左右・24px 以上・名前と開閉の状態つき
    for (const [h, name] of [
      [handleL(page), '左の一覧を開く'],
      [handleR(page), '右のコメント欄を開く'],
    ] as const) {
      await expect(h).toHaveAttribute('aria-label', name);
      await expect(h).toHaveAttribute('aria-expanded', 'false');
      const b = await box(h);
      expect(b.width).toBeGreaterThanOrEqual(24);
      expect(b.height).toBeGreaterThanOrEqual(24);
    }
    expect(await stored(page)).toBe(before); // 保存しない：`sideOpen`・`panelW` などは、書き換えない
    await exitMax(page);
    await expect(u.top).toBeVisible();
    const side1 = await box(u.side);
    const panel1 = await box(u.panel);
    expect(side1.width).toBe(side0.width);
    expect(panel1.width).toBe(panel0.width);
    expect(await stored(page)).toBe(before);
  });

  test('取っ手で欄が、本文の上に重なって開く：本文の幅・位置は、欄の開閉で、変わらない（実測：差 0）。同時に開くのは 1 つ。外を押す・取っ手をもう一度で閉じる', async ({
    page,
  }) => {
    const u = ui(page);
    await enterMax(page);
    const a0 = await box(u.article);
    const d0 = await box(u.docscroll);

    await handleL(page).click();
    await expect(u.side).toBeVisible();
    await expect(handleL(page)).toHaveAttribute('aria-expanded', 'true');
    await stableBox(u.side); // 開く動き（0.22 秒）が、終わるまで
    const sideBox = await box(u.side);
    expect(sideBox.x).toBe(0);
    expect(sideBox.height).toBe(page.viewportSize()?.height);
    // 重なっている（本文の上）：本文の左端は、欄の中にある
    const a1 = await box(u.article);
    expect(a1.width).toBe(a0.width);
    expect(a1.x).toBe(a0.x);
    expect(a1.y).toBe(a0.y);
    expect((await box(u.docscroll)).width).toBe(d0.width);

    // 右の取っ手：左の欄を閉じて、右の欄が開く（同時に開くのは 1 つ）
    await handleR(page).click();
    await expect(u.panel).toBeVisible();
    await expect(u.side).toBeHidden();
    const a2 = await box(u.article);
    expect(a2.width).toBe(a0.width);
    expect(a2.x).toBe(a0.x);
    // 右の欄が開いている間、小さな帯は、欄の左へ避ける（欄の道具を、覆わない）
    await stableBox(u.panel);
    const panelBox = await box(u.panel);
    const barBox = await box(maxBar(page));
    expect(barBox.x + barBox.width).toBeLessThanOrEqual(panelBox.x);

    // 取っ手をもう一度：閉じる
    await handleR(page).click();
    await expect(u.panel).toBeHidden();
    // 外（本文）を押す：閉じる
    await handleL(page).click();
    await expect(u.side).toBeVisible();
    await page.mouse.click(Math.round((a0.x + a0.width) / 2) + 300, 300);
    await expect(u.side).toBeHidden();
    // 一覧の中のリンク（ほかのページへ）を押す：閉じる（最大表示は、残る）
    await handleL(page).click();
    await expect(u.side).toBeVisible();
    await u.side.locator('a').first().click();
    await expect(u.side).toBeHidden();
    expect(await isMax(page)).toBe(true);
  });

  test('欄を開くと、フォーカスは欄の中へ移る。Esc で閉じると、開いた取っ手へ戻る（キーボードで、一巡できる）', async ({
    page,
  }) => {
    const u = ui(page);
    await enterMax(page);
    await handleR(page).focus();
    await page.keyboard.press('Enter');
    await expect(u.panel).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#threads'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(u.panel).toBeHidden();
    await expect(handleR(page)).toBeFocused();
    // 小さな帯の「一覧」からも、同じ
    await maxBar(page).getByRole('button', { name: '一覧' }).focus();
    await page.keyboard.press('Enter');
    await expect(u.side).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#side'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(u.side).toBeHidden();
    await expect(maxBar(page).getByRole('button', { name: '一覧' })).toBeFocused();
    expect(await isMax(page)).toBe(true); // 欄を閉じただけ：最大表示は残る
  });

  test('番号の丸・範囲の枠は、通常と最大表示で、対象に重なり続ける（実測：2px 以内）', async ({ page, app }) => {
    const u = ui(page);
    const img = await openPicDoc(page, app);
    await addTextComment(page, '前の段落です', '文へのコメント');
    await u.regbtn.click();
    const ib = await box(img);
    await dragBox(
      page,
      { x: ib.x + ib.width * 0.2, y: ib.y + ib.height * 0.25 },
      { x: ib.x + ib.width * 0.6, y: ib.y + ib.height * 0.7 },
    );
    await settled(page);
    await fillAndAdd(page, '範囲へのコメント');
    await expect(u.bno).toHaveCount(2);

    // 対象との位置関係：文の丸は、強調の最初の行の高さ・範囲の枠は、画像の中の比率
    const measure = () =>
      page.evaluate(() => {
        const mark = document.querySelector('#article mark.hl[data-tid]') as HTMLElement;
        const line = mark.getClientRects()[0] as DOMRect;
        const image = (document.querySelector('#article img') as HTMLElement).getBoundingClientRect();
        const rb = (document.querySelector('#badges .regionbox') as HTMLElement).getBoundingClientRect();
        const t = mark.dataset.tid;
        const dot = document.querySelector(`#badges .bno[data-tid="${t}"]`) as HTMLElement;
        const d = dot.getBoundingClientRect();
        return {
          line: { top: line.top, bottom: line.bottom },
          dotTop: d.top,
          dotMid: d.top + d.height / 2,
          region: {
            x: (rb.left - image.left) / image.width,
            y: (rb.top - image.top) / image.height,
            w: rb.width / image.width,
            h: rb.height / image.height,
          },
          image: { w: image.width, h: image.height },
          dotLeft: d.right,
          markLeft: line.left,
        };
      });
    await img.scrollIntoViewIfNeeded();
    const normal = await measure();
    await enterMax(page);
    await img.scrollIntoViewIfNeeded();
    await expect(u.bno).toHaveCount(2);
    await stableBox(page.locator('#badges .regionbox'));
    const maxed = await measure();
    // 文の丸：強調の最初の行の高さに重なる（行の上端〜下端）・通常との、行からの高さの差が 2px 以内
    expect(maxed.dotMid).toBeGreaterThanOrEqual(maxed.line.top - 2);
    expect(maxed.dotMid).toBeLessThanOrEqual(maxed.line.bottom + 2);
    expect(Math.abs(maxed.dotTop - maxed.line.top - (normal.dotTop - normal.line.top))).toBeLessThanOrEqual(2);
    expect(maxed.markLeft - maxed.dotLeft).toBeGreaterThan(-2); // 丸は、文の左（本文の左の余白）
    // 範囲の枠：画像の中の、同じ比率（実測の差が 2px 以内）
    for (const k of ['x', 'y'] as const) {
      const dpx = Math.abs(maxed.region[k] - normal.region[k]) * (k === 'x' ? maxed.image.w : maxed.image.h);
      expect(dpx, `region.${k}`).toBeLessThanOrEqual(2);
    }
    expect(Math.abs(maxed.region.w - normal.region.w) * maxed.image.w).toBeLessThanOrEqual(2);
    expect(Math.abs(maxed.region.h - normal.region.h) * maxed.image.h).toBeLessThanOrEqual(2);
    // 欄を開閉しても、動かない
    await handleR(page).click();
    await expect(u.panel).toBeVisible();
    const withDrawer = await measure();
    expect(Math.abs(withDrawer.dotTop - maxed.dotTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(withDrawer.region.x - maxed.region.x) * maxed.image.w).toBeLessThanOrEqual(1);
  });

  test('文を選ぶ → 選んだ文の近くの浮かぶカードで追加 → 番号の丸 → 通常へ戻ると、右の欄にカードがある', async ({
    page,
  }) => {
    const u = ui(page);
    await enterMax(page);
    await dragSelect(page, '猫は朝によく鳴きます');
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    const card = composerPop(page);
    await expect(card).toBeVisible();
    await expect(u.composer).toHaveCount(0); // 右のパネルの入力欄は、出さない（入力欄は 1 つだけ）
    const ta = card.locator('textarea');
    await expect(ta).toBeFocused();
    await expect(card.locator('.quote')).toContainText('猫は朝によく鳴きます');
    // 選んだ場所の近く：強調（`mark.pending`）の下・左端がそろう・窓の中
    const mark = await box(u.article.locator('mark.pending'));
    const cb = await box(card);
    const vp = page.viewportSize() as { width: number; height: number };
    expect(cb.y).toBeGreaterThanOrEqual(mark.y + mark.height);
    expect(cb.y - (mark.y + mark.height)).toBeLessThanOrEqual(24);
    expect(Math.abs(cb.x - mark.x)).toBeLessThanOrEqual(8);
    expect(cb.x).toBeGreaterThanOrEqual(0);
    expect(cb.x + cb.width).toBeLessThanOrEqual(vp.width);
    expect(cb.y + cb.height).toBeLessThanOrEqual(vp.height);
    await expect(u.bno).toHaveText(['新']);

    await ta.fill('ここが、わかりません（最大表示から）');
    await card.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(card).toHaveCount(0);
    await expect(u.bno).toHaveText(['1']);
    await expect(maxBar(page).getByRole('button', { name: /コメント欄/ })).toContainText('1');
    expect(await isMax(page)).toBe(true);
    // 追加したカードは、自動では開かない（印を押すと、その場で読める）
    await expect(threadPop(page)).toHaveCount(0);

    await exitMax(page);
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first()).toContainText('ここが、わかりません（最大表示から）');
    await expect(u.composer).toHaveCount(0);
  });

  test('印（強調・番号の丸）を押すと、その場でスレッドが開く：返信・解決ができる。外を押す・×・Esc で閉じる', async ({
    page,
  }) => {
    const u = ui(page);
    await addTextComment(page, '猫は一日に三回、ごはんを食べます', '回数は、決まっていますか');
    await enterMax(page);
    // 番号の丸
    await u.bno.first().click();
    const th = threadPop(page);
    await expect(th).toBeVisible();
    await expect(th).toContainText('回数は、決まっていますか');
    await expect(u.panel).toBeHidden(); // 右の欄は、開かない（その場で開く）
    // 返信
    await th.locator('textarea').fill('返信です（その場から）');
    await th.getByRole('button', { name: '追加' }).click();
    await expect(th).toContainText('返信です（その場から）');
    // 解決
    await th.getByRole('button', { name: '解決' }).click();
    await expect(th.getByRole('button', { name: '再開する' })).toBeVisible();
    await expect(maxBar(page).getByRole('button', { name: /コメント欄/ })).toHaveAttribute('aria-label', /未解決 0 件/);
    // ×で閉じる
    await th.getByRole('button', { name: 'コメントを閉じる' }).click();
    await expect(th).toHaveCount(0);
    // 本文の強調を押す：開く。外を押す：閉じる
    await page.locator('#article mark.hl[data-tid]').first().click();
    await expect(th).toBeVisible();
    await page.mouse.click(40, 600);
    await expect(th).toHaveCount(0);
    // Esc で閉じる（最大表示は残る）
    await u.bno.first().click();
    await expect(th).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(th).toHaveCount(0);
    expect(await isMax(page)).toBe(true);
    // 通常へ戻ると、返信・解決が、右の欄に反映されている
    await exitMax(page);
    await expect(u.panel).toContainText('返信です（その場から）');
  });

  test('下書きは、最大表示の出入りで、消えない：Esc・外・×で、浮かぶカードを閉じても、右の欄・通常へ戻った画面に残る', async ({
    page,
  }) => {
    const u = ui(page);
    await enterMax(page);
    await dragSelect(page, '猫は朝によく鳴きます');
    await u.actComment.click();
    const card = composerPop(page);
    await card.locator('textarea').fill('書きかけの下書き');
    // Esc：カードだけを閉じる（入力欄・下書きは残る）
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    expect(await isMax(page)).toBe(true);
    // 右の取っ手で開くと、右の欄に、書きかけの入力欄がある
    await handleR(page).click();
    await expect(u.composer).toBeVisible();
    await expect(u.composer.locator('textarea')).toHaveValue('書きかけの下書き');
    await handleR(page).click();
    // 通常へ戻る：右の欄の入力欄に、下書きが残っている
    await exitMax(page);
    await expect(u.composer.locator('textarea')).toHaveValue('書きかけの下書き');
    // もう一度、最大表示へ：浮かぶカードが、同じ下書きで出る
    await enterMax(page);
    await expect(card).toBeVisible();
    await expect(card.locator('textarea')).toHaveValue('書きかけの下書き');
    await expect(u.composer).toHaveCount(0);
    // ×・外を押す：同じ
    await card.getByRole('button', { name: /入力欄を閉じる/ }).click();
    await expect(card).toHaveCount(0);
    await exitMax(page);
    await expect(u.composer.locator('textarea')).toHaveValue('書きかけの下書き');
    // 「やめる」は、従来どおり、下書きを捨てる
    await enterMax(page);
    await card.getByRole('button', { name: 'やめる' }).click();
    await expect(card).toHaveCount(0);
    await exitMax(page);
    await expect(u.composer).toHaveCount(0);
  });

  test('Esc の順序：浮かぶ入力カード → 重ねて開いた欄 → 最大表示（1 回の押下で、1 段）', async ({ page }) => {
    const u = ui(page);
    await enterMax(page);
    await dragSelect(page, '猫は朝によく鳴きます');
    await u.actComment.click();
    await expect(composerPop(page)).toBeVisible();
    await handleL(page).click(); // 欄も開く
    await expect(u.side).toBeVisible();
    await expect(composerPop(page)).toBeVisible();
    await page.keyboard.press('Escape'); // ①入力カード
    await expect(composerPop(page)).toHaveCount(0);
    await expect(u.side).toBeVisible();
    expect(await isMax(page)).toBe(true);
    await page.keyboard.press('Escape'); // ②欄
    await expect(u.side).toBeHidden();
    expect(await isMax(page)).toBe(true);
    await page.keyboard.press('Escape'); // ③最大表示
    expect(await isMax(page)).toBe(false);
    await expect(u.top).toBeVisible();
    // 入力欄（下書きの対象）は残っている：右の欄に出る
    await expect(u.composer).toBeVisible();
  });

  test('保存しない：再読み込みで、通常の表示へ戻る。`rikai-ui` は、最大表示の間も、不変', async ({ page, app }) => {
    const before = await stored(page);
    await enterMax(page);
    await handleL(page).click();
    await handleR(page).click();
    expect(await stored(page)).toBe(before);
    await app.open(page);
    await expect(appEl(page)).not.toHaveClass(/\bmax\b/);
    await expect(ui(page).top).toBeVisible();
    expect(await stored(page)).toBe(before);
  });

  test('「印」は、コメントの印（番号の丸・強調）を隠す（保存する値）：隠している間も、入力中の対象の印は残る', async ({
    page,
  }) => {
    const u = ui(page);
    await addTextComment(page, '猫は朝によく鳴きます', '印の確認');
    await enterMax(page);
    const marks = maxBar(page).getByRole('button', { name: 'コメントの印を隠す' });
    await expect(u.bno).toHaveCount(1);
    await expect(u.bno).toBeVisible();
    await marks.click();
    await expect(page.locator('body')).toHaveClass(/hide-marks/);
    await expect(u.bno).toBeHidden();
    // 入力中の対象は、隠さない
    await dragSelect(page, '猫は一日に三回、ごはんを食べます');
    await u.actComment.click();
    await expect(composerPop(page)).toBeVisible();
    await expect(u.bno.filter({ hasText: '新' })).toBeVisible();
    await marks.click();
    await expect(page.locator('body')).not.toHaveClass(/hide-marks/);
    await expect(u.bno).toHaveCount(2);
  });

  test('2 秒、マウスを止めると、取っ手が薄くなる：動かすと戻る。キーボードで選んでいる取っ手は、薄くならない', async ({
    page,
  }) => {
    await page.clock.install(); // 「消えないこと」の確認は、消える時間（2 秒）より長く、時計を進める（`runFor`：実際には待たない）
    await enterMax(page);
    await page.mouse.move(400, 300);
    await expect(appEl(page)).toHaveClass(/\bidle\b/, { timeout: 6000 });
    await expect(handleL(page)).toHaveCSS('pointer-events', 'none');
    await page.mouse.move(420, 320);
    await expect(appEl(page)).not.toHaveClass(/\bidle\b/);
    await expect(handleL(page)).toHaveCSS('opacity', '1');
    // キーボード：フォーカスの輪が出ている取っ手は、薄くならない
    await page.keyboard.press('Tab');
    await handleL(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.clock.runFor(2600); // 消えないこと（否定）の確認：消える時間（2 秒）より、長く進める
    await flushRender(page);
    await expect(page.locator('.max-handle:focus-visible, .max-bar button:focus-visible').first()).toHaveCSS(
      'opacity',
      '1',
    );
  });

  test('全画面：小さな帯のボタンだけ。ブラウザの Esc が全画面を抜けても、最大表示は残る。「通常へ」は、全画面も終える', async ({
    page,
  }) => {
    await enterMax(page);
    // 全画面 API が使えるか（ヘッドレスで、使えないこともある）：呼び出しまでは、必ず確かめる
    await page.evaluate(() => {
      window.__fs = 0;
      const orig = document.documentElement.requestFullscreen.bind(document.documentElement);
      document.documentElement.requestFullscreen = (...a) => {
        window.__fs = (window.__fs ?? 0) + 1;
        return orig(...a);
      };
    });
    const fsBtn = maxBar(page).getByRole('button', { name: '全画面' });
    await expect(fsBtn).toHaveAttribute('aria-pressed', 'false');
    await fsBtn.click();
    await expect.poll(() => page.evaluate(() => window.__fs)).toBe(1);
    const entered = await expect
      .poll(() => page.evaluate(() => document.fullscreenElement !== null), { timeout: 4000 })
      .toBe(true)
      .then(
        () => true,
        () => false,
      );
    if (!entered) {
      // 全画面にできなかった：握りつぶさず、トーストで知らせる
      await expect(ui(page).toast).toContainText('全画面にできませんでした');
      expect(await isMax(page)).toBe(true);
      return;
    }
    await expect(fsBtn).toHaveAttribute('aria-pressed', 'true');
    // ブラウザの Esc 相当（全画面だけが外れる）：最大表示は、残る
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await expect(fsBtn).toHaveAttribute('aria-pressed', 'false');
    expect(await isMax(page)).toBe(true);
    // もう一度、全画面 → 「通常へ」：全画面も終わる
    await fsBtn.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await exitMax(page);
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  });

  test('拡大表示（画像）は、最大表示の上に開く：取っ手・帯・重なる欄は隠れる。Esc は、拡大表示だけを閉じ、最大表示は残る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const img = await openPicDoc(page, app);
    await enterMax(page);
    await handleR(page).click();
    await expect(u.panel).toBeVisible();
    // キーボードで開く（マウスで外を押すと、欄が閉じるため）：画像に焦点を移して、Enter
    await img.scrollIntoViewIfNeeded();
    await img.focus();
    await page.keyboard.press('Enter');
    await expect(u.lightbox).toBeVisible();
    await expect(maxBar(page)).toBeHidden();
    await expect(handleL(page)).toBeHidden();
    await expect(handleR(page)).toBeHidden();
    await expect(u.panel).toBeHidden(); // 重なる欄も、拡大表示の下に出ない
    await page.keyboard.press('Escape');
    await expect(u.lightbox).toBeHidden();
    expect(await isMax(page)).toBe(true);
    await expect(maxBar(page)).toBeVisible();
    await expect(u.panel).toBeVisible(); // 閉じると、欄は、そのまま（開いていた）
  });

  test('版を並べて比べているときは、最大表示のボタンを出さない（比べる画面は、窓の幅を要る）', async ({
    page,
    app,
  }) => {
    await app.apply({ revisions: [{ page: 'root', markdown: '# 猫の観察日記\n\n直した本文です。\n' }] });
    await expect(page.locator('#btn-compare')).toBeVisible();
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(page.locator('#btn-max')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
    await expect(page.locator('#btn-max')).toBeVisible();
  });

  test('案内の画面（トピックがない・読めない）では、最大表示のボタンを出さない', async ({ page }) => {
    await page.evaluate(() => {
      location.hash = '#/no-such-topic/root';
    });
    await expect(page.locator('#btn-max')).toHaveCount(0);
  });
});

test.describe('最大表示：見た目（窓の幅・ライト／ダーク）', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const [w, h] of [
      [1360, 800],
      [1100, 800],
      [760, 700],
    ] as const) {
      test(`${scheme}・${w}px：帯・取っ手が窓に収まる・押す所は 24px 以上・文字・アイコンの色が、AA（文字 4.5：アイコン 3）`, async ({
        page,
      }) => {
        const u = ui(page);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await addTextComment(page, '猫は朝によく鳴きます', '見た目の確認');
        await enterMax(page);
        await shot(page, `max-${scheme}-${w}`);
        const vp = { width: w, height: h };
        const bar = await box(maxBar(page));
        expect(bar.x).toBeGreaterThanOrEqual(0);
        expect(bar.x + bar.width).toBeLessThanOrEqual(vp.width);
        for (const b of await maxBar(page).getByRole('button').all()) {
          const bb = await box(b);
          expect(bb.width).toBeGreaterThanOrEqual(24);
          expect(bb.height).toBeGreaterThanOrEqual(24);
          await expect(b).toHaveAccessibleName(/.+/);
        }
        // 色：帯のボタンの文字（面は帯の背景）・「コメント」の未解決の数
        const colors = await page.evaluate(() => {
          const bar = document.querySelector('.max-bar') as HTMLElement;
          const bg = getComputedStyle(bar).backgroundColor;
          const txt = getComputedStyle(document.querySelector('.max-bar .max-btn') as HTMLElement).color;
          const n = document.querySelector('.max-bar .max-n') as HTMLElement;
          const hd = document.querySelector('.max-handle-l') as HTMLElement;
          return {
            bg,
            txt,
            nFg: getComputedStyle(n).color,
            nBg: getComputedStyle(n).backgroundColor,
            hFg: getComputedStyle(hd).color,
            hBg: getComputedStyle(hd).backgroundColor,
          };
        });
        expect(contrast(colors.txt, colors.bg)).toBeGreaterThanOrEqual(4.5);
        // 数の丸：地の上の、アクセントの文字（地は、帯の背景に、薄い青を重ねたもの：帯の背景との比較で、下限を確かめる）
        expect(contrast(colors.nFg, colors.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(colors.hFg, colors.hBg)).toBeGreaterThanOrEqual(3);
        // 浮かぶ入力カード・スレッド：窓の中
        await dragSelect(page, '猫は一日に三回、ごはんを食べます');
        await u.actComment.click();
        const cb = await box(composerPop(page));
        expect(cb.x).toBeGreaterThanOrEqual(0);
        expect(cb.x + cb.width).toBeLessThanOrEqual(vp.width);
        expect(cb.y + cb.height).toBeLessThanOrEqual(vp.height);
        await shot(page, `max-composer-${scheme}-${w}`);
        await page.keyboard.press('Escape');
        await handleR(page).click();
        await expect(u.panel).toBeVisible();
        await stableBox(u.panel);
        const pb = await box(u.panel);
        expect(pb.x + pb.width).toBeLessThanOrEqual(vp.width + 1);
        await shot(page, `max-panel-${scheme}-${w}`);
      });
    }
  }
});

test.describe('最大表示（タッチ）', () => {
  test.use({ hasTouch: true });
  test('タッチで押した直後は、取っ手が薄くならない（マウスが動くまで）', async ({ page }) => {
    await page.clock.install(); // 「消えないこと」の確認は、消える時間（2 秒）より長く、時計を進める（`runFor`：実際には待たない）
    await enterMax(page);
    await page.touchscreen.tap(400, 300);
    await page.clock.runFor(2600); // 消えないこと（否定）の確認：消える時間（2 秒）より、長く進める
    await flushRender(page);
    await expect(appEl(page)).not.toHaveClass(/\bidle\b/);
    await page.mouse.move(300, 300);
    await expect(appEl(page)).toHaveClass(/\bidle\b/, { timeout: 6000 });
  });
});

test.describe('最大表示（HTML のページ：F72）', () => {
  const SENTENCE = 'ヘッダーのトークンを検証して';

  test('枠の中の文を選ぶ → 選んだ文の近くの浮かぶカードで追加 → 番号の丸 → 印を押すとその場でスレッド。Esc（枠の中にフォーカスがあっても）で順に戻る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await openHtml(page, app, EXPLAINER);
    const before = await stored(page);
    await enterMax(page);
    await expect(page.locator('#article .pagebar')).toBeHidden(); // 幅・外観・要素を選ぶ：最大表示では、帯が、要素を選ぶを持つ
    await expect(maxBar(page).getByRole('button', { name: '要素を選ぶ' })).toBeVisible();
    // 窓いっぱい：枠の幅は、本文の容器の幅（左右の余白を除く）
    const fr = await box(articleFrame(page));
    expect(fr.width).toBeGreaterThan(1000);

    const rs = await dragInFrame(page, SENTENCE);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    const card = composerPop(page);
    await expect(card).toBeVisible();
    await expect(card.locator('textarea')).toBeFocused();
    // 選んだ文の近く（枠の矩形が届いたあと：文の下・左端がそろう）
    const first = rs[0] as { left: number; top: number; bottom: number };
    const last = rs[rs.length - 1] as { bottom: number };
    await expect
      .poll(async () => {
        const cb = await box(card);
        return Math.abs(cb.x - first.left) <= 8 && cb.y >= last.bottom && cb.y - last.bottom <= 24;
      })
      .toBe(true);
    await card.locator('textarea').fill('枠の中の文へ（最大表示）');
    await card.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(card).toHaveCount(0);
    await expect(u.bno).toHaveText(['1']);
    // 印（番号の丸）を押す：その場でスレッド
    await u.bno.first().click();
    await expect(threadPop(page)).toBeVisible();
    await expect(threadPop(page)).toContainText('枠の中の文へ（最大表示）');
    await expect(u.panel).toBeHidden();
    // 枠の中にフォーカスがあるときの Esc：スレッドのカードを閉じる → もう一度で、最大表示を解く
    await innerLocator(page).locator('h2').first().click();
    await page.keyboard.press('Escape');
    await expect(threadPop(page)).toHaveCount(0);
    expect(await isMax(page)).toBe(true);
    // 枠の橋は、150ms に 1 回だけ、Esc を親へ転送する：続けて押しても、2 回目は、届かない（人の操作では、起きない）。届くまで、押し直す
    await expect(async () => {
      await page.keyboard.press('Escape');
      expect(await isMax(page)).toBe(false);
    }).toPass({ timeout: 10_000 });
    expect(await stored(page)).toBe(before);
    await expect(u.threads).toHaveCount(1);
  });

  test('枠の中の印（強調）を押すと、その場でスレッドが開く', async ({ page, app }) => {
    const u = ui(page);
    await openHtml(page, app, EXPLAINER);
    await dragInFrame(page, SENTENCE);
    await u.actComment.click();
    await fillAndAdd(page, '強調を押す');
    await enterMax(page);
    // 枠の中の強調の位置（文の行）を、本物のマウスで押す。最大表示で枠の幅が変わると、強調（橋が描く）の位置は、橋の次の送信（130ms の間引き）で更新される：矩形が落ち着いてから、押す
    await calm(() => textRects(page, SENTENCE));
    // 古い座標を押したときは、強調に当たらず、スレッドが開かない：開くまで、位置を読み直して、押し直す（強調を押すのは、スレッドを開くだけ：押し直しても害はない）
    await expect(async () => {
      const rs = await textRects(page, SENTENCE, false);
      const r = rs[0] as { left: number; top: number; right: number; bottom: number };
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      // 約 2 秒、マウスを止めると、帯が消え、枠は押せなくなる（枠の上のポインターは親に見えないため）：実際の操作と同じく、先にマウスを動かして、枠が押せる状態に戻ってから、押す
      await page.mouse.move(x, y);
      await expect(articleFrame(page)).not.toHaveCSS('pointer-events', 'none', { timeout: 1500 });
      await page.mouse.click(x, y);
      await expect(threadPop(page)).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await expect(threadPop(page)).toContainText('強調を押す');
  });

  test('要素を選ぶ（帯の「要素を選ぶ」）→ 浮かぶカード。Esc は、選択モードの中止だけ（最大表示は残る）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    await enterMax(page);
    const pick = maxBar(page).getByRole('button', { name: '要素を選ぶ' });
    await pick.click();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.max-pick-note')).toContainText('Esc で中止');
    await page.keyboard.press('Escape');
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    expect(await isMax(page)).toBe(true);
    await pick.click();
    await clickUntilPicked(innerLocator(page).locator('.cards li').first(), composerPop(page));
    await expect(composerPop(page)).toContainText('枠から');
    await expect(composerPop(page).locator('textarea')).toBeFocused();
    await composerPop(page).locator('textarea').fill('要素へ');
    await composerPop(page).getByRole('button', { name: 'コメントを追加' }).click();
    await expect(composerPop(page)).toHaveCount(0);
    await expect(ui(page).bno).toHaveCount(1);
  });

  test('範囲を選ぶ（右下のボタン）→ 浮かぶカード：範囲の近く', async ({ page, app }) => {
    const u = ui(page);
    await openHtml(page, app, EXPLAINER);
    await enterMax(page);
    await u.regbtn.click();
    const fb = await box(articleFrame(page));
    await dragBox(page, { x: fb.x + 120, y: fb.y + 160 }, { x: fb.x + 420, y: fb.y + 300 });
    await expect(composerPop(page)).toBeVisible({ timeout: 15_000 });
    const cb = await box(composerPop(page));
    const vp = page.viewportSize() as { width: number; height: number };
    expect(cb.x + cb.width).toBeLessThanOrEqual(vp.width);
    expect(cb.y + cb.height).toBeLessThanOrEqual(vp.height);
    await expect.poll(async () => Math.abs((await box(composerPop(page))).x - (fb.x + 120)) <= 12).toBe(true);
    await expect(u.composer).toHaveCount(0);
  });
});

test.describe('最大表示（狭い窓）', () => {
  for (const w of [420, 360]) {
    test(`窓 ${w}px：上のバーには「最大表示」を置かず（はみ出さない）、「表示」のメニューの中から入れる`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: w, height: 800 });
      await expect(page.locator('#btn-max')).toBeHidden();
      expect(await page.locator('#top').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await page.locator('#btn-view').click();
      await page.locator('#btn-max-menu').click();
      await expect(appEl(page)).toHaveClass(/\bmax\b/);
      await expect(maxBar(page)).toBeVisible();
      await exitMax(page);
    });
  }
});

// クイックラベル：新しいコメントの入力欄（パネル・拡大表示のドック）の、問いのチップ。押すと欄に入る（送らない）・編集して送ると、その本文だけが保存される・キーボード・ライト/ダーク（AA）・狭い窓。
// 実際の Chrome・本物のマウス・キー。資料は、作り物。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { DOC_BASIC } from './samples';
import { box, openComposerOnText, ui } from './ui';

const BT = '```';
const LABELS = [
  ['例で', '具体例で説明してください'],
  ['前提', 'この前提を教えてください'],
  ['なぜ', 'なぜそうなっているのか、理由を教えてください'],
  ['代案', 'ほかの案はありますか'],
  ['用語', 'この言葉の意味を教えてください'],
  ['深掘りして', 'もっと深掘りして説明してください'],
] as const;
const NEEDLE = '猫は一日に三回';

const chips = (c: Locator) => c.locator('.qchip');
const chip = (c: Locator, label: string) => c.getByRole('button', { name: new RegExp(`^${label}：`) });

async function open(page: Page, app: RikaiApp, slug: string, width = 1360) {
  await page.setViewportSize({ width, height: 900 });
  await app.switchTopic(page, slug, 'クイックラベル', DOC_BASIC);
  await openComposerOnText(page, NEEDLE);
  // 開いたときの、欄へのフォーカス（次のフレームで移る）を、待つ：このあとの Tab・クリックの途中で、欄へ戻されない
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test.describe('クイックラベル（新しいコメントの入力欄）', () => {
  test('6 個のチップが、文字で出る。押すと欄に文が入り（カーソルは末尾・フォーカスは欄）、送らない：再読み込みしても、コメントは作られない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await open(page, app, 'ql1');
    await expect(chips(u.composer)).toHaveText(LABELS.map(([l]) => l));
    const area = u.composer.locator('textarea');
    await chip(u.composer, '例で').click();
    await expect(area).toHaveValue('具体例で説明してください');
    await expect(area).toBeFocused();
    expect(await area.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd, e.value.length])).toEqual(
      [12, 12, 12],
    );
    // 入力済みなら、末尾に改行して足す
    await chip(u.composer, '代案').click();
    await expect(area).toHaveValue('具体例で説明してください\nほかの案はありますか');
    await expect(u.threads).toHaveCount(0);
    await expect(u.composer).toBeVisible(); // 送っていない
    await page.reload();
    await expect(page.locator('#article')).toContainText(NEEDLE);
    await expect(u.threads).toHaveCount(0);
    await expect(u.composer).toHaveCount(0);
  });

  test('欄の文を直して「コメントを追加」を押すと、直した本文だけのコメントになる（ラベル名は、入らない）。再読み込みしても、同じ本文', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await open(page, app, 'ql2');
    const area = u.composer.locator('textarea');
    await area.fill('三回の理由');
    await chip(u.composer, '用語').click();
    await expect(area).toHaveValue('三回の理由\nこの言葉の意味を教えてください');
    await page.keyboard.type('（図で）'); // カーソルは末尾：続けて書ける
    await expect(area).toHaveValue('三回の理由\nこの言葉の意味を教えてください（図で）');
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(u.composer).toHaveCount(0);
    await expect(u.threads).toHaveCount(1);
    // 本文は、直した文だけ（textContent。改行を保つ）
    expect(await u.threads.first().locator('.msg.user .body').textContent()).toBe(
      '三回の理由\nこの言葉の意味を教えてください（図で）',
    );
    expect(await u.threads.first().textContent()).not.toContain('用語');
    await page.reload();
    await expect(u.threads).toHaveCount(1);
    expect(await u.threads.first().locator('.msg.user .body').textContent()).toBe(
      '三回の理由\nこの言葉の意味を教えてください（図で）',
    );
  });

  test('入っている問いのチップは「押した」状態（aria-pressed）。もう一度押すと、その行だけが取り除かれる（同じ問いが重ならない）。直した行・書いた文は、そのまま', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await open(page, app, 'ql1t');
    const area = u.composer.locator('textarea');
    await area.fill('ここがわからない');
    await expect(chips(u.composer).and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await chip(u.composer, '代案').click();
    await expect(chip(u.composer, '代案')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(u.composer, '例で')).toHaveAttribute('aria-pressed', 'false');
    // 状態は、色だけでなく、枠の太さでも分かる（幅は変わらない：並びが動かない）
    const w = (await box(chip(u.composer, '代案'))).width;
    await expect(chip(u.composer, '代案')).toHaveCSS('box-shadow', /inset/);
    await chip(u.composer, '前提').click();
    await expect(area).toHaveValue('ここがわからない\nほかの案はありますか\nこの前提を教えてください');
    await chip(u.composer, '代案').click(); // もう一度：その行だけ取り除く
    await expect(area).toHaveValue('ここがわからない\nこの前提を教えてください');
    await expect(chip(u.composer, '代案')).toHaveAttribute('aria-pressed', 'false');
    await expect(chip(u.composer, '前提')).toHaveAttribute('aria-pressed', 'true');
    await expect(area).toBeFocused();
    expect((await box(chip(u.composer, '代案'))).width).toBe(w);
    // 直した行は、入っていない扱い（触らず、足す）
    await area.press('End');
    await page.keyboard.type('（図で）');
    await expect(chip(u.composer, '前提')).toHaveAttribute('aria-pressed', 'false');
    await chip(u.composer, '前提').click();
    await expect(area).toHaveValue('ここがわからない\nこの前提を教えてください（図で）\nこの前提を教えてください');
  });

  test('キーボード：欄から Tab でチップへ・Enter／Space で押せる。押したあとは、欄にフォーカスが戻る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await open(page, app, 'ql3');
    const area = u.composer.locator('textarea');
    await area.fill('');
    await area.focus();
    await page.keyboard.press('Tab');
    await expect(chip(u.composer, '例で')).toBeFocused();
    await expect(chip(u.composer, '例で')).toHaveCSS('outline-style', 'solid'); // フォーカスの輪が見える
    await page.keyboard.press('Enter');
    await expect(area).toHaveValue('具体例で説明してください');
    await expect(area).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(chip(u.composer, '前提')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(area).toHaveValue('具体例で説明してください\nこの前提を教えてください');
    await expect(area).toBeFocused();
  });

  test('拡大表示のドックの入力欄でも、同じチップが効く（パネルと同じ下書き）', async ({ page, app }) => {
    const u = ui(page);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(
      page,
      'ql4',
      'クイックラベル',
      `# 題\n\n${BT}mermaid\nflowchart LR\n  A[始め] --> B[終わり]\n${BT}\n`,
    );
    await expect(page.locator('#article .mermaid-block svg')).toHaveCount(1);
    await page.locator('#article .mermaid-block svg').click();
    const dock = page.locator('#lightbox .fv-dock');
    await expect(dock).toBeVisible();
    await dock.getByRole('button', { name: 'この対象全体にコメント' }).click();
    const dc = dock.locator('.thread.composer');
    await expect(chips(dc)).toHaveCount(6);
    await dc.locator('textarea').fill('図の話');
    await chip(dc, 'なぜ').click();
    await expect(dc.locator('textarea')).toHaveValue('図の話\nなぜそうなっているのか、理由を教えてください');
    await expect(dc.locator('textarea')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#lightbox')).toBeHidden();
    await expect(u.composer.locator('textarea')).toHaveValue('図の話\nなぜそうなっているのか、理由を教えてください'); // パネルに、残る
  });

  // 文字のコントラスト（チップの文字と、背景を重ねた色）
  const ratio = (page: Page, sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => {
        type C = [number, number, number, number];
        const parse = (c: string): C => {
          const p = (c.match(/rgba?\(([^)]+)\)/)?.[1] ?? '0,0,0')
            .split(/[ ,/]+/)
            .filter(Boolean)
            .map(Number);
          return [p[0] as number, p[1] as number, p[2] as number, p[3] ?? 1];
        };
        const lin = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const over = (f: C, b: C): C =>
          [0, 1, 2].map((i) => (f[i] as number) * f[3] + (b[i] as number) * (1 - f[3])).concat(1) as C;
        const lum = (r: C) => 0.2126 * lin(r[0]) + 0.7152 * lin(r[1]) + 0.0722 * lin(r[2]);
        const chain: Element[] = [];
        for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
        let bg: C = [255, 255, 255, 1];
        for (const e of chain) {
          const b = parse(getComputedStyle(e).backgroundColor);
          if (b[3] > 0) bg = over(b, bg);
        }
        const fg = over(parse(getComputedStyle(el).color), bg);
        const [a, b] = [lum(fg), lum(bg)];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：チップの文字は、通常も、押そうとしている（ホバー）ときも、AA（4.5:1）。枠線は、背景と見分けられる`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const u = ui(page);
      await open(page, app, `ql5${scheme}`);
      const first = chip(u.composer, '例で');
      expect(await ratio(page, '.qchip')).toBeGreaterThanOrEqual(4.5);
      await first.hover();
      expect(await ratio(page, '.qchip:hover')).toBeGreaterThanOrEqual(4.5);
      const edge = await first.evaluate((e) => getComputedStyle(e).borderTopColor);
      const card = await u.composer.evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(edge).not.toBe(card);
    });
  }

  for (const width of [760, 560]) {
    test(`狭い窓（${width}px）：チップは、折り返して、入力欄の枠の中に収まり、押せる大きさ（24px 以上）。入力欄・ボタンの行を、はみ出させない`, async ({
      page,
      app,
    }) => {
      const u = ui(page);
      await open(page, app, `ql6w${width}`, width);
      const card = await box(u.composer);
      const all = await chips(u.composer).evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return { l: r.left, r: r.right, t: r.top, h: r.height, w: r.width };
        }),
      );
      expect(all).toHaveLength(6);
      for (const r of all) {
        expect(r.l).toBeGreaterThanOrEqual(card.x - 1);
        expect(r.r).toBeLessThanOrEqual(card.x + card.width + 1);
        expect(r.h).toBeGreaterThanOrEqual(24);
      }
      const noScroll = await u.composer.evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
      expect(noScroll).toBe(true);
      await chip(u.composer, '深掘りして').click();
      await expect(u.composer.locator('textarea')).toHaveValue('もっと深掘りして説明してください');
      await expect(u.composer.getByRole('button', { name: 'コメントを追加' })).toBeVisible();
    });
  }
});

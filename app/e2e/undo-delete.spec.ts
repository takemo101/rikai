// 削除の「元に戻す」（F60）：未送信のコメントを消すと、8 秒（`UNDO_WINDOW_MS`）、消した場所に「元に戻す」の帯。押すと、同じ位置・同じ番号・同じ本文で戻る。
// 戻せない：時間を過ぎた・AI に送った（送信後は、帯も消える）。リロード・別のタブでも、データが壊れない（消したのが残る・戻したのが消える・二重になる、が起きない）。実際の Chrome。資料・コメントは、作り物。
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { UNDO_WINDOW_MS } from '../src/shared/undo';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';
import { addTextComment, box, dragBox, fillAndAdd, settled, submitAll, ui } from './ui';

const TEXTS = ['猫は朝によく鳴きます', '猫は一日に三回', '猫は一日に十六時間'] as const;
const UNDO = '元に戻す';
// 画面の更新（通知）で、帯が消えるまでの待ち：自然な時間切れ（`UNDO_WINDOW_MS`）より短く（時間切れで、通ってしまわない）
const GUARD_MS = UNDO_WINDOW_MS / 2;

// サーバーが持つ、いまのスレッド（threads.json の中身。画面の表示ではなく、保存されたデータで比べる）
async function threadsOf(app: RikaiApp, slug = app.slug): Promise<Json[]> {
  return JSON.parse((await app.http(`/api/topic/${slug}`, { auth: true })).body).threads;
}
const STRIP = '[data-undo-strip]';
// 削除した場所の帯（右のパネルの中。拡大表示のドックの帯は、`dockStrip`）
const strips = (page: Page): Locator => ui(page).panel.locator(STRIP);
const undoBtn = (page: Page): Locator => strips(page).getByRole('button', { name: UNDO });
const cardsText = (page: Page) => ui(page).threads.locator('.msg.user .body');

async function addThree(page: Page) {
  for (const [i, t] of TEXTS.entries()) await addTextComment(page, t, `コメント${i + 1}`);
  await expect(ui(page).bno).toHaveText(['1', '2', '3']);
}

// 削除の応答（undo の ID）を取りながら、カードの「削除」を押す
async function deleteCard(page: Page, card: Locator): Promise<{ undo: string; round: number }> {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/delete')),
    card.getByRole('button', { name: '削除' }).click(),
  ]);
  return res.json();
}

test.describe('元に戻す（削除の取り消し）', () => {
  test('削除 → 帯 → 元に戻す：同じ位置・同じ番号・同じ本文で戻る（保存されたデータが、削除前と同じ）。リロードしても残る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addThree(page);
    const before = await threadsOf(app);
    const nums = ['1', '2', '3'];

    await deleteCard(page, u.threads.nth(1));
    await expect(u.threads).toHaveCount(2);
    await expect(u.bno).toHaveText(['1', '2']); // 3 番だった印が、2 番になる
    await expect(u.toast).toContainText('コメントを削除しました');
    await expect(u.toast).not.toHaveClass(/err/);
    await expect(page.locator('#toast-region')).toHaveAttribute('aria-live', 'polite');
    await expect(undoBtn(page)).toBeVisible();

    await undoBtn(page).click();
    await expect(u.toast).toHaveText('元に戻しました');
    await expect(undoBtn(page)).toHaveCount(0);
    await expect(u.threads).toHaveCount(3);
    await expect(cardsText(page)).toHaveText(['コメント1', 'コメント2', 'コメント3']); // 同じ並び
    await expect(u.bno).toHaveText(nums);
    expect(await threadsOf(app)).toEqual(before); // ID・位置・本文・アンカー・時刻まで、同じ

    await app.open(page); // リロード：戻したものが、残る
    await expect(u.threads).toHaveCount(3);
    await expect(cardsText(page)).toHaveText(['コメント1', 'コメント2', 'コメント3']);
    expect(await threadsOf(app)).toEqual(before);
  });

  test('消したあとリロード・別のタブでも、消したまま（残らない）。別のタブで見ていても、戻すと 1 つだけ現れる（二重にならない）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addThree(page);
    const before = await threadsOf(app);
    const other = await page.context().newPage();
    await app.open(other);
    await expect(ui(other).threads).toHaveCount(3);

    await deleteCard(page, u.threads.nth(0));
    await expect(undoBtn(page)).toBeVisible();
    await expect(ui(other).threads).toHaveCount(2); // 別のタブにも、反映される
    await app.open(page); // リロード：トーストは消えるが、消したまま
    await expect(u.threads).toHaveCount(2);
    expect((await threadsOf(app)).map((t) => t.id)).toEqual(before.slice(1).map((t) => t.id));

    // 別のタブで消して、そのタブで戻す：もとのタブにも、1 つだけ現れる
    await expect(ui(other).threads).toHaveCount(2);
    await deleteCard(other, ui(other).threads.first());
    await expect(ui(other).threads).toHaveCount(1);
    await undoBtn(other).click();
    await expect(ui(other).threads).toHaveCount(2);
    await expect(u.threads).toHaveCount(2); // もとのタブも、同じ（二重にならない）
    expect((await threadsOf(app)).map((t) => t.id)).toEqual(before.slice(1).map((t) => t.id));
    await other.close();
  });

  test('UNDO_WINDOW_MS（実時間）で、帯が消える：消えるまでが、その長さの前後 0.5〜2.5 秒。消えたあとは、削除したまま。トーストは、2.8 秒で消えて、帯は残る', async ({
    page,
    app,
  }) => {
    test.setTimeout(UNDO_WINDOW_MS + 30_000);
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '消えるコメント');
    await deleteCard(page, u.threads.first());
    await expect(undoBtn(page)).toBeVisible();
    const shown = Date.now();
    await expect(u.toast).toBeHidden({ timeout: 6000 }); // トーストは、先に消える
    await expect(undoBtn(page)).toBeVisible(); // 帯は、残る
    await expect(strips(page)).toHaveCount(0, { timeout: UNDO_WINDOW_MS + 3000 });
    const ms = Date.now() - shown;
    expect(ms).toBeGreaterThanOrEqual(UNDO_WINDOW_MS - 500); // 短すぎない
    expect(ms).toBeLessThanOrEqual(UNDO_WINDOW_MS + 2500); // 長すぎない
    await expect(u.threads).toHaveCount(0);
    expect(await threadsOf(app)).toEqual([]);
  });

  test('続けて消すと、帯は最後の 1 件のものだけ（前の帯は消え、そう伝わる）。それを戻すと、その 1 件だけが戻る（前のものは、戻らない）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addThree(page);
    const before = await threadsOf(app);
    await deleteCard(page, u.threads.nth(0));
    await expect(u.threads).toHaveCount(2);
    await expect(u.toast).not.toContainText('戻せなくなりました'); // 最初の削除：前のものは、ない
    await expect(strips(page)).toHaveCount(1);
    await expect(strips(page)).not.toContainText('戻せなくなりました');
    await deleteCard(page, u.threads.nth(0));
    await expect(u.threads).toHaveCount(1);
    await expect(u.toast).toContainText('1 つ前の削除は、戻せなくなりました'); // 読み上げ
    await expect(strips(page)).toHaveCount(1); // 帯は、最後の 1 件だけ
    await expect(strips(page)).toContainText('1 つ前の削除は、戻せなくなりました'); // 戻せるのが最後の 1 件だけだと、その場で見える
    await undoBtn(page).click();
    await expect(u.threads).toHaveCount(2);
    await expect(cardsText(page)).toHaveText(['コメント2', 'コメント3']);
    expect((await threadsOf(app)).map((t) => t.id)).toEqual(before.slice(1).map((t) => t.id));
  });

  test('キーボード：削除（Enter）→ 元に戻す（Enter）のあと、フォーカスは、戻したカードの「削除」へ（ページの先頭に飛ばない）', async ({
    page,
  }) => {
    const u = ui(page);
    await addThree(page);
    await u.threads.nth(1).getByRole('button', { name: '削除' }).focus();
    await page.keyboard.press('Enter');
    await expect(undoBtn(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(u.threads).toHaveCount(3);
    await expect(u.threads.nth(1).getByRole('button', { name: '削除' })).toBeFocused();
  });

  test('AI に送ったあとは、戻せない：送ると帯が消え、ボタンがない。古い「元に戻す」の要求は、サーバーが断る（送ったものが、増えない）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '残すコメント');
    await addTextComment(page, TEXTS[1], '消すコメント');
    const del = await deleteCard(page, u.threads.nth(1));
    await expect(undoBtn(page)).toBeVisible();

    await submitAll(page);
    await expect(u.toast).toContainText('第1回として AI に送りました');
    await expect(undoBtn(page)).toHaveCount(0);
    const r = await app.nextRound();
    expect(r.items).toHaveLength(1);

    const res = await app.http('/api/restore', {
      method: 'POST',
      auth: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: app.slug, undo: del.undo }),
    });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body).error).toContain('AI に送ったあと');
    await expect(u.threads).toHaveCount(1);
    expect(await threadsOf(app)).toHaveLength(1);
  });

  test('ほかのタブで AI に送ったときも、このタブの「元に戻す」は消える', async ({ page, app }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '残すコメント');
    await addTextComment(page, TEXTS[1], '消すコメント');
    await deleteCard(page, u.threads.nth(1));
    await expect(undoBtn(page)).toBeVisible();
    const sent = await app.http('/api/submit', {
      method: 'POST',
      auth: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: app.slug }),
    });
    expect(sent.status).toBe(200);
    await expect(undoBtn(page)).toHaveCount(0, { timeout: GUARD_MS });
  });

  test('キーボードだけで戻せる：削除（Enter）→ フォーカスが「元に戻す」に移る → Enter で戻る', async ({ page }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], 'キーボードで');
    await u.threads.first().getByRole('button', { name: '削除' }).focus();
    await page.keyboard.press('Enter');
    await expect(u.threads).toHaveCount(0);
    await expect(undoBtn(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first()).toContainText('キーボードで');
  });

  test('トピックが終了したら、「元に戻す」は消える（押しても、サーバーが断るボタンを残さない）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '消す');
    await deleteCard(page, u.threads.first());
    await expect(undoBtn(page)).toBeVisible();
    await app.http('/api/end', {
      method: 'POST',
      auth: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: app.slug }),
    });
    await expect(undoBtn(page)).toHaveCount(0, { timeout: GUARD_MS });
    expect(await threadsOf(app)).toEqual([]);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：帯の文字とボタンの文字が AA（4.5:1）・焦点の輪・残り時間の線が見える・狭い窓（760px）でも、パネルの中に収まる`, async ({
      page,
    }) => {
      const u = ui(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 760, height: 800 });
      await addTextComment(page, TEXTS[0], '色の確認');
      await deleteCard(page, u.threads.first());
      const btn = undoBtn(page);
      await expect(btn).toBeFocused();
      const m = await page.evaluate(() => {
        const lin = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as [number, number, number];
        const lum = (c: [number, number, number]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const ratio = (a: string, b: string) => {
          const [l1, l2] = [lum(rgb(a)), lum(rgb(b))];
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const panel = document.getElementById('threads') as HTMLElement;
        const strip = panel.querySelector('[data-undo-strip]') as HTMLElement;
        const b = strip.querySelector('button') as HTMLElement;
        const text = strip.querySelector('.us-text') as HTMLElement;
        const timer = strip.querySelector('.us-timer') as HTMLElement;
        const face = getComputedStyle(panel).backgroundColor; // 帯は、パネルの面の上（背景は、透明）
        const bs = getComputedStyle(b);
        const bf = bs.backgroundColor;
        const sr = strip.getBoundingClientRect();
        const pr = panel.getBoundingClientRect();
        return {
          text: ratio(getComputedStyle(text).color, face),
          button: ratio(bs.color, bf),
          ring: ratio(bs.outlineColor, face),
          ringWidth: Number.parseFloat(bs.outlineWidth),
          timer: ratio(getComputedStyle(timer).backgroundColor, face),
          inside: sr.left >= pr.left && sr.right <= pr.right,
          noHScroll: panel.scrollWidth <= panel.clientWidth,
        };
      });
      expect(m.text).toBeGreaterThanOrEqual(4.5);
      expect(m.button).toBeGreaterThanOrEqual(4.5);
      expect(m.ring).toBeGreaterThanOrEqual(3);
      expect(m.ringWidth).toBeGreaterThanOrEqual(2);
      expect(m.timer).toBeGreaterThanOrEqual(3);
      expect(m.inside).toBe(true);
      expect(m.noHScroll).toBe(true);
      await btn.click();
      await expect(u.threads).toHaveCount(1);
    });
  }

  test('帯は、消したカードの場所に出て、高さが同じ：上下のカードも、関連の線も、動かない。戻すと、同じ場所・同じ線に戻る。トーストは、見えない（読み上げだけ）', async ({
    page,
  }) => {
    const u = ui(page);
    await addThree(page);
    await page.mouse.move(5, 5);
    await expect(page.locator('#links path[data-tid]')).toHaveCount(3);
    const snap = () =>
      page.evaluate(() => {
        const panel = document.getElementById('threads') as HTMLElement;
        const pr = panel.getBoundingClientRect();
        const cards = [...panel.querySelectorAll<HTMLElement>('.thread[data-tid]')].map((c) => {
          const r = c.getBoundingClientRect();
          return { tid: c.dataset.tid as string, top: r.top - pr.top, h: r.height };
        });
        const links = Object.fromEntries(
          [...document.querySelectorAll<SVGPathElement>('#links path[data-tid]')].map((p) => [
            p.getAttribute('data-tid'),
            p.getAttribute('d'),
          ]),
        );
        return { cards, links };
      });
    const before = await snap();
    const [c0, c1, c2] = before.cards;

    await deleteCard(page, u.threads.nth(1));
    await expect(u.threads).toHaveCount(2);
    const strip = strips(page);
    await expect(strip).toHaveCount(1);
    await page.mouse.move(5, 5);
    await expect(page.locator('#links path[data-tid]')).toHaveCount(2);
    // 並び：1 つ目のカード → 帯 → 3 つ目のカード
    const order = await page.evaluate(() =>
      [
        ...(document.getElementById('threads') as HTMLElement).querySelectorAll('.thread[data-tid], [data-undo-strip]'),
      ].map((e) => (e as HTMLElement).dataset.tid ?? 'strip'),
    );
    expect(order).toEqual([c0?.tid, 'strip', c2?.tid]);
    const sb = await box(strip);
    expect(Math.abs(sb.height - (c1?.h ?? 0))).toBeLessThanOrEqual(0.5); // 消したカードと、同じ高さ
    const mid = await snap();
    expect(mid.cards.map((c) => c.tid)).toEqual([c0?.tid, c2?.tid]);
    for (const [i, c] of [c0, c2].entries())
      expect(Math.abs((mid.cards[i]?.top ?? 0) - (c?.top ?? 0))).toBeLessThanOrEqual(0.5); // 上下のカードは、動かない
    expect(mid.links[c0?.tid ?? '']).toBe(before.links[c0?.tid ?? '']); // 関連の線も、同じ
    expect(mid.links[c2?.tid ?? '']).toBe(before.links[c2?.tid ?? '']);
    // トーストは、見えない（読み上げの窓口だけ）
    const t = await box(u.toast);
    expect(t.width).toBeLessThanOrEqual(1);
    expect(t.height).toBeLessThanOrEqual(1);
    // ボタンは、削除したカードの場所（右のパネルの中）：下の中央のトーストの位置ではない
    const ub = await box(undoBtn(page));
    const pb = await box(u.panel);
    expect(ub.x).toBeGreaterThanOrEqual(pb.x);
    expect(ub.x + ub.width).toBeLessThanOrEqual(pb.x + pb.width);

    await undoBtn(page).click();
    await expect(u.threads).toHaveCount(3);
    await expect(strip).toHaveCount(0);
    await page.mouse.move(5, 5);
    await expect(page.locator('#links path[data-tid]')).toHaveCount(3);
    const after = await snap();
    expect(after.cards.map((c) => [c.tid, Math.round(c.top), Math.round(c.h)])).toEqual(
      before.cards.map((c) => [c.tid, Math.round(c.top), Math.round(c.h)]),
    );
    expect(after.links).toEqual(before.links);
  });

  test('発言だけを消すと、そのカードの中の、その発言の場所に帯が出る（カードの高さは、動かない）。戻すと、同じ位置に戻る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '最初のコメント');
    await addTextComment(page, TEXTS[1], '別のコメント');
    const card = u.threads.first();
    for (const t of ['返信その 1', '返信その 2']) {
      await card.getByPlaceholder(/^返信/).fill(t);
      await card.getByRole('button', { name: '追加' }).click();
      await expect(card.locator('.msg.user .body').filter({ hasText: t })).toHaveCount(1);
    }
    await expect(card.locator('.msg.user .body')).toHaveText(['最初のコメント', '返信その 1', '返信その 2']);
    const before = await threadsOf(app);
    await page.mouse.move(5, 5);
    const h0 = (await box(card)).height;
    const top1 = (await box(u.threads.nth(1))).y;

    await card.locator('.msg.user').nth(1).getByRole('button', { name: '削除' }).click(); // 「返信その 1」
    await expect(card.locator('.msg.user .body')).toHaveText(['最初のコメント', '返信その 2']);
    const inCard = card.locator(STRIP);
    await expect(inCard).toHaveCount(1);
    await expect(strips(page)).toHaveCount(1);
    expect(
      await inCard.evaluate((e) => [e.previousElementSibling?.textContent, e.nextElementSibling?.textContent]),
    ).toEqual([expect.stringContaining('最初のコメント'), expect.stringContaining('返信その 2')]);
    await page.mouse.move(5, 5);
    expect(Math.abs((await box(card)).height - h0)).toBeLessThanOrEqual(0.5); // カードの高さは、同じ
    expect(Math.abs((await box(u.threads.nth(1))).y - top1)).toBeLessThanOrEqual(0.5); // 下のカードも、動かない
    await expect(u.toast).toContainText('返信を削除しました');

    await undoBtn(page).click();
    await expect(card.locator('.msg.user .body')).toHaveText(['最初のコメント', '返信その 1', '返信その 2']);
    await expect(strips(page)).toHaveCount(0);
    expect(await threadsOf(app)).toEqual(before);
  });

  test('右パネルのタブを切り替えても、帯は残る（解決済みのタブでは先頭・未解決・すべてでは、消した場所）。ほかで、スレッドが増えて、取り直されても、帯は同じ場所に残る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addThree(page);
    await deleteCard(page, u.threads.nth(1));
    await expect(strips(page)).toHaveCount(1);
    const orderOf = () =>
      page.evaluate(() =>
        [
          ...(document.getElementById('threads') as HTMLElement).querySelectorAll(
            '.thread[data-tid], [data-undo-strip]',
          ),
        ].map((e) => ((e as HTMLElement).dataset.tid ? 'card' : 'strip')),
      );
    expect(await orderOf()).toEqual(['card', 'strip', 'card']);
    for (const name of [/^解決済み/, /^すべて/, /^未解決/]) {
      await u.panel.getByRole('tab', { name }).click();
      await expect(strips(page)).toHaveCount(1);
      await expect(strips(page)).toBeVisible();
    }
    expect(await orderOf()).toEqual(['card', 'strip', 'card']);
    // 解決済みのタブは、先頭
    await u.panel.getByRole('tab', { name: /^解決済み/ }).click();
    expect(await orderOf()).toEqual(['strip']);
    await u.panel.getByRole('tab', { name: /^未解決/ }).click();

    // 別の発信元（別のタブ・AI）で、スレッドが増えた：SSE で、取り直される。帯は、残り、DOM も同じ
    const el = await strips(page).elementHandle();
    expect(el).not.toBeNull();
    await app.http('/api/comment', {
      method: 'POST',
      auth: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: app.slug,
        page: 'root',
        version: 1,
        anchor: {
          blockId: 'b0',
          blockHash: '',
          blockTag: 'H1',
          blockText: '',
          quote: '',
          prefix: '',
          suffix: '',
          label: '見出し',
        },
        text: '別のコメント',
      }),
    });
    await expect(u.threads).toHaveCount(3);
    await expect(strips(page)).toHaveCount(1);
    expect(await strips(page).evaluate((e, h) => e === h, el)).toBe(true);
  });

  test('キーボード：帯の「元に戻す」は、Tab の順で、削除したカードの場所（1 つ目と 3 つ目の間）にある。フォーカスは、そこへ移る', async ({
    page,
  }) => {
    const u = ui(page);
    await addThree(page);
    await u.threads.nth(1).getByRole('button', { name: '削除' }).focus();
    await page.keyboard.press('Enter');
    await expect(undoBtn(page)).toBeFocused();
    // 次の Tab で、3 つ目のカードへ進む（帯は、1 つ目と 3 つ目の間）
    await page.keyboard.press('Tab');
    await expect(u.threads.nth(1).locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Shift+Tab');
    await expect(undoBtn(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(u.threads).toHaveCount(3);
    await expect(u.threads.nth(1).getByRole('button', { name: '削除' })).toBeFocused();
  });
});

test.describe('範囲コメント・画像つきも、同じに戻る', () => {
  const DOC_IMG = `# 画像の資料\n\n前の段落です。\n\n![赤と青](assets/sample.png)\n\n後の段落です。\n`;

  test('画像の範囲（切り出しの画像つき）：削除してもファイル（assets/）は残り、戻すと、範囲の枠・番号・画像・保存データが、削除前と同じ', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.switchTopic(page, 'pic', '画像の資料', DOC_IMG, { 'sample.png': makePng(400, 240) });
    const img = page.locator('#article img');
    await expect(img).toHaveJSProperty('complete', true);
    await img.scrollIntoViewIfNeeded();
    const ib = await box(img);
    await u.regbtn.click();
    await dragBox(
      page,
      { x: ib.x + ib.width * 0.25, y: ib.y + ib.height * 0.25 },
      { x: ib.x + ib.width * 0.75, y: ib.y + ib.height * 0.75 },
    );
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    await settled(page);
    await fillAndAdd(page, '赤と青の境目は？');
    const placed = u.badges.locator('.regionbox:not(.pending)');
    await expect(placed).toHaveCount(1);
    const boxBefore = await box(placed);
    const before = await threadsOf(app, 'pic');
    const assets = path.join(app.root, '.rikai', 'pic', 'assets');
    const files = fs.readdirSync(assets).sort();
    expect(files.length).toBeGreaterThanOrEqual(2); // 資料の画像と、切り出した画像
    expect(before[0].anchor.rect).toBeTruthy();
    expect(before[0].messages[0].images).toHaveLength(1);

    await deleteCard(page, u.threads.first());
    await expect(u.threads).toHaveCount(0);
    await expect(placed).toHaveCount(0);
    expect(fs.readdirSync(assets).sort()).toEqual(files); // 画像のファイルは、削除で消えない

    await undoBtn(page).click();
    await expect(u.threads).toHaveCount(1);
    await expect(placed).toHaveCount(1);
    await expect(u.bno).toHaveText(['1']);
    const boxAfter = await box(placed);
    expect(Math.abs(boxAfter.x - boxBefore.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxAfter.y - boxBefore.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxAfter.width - boxBefore.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxAfter.height - boxBefore.height)).toBeLessThanOrEqual(2);
    const thumb = u.threads.first().locator('.msg.user img');
    await expect(thumb).toHaveCount(1);
    await expect.poll(() => thumb.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true); // 戻した画像が、実際に読める
    expect(await threadsOf(app, 'pic')).toEqual(before);
  });

  test('文の範囲の選択（引用つき）と、要素の選択（frameMeta つき）のコメントも、保存データが同じに戻る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addTextComment(page, TEXTS[0], '文のコメント');
    // 要素の選択の形（枠から取った情報）：実際の API で作る（本物の枠の操作は、frame-meta.spec が試す）
    const r = await app.http('/api/comment', {
      method: 'POST',
      auth: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: app.slug,
        page: 'root',
        version: 1,
        anchor: {
          blockId: 'b0',
          blockHash: '',
          blockTag: 'H1',
          blockText: '',
          quote: '',
          prefix: '',
          suffix: '',
          label: '枠から：button',
        },
        text: '要素のコメント',
        frameMeta: {
          pick: {
            selector: 'button.primary',
            tag: 'button',
            text: 'ログイン',
            rect: { x: 24, y: 312, w: 320, h: 40 },
            styles: { color: 'rgb(255, 255, 255)' },
            frame: { w: 634, h: 400 },
          },
          state: '{"step":2}',
        },
      }),
    });
    expect(r.status).toBe(200);
    await expect(u.threads).toHaveCount(2);
    const before = await threadsOf(app);
    expect(before[1].messages[0].frameMeta.pick.selector).toBe('button.primary');
    for (const i of [1, 0]) {
      await deleteCard(page, u.threads.nth(i));
      await expect(u.threads).toHaveCount(1);
      await undoBtn(page).click();
      await expect(u.threads).toHaveCount(2);
      expect(await threadsOf(app)).toEqual(before);
    }
  });
});

test.describe('拡大表示のドック（F43）', () => {
  const DOC = '# 画像の資料\n\n前の段落です。\n\n![赤と青](assets/sample.png)\n\n後の段落です。\n';
  const dock = (page: Page): Locator => page.locator('#lightbox .fv-dock');

  test('ドックで消すと、帯はドックの、消したカードの場所に出る（パネルには出ない）。戻すと、ドックのカードが同じ場所に戻る。ドックを閉じると、帯はパネルに移る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.switchTopic(page, 'pic', '画像の資料', DOC, { 'sample.png': makePng(400, 240) });
    const img = page.locator('#article img');
    await expect(img).toHaveJSProperty('complete', true);
    await img.scrollIntoViewIfNeeded();
    await img.click();
    await expect(dock(page)).toBeVisible();
    // 同じ対象に、コメントを 1 つ（ドックから）
    await dock(page).getByRole('button', { name: 'この対象全体にコメント' }).click();
    await dock(page).locator('.thread.composer textarea').fill('ドックのコメント');
    await dock(page).getByRole('button', { name: 'コメントを追加' }).click();
    const cards = dock(page).locator('.thread:not(.composer)');
    await expect(cards).toHaveCount(1);
    const before = await threadsOf(app, 'pic');

    await cards.first().getByRole('button', { name: '削除' }).click();
    await expect(cards).toHaveCount(0);
    const inDock = dock(page).locator(STRIP);
    await expect(inDock).toHaveCount(1);
    await expect(dock(page).locator('.fv-empty')).toHaveCount(0); // 帯が、そこにある間は、「まだコメントがありません」を出さない
    await expect(u.panel.locator(STRIP)).toHaveCount(0); // パネルには、重ねて出さない（後ろは、操作できない）
    const db = await box(dock(page));
    const ib = await box(inDock.getByRole('button', { name: UNDO }));
    expect(ib.x).toBeGreaterThanOrEqual(db.x);
    expect(ib.x + ib.width).toBeLessThanOrEqual(db.x + db.width);
    await inDock.getByRole('button', { name: UNDO }).click();
    await expect(cards).toHaveCount(1);
    await expect(inDock).toHaveCount(0);
    expect(await threadsOf(app, 'pic')).toEqual(before);

    // もう一度消して、ドックを閉じる：帯は、パネルに（閉じたドックには、残らない）
    await cards.first().getByRole('button', { name: '削除' }).click();
    await expect(inDock).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#lightbox')).toBeHidden();
    await expect(u.panel.locator(STRIP)).toHaveCount(1);
    await u.panel.locator(STRIP).getByRole('button', { name: UNDO }).click();
    await expect(u.threads).toHaveCount(1);
    expect(await threadsOf(app, 'pic')).toEqual(before);
  });
});

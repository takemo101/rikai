// 左の一覧（#side）の収まり：トピックが多くても、目次が画面の外へ押し出されない・少ないときは縮めない・狭い窓のドロワーは、開くと焦点が一覧の中に入り、Esc で開いたボタンへ戻る。実際の Chrome。資料は、作り物。
import { expect, test } from './fixtures';
import { DOC_BASIC } from './samples';

test.describe('左の一覧：トピックが多くても、目次が見える', () => {
  test('トピックが 15 個あっても、一覧の中でスクロールしない（左の一覧全体が、1 つのスクロール）：グループごとの先頭の数件＋「ほか n 件」で収まり、目次は、最初の画面に見える。いまのトピックの行は、見える所にある', async ({
    page,
    app,
  }) => {
    for (let i = 1; i <= 14; i++) {
      await app.cli(['new', `old-${i}`, '--title', `過去の資料 ${i}`], `# 過去の資料 ${i}\n\n作り物の本文です。\n`);
    }
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    // 目次（猫の観察日記には、見出しが 3 つある）が、出ている
    const toc = page.getByRole('navigation', { name: 'この資料の見出し' });
    await expect(toc).toBeVisible();
    const m = await page.evaluate(() => {
      const side = document.querySelector<HTMLElement>('#side');
      const nav = document.querySelector<HTMLElement>('#side .toc');
      const cur = side?.querySelector<HTMLElement>('li.cur');
      if (!side || !nav || !cur) throw new Error('一覧がありません');
      const s = side.getBoundingClientRect();
      const c = cur.getBoundingClientRect();
      // 一覧の中の入れ子のスクロール：左の一覧（#side）以外に、縦にスクロールできる要素
      const nested = [...side.querySelectorAll<HTMLElement>('*')].filter((e) => {
        const oy = getComputedStyle(e).overflowY;
        return (oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1;
      });
      return {
        rows: side.querySelectorAll('.topics li').length,
        nested: nested.length,
        tocTop: nav.getBoundingClientRect().top,
        curInSide: c.top >= s.top - 1 && c.bottom <= s.bottom + 1,
      };
    });
    expect(m.nested, '入れ子のスクロールが、ない').toBe(0);
    expect(m.rows, '先頭の数件だけ（15 件を全部出さない）').toBeLessThan(15);
    expect(m.tocTop, '目次は、画面の下半分へ押し出されない（15 行を全部出すと、650px 付近になる）').toBeLessThan(450);
    expect(m.curInSide, 'いまのトピックの行が、見える所にある').toBe(true);
    await expect(page.getByRole('button', { name: /^ほか \d+ 件を表示$/ })).toBeVisible();
  });

  test('トピックが少ないときは、これまでと同じ（一覧は縮めず・スクロールもしない）', async ({ page, app }) => {
    await app.addTopic('second', '二つ目の資料', DOC_BASIC);
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    const m = await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('#side .topics');
      if (!list) throw new Error('一覧がありません');
      return { rows: list.children.length, scrollable: list.scrollHeight > list.clientHeight + 1 };
    });
    expect(m.rows).toBeGreaterThanOrEqual(2);
    expect(m.scrollable).toBe(false);
  });
});

test.describe('狭い窓の左の一覧（ドロワー）：キーボード', () => {
  test('ボタンで開くと、焦点が一覧の中（いまのトピック）に入る。Esc でしまうと、焦点は開いたボタンに戻る', async ({
    page,
    app,
  }) => {
    // いまのトピック（demo）より、一覧の前にあるトピック：先頭の項目ではなく、いまのトピックに焦点が入ること
    await app.cli(['new', 'aaa-first', '--title', '先頭のトピック'], '# 先頭のトピック\n\n作り物の本文です。\n');
    await page.setViewportSize({ width: 760, height: 800 });
    await app.open(page);
    const btn = page.locator('#btn-side');
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeVisible();
    await expect(page.locator('#side li.cur > a'), '焦点が、一覧の中のいまのトピックに入る').toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await expect(btn, '焦点が、開いたボタンへ戻る').toBeFocused();
  });
});

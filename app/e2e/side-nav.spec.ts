// 左の一覧（#side）：トピックが多くても使える（グループ・並び・畳み・「ほか n 件」・絞り込み・キーボード・節の開閉・保存）。実際の Chrome・本物のマウスとキー。資料・コメントは、作り物。
import type { Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { ui } from './ui';

const JSON_H = { 'content-type': 'application/json' };
const ANCHOR = {
  blockId: 'b0',
  blockHash: 'h',
  blockTag: 'P',
  blockText: '猫',
  quote: '猫は朝によく鳴きます',
  prefix: '',
  suffix: '',
  label: '',
};
const md = (t: string) => `# ${t}\n\n作り物の本文です。猫は朝によく鳴きます。\n`;

async function post(app: RikaiApp, path: string, body: unknown): Promise<void> {
  const r = await app.http(path, { method: 'POST', auth: true, headers: JSON_H, body: JSON.stringify(body) });
  expect(r.status, path).toBe(200);
}

/** 質問 3（未回答の質問＝あなたの番）・待ち 2（AI に送った）・終了 5・資料 14（コメントなし）。いまのトピック（demo）を足して、25 件 */
async function seed(app: RikaiApp): Promise<void> {
  for (let i = 1; i <= 3; i++) {
    await app.cli(['new', `q${i}`, '--title', `質問 ${i}`], md(`質問 ${i}`));
    await app.apply(
      {
        threads: [
          {
            page: 'root',
            anchor: { quote: '猫は朝によく鳴きます' },
            body: '確認です。',
            ask: { type: 'yes_no', question: '？' },
          },
        ],
      },
      { topic: `q${i}` },
    );
  }
  for (let i = 1; i <= 2; i++) {
    await app.cli(['new', `w${i}`, '--title', `待ち ${i}`], md(`待ち ${i}`));
    await post(app, '/api/comment', { topic: `w${i}`, page: 'root', version: 1, anchor: ANCHOR, text: '質問です' });
    await post(app, '/api/submit', { topic: `w${i}` });
  }
  for (let i = 1; i <= 5; i++) {
    await app.cli(['new', `e${i}`, '--title', `終了 ${i}`], md(`終了 ${i}`));
    await post(app, '/api/end', { topic: `e${i}` });
  }
  for (let i = 1; i <= 14; i++) {
    const n = String(i).padStart(2, '0');
    await app.cli(['new', `p${n}`, '--title', `資料 ${n}`], md(`資料 ${n}`));
  }
}

const rowTexts = (page: Page, scope = '#side') =>
  page.locator(`${scope} a.topic-link .t`).evaluateAll((els) => els.map((e) => e.textContent));
const groupLabels = (page: Page) =>
  page.locator('#side .tgrp').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const SAVED = "JSON.parse(localStorage.getItem('rikai-ui') ?? '{}')";
const saved = (page: Page) => page.evaluate(`${SAVED}.sideFold ?? {}`) as Promise<Record<string, boolean>>;

test.describe('左の一覧：トピックが多いとき', () => {
  test.beforeEach(async ({ page, app }) => {
    await seed(app);
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    await expect(page.locator('#side a.topic-link').first()).toBeVisible();
  });

  test('入れ子のスクロールがない（左の一覧だけが、1 つのスクロール）・いまのトピックが、開いた直後に見える・目次は、一覧を畳めば、最初の画面に出る', async ({
    page,
  }) => {
    const m = await page.evaluate(() => {
      const side = document.querySelector<HTMLElement>('#side') as HTMLElement;
      const cur = side.querySelector<HTMLElement>('li.cur') as HTMLElement;
      const s = side.getBoundingClientRect();
      const c = cur.getBoundingClientRect();
      const nested = [...side.querySelectorAll<HTMLElement>('*')].filter((e) => {
        const oy = getComputedStyle(e).overflowY;
        return (oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1;
      });
      return {
        nested: nested.length,
        sideScrolls: side.scrollHeight > side.clientHeight,
        scrollTop: side.scrollTop,
        curVisible: c.top >= s.top && c.bottom <= s.bottom,
        rows: side.querySelectorAll('.topics li').length,
      };
    });
    expect(m.nested).toBe(0);
    expect(m.scrollTop, '開いた直後に、勝手にスクロールしない').toBe(0);
    expect(m.curVisible).toBe(true);
    expect(m.rows, '25 件を全部は出さない').toBeLessThan(25);
    const toc = page.locator('#side .toc');
    const before = (await toc.boundingBox())?.y ?? 0;
    await page.getByRole('button', { name: /理解の対象/ }).click();
    const after = (await toc.boundingBox())?.y ?? 9999;
    expect(after, '一覧を畳むと、目次が上へ上がる').toBeLessThan(before - 100);
    expect(after).toBeLessThan(450);
  });

  test('あなたの番（未回答の質問）が上・進行中・終了（既定で畳む）の順。グループの中は題の順。見出しに件数', async ({
    page,
  }) => {
    expect(await groupLabels(page)).toEqual(['あなたの番', '進行中', '終了したトピック']);
    const yours = await rowTexts(page, '#side .tgrp-yours');
    expect(yours).toEqual(['質問 1', '質問 2', '質問 3']);
    await expect(page.locator('#side .tgrp-yours .grp-h')).toContainText('3');
    // 進行中：題の順（サーバーの順ではない）。AI の返信待ち（待ち 1・2）も、ここ
    const active = await rowTexts(page, '#side .tgrp-active');
    const nums = active.filter((t) => t?.startsWith('資料'));
    expect(nums.length).toBeGreaterThan(1);
    expect(nums, '「資料 NN」は、題の順').toEqual([...nums].sort());
    expect(active.length, '17 件を全部は出さない（先頭の数件）').toBeLessThan(17);
    // 終了は畳んである：トピックの行は出ない。見出しに件数
    const closed = page.getByRole('button', { name: /終了したトピック/ });
    await expect(closed).toHaveAttribute('aria-expanded', 'false');
    await expect(closed).toContainText('5');
    expect(await rowTexts(page, '#side .tgrp-closed')).toEqual([]);
  });

  test('終了したトピックを開く・畳む（保存され、リロードしても残る）。開いた中のトピックを押すと、閲覧専用で開く（F54）', async ({
    page,
  }) => {
    const closed = page.getByRole('button', { name: /終了したトピック/ });
    await closed.click();
    await expect(closed).toHaveAttribute('aria-expanded', 'true');
    expect(await rowTexts(page, '#side .tgrp-closed')).toEqual(['終了 1', '終了 2', '終了 3', '終了 4', '終了 5']);
    expect((await saved(page)).closedOpen).toBe(true);
    await page.reload();
    await expect(page.getByRole('button', { name: /終了したトピック/ })).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#side .tgrp-closed a.topic-link', { hasText: '終了 3' }).click();
    await expect(ui(page).closedbar).toBeVisible();
    await expect(page.locator('#top-title')).toHaveText('終了 3');
    await expect(page.locator('#side li.cur')).toContainText('終了 3'); // 開いた中のトピック：現在の行の強調
    await page.getByRole('button', { name: /終了したトピック/ }).click(); // 畳む：いまのトピックだけが、残る
    expect(await rowTexts(page, '#side .tgrp-closed')).toEqual(['終了 3']);
    await expect(page.locator('#side .tgrp-closed li.cur')).toContainText('終了'); // 畳んだ中でも見える・終了の印
    expect((await saved(page)).closedOpen).toBe(false);
  });

  test('現在のトピックは、「ほか n 件」の中・畳んだ中にあっても、いつも見える（リロード直後も）', async ({
    page,
    app,
  }) => {
    await app.open(page, '#/p14/root'); // 進行中の、いちばん後ろ（6 件の外）
    await expect(page.locator('#side li.cur')).toContainText('資料 14');
    await expect(page.locator('#side li.cur')).toBeInViewport();
    expect(await rowTexts(page, '#side .tgrp-active')).toContain('資料 14');
    await app.open(page, '#/e5/root'); // 畳んだ終了の中
    await expect(page.locator('#side li.cur')).toContainText('終了 5');
    await expect(page.locator('#side li.cur')).toBeInViewport();
  });

  test('「ほか n 件を表示」：押すと、すべて。もう一度で、戻る。保存され、リロードしても残る', async ({ page }) => {
    const before = (await rowTexts(page, '#side .tgrp-active')).length;
    const more = page.locator('#side .tgrp-active').getByRole('button', { name: /^ほか \d+ 件を表示$/ });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    const all = (await rowTexts(page, '#side .tgrp-active')).length;
    expect(all).toBeGreaterThan(before);
    expect(all).toBe(17); // 資料 14 ＋ 待ち 2 ＋ いまのトピック（demo）
    expect((await saved(page)).activeMore).toBe(true);
    await page.reload();
    await expect(page.locator('#side .tgrp-active a.topic-link')).toHaveCount(17);
    await page
      .locator('#side .tgrp-active')
      .getByRole('button', { name: /先頭の 6 件だけにする/ })
      .click();
    await expect(page.locator('#side .tgrp-active a.topic-link')).toHaveCount(before);
    expect((await saved(page)).activeMore).toBe(false);
  });

  test('絞り込み：題で即時に絞る（全角半角・大文字小文字を無視）。Esc で消す・「×」で消す。変換中の Esc は消さない。一致なしの案内', async ({
    page,
  }) => {
    const box = page.getByRole('textbox', { name: 'トピックを題で絞り込む' });
    await expect(box).toBeVisible(); // 25 件：出る
    await box.click();
    await page.keyboard.type('待ち');
    expect(await rowTexts(page)).toEqual(['待ち 1', '待ち 2']);
    await expect(page.locator('#side [role=status]')).toContainText('25 件中 2 件');
    await expect(page.locator('#side .tgrp')).toHaveCount(0); // 絞り込み中は、グループを分けない
    // 変換中（isComposing）の Esc：入力を消さない（変換の取り消し）
    await box.evaluate((el) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229, bubbles: true }));
    });
    await expect(box).toHaveValue('待ち');
    await page.keyboard.press('Escape'); // ふつうの Esc：消す
    await expect(box).toHaveValue('');
    expect((await rowTexts(page)).length).toBeLessThan(25);
    await page.keyboard.type('ｚｚｚ');
    await expect(page.locator('#side [role=status]')).toHaveText('一致するトピックがありません');
    await page.getByRole('button', { name: '絞り込みを消す' }).click();
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    // 終了したトピックも、絞り込みでは、畳みを越えて見つかる（行に「終了」の印）
    await page.keyboard.type('終了 4');
    expect(await rowTexts(page)).toEqual(['終了 4']);
    await expect(page.locator('#side li', { hasText: '終了 4' })).toContainText(/終了$/);
  });

  test('キーボード：Tab の止まりは、一覧全体で 1 つ（いまのトピック）。入力欄から ↓ で先頭へ・↑ ↓ Home End で動く・Enter で開く', async ({
    page,
  }) => {
    await expect(page.locator('#side a.topic-link[tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#side a.topic-link[tabindex="0"]')).toHaveAttribute('aria-current', 'page');
    await page.getByRole('textbox', { name: 'トピックを題で絞り込む' }).focus();
    await page.keyboard.press('ArrowDown');
    const links = page.locator('#side a.topic-link');
    await expect(links.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(links.nth(1)).toBeFocused();
    await expect(page.locator('#side a.topic-link[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('End');
    await expect(links.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(links.first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('textbox', { name: 'トピックを題で絞り込む' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown'); // 質問 2
    await expect(links.nth(1)).toHaveText('質問 2');
    await page.keyboard.press('Enter');
    await expect(page.locator('#top-title')).toHaveText('質問 2');
    await expect(page.locator('#side li.cur')).toContainText('質問 2');
  });

  test('SSE：新しいトピックが現れる。状態が変わると（未回答の質問が付く）、あなたの番へ移る', async ({ page, app }) => {
    await expect(page.locator('#side a.topic-link', { hasText: '後から' })).toHaveCount(0);
    await app.cli(['new', 'later', '--title', '後から作ったトピック'], md('後から作ったトピック'));
    await app.cli(['new', 'a-late', '--title', 'あ'], md('あ'));
    await page
      .locator('#side')
      .getByRole('button', { name: /^ほか \d+ 件を表示$/ })
      .first()
      .click();
    await expect(page.locator('#side a.topic-link', { hasText: '後から作ったトピック' })).toBeVisible();
    expect(await rowTexts(page, '#side .tgrp-yours')).not.toContain('あ');
    await app.apply(
      {
        threads: [
          {
            page: 'root',
            anchor: { quote: '猫は朝によく鳴きます' },
            body: '確認です。',
            ask: { type: 'yes_no', question: '？' },
          },
        ],
      },
      { topic: 'a-late' },
    );
    await expect.poll(() => rowTexts(page, '#side .tgrp-yours')).toContain('あ');
    expect(await rowTexts(page, '#side .tgrp-active')).not.toContain('あ');
  });

  test('節の見出し（理解の対象・ページ・見出し）：押すと畳む・開く。保存され、リロードしても残る。畳んだ間は件数', async ({
    page,
  }) => {
    for (const name of ['理解の対象', 'ページ', '見出し']) {
      const head = page.getByRole('button', { name: new RegExp(`^${name}`) });
      await expect(head).toHaveAttribute('aria-expanded', 'true');
      const h = (await head.boundingBox())?.height ?? 0;
      expect(h, `${name}：押す場所は 28px 以上`).toBeGreaterThanOrEqual(28);
    }
    await page.getByRole('button', { name: /^見出し/ }).click();
    await expect(page.locator('#side .toc ul')).toBeHidden();
    await expect(page.getByRole('button', { name: /^見出し/ })).toContainText('2'); // 畳んだ間の件数（食事・睡眠）
    await page.getByRole('button', { name: /^ページ/ }).click();
    await expect(page.locator('#side .tree')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: /^見出し/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: /^ページ/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: /^理解の対象/ })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: /^見出し/ }).click();
    await expect(page.locator('#side .toc ul')).toBeVisible();
    await page.locator('#side .toc-item', { hasText: '睡眠' }).click(); // 目次は、使える
    await expect(page.locator('#article h2:focus')).toHaveText('睡眠');
  });

  test('保存が壊れていても、使える（既定の見え方に戻る）', async ({ page, app }) => {
    await page.evaluate(() => {
      localStorage.setItem(
        'rikai-ui',
        JSON.stringify({ sideFold: { closedOpen: 'yes', topicsFolded: 7 }, sideW: 'wide' }),
      );
    });
    await app.open(page);
    await expect(page.getByRole('button', { name: /終了したトピック/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: /^理解の対象/ })).toHaveAttribute('aria-expanded', 'true');
    expect((await ui(page).side.boundingBox())?.width).toBe(230);
  });

  test('ダーク：グループの見出し・「ほか n 件」・節の見出し・絞り込みの文字が、AA（4.5:1）', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByRole('button', { name: /終了したトピック/ }).click();
    const pairs = await page.evaluate(() => {
      const bg = getComputedStyle(document.querySelector('#side') as Element).backgroundColor;
      const pick = (sel: string): [string, string][] =>
        [...document.querySelectorAll(sel)].map((e) => [sel, getComputedStyle(e).color]);
      return {
        bg,
        items: [
          ...pick('#side .tgrp-yours .grp-h'),
          ...pick('#side .tgrp-active .grp-h'),
          ...pick('#side button.grp-toggle'),
          ...pick('#side button.more'),
          ...pick('#side .side-hb'),
          ...pick('#side a.topic-link'),
        ].slice(0, 40),
      };
    });
    expect(pairs.items.length).toBeGreaterThan(5);
    for (const [sel, color] of pairs.items)
      expect(contrast(color, pairs.bg), `${sel} ${color} on ${pairs.bg}`).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('左の一覧：狭い窓（ドロワー）', () => {
  test('760px：ドロワーに、絞り込み・グループ・「ほか n 件」が出る。入力があるときの Esc は、入力だけを消す（ドロワーは閉じない）。もう一度の Esc で閉じ、焦点は ☰ へ戻る', async ({
    page,
    app,
  }) => {
    await seed(app);
    await page.setViewportSize({ width: 760, height: 800 });
    await app.open(page);
    await page.locator('#btn-side').click();
    await expect(ui(page).side).toBeVisible();
    expect(await groupLabels(page)).toEqual(['あなたの番', '進行中', '終了したトピック']);
    // 開いた直後：いまのトピックが見える（目次が、一覧の下のほうにあっても、一覧を勝手にスクロールしない）・焦点は、いまのトピックの行
    await expect(page.locator('#side .topics li.cur')).toBeInViewport();
    await expect(page.locator('#side .topics li.cur > a')).toBeFocused();
    const box = page.getByRole('textbox', { name: 'トピックを題で絞り込む' });
    await box.click();
    await page.keyboard.type('資料 0');
    await expect(box).toHaveValue('資料 0');
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('');
    await expect(ui(page).side).toBeVisible(); // 入力を消しただけ
    await page.keyboard.press('Escape');
    await expect(ui(page).side).toBeHidden();
    await expect(page.locator('#btn-side')).toBeFocused();
    // 横スクロールがない
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBe(0);
  });

  test('1100px：ドロワー。トピックを選ぶと閉じる。ドロワーの幅は、固定（230px）', async ({ page, app }) => {
    await seed(app);
    await page.setViewportSize({ width: 1100, height: 800 });
    await app.open(page);
    await page.locator('#btn-side').click();
    await expect(ui(page).side).toBeVisible();
    expect((await ui(page).side.boundingBox())?.width).toBe(230);
    await page.locator('#side a.topic-link', { hasText: '質問 1' }).click();
    await expect(ui(page).side).toBeHidden();
    await expect(page.locator('#top-title')).toHaveText('質問 1');
  });
});

test.describe('左の一覧：見出しが多い資料', () => {
  test('見出し 38・ページ 10（親子 3 階層）：目次が使える（押すと移る）・ページの木は、先頭の数ページ＋「ほか n ページ」・いまのページは見える', async ({
    page,
    app,
  }) => {
    const sections = Array.from(
      { length: 12 },
      (_, i) =>
        `## 第 ${i + 1} 章\n\n本文です。猫は朝によく鳴きます。\n\n### ${i + 1}.1 節\n\n本文。\n\n### ${i + 1}.2 節\n\n本文。\n`,
    ).join('\n');
    await app.cli(['new', 'big', '--title', '大きい資料'], `# 大きい資料\n\n導入。\n\n${sections}`);
    const pages = [
      ['p1', 'root'],
      ['p2', 'root'],
      ['p3', 'root'],
      ['p1a', 'p1'],
      ['p1b', 'p1'],
      ['p1a1', 'p1a'],
      ['p1a2', 'p1a'],
      ['p2a', 'p2'],
      ['p2a1', 'p2a'],
    ].map(([id, parent]) => ({ id, title: `ページ ${id}`, parent, markdown: `# ページ ${id}\n\n本文。\n` }));
    await app.apply({ pages }, { topic: 'big' });
    await seed(app);
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page, '#/big/root');
    await expect(page.locator('#side .tree a')).toHaveCount(8); // 10 ページ（root ＋ 9）：先頭の 8
    await page.getByRole('button', { name: /^ほか 2 ページを表示$/ }).click();
    await expect(page.locator('#side .tree a')).toHaveCount(10);
    expect((await saved(page)).pagesMore).toBe(true);
    await page.getByRole('button', { name: /^先頭の 8 ページだけにする$/ }).click();
    // 隠れたページを開く：木の中で、いまのページ（とその親）が見える
    await app.open(page, '#/big/p2a1');
    await expect(page.locator('#side .tree a.cur')).toContainText('ページ p2a1');
    // 目次：トピックの一覧を畳めば、最初の画面に出る。押すと、その見出しへ移る
    await page.getByRole('button', { name: /^理解の対象/ }).click();
    const toc = page.locator('#side .toc');
    await app.open(page, '#/big/root');
    await expect(toc).toBeVisible();
    await expect(page.locator('#side .toc-item')).toHaveCount(36); // 12 章 ＋ 24 節（先頭の H1 は、題と同じなので省く）
    await page.locator('#side .toc-item', { hasText: '8.2 節' }).click();
    await expect(page.locator('#article h3:focus')).toHaveText('8.2 節');
  });
});

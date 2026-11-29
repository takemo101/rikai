// 人のコメントの inline Markdown（F67）：太字・斜体・code・取り消し・リンク・裸の URL が描かれる。ブロック構文は、文字のまま。
// 安全（N3）：HTML は解釈しない（`<img onerror>`・`<script>` は、文字のまま）・リンクは http(s)・mailto だけ（`javascript:`・`data:` は、文字のまま）。
// 保存する本文・AI に届く本文（pull／poll）・編集の入力欄は、元の文字のまま。外への通信 0・CSP の違反 0・ライト／ダーク AA・狭い窓で長い URL が折り返す。
// 実際の Chrome・本物のマウス。資料・コメントは、作り物。
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { DOC_BASIC } from './samples';
import { fillAndAdd, openComposerOnText, selectCard, submitAll, ui } from './ui';

const NEEDLE = '猫は朝によく鳴きます';
const MIXED =
  '**重要**な *点* と `pnpm test` と ~~古い案~~ は、[手順](https://example.com/guide?a=1) か https://example.org/x_y_z を見る。 [罠](javascript:window.__pwn=1)';

type Rgb = [number, number, number];
const rgbOf = (s: string): Rgb => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as Rgb;
const lum = ([r, g, b]: Rgb): number => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(rgbOf(a)), lum(rgbOf(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** 通信・CSP の違反・ページ内の変数（スクリプトが動いたか）を集める */
function watch(page: Page) {
  const violations: string[] = [];
  const requests: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text().slice(0, 160));
  });
  page.on('pageerror', (e) => violations.push(`pageerror: ${String(e.message).slice(0, 120)}`));
  page.on('request', (r) => {
    if (!/^(data|blob|about):/i.test(r.url())) requests.push(r.url());
  });
  return { violations, requests };
}

const body = (page: Page): Locator => ui(page).threads.first().locator('.msg.user .body');
const pwned = (page: Page) => page.evaluate(() => Reflect.get(window, '__pwn') ?? null);

async function setup(page: Page, app: RikaiApp, slug: string, text: string, width = 1360) {
  await page.setViewportSize({ width, height: 900 });
  await app.switchTopic(page, slug, 'inline Markdown', DOC_BASIC);
  await openComposerOnText(page, NEEDLE);
  await fillAndAdd(page, text); // 本文の文字そのままが画面に出るとは限らない（印が描かれる）ので、`addTextComment` は、使わない
  await expect(ui(page).threads).toHaveCount(1);
}

test.describe('コメントの inline Markdown（人のコメント）', () => {
  test('描かれる：太字・斜体・code・取り消し・リンク・裸の URL。リンクは rel・target つき。javascript: は、リンクにならず、文字のまま。再読み込みしても同じ', async ({
    page,
    app,
  }) => {
    const w = watch(page);
    await setup(page, app, 'im1', MIXED);
    for (const reload of [false, true]) {
      if (reload) {
        await page.reload();
        await expect(ui(page).threads).toHaveCount(1);
      }
      const b = body(page);
      await expect(b.locator('strong')).toHaveText('重要');
      await expect(b.locator('em')).toHaveText('点');
      await expect(b.locator('code')).toHaveText('pnpm test');
      await expect(b.locator('del')).toHaveText('古い案');
      const links = b.locator('a');
      await expect(links).toHaveCount(2);
      await expect(links.nth(0)).toHaveAttribute('href', 'https://example.com/guide?a=1');
      await expect(links.nth(1)).toHaveAttribute('href', 'https://example.org/x_y_z');
      await expect(links.nth(1)).toHaveText('https://example.org/x_y_z');
      for (const i of [0, 1]) {
        await expect(links.nth(i)).toHaveAttribute('target', '_blank');
        await expect(links.nth(i)).toHaveAttribute('rel', 'noopener noreferrer');
      }
      // 印は、文字から消え、`javascript:` は、リンクにならず、そのまま見える
      expect(await b.textContent()).toBe(
        '重要な 点 と pnpm test と 古い案 は、手順 か https://example.org/x_y_z を見る。 [罠](javascript:window.__pwn=1)',
      );
      await expect(b.locator('a[href^="javascript:" i]')).toHaveCount(0);
    }
    // 実際に押しても、スクリプトは動かない（押せるのは、リンクだけ。`javascript:` の文字は、リンクでない）
    const trap = await body(page).evaluate((el) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const i = (n.nodeValue ?? '').indexOf('[罠]');
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 3);
        const b = r.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
      return null;
    });
    if (!trap) throw new Error('罠の文字がありません');
    await page.mouse.click(trap.x, trap.y);
    expect(await pwned(page)).toBeNull();
    expect(w.violations).toEqual([]);
  });

  test('ブロック構文は、描かない：見出し・箇条書き・引用・コードブロック・表は、文字のまま（改行も残る）', async ({
    page,
    app,
  }) => {
    const text = '# 見出し\n- 項目1\n- 項目2\n> 引用\n| a | b |\n```\nconst x = 1;\n```';
    await setup(page, app, 'im2', text);
    const b = body(page);
    expect(await b.textContent()).toBe(text);
    await expect(b.locator('*')).toHaveCount(0);
  });

  test('悪意のある入力：`<img onerror>`・`<script>`・`<iframe>`・`<svg onload>`・`data:`・`vbscript:` は、実行されず、要素にもならず、文字のまま。通信も、CSP の違反も、ない', async ({
    page,
    app,
  }) => {
    const w = watch(page);
    const evil = [
      '<img src="/__evil.png" onerror="window.__pwn=1">',
      '<script>window.__pwn=2</script>',
      '<iframe src="/__evil.html"></iframe>',
      '<svg onload="window.__pwn=3"><circle r=1/></svg>',
      '<a href="javascript:window.__pwn=4" style="position:fixed;inset:0">全面</a>',
      '[a](data:text/html,<script>window.__pwn=5</script>)',
      '[b](vbscript:msgbox(1))',
      '**<b onclick="window.__pwn=6">x</b>**',
      '`<img src=x onerror=window.__pwn=7>`',
    ].join('\n');
    await setup(page, app, 'im3', evil);
    const b = body(page);
    // 文字として、そのまま見える
    expect(await b.textContent()).toContain('<img src="/__evil.png" onerror="window.__pwn=1">');
    expect(await b.textContent()).toContain('<script>window.__pwn=2</script>');
    expect(await b.textContent()).toContain('[a](data:text/html,<script>window.__pwn=5</script>)');
    // 許した要素（strong・code）のほかは、増えない。a も、できない。属性も、増えない
    const kinds = await b.evaluate((el) => [...el.querySelectorAll('*')].map((e) => e.tagName.toLowerCase()));
    expect(kinds.sort()).toEqual(['code', 'strong']);
    const attrs = await b.evaluate((el) =>
      [...el.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.name)),
    );
    expect(attrs).toEqual([]);
    // コメントの本文の中にも、ページのどこにも、増えた要素は、ない（パネルのアイコンの svg は、本文の外）
    await expect(
      page.locator('#threads .msg.user .body :is(img, iframe, svg, script, style, object, embed)'),
    ).toHaveCount(0);
    await expect(page.locator('iframe[src="/__evil.html"]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await pwned(page)).toBeNull();
    expect(w.requests.filter((u) => /__evil/.test(u))).toEqual([]);
    expect(w.violations).toEqual([]);
    // 再読み込みしても、同じ
    await page.reload();
    await expect(ui(page).threads).toHaveCount(1);
    expect(await body(page).textContent()).toContain('<script>window.__pwn=2</script>');
    await page.waitForTimeout(200);
    expect(await pwned(page)).toBeNull();
    expect(w.requests.filter((u) => /__evil/.test(u))).toEqual([]);
    expect(w.violations).toEqual([]);
  });

  test('保存・AI に届く本文は、元の文字のまま（threads.json・pull・poll）。編集の入力欄も、元の文字：直して保存すると、描き直される', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await setup(page, app, 'im4', MIXED);
    // 保存（threads.json）
    const saved = fs.readFileSync(path.join(app.root, '.rikai', 'im4', 'threads.json'), 'utf8');
    expect(JSON.parse(saved).threads[0].messages[0].text).toBe(MIXED);
    // 編集：入力欄は、元の文字
    await u.threads.first().getByRole('button', { name: '編集' }).click();
    const area = u.threads.first().locator('textarea').first();
    await expect(area).toHaveValue(MIXED);
    await area.fill('**直した** 文と `code` と https://example.com/z');
    await u.threads.first().getByRole('button', { name: '保存' }).click();
    await expect(body(page).locator('strong')).toHaveText('直した');
    await expect(body(page).locator('code')).toHaveText('code');
    await u.threads.first().getByRole('button', { name: '編集' }).click();
    await expect(u.threads.first().locator('textarea').first()).toHaveValue(
      '**直した** 文と `code` と https://example.com/z',
    );
    await u.threads.first().getByRole('button', { name: 'キャンセル' }).click();
    // 追加の返信も、描かれる（返信の入力は、元の文字）
    await selectCard(u.threads.first());
    await u.threads.first().locator('textarea').fill('返信：**これ** と `id`');
    await u.threads.first().getByRole('button', { name: '追加', exact: true }).click();
    await expect(u.threads.first().locator('.msg.user .body').nth(1).locator('strong')).toHaveText('これ');
    // AI に送る：pull・poll は、元の文字
    await submitAll(page);
    const r = await app.nextRound();
    expect(r.items[0].new.map((m: { text: string }) => m.text)).toEqual([
      '**直した** 文と `code` と https://example.com/z',
      '返信：**これ** と `id`',
    ]);
    const polled = await app.poll();
    expect(polled.status).toBe('feedback');
    expect(JSON.stringify(polled)).toContain('**直した** 文と `code` と https://example.com/z');
    expect(JSON.stringify(polled)).not.toContain('<strong');
  });

  test('パネルの中の文字を選んで、コピーできる（描かれた文字がそのまま選ばれる）。本文の位置づけは、変わらない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await setup(page, app, 'im5', MIXED);
    const before = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#article [data-bid]')].map(
        (e) => `${e.dataset.bid}:${e.dataset.bhash}`,
      ),
    ); // ブロックの ID・ハッシュ（コメントの位置づけの根拠）
    const b = body(page);
    await b.locator('code').dblclick(); // code の中の語を選ぶ（本物のマウス）
    const sel = await page.evaluate(() => getSelection()?.toString() ?? '');
    expect(sel.length).toBeGreaterThan(0);
    expect('pnpm test').toContain(sel.trim());
    // パネルの中の選択では、本文の「コメント」は出ない
    await expect(u.actbar).toBeHidden();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#article [data-bid]')].map(
          (e) => `${e.dataset.bid}:${e.dataset.bhash}`,
        ),
      ),
    ).toEqual(before);
    // 本文の、コメントの位置（印・番号）は、そのまま
    await expect(u.bno).toHaveText(['1']);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：code は、地と区別でき（枠）、文字は AA。リンクの色は、地の上で AA。取り消し線も見える`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await setup(page, app, `im6${scheme}`, MIXED);
      const b = body(page);
      const c = await b.evaluate((el) => {
        const cs = (e: Element) => getComputedStyle(e);
        const code = el.querySelector('code') as HTMLElement;
        const a = el.querySelector('a') as HTMLElement;
        return {
          bodyBg: cs(el).backgroundColor,
          bodyInk: cs(el).color,
          codeBg: cs(code).backgroundColor,
          codeInk: cs(code).color,
          codeBorder: cs(code).borderTopColor,
          linkInk: cs(a).color,
          linkDeco: cs(a).textDecorationLine,
          delDeco: cs(el.querySelector('del') as Element).textDecorationLine,
        };
      });
      expect(contrast(c.bodyInk, c.bodyBg), '本文').toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.codeInk, c.codeBg), 'code の文字').toBeGreaterThanOrEqual(4.5);
      expect(c.codeBg, 'code の地は、本文の地と違う').not.toBe(c.bodyBg);
      expect(contrast(c.codeBorder, c.codeBg), 'code の枠').toBeGreaterThanOrEqual(1.2);
      expect(contrast(c.linkInk, c.bodyBg), 'リンク').toBeGreaterThanOrEqual(4.5);
      expect(c.linkDeco).toContain('underline');
      expect(c.delDeco).toContain('line-through');
    });
  }

  for (const width of [760, 560]) {
    test(`狭い窓（${width}px）：長い URL・長い code は、カードの中で折り返し、横にはみ出さない`, async ({
      page,
      app,
    }) => {
      const url = `https://example.com/${'long-path-segment/'.repeat(14)}end`;
      const long = `${'x'.repeat(120)}`;
      await setup(
        page,
        app,
        `im7w${width}`,
        `見て ${url} と \`${long}\` と [長いラベル${'あ'.repeat(80)}](${url})`,
        width,
      );
      const u = ui(page);
      const card = u.threads.first();
      // 狭い窓では、パネルが閉じていることがある：開く
      if (!(await card.isVisible()))
        await page
          .getByRole('button', { name: /コメント/ })
          .first()
          .click();
      await expect(card).toBeVisible();
      const m = await card.evaluate((el) => {
        const c = el.getBoundingClientRect();
        const kids = [...el.querySelectorAll('.msg.user .body, .msg.user .body a, .msg.user .body code')];
        return {
          scrollOk: el.scrollWidth <= el.clientWidth + 1,
          inside: kids.every((k) =>
            [...k.getClientRects()].every((r) => r.left >= c.left - 1 && r.right <= c.right + 1),
          ),
          rects: kids.length,
        };
      });
      expect(m.rects).toBe(4);
      expect(m.scrollOk, 'カードが横にスクロールしない').toBe(true);
      expect(m.inside, '文字が、カードの外に出ない').toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });
  }
});

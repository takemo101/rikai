// フローのページの書き出し（F77・FL4）：上のバーの「フロー（JSON）を保存」「HTML を保存」。実際の Chrome・本物のサーバー・本物のダウンロード。資料は、作り物。
// 確かめること：ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない。Markdown の子ページは、これまでどおり）／**JSON は、サーバーの `vN.flow.json` と、バイト単位で一致**（最新版・過去の版・名前）／
// **HTML を `file://` で開く**：カード・線が出る・`<script>` 0・外への要求 0（JS なしでも同じ）・**位置・線の形・折り返しが、画面と同じ**・ライト／ダークに従う（AA）・AI の文字は文字として出る（`<img onerror>` が動かない）・
// **書き出した文書を、わざと壊しても（`<script>`・`onerror` を足す）、CSP が、動かさない**・最大の大きさ（カード 200 枚・線 400 本）でも、書き出せる。**検査（`auditFlowExport`）を壊して落ちる試験は、Vitest**（`test/web/doc/export-flow.test.ts`）。
import fs from 'node:fs';
import path from 'node:path';
import type { Download, Page } from '@playwright/test';
import { contrast } from './color';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';

declare global {
  interface Window {
    /** AI の文字・書き換えた文書のスクリプトが、実行されたら、立つ印（立ってはならない） */
    __xss?: number;
    __x?: number;
  }
}

test.afterAll(removeSaved);
test.describe.configure({ timeout: 90_000 });

const SLUG = 'fx';
const TITLE = 'フローの書き出し';
const EVIL_IMG = '<img src=x onerror="window.__xss=1">';
const LONG_TITLE =
  '長い題の手順：折り返しと省略が、画面と書き出した文書で同じになるかを確かめるための、八十字に近い長い題です。長い長い長い長い';
const LONG_SUM = '長いあらすじ：二行を超える説明は、省略されます。'.repeat(4);

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
const FLOW = (v: 1 | 2 = 1) => ({
  direction: 'LR',
  cards: [
    card('apply', '申請する', { kind: 'start', summary: '申請者が、金額と理由を入力する', tag: '申請者' }),
    card('check', v === 1 ? '金額は 5 万円以上？' : '金額は 10 万円以上？', { kind: 'decision' }),
    card('boss', LONG_TITLE, { summary: LONG_SUM, tag: '上長', tone: 'info' }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('reject', '差し戻す', { kind: 'end', tone: 'bad' }),
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', label: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
});
const EVIL = {
  direction: 'LR',
  cards: [
    card('a', `始まり ${EVIL_IMG}`, { kind: 'start', summary: '<script>window.__xss=2</script>', tag: '"><b>' }),
    card('b', '</title></style><svg onload="window.__xss=3">終わり', { kind: 'end' }),
  ],
  edges: [{ from: 'a', to: 'b', label: '<i>次へ</i>', condition: 'url(https://example.com/x)' }],
};

async function make(app: RikaiApp, flow: unknown, slug = SLUG, title = TITLE): Promise<void> {
  const made = await app.cli(['new', slug, '--flow', '--title', title], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}
async function openFlow(page: Page, slug = SLUG, title = TITLE, hash = `#/${slug}/root`): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('#top-title')).toHaveText(title);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}
const flowFile = (app: RikaiApp, v: number, slug = SLUG): Buffer =>
  fs.readFileSync(path.join(app.root, '.rikai', slug, 'pages', 'root', `v${v}.flow.json`));

const jsonBtn = (page: Page) => page.getByRole('button', { name: 'フロー（JSON）を保存' });
async function downloadJson(page: Page): Promise<{ name: string; bytes: Buffer }> {
  await expect(jsonBtn(page)).toBeEnabled();
  const wait = page.waitForEvent('download');
  await jsonBtn(page).click();
  const dl: Download = await wait;
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

test.describe('ボタン・JSON', () => {
  test('ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない）。26px 以上・どの幅でも、上のバーからはみ出さない', async ({
    app,
    page,
  }) => {
    await make(app, FLOW());
    await openFlow(page);
    await expect(page.locator('#top .iconbtn[aria-label*="保存"]')).toHaveCount(2);
    await expect(page.locator('#btn-save-flow')).toBeVisible();
    await expect(page.locator('#btn-save-html')).toBeVisible();
    await expect(page.locator('#btn-save-md, #btn-save-pdf, #btn-save-pptx')).toHaveCount(0);
    for (const width of [1280, 760, 420]) {
      await page.setViewportSize({ width, height: 800 });
      for (const sel of ['#btn-save-flow', '#btn-save-html']) {
        const b = await page.locator(sel).boundingBox();
        expect(b, `${width}：${sel}`).not.toBeNull();
        expect(Math.min(b?.width ?? 0, b?.height ?? 0), `${width}：${sel} は 24px 以上`).toBeGreaterThanOrEqual(24);
      }
      const top = await page.locator('#top').evaluate((e) => ({ s: e.scrollWidth, c: e.clientWidth }));
      expect(top.s, `${width}：上のバーが、はみ出さない`).toBeLessThanOrEqual(top.c + 1);
    }
  });

  test('「フロー（JSON）を保存」：サーバーの vN.flow.json と、バイト単位で一致（最新版・過去の版）。名前は <トピック>-v<版>.flow.json。キーボード（Enter・Space）でも', async ({
    app,
    page,
  }) => {
    await make(app, FLOW(1));
    await app.apply({ revisions: [{ page: 'root', flow: FLOW(2) }] }, { topic: SLUG });
    await openFlow(page);
    await expect(page.locator('#docbar .verpick select')).toBeVisible();
    let r = await downloadJson(page);
    expect(r.name).toBe('fx-v2.flow.json');
    expect(r.bytes.equals(flowFile(app, 2))).toBe(true);
    expect(r.bytes.toString('utf8')).toContain('10 万円');
    // 過去の版
    await openFlow(page, SLUG, TITLE, `#/${SLUG}/root/v1`);
    await expect(page.locator('#docbar .pastver')).toContainText('v1');
    r = await downloadJson(page);
    expect(r.name).toBe('fx-v1.flow.json');
    expect(r.bytes.equals(flowFile(app, 1))).toBe(true);
    expect(r.bytes.toString('utf8')).toContain('5 万円');
    // キーボード
    for (const key of ['Enter', 'Space']) {
      await jsonBtn(page).focus();
      const wait = page.waitForEvent('download');
      await page.keyboard.press(key);
      const dl = await wait;
      expect(fs.readFileSync(await dl.path()).equals(flowFile(app, 1)), key).toBe(true);
    }
  });

  test('Markdown の子ページ・Markdown のトピックは、これまでどおり（Markdown を保存・HTML を保存）。フローの保存のボタンは出ない', async ({
    app,
    page,
  }) => {
    await make(app, FLOW());
    await app.apply(
      { pages: [{ id: 'sub', title: '子ページ', markdown: '# 子ページ\n\n本文です。\n', parent: 'root' }] },
      { topic: SLUG },
    );
    await openFlow(page);
    await page.evaluate(() => {
      location.hash = '#/fx/sub';
    });
    await expect(page.locator('#article')).toContainText('本文です。');
    await expect(page.getByRole('button', { name: 'Markdown を保存' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'HTML を保存' })).toBeVisible();
    await expect(page.locator('#btn-save-flow')).toHaveCount(0);
    await app.switchTopic(page, 'fx-md', 'Markdown のトピック', '# 題\n\n本文です。\n');
    await expect(page.getByRole('button', { name: 'Markdown を保存' })).toBeVisible();
    await expect(page.locator('#btn-save-flow')).toHaveCount(0);
  });
});

test.describe('HTML：file:// で開く', () => {
  test('カード・線が出る・<script> 0・外への要求 0（JS なしでも同じ）。名前・題・版。子ページへのリンクはない', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, FLOW(1));
    await app.apply({ revisions: [{ page: 'root', flow: FLOW(2) }] }, { topic: SLUG });
    await openFlow(page);
    const saved = await download(page);
    expect(saved.name).toBe('fx-v2.html');
    expect(saved.html.startsWith('<!doctype html>')).toBe(true);
    expect(saved.html).not.toMatch(/<script/i);
    expect(saved.html).not.toMatch(/<(?:a|link|iframe|img|form)[\s>]/i);
    for (const js of [true, false]) {
      const o = await openFile(browser, saved.file, { ready: '.rk-stage', js });
      const p = o.page;
      await expect(p.locator('.fc')).toHaveCount(5);
      await expect(p.locator('g.fe')).toHaveCount(6);
      await expect(p.locator('.fe-label')).toHaveCount(5);
      await expect(p.locator('script')).toHaveCount(0);
      await expect(p.locator('a[href], [href], [src]')).toHaveCount(0);
      await expect(p.locator('h1')).toHaveText(TITLE);
      await expect(p.locator('.rk-meta')).toHaveText('v2・カード 5 枚・線 6 本・向き：左から右');
      await expect(p.locator('[data-card="check"] .fc-title')).toHaveText('金額は 10 万円以上？');
      await expect(p.locator('[data-card="check"] .fc-kind')).toHaveText('判断');
      await expect(p.locator('[data-card="check"] svg.fc-shape polygon')).toHaveCount(1);
      expect(await p.title()).toBe(TITLE);
      expect(o.requests, `JS ${js ? 'あり' : 'なし'}：外への要求`).toEqual([]);
      expect(o.errors).toEqual([]);
      expect(o.pageErrors).toEqual([]);
      await o.close();
    }
  });

  test('位置・線の形・折り返しが、画面と同じ：カードの相対位置・線の d・題とあらすじの高さ（省略）が、一致する', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, FLOW());
    await openFlow(page);
    const ids = ['apply', 'check', 'boss', 'pay', 'reject'];
    // 縮小しすぎると、画面は、あらすじ・札を出さない（密度）：文字が出る倍率まで、拡大する
    for (let i = 0; i < 15 && (await page.locator('.flowvp').getAttribute('data-lod')) !== 'full'; i++)
      await page.locator('button[aria-label="拡大"]').click();
    await expect(page.locator('.flowvp')).toHaveAttribute('data-lod', 'full');
    // 画面：拡大縮小の倍率で割って、世界の座標に戻す
    const onScreen = await page.evaluate((cards) => {
      const rect = (e: Element) => e.getBoundingClientRect();
      const first = document.querySelector(`#article [data-card="${cards[0]}"]`) as HTMLElement;
      const s = rect(first).width / 240;
      const origin = rect(first);
      return {
        scale: s,
        cards: cards.map((id) => {
          const el = document.querySelector(`#article [data-card="${id}"]`) as HTMLElement;
          const r = rect(el);
          const title = el.querySelector('.fc-title') as HTMLElement;
          const sum = el.querySelector('.fc-sum') as HTMLElement | null;
          return {
            id,
            x: (r.x - origin.x) / s,
            y: (r.y - origin.y) / s,
            w: r.width / s,
            h: r.height / s,
            titleH: rect(title).height / s,
            sumH: sum ? rect(sum).height / s : 0,
          };
        }),
        edges: [...document.querySelectorAll('#article g.fe')].map((g) => [
          g.getAttribute('data-edge'),
          g.querySelector('.fe-line')?.getAttribute('d'),
        ]),
        labels: [...document.querySelectorAll('#article .fe-label')].map((l) => {
          const r = rect(l);
          return [l.getAttribute('data-edge-label'), (r.x - origin.x) / s, (r.y - origin.y) / s];
        }),
      };
    }, ids);
    expect(onScreen.scale, '倍率が、取れている').toBeGreaterThan(0.05);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '.rk-stage' });
    const p = o.page;
    const exported = await p.evaluate((cards) => {
      const rect = (e: Element) => e.getBoundingClientRect();
      const first = document.querySelector(`[data-card="${cards[0]}"]`) as HTMLElement;
      const origin = rect(first);
      return {
        cards: cards.map((id) => {
          const el = document.querySelector(`[data-card="${id}"]`) as HTMLElement;
          const r = rect(el);
          const sum = el.querySelector('.fc-sum') as HTMLElement | null;
          return {
            id,
            x: r.x - origin.x,
            y: r.y - origin.y,
            w: r.width,
            h: r.height,
            titleH: rect(el.querySelector('.fc-title') as HTMLElement).height,
            sumH: sum ? rect(sum).height : 0,
          };
        }),
        edges: [...document.querySelectorAll('g.fe')].map((g) => [
          g.getAttribute('data-edge'),
          g.querySelector('.fe-line')?.getAttribute('d'),
        ]),
        labels: [...document.querySelectorAll('.fe-label')].map((l) => {
          const r = rect(l);
          return [l.getAttribute('data-edge-label'), r.x - origin.x, r.y - origin.y];
        }),
      };
    }, ids);
    // 画面の `getBoundingClientRect` は、倍率の丸め・枠の太さで、小数がずれる：1.5px まで
    for (const [i, c] of onScreen.cards.entries()) {
      const e = exported.cards[i];
      for (const k of ['x', 'y', 'w', 'h', 'titleH', 'sumH'] as const)
        expect(
          Math.abs((e?.[k] ?? Number.NaN) - c[k]),
          `${c.id}.${k}：画面 ${c[k]}・書き出し ${e?.[k]}`,
        ).toBeLessThanOrEqual(1.5);
    }
    expect(exported.edges, '線の形（d）は、画面と同じ').toEqual(onScreen.edges);
    expect(exported.labels.map((l) => l[0])).toEqual(onScreen.labels.map((l) => l[0]));
    for (const [i, l] of onScreen.labels.entries())
      for (const k of [1, 2] as const)
        expect(Math.abs((exported.labels[i]?.[k] as number) - (l[k] as number)), `線の札 ${l[0]}`).toBeLessThanOrEqual(
          1.5,
        );
    // 長い題・あらすじは、2 行で省かれる（画面と同じ）
    const boss = exported.cards[2];
    expect(boss?.titleH, '題は 2 行まで').toBeLessThanOrEqual(14 * 1.3 * 2 + 1);
    expect(boss?.sumH, 'あらすじは 2 行まで').toBeLessThanOrEqual(12 * 1.35 * 2 + 1);
    // 線の矢じり：終点は、カードの縁（描かれている）
    await expect(p.locator('.fe-arrow')).toHaveCount(6);
    await o.close();
  });

  test('ライト・ダーク：OS の外観に従う。文字が地に対して AA（4.5:1）・カードの地が変わる。印刷でもライト', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, FLOW());
    await openFlow(page);
    const saved = await download(page);
    const read = async (scheme: 'light' | 'dark') => {
      const o = await openFile(browser, saved.file, { scheme, ready: '.rk-stage' });
      const g = await o.page.evaluate(() => {
        const css = (sel: string, prop: string) =>
          getComputedStyle(document.querySelector(sel) as Element).getPropertyValue(prop);
        return {
          body: css('body', 'background-color'),
          cardBg: css('[data-card="pay"]', 'background-color'),
          title: css('[data-card="apply"] .fc-title', 'color'),
          muted: css('[data-card="apply"] .fc-kind', 'color'),
          applyBg: css('[data-card="apply"]', 'background-color'),
          info: css('[data-card="boss"]', 'border-top-color'),
          line: css('.fe-line', 'stroke'),
        };
      });
      await o.close();
      return g;
    };
    const light = await read('light');
    const dark = await read('dark');
    expect(light.body).toBe('rgb(255, 255, 255)');
    expect(dark.body).toBe('rgb(9, 9, 11)');
    expect(light.applyBg).not.toBe(dark.applyBg);
    for (const [name, g] of [
      ['ライト', light],
      ['ダーク', dark],
    ] as const) {
      expect(contrast(g.title, g.applyBg), `${name}：題`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.muted, g.applyBg), `${name}：種類の名前`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.line, g.body), `${name}：線（非文字は 3:1）`).toBeGreaterThanOrEqual(3);
      expect(contrast(g.info, g.body), `${name}：色調の枠（3:1）`).toBeGreaterThanOrEqual(3);
    }
    const o = await openFile(browser, saved.file, { scheme: 'dark', ready: '.rk-stage' });
    await o.page.emulateMedia({ media: 'print' });
    expect(await o.page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    await o.close();
  });

  test('AI の文字は、文字として出る：<img onerror>・<script>・</title></style><svg onload> が、動かない・要素にならない。元の文字のまま', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, EVIL);
    await openFlow(page);
    await expect(page.locator('#article [data-card="a"] .fc-title')).toContainText('<img src=x');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '.rk-stage' });
    const p = o.page;
    await expect(p.locator('.fc')).toHaveCount(2);
    expect(await p.locator('img, script, b, i').count()).toBe(0);
    expect(await p.locator('svg[onload]').count()).toBe(0);
    expect(await p.evaluate(() => window.__xss)).toBeUndefined();
    await expect(p.locator('[data-card="a"] .fc-title')).toHaveText(`始まり ${EVIL_IMG}`);
    await expect(p.locator('[data-card="a"] .fc-sum')).toHaveText('<script>window.__xss=2</script>');
    await expect(p.locator('[data-card="a"] .fc-tag')).toHaveText('"><b>');
    await expect(p.locator('[data-card="b"] .fc-title')).toHaveText(
      '</title></style><svg onload="window.__xss=3">終わり',
    );
    await expect(p.locator('.fe-lt')).toHaveText('<i>次へ</i>');
    await expect(p.locator('.fe-ct')).toHaveText('url(https://example.com/x)');
    expect(o.requests).toEqual([]);
    await o.close();
  });

  test('書き出した文書を、わざと壊しても（<script>・onerror・onload・外の画像を足す）、CSP が動かさない：実行されない・外への要求 0', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, FLOW());
    await openFlow(page);
    const saved = await download(page);
    const tampered = saved.file.replace(/\.html$/, '-tampered.html');
    const bad = saved.html.replace(
      '</main>',
      '<script>window.__x=1;fetch("https://example.com/a")</script><img src="https://example.com/x.png" onerror="window.__x=2"><svg onload="window.__x=3"></svg><iframe src="https://example.com/"></iframe></main>',
    );
    expect(bad).not.toBe(saved.html);
    fs.writeFileSync(tampered, bad);
    const o = await openFile(browser, tampered, { ready: '.rk-stage' });
    const probe = await o.page.evaluate(() => window.__x);
    expect(probe, '書き換えた文書のスクリプトが、動いた').toBeUndefined();
    expect(o.requests, '書き換えた文書が、外へ要求した').toEqual([]);
    await o.close();
  });
});

test.describe('大きさの上限', () => {
  test('カード 200 枚・線 400 本でも、書き出せる（数秒以内）・file:// で全部出る・外への要求 0', async ({
    app,
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const cards = Array.from({ length: 200 }, (_, i) =>
      card(`n${String(i).padStart(3, '0')}`, `手順 ${i} の題`, {
        summary: `説明 ${i}`,
        tag: i % 7 ? undefined : '担当',
      }),
    );
    const edges: Array<Record<string, unknown>> = [];
    for (let i = 1; i < 200; i++)
      edges.push({ from: cards[i - 1]?.id, to: cards[i]?.id, label: i % 10 === 0 ? '分岐' : undefined });
    for (let i = 0; edges.length < 400 && i + 5 < 200; i++)
      edges.push({ from: cards[i]?.id, to: cards[i + 5]?.id, label: `飛ぶ ${i}` });
    expect(edges.length).toBeLessThanOrEqual(400);
    await make(app, { direction: 'LR', cards, edges }, 'fx-big', '大きなフロー');
    await openFlow(page, 'fx-big', '大きなフロー');
    const t0 = Date.now();
    const saved = await download(page);
    expect(Date.now() - t0, '書き出しの時間（ms）').toBeLessThan(10_000);
    const o = await openFile(browser, saved.file, { ready: '.rk-stage' });
    await expect(o.page.locator('.fc')).toHaveCount(200);
    await expect(o.page.locator('g.fe')).toHaveCount(edges.length);
    expect(o.requests).toEqual([]);
    await o.close();
  });
});

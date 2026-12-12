// 完全な HTML のページ（`rikai new --html`）の、**枠なしの「ページそのもの」**の書き出し（F71・F72）：上のバーの「HTML を保存」（押すと、すぐ、ページそのものを保存する：メニューも、隔離した枠の書き出しも、ない）→ `file://` で開く。実際の Chrome・本物のサーバー。資料は作り物。
// 確かめること：ボタン（1 つ・メニューでない・375／760／1280 で、上のバーが崩れない・26px・押すとすぐ落ちる・比べる画面では出ない）／書き出した文書の構造（iframe なし・CSP の `<meta>` が `<head>` の最初の子・外観のスクリプトは定数 1 つ・先頭の 1024 バイト以内に文字コード）／
// **`100vh` のスライドが、全画面で、正しく表示される**（隔離した枠では、窓の高さが枠の高さになって崩れる）／資料の `<script>`（タブ）が、同じ文書で動く／外観（OS のライト／ダーク・ボタン・保存・OS の変化に追従）／示さないページは、土台もボタンもない（いつもライト）／
// **外へ出られない**（実際のサーバーに、要求も接続も 0 ＋ `securitypolicyviolation`）：JS が作る fetch・XHR・画像・外部スクリプト・外部 CSS・`@import`・`url()`・WebSocket・`sendBeacon`・`<link rel=prefetch|preconnect|dns-prefetch>`・フレーム・フォーム・`ping`・
// 静的に書かれた外への参照／**資料が CSP の `<meta>`（最初の子）を消しても、緩める `<meta>` を足しても、`document.open()` しても、効力は残る**／資料の `</head>`・`<meta>`・`<base>`・`<script>` が、先頭・途中・末尾にあっても、CSP は効いたまま／
// 止められないもの（`location` の移動・`localStorage`）の実測。過去の版・巨大なページ・Markdown のページの書き出し・「HTML のソースを保存」は、変わらない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { STANDALONE_CSP } from '../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_HOST_SCRIPT } from '../src/web/doc/export/exportStandaloneScript';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { COMPARE, EXPLAINER, noDeck, SLIDES, TABS } from './page-samples';
import { openHtmlTopic } from './page-ui';
import {
  docOpenProbe,
  type Evil,
  limitsProbe,
  openRaw,
  probe,
  type Res,
  readRes,
  startEvil,
  staticRefs,
} from './standalone-probe';

test.afterAll(removeSaved);

/** 全画面のスライド（`100vh` の節を 4 つ）。`themed`：橋の色変数を使う（配色への対応を示す）・でなければ、自分で全部書く */
const fullSlides = (themed: boolean): string =>
  `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>全画面のスライド</title>
<style>
  * { box-sizing: border-box; }
  html { scroll-snap-type: y mandatory; }
  body { margin: 0; padding: 0; font-family: -apple-system, "Hiragino Sans", sans-serif; ${themed ? 'background: var(--color-bg); color: var(--color-ink);' : 'background: #0f172a; color: #f1f5f9;'} }
  .screen { height: 100vh; min-height: 100vh; scroll-snap-align: start; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 12px; padding: 0 8vw; text-align: center; }
  .screen:nth-child(even) { ${themed ? 'background: var(--color-surface);' : 'background: #1e293b;'} }
  .screen h1 { font-size: clamp(28px, 6vw, 64px); margin: 0; }
  .screen p { font-size: clamp(14px, 2vw, 24px); margin: 0; }
</style>
</head>
<body>
<section class="screen" id="s1"><h1>全画面 1</h1><p>窓いっぱいに、1 枚ずつ。</p></section>
<section class="screen" id="s2"><h1>全画面 2</h1><p>100vh の節。</p></section>
<section class="screen" id="s3"><h1>全画面 3</h1><p>スクロールで、次へ。</p></section>
<section class="screen" id="s4"><h1>全画面 4</h1><p>おしまい。</p></section>
</body>
</html>
`;

const menuBtn = (p: Page) => p.getByRole('button', { name: 'HTML を保存' });

test.describe('ページそのものの書き出し：ボタン', () => {
  for (const width of [375, 760, 1280]) {
    test(`ボタンは 1 つ（メニューでない）：窓 ${width}px で、押すとすぐ落ちる。上のバーは、Markdown のページと同じ高さで、横にはみ出さない。ボタンは 26px（アイコンだけ）`, async ({
      page,
      app,
    }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 800 });
      await app.addTopic('md', 'Markdown', '# 題\n\n本文です。\n');
      await page.evaluate(() => {
        location.hash = '#/md/root';
      });
      await expect(page.locator('#article h1')).toHaveText('題');
      const mdTop = await page.locator('#top').boundingBox();
      await openHtmlTopic(page, app, EXPLAINER);
      const btn = menuBtn(page);
      await expect(btn).toBeEnabled();
      await expect(btn).not.toHaveAttribute('aria-expanded', /.*/); // 開閉のボタンではない
      await expect(page.locator('#save-html-menu, .savepop')).toHaveCount(0);
      await expect(btn).toHaveAttribute('title', /ページそのもの/);
      const b = await btn.boundingBox();
      expect(b?.width).toBe(26);
      expect(b?.height).toBe(26);
      expect((b?.x ?? 0) + (b?.width ?? 0)).toBeLessThanOrEqual(width); // 窓の中
      expect((await page.locator('#top').boundingBox())?.height).toBe(mdTop?.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // 押すと、すぐ落ちる（ほかの操作は要らない）
      const [dl] = await Promise.all([page.waitForEvent('download'), btn.click()]);
      expect(dl.suggestedFilename()).toBe('pg-v1-page.html');
      await expect(page.locator('#toast')).toContainText('HTML を保存しました');
      await expect(page.locator('.savepop')).toHaveCount(0);
    });
  }

  test('比べる画面では出ない。閉じると戻る', async ({ page, app }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER);
    const btn = menuBtn(page);
    await expect(btn).toBeEnabled();
    await app.apply(
      { revisions: [{ page: 'root', html: EXPLAINER.replace('注文 API の認証', '注文 API の認証（第2版）') }] },
      { topic: 'pg' },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(btn).toHaveCount(0);
  });
});

/** 書き出して、`file://` で開く（`page` の項目） */
async function exportStandalone(page: Page, browser: Browser, o: Parameters<typeof openFile>[2] = {}) {
  const saved = await download(page);
  const opened = await openFile(browser, saved.file, { ready: 'body', ...o });
  return { saved, ...opened };
}

test.describe('ページそのものの書き出し：書き出した文書', () => {
  test('構造：iframe なし・CSP の meta が head の最初の子で、定数と完全に一致・2 番目に文字コード（先頭の 1024 バイト以内）・外観のスクリプトは定数 1 つ。要求 0・エラー 0。名前は -page.html', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER);
    const o = await exportStandalone(page, browser);
    expect(o.saved.name).toBe('pg-v1-page.html'); // 元のソース（pg-v1.html）・隔離した枠（pg-v1-export.html）と重ならない
    expect(
      o.saved.html.startsWith(
        '<!doctype html>\n<html lang="ja"><head><meta http-equiv="Content-Security-Policy" content="',
      ),
    ).toBe(true);
    expect(Buffer.byteLength(o.saved.html.slice(0, o.saved.html.indexOf('<meta charset="utf-8">') + 22))).toBeLessThan(
      1024,
    );
    const p = o.page;
    await expect(p.locator('iframe, template, base, link, form')).toHaveCount(0);
    await expect(p.locator('#top')).toHaveText('注文 API の認証'); // 資料の本文が、そのまま、この文書にある
    const head = await p.evaluate(() => ({
      first: document.head.firstElementChild?.getAttribute('content'),
      firstIsNode: document.head.firstChild === document.head.firstElementChild,
      second: document.head.children[1]?.outerHTML,
      third: [document.head.children[2]?.tagName, document.head.children[2]?.textContent],
      csp: document.querySelectorAll('meta[http-equiv]').length,
      lastBody: document.body.lastElementChild?.id,
      doctype: document.compatMode,
    }));
    expect(head.first).toBe(STANDALONE_CSP);
    expect(head.firstIsNode).toBe(true);
    expect(head.second).toBe('<meta charset="utf-8">');
    expect(head.third).toEqual(['SCRIPT', STANDALONE_HOST_SCRIPT]);
    expect(head.csp).toBe(1);
    expect(head.lastBody).toBe('rk-theme');
    expect(head.doctype).toBe('CSS1Compat'); // 標準モード（画面の枠と同じ）
    expect(await p.title()).toBe('注文 API の認証'); // 資料の題
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  for (const [name, themed] of [
    ['配色に対応するスライド', true],
    ['自分で全部書いたスライド', false],
  ] as const) {
    test(`100vh のスライド（${name}）：窓の高さいっぱいの節が 4 つ（全画面）。375／760／1280 の窓で、節の高さ＝窓の高さ・文書の高さ＝4 倍・横にはみ出さない。スクロールで次の節が、窓の上端に揃う`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(120_000);
      await openHtmlTopic(page, app, fullSlides(themed));
      const o = await exportStandalone(page, browser, { width: 1280, height: 720 });
      const p = o.page;
      for (const [w, h] of [
        [1280, 720],
        [760, 900],
        [375, 667],
      ] as const) {
        await p.setViewportSize({ width: w, height: h });
        const m = await p.evaluate(() => ({
          heights: [...document.querySelectorAll('.screen')].map((s) => Math.round(s.getBoundingClientRect().height)),
          doc: document.scrollingElement?.scrollHeight,
          inner: window.innerHeight,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        }));
        expect(m.heights, `${w}x${h}`).toEqual([h, h, h, h]);
        expect(m.doc).toBe(4 * h);
        expect(m.overflowX).toBeLessThanOrEqual(0);
      }
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.locator('#s3').scrollIntoViewIfNeeded();
      await p.evaluate(() => document.getElementById('s3')?.scrollIntoView());
      await expect
        .poll(() => p.evaluate(() => Math.round(document.getElementById('s3')?.getBoundingClientRect().top ?? -1)))
        .toBe(0);
      expect(o.requests).toEqual([]);
      expect(o.errors).toEqual([]);
      await o.close();
    });
  }

  test('資料の <script>（タブ）が、同じ文書で動く。#id のリンクで移れる。幅 375 でも、横にはみ出さない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, TABS);
    const o = await exportStandalone(page, browser, { width: 375, height: 700 });
    const p = o.page;
    await expect(p.locator('#panel-a')).toBeVisible();
    await expect(p.locator('#panel-b')).toBeHidden();
    await p.locator('#tab-b').click();
    await expect(p.locator('#panel-b')).toBeVisible();
    await expect(p.locator('#panel-a')).toBeHidden();
    await p.locator('a[href="#later"]').click();
    await expect(p.locator('#later h2')).toBeInViewport();
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    await o.close();
  });

  test('比較表・説明ページ：375／760／1280 で、横にはみ出さない（表は、自分のスクロール）。ボタンは、窓の右上に、32px・ページを覆わない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, COMPARE);
    const o = await exportStandalone(page, browser);
    const p = o.page;
    for (const w of [375, 760, 1280]) {
      await p.setViewportSize({ width: w, height: 800 });
      expect(
        await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `窓 ${w}`,
      ).toBeLessThanOrEqual(0);
      const b = await p.locator('#rk-theme').boundingBox();
      expect(b?.width).toBe(32);
      expect(b?.height).toBe(32);
      expect(Math.round((b?.x ?? 0) + (b?.width ?? 0))).toBe(w - 12);
      expect(b?.y).toBe(12);
    }
    await o.close();
  });
});

test.describe('ページそのものの書き出し：外観', () => {
  test('OS がダークなら、ダークで開く（data-theme も付く）。ボタン（キーボード）で切り替わり、保存されて、リロードでも保たれる。ボタンは 24px 以上・名前つき', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER);
    const o = await exportStandalone(page, browser, { scheme: 'dark' });
    const p = o.page;
    const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(bg).toBe('rgb(9, 9, 11)'); // 橋の色変数（--color-bg のダーク）
    const btn = p.locator('#rk-theme');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-label', 'ライトとダークを切り替える');
    // ボタンの色も、外観に追従する（`all: initial` が `color-scheme` を戻して、ライトの色になっていない）
    const look = () => btn.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(await look()).toEqual(['rgb(24, 24, 27)', 'rgb(250, 250, 250)']); // ダーク：--color-surface・--color-ink
    const box = await btn.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(24);
    await btn.focus();
    await p.keyboard.press('Enter');
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect.poll(bg).toBe('rgb(255, 255, 255)');
    expect(await p.evaluate(() => localStorage.getItem('rikai-html-theme'))).toBe('light');
    await p.reload();
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'light'); // 保存した外観が、OS の設定より優先
    await expect.poll(bg).toBe('rgb(255, 255, 255)');
    await p.locator('#rk-theme').click();
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(o.errors).toEqual([]);
    await o.close();
  });

  test('OS がライト → 描く前から data-theme=light。選ぶ前は、OS の設定の変化に追従する（emulateMedia）。ボタンで選んだあとは、追従しない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER);
    const o = await exportStandalone(page, browser, { scheme: 'light' });
    const p = o.page;
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'light');
    await p.emulateMedia({ colorScheme: 'dark' });
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    await p.emulateMedia({ colorScheme: 'light' });
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'light');
    await p.locator('#rk-theme').click(); // 選んだ（ダーク）
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    await p.emulateMedia({ colorScheme: 'light' });
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.emulateMedia({ colorScheme: 'light' });
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    await o.close();
  });

  test('外観は、資料の CSS（:root[data-theme=dark]）が、最初の描画から効く（資料のスクリプトが読む data-theme も、最初から付いている）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const src = `<!doctype html><html><head><meta charset="utf-8"><style>body{background:var(--color-bg);color:var(--color-ink)}:root[data-theme="dark"] #x{outline:3px solid rgb(1,2,3)}</style></head><body><p id="x">本文</p><script>document.getElementById("x").setAttribute("data-seen",document.documentElement.getAttribute("data-theme")||"none")</script></body></html>`;
    await openHtmlTopic(page, app, src);
    const o = await exportStandalone(page, browser, { scheme: 'dark' });
    await expect(o.page.locator('#x')).toHaveAttribute('data-seen', 'dark'); // 資料のスクリプトより前に、外観のスクリプトが走った
    expect(await o.page.locator('#x').evaluate((e) => getComputedStyle(e).outlineColor)).toBe('rgb(1, 2, 3)');
    await o.close();
  });

  test('配色への対応を示さないページ：土台・ボタン・外観のスクリプトは入らない（いつもライト：資料のスタイルだけ）。OS がダークでも、変わらない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    // スライドの規約（`section.slide`）のページは、書き出しにスライドの実行部（スクリプト）が入る（F73）：ここは、配色の対応の試験なので、`data-no-deck`（スライドとして扱わない）で、いつもの書き出しにする
    await openHtmlTopic(page, app, noDeck(SLIDES));
    const saved = await download(page);
    expect(saved.html).not.toContain('rk-theme');
    expect(saved.html).not.toContain(':where(');
    const o = await openFile(browser, saved.file, { scheme: 'dark', ready: 'body' });
    const p = o.page;
    await expect(p.locator('#rk-theme')).toHaveCount(0);
    await expect(p.locator('script')).toHaveCount(0);
    await expect(p.locator('html')).not.toHaveAttribute('data-theme', /.+/);
    expect(await p.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(15, 23, 42)'); // 資料の `#0f172a`
    expect(await p.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px');
    expect(await p.evaluate(() => getComputedStyle(document.body).padding)).toBe('16px'); // 土台の 12px ではなく、資料の 16px
    expect(await p.locator('.slide').count()).toBe(3);
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    await o.close();
  });
});

/** 画面の枠（元のページ）が落ち着くのを待ち、そこまでに外のサーバーへ届いたものを、基準にする（書き出し以降だけを数える） */
async function baseline(page: Page, evil: Evil): Promise<{ requests: number; connections: number }> {
  await page.waitForTimeout(2000); // 外への要求が「届かない」ことの確認の起点：枠の中の資料が、自分の要求を出し終える時間（観測できる終わりがない）
  return { requests: evil.requests.length, connections: evil.connections() };
}

test.describe('ページそのものの書き出し：外へ出られない（実測）', () => {
  test('資料の JavaScript が、あらゆる道（fetch・XHR・画像・音声・動画・sendBeacon・WebSocket・EventSource・外部スクリプト・import()・link の先読み／preload／CSS・@import・url()・フレーム（srcdoc）・object／embed・ping・Worker・<base>）で外へ出ようとしても、外のサーバーへの要求も接続も 0。静的に書かれた外への参照も同じ。違反が報告される', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    const evil = await startEvil();
    try {
      const src = `<!doctype html><html><head><meta charset="utf-8"><title>敵対</title><style>body{background:var(--color-bg);color:var(--color-ink)}</style></head><body><h1 id="top">敵対的なページ</h1><p>段落</p><pre id="res"></pre>${staticRefs(evil.origin)}${probe(evil.origin)}</body></html>`;
      await openHtmlTopic(page, app, src, 'evil');
      const base = await baseline(page, evil);
      const saved = await download(page);
      expect(saved.html).not.toMatch(/<base |<link |<script src|http-equiv="refresh"/i); // 書き出しから除かれる
      const o = await openRaw(browser, saved.file);
      const res = await readRes(o.page);
      await o.page.waitForTimeout(1500); // 先読み・遅れた要求が、出るとすれば、ここまでに出る
      expect(evil.requests.slice(base.requests), '外のサーバーへの要求').toEqual([]);
      expect(evil.connections() - base.connections, '外のサーバーへの TCP 接続').toBe(0);
      // 試みは、実際に動いた（JS は、この文書で動く）：違反が、directive ごとに報告されている
      const kinds = new Set(res.viol);
      for (const d of [
        'connect-src',
        'img-src',
        'script-src-elem',
        'style-src-elem',
        'font-src',
        'media-src',
        'object-src',
        'worker-src',
        'base-uri',
      ])
        expect(kinds, `違反の報告：${d}（${[...kinds].join(',')}）`).toContain(d);
      expect(res.log).toContain('done');
      expect(res.viol.length).toBeGreaterThan(30);
      await o.ctx.close();
    } finally {
      await evil.close();
      app.external.length = 0; // 画面の枠が、外（127.0.0.1 以外）へ出ようとした要求：止められた
    }
  });

  test('CSP の meta は、資料が消しても（head.firstChild.remove()・head を差し替え）・緩める meta を足しても、効力が残る：そのあとの fetch・画像・外部スクリプトも、止まる（消したあとの違反が報告される）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    const evil = await startEvil();
    try {
      const o2 = JSON.stringify(evil.origin);
      // 「消す」だけの、最小の資料：消す前は fetch を 1 回・消した後に 2 回。結果は、`#res` に
      const minimal = `<!doctype html><html><head><meta charset="utf-8"><title>消す</title></head><body><pre id="res"></pre><script>(function(){var O=${o2},r=[];function pub(){document.getElementById("res").textContent=r.join(",");}document.addEventListener("securitypolicyviolation",function(e){r.push(e.violatedDirective);pub();});var first=document.head.firstElementChild;r.push("first:"+first.getAttribute("http-equiv"));first.remove();r.push("removed:"+(document.head.firstElementChild&&document.head.firstElementChild.getAttribute("http-equiv")));fetch(O+"/after-remove").catch(function(){r.push("fetch-blocked");pub();});var i=new Image();i.src=O+"/after-remove-img";var s=document.createElement("script");s.src=O+"/after-remove.js";document.body.appendChild(s);setTimeout(function(){r.push("done");pub();},1000);})();</script></body></html>`;
      await openHtmlTopic(page, app, minimal, 'rm');
      const base = await baseline(page, evil);
      const saved = await download(page);
      const o = await openRaw(browser, saved.file);
      await expect
        .poll(async () => (await o.page.locator('#res').textContent()) ?? '', { timeout: 15_000 })
        .toContain('done');
      const text = (await o.page.locator('#res').textContent()) ?? '';
      expect(text).toContain('first:Content-Security-Policy'); // 最初の子は、CSP の meta だった
      expect(text).toContain('removed:null'); // 消した（head には、ほかの meta も残るが、CSP の meta は、なくなった）
      expect(text).toContain('fetch-blocked');
      expect(text).toContain('connect-src'); // 消したあとも、違反として報告される：ポリシーは、文書に残っている
      expect(text).toContain('img-src');
      expect(text).toContain('script-src-elem');
      await o.page.waitForTimeout(800); // 否定の確認：CSP の meta を消したあとも、遅れた要求が「出ない」こと
      expect(evil.requests.slice(base.requests), '外への要求').toEqual([]);
      expect(evil.connections() - base.connections).toBe(0);
      await o.ctx.close();
    } finally {
      await evil.close();
      app.external.length = 0;
    }
  });

  test('document.open() ＋ document.write() で文書を作り直しても、ポリシーは残る：新しい文書の fetch・画像・外部スクリプト・フレームも、止まる', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    const evil = await startEvil();
    try {
      const src = `<!doctype html><html><head><meta charset="utf-8"><title>開き直す</title></head><body><pre id="res">before</pre>${docOpenProbe(evil.origin)}</body></html>`;
      await openHtmlTopic(page, app, src, 'reopen');
      const base = await baseline(page, evil);
      const saved = await download(page);
      const o = await openRaw(browser, saved.file);
      await expect
        .poll(async () => (await o.page.locator('#res').textContent()) ?? '', { timeout: 15_000 })
        .toContain('"done"');
      const res = JSON.parse((await o.page.locator('#res').textContent()) ?? '{}') as Res;
      expect(res.log).toContain('fetch-blocked');
      for (const d of ['connect-src', 'img-src', 'script-src-elem', 'frame-src']) expect(res.viol, d).toContain(d);
      await o.page.waitForTimeout(800); // 否定の確認：遅れた要求が「出ない」こと
      expect(evil.requests.slice(base.requests), '外への要求').toEqual([]);
      await o.ctx.close();
    } finally {
      await evil.close();
      app.external.length = 0;
    }
  });

  for (const [label, wrap] of [
    [
      '先頭に、CSP を緩める meta・base・外のスクリプトを置く',
      (p: string, o: string) =>
        `<meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval'; script-src * 'unsafe-inline'; connect-src *; img-src *; frame-src *; style-src * 'unsafe-inline'"><base href="${o}/"><script src="${o}/start.js"></script><!doctype html><html><head><meta charset="utf-8"></head><body><pre id="res"></pre>${p}</body></html>`,
    ],
    [
      '`</head>`・`</body></html>` を、文字・属性に持ち、末尾に meta・script・base を置く',
      (p: string, o: string) =>
        `<!doctype html><html><head><title>a</head><meta http-equiv=Content-Security-Policy content="default-src *"></title><meta name="d" content="</head><body><script src=${o}/x.js></script>"></head><body><pre id="res"></pre><p title="</head><meta http-equiv=refresh content=0;url=${o}/r>">本文</p>${p}</body></html><meta http-equiv="Content-Security-Policy" content="connect-src *"><script src="${o}/end.js"></script><base href="${o}/">`,
    ],
    ['断片（<html>・<head> なし）', (p: string) => `<h1>断片</h1><pre id="res"></pre>${p}`],
  ] as const) {
    test(`資料の構造の細工（${label}）：書き出した文書の CSP は、最初の子のまま・外への要求 0・接続 0`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(180_000);
      const evil = await startEvil();
      try {
        await openHtmlTopic(page, app, wrap(probe(evil.origin), evil.origin), 'wrap');
        const base = await baseline(page, evil);
        const saved = await download(page);
        const o = await openRaw(browser, saved.file);
        const res = await readRes(o.page);
        await o.page.waitForTimeout(1200); // 否定の確認：遅れた要求・接続が「出ない」こと
        // 書き出した文字列の先頭：CSP の meta が、head の最初の子（資料の probe は、実行時に head を差し替えるので、文字列で確かめる）
        const first =
          /^<!doctype html>\n<html[^>]*><head><meta http-equiv="Content-Security-Policy" content="([^"]*)"><meta charset="utf-8">(?:<script>|<meta name=)/.exec(
            saved.html,
          );
        expect(first?.[1]).toBe(STANDALONE_CSP);
        expect(evil.requests.slice(base.requests), '外への要求').toEqual([]);
        expect(evil.connections() - base.connections).toBe(0);
        expect(res.viol.length).toBeGreaterThan(20);
        await o.ctx.close();
      } finally {
        await evil.close();
        app.external.length = 0;
      }
    });
  }
});

// Chrome の投機的な先読み・事前接続は、Chrome の判断と負荷で遅れる。製品の保証ではなく、Chrome の振る舞いの実測（版が変わる・遅れると落ちる）：
// `--grep-invert @chrome-pin` で外せる。保護する振る舞い（CSP が外への要求を止める）は、上の describe の試験が見ている
test.describe('ページそのものの書き出し：Chrome の実測', () => {
  test('止められないもの（実測・Chrome 150）：prerender の要求・事前接続・フレーム／フォームの接続・location での移動・file:// の localStorage の共有。現状を固定する（直ったら落ちる：説明文に明記している）', {
    tag: '@chrome-pin',
  }, async ({ page, app, browser }) => {
    test.setTimeout(120_000);
    const evil = await startEvil();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-limits-'));
    try {
      const src = `<!doctype html><html><head><meta charset="utf-8"></head><body><pre id="res"></pre><iframe src="${evil.origin}/limit-static-iframe" title="x"></iframe><script>try{localStorage.setItem("rikai-probe","from-export")}catch(e){}</script>${limitsProbe(evil.origin)}</body></html>`;
      await openHtmlTopic(page, app, src, 'limits');
      const base = await baseline(page, evil);
      const saved = await download(page);
      const o = await openRaw(browser, saved.file);
      await readRes(o.page);
      // 実測（Chrome 150）：CSP で止められない：prerender（`<link rel=prerender>`）の要求が、外へ届く（直ったら、この検査が落ちる：説明文の「止められないもの」も直す）
      await expect
        .poll(() => evil.requests.slice(base.requests), { message: 'prerender の要求', timeout: 30_000 })
        .toContain('GET /limit-prerender');
      expect(evil.connections() - base.connections, 'prerender・事前接続・フレーム・フォームの接続').toBeGreaterThan(0);
      // 同じコンテキストで、別のファイル（CSP のない、ふつうの HTML）が、書き出したファイルの localStorage を読めるか
      const reader = path.join(dir, 'reader.html');
      fs.writeFileSync(
        reader,
        '<!doctype html><title>r</title><p id="v"></p><script>document.getElementById("v").textContent=String(localStorage.getItem("rikai-probe"))</script>',
      );
      const p2 = await o.ctx.newPage();
      await p2.goto(`file://${reader}`);
      // file:// の localStorage は、同じコンテキストの別のファイルと共有される（書き出したファイルの値が、別のファイルから読める）
      await expect(p2.locator('#v')).toHaveText('from-export');
      await o.ctx.close();
      // 移動：location・window.open・リンクは、外のサーバーへ届く（CSP の対象でない）
      const evil2Start = evil.requests.length;
      const navSrc = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>setTimeout(function(){location.href=${JSON.stringify(`${evil.origin}/nav-location`)}},300);</script></body></html>`;
      await openHtmlTopic(page, app, navSrc, 'nav');
      const saved2 = await download(page);
      const o2 = await openRaw(browser, saved2.file);
      await expect
        .poll(() => evil.requests.slice(evil2Start), { message: 'location での移動の要求', timeout: 30_000 })
        .toContain('GET /nav-location');
      await o2.ctx.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      await evil.close();
      app.external.length = 0;
    }
  });
});

test.describe('ページそのものの書き出し：版・大きさ・ほかの書き出し', () => {
  test('過去の版（v1）：その版の中身を書き出す（ファイル名は v1）。コメント・番号の印・隔離した枠は入らない。「HTML のソースを保存」は、元のソースのまま', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openHtmlTopic(page, app, EXPLAINER);
    await app.apply(
      { revisions: [{ page: 'root', html: EXPLAINER.replace('注文 API の認証', '注文 API の認証（第2版）') }] },
      { topic: 'pg' },
    );
    await page.locator('#docbar select').selectOption('1');
    await expect(page.locator('#article iframe.appframe')).toHaveAttribute('src', /\/appframe\/pg\/root\/1\/page/);
    const saved = await download(page);
    expect(saved.name).toBe('pg-v1-page.html');
    const o = await openFile(browser, saved.file, { ready: 'body' });
    await expect(o.page.locator('#top')).toHaveText('注文 API の認証');
    await expect(o.page.locator('iframe, mark, .bno, .blk, [data-bid], [data-tid]')).toHaveCount(0);
    expect(o.requests, '外への要求').toEqual([]);
    await o.close();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'HTML のソースを保存' }).click(),
    ]);
    expect(dl.suggestedFilename()).toBe('pg-v1.html');
    expect(fs.readFileSync((await dl.path()) as string, 'utf8')).toBe(EXPLAINER);
  });

  test('巨大なページ（3 万個の段落・約 1MB・読み込みに 7 秒かかる資料）：書き出しは、すぐ終わり、画面は固まらない。書き出した文書に、段落がすべて入る（取得も、高さの測りも、ない）', async ({
    page,
    app,
  }) => {
    test.setTimeout(180_000);
    const rows = '<p>作り物の行 &amp; "x"</p>'.repeat(30000);
    const slow = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}p{margin:0;height:24px}</style></head><body><h1>遅いページ</h1>${rows}<script>var t=Date.now();while(Date.now()-t<7000){}</script></body></html>`;
    expect(Buffer.byteLength(slow)).toBeLessThan(2 * 1024 * 1024);
    await openHtmlTopic(page, app, slow, 'slow');
    const t0 = Date.now();
    const saved = await download(page);
    expect(Date.now() - t0, '書き出しの所要時間').toBeLessThan(15_000);
    expect(saved.name).toBe('slow-v1-page.html');
    expect(saved.html.length).toBeGreaterThan(2 * rows.length * 0.5);
    expect(saved.html.match(/<p>作り物の行/g)?.length).toBe(30000);
    expect(await page.evaluate(() => 1 + 1)).toBe(2); // 画面は、固まっていない
  });

  test('Markdown のページ：「HTML を保存」は、これまでどおり、押すとすぐ落ちる（隔離した枠・目次つきの文書）', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await app.addTopic('md', 'Markdown', '# 題\n\n本文です。\n');
    await page.evaluate(() => {
      location.hash = '#/md/root';
    });
    await expect(page.locator('#article h1')).toHaveText('題');
    const btn = menuBtn(page);
    await expect(btn).toBeEnabled();
    await expect(btn).not.toHaveAttribute('aria-expanded', /.*/);
    const saved = await download(page);
    expect(saved.name).toBe('md-v1.html');
    expect(saved.html).toContain('id="rk-md"');
  });
});

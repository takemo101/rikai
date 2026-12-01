// 完全な HTML のページ（`rikai new <topic> --html`）の表示と安全（S1）。実際の Chrome・本物の枠（iframe）で確かめる。コメントは、まだ付けない（続く段階）。資料は、作り物。
// 確かめること：枠で表示（高さが中身に追従・2400 を超えて伸びる）・本文の幅いっぱい・`apply` の新しい版が `docbar` で切り替わる・外観（ライト／ダーク）・1360／760 で崩れない・
// 「HTML のソースを保存」・読み込みの失敗・**安全**（`allow-same-origin` なし・枠の中の `<script>` は動くが、外へ出られない：`</body>` のあとの script・CSP の meta・base でも）・Markdown のページは変わらない。
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { ui } from './ui';

const HERO = 3000; // 2400（html-app の枠の上限）を超える高さ
const pageHtml = (over: { follow?: boolean; tag?: string; extra?: string } = {}): string =>
  [
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>図解</title>',
    `<style>body{margin:0;font:16px sans-serif${over.follow ? ';color:var(--color-ink);background:var(--color-bg)' : ''}}.hero{height:${HERO}px;background:linear-gradient(#cde,#fed)}.row{height:500px;border-bottom:1px solid #999}</style>`,
    '</head><body>',
    `<h1 id="top">図解のページ${over.tag ?? ''}</h1>`,
    '<div class="hero" id="hero">長い図</div><div id="list"></div>',
    '<button id="add">追加</button><pre id="res"></pre>',
    '<script>document.getElementById("add").onclick=function(){var d=document.createElement("div");d.className="row";document.getElementById("list").appendChild(d);};</script>',
    over.extra ?? '',
    '</body></html>',
  ].join('\n');

// 隔離の試し：枠の中の script が、できないはずのことを試して、結果を #res に書く
const PROBE = [
  '<script>',
  'var res=[];',
  'function done(k,v){res.push(k+":"+v);document.getElementById("res").textContent=res.join(",");}',
  'try{done("parent",typeof window.parent.document.title);}catch(e){done("parent","blocked");}',
  'try{window.top.document.body.setAttribute("data-hacked","1");done("top","touched");}catch(e){done("top","blocked");}',
  'try{done("ls",typeof localStorage.length);}catch(e){done("ls","blocked");}',
  'try{done("cookie",document.cookie.length);}catch(e){done("cookie","blocked");}',
  'try{window.top.location.href="about:blank";done("nav","done");}catch(e){done("nav","blocked");}',
  'try{var w=window.open("about:blank");done("open",w?"opened":"blocked");}catch(e){done("open","blocked");}',
  'done("origin",window.origin);',
  'done("base",document.baseURI.indexOf("evil.example")<0?"ignored":"applied");',
  'try{var x=new XMLHttpRequest();x.open("GET","/api/topics");x.onerror=function(){done("xhr","blocked");};x.onload=function(){done("xhr","status"+x.status);};x.send();}catch(e){done("xhr","blocked");}',
  'new Image().src="/api/ping";',
  'fetch("/api/topics").then(function(r){done("fetch","status"+r.status);}).catch(function(){done("fetch","blocked");});',
  'done("late",document.getElementById("late")?"x":"ran");',
  '</script>',
].join('\n');

const HOSTILE = [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="default-src *; script-src * \'unsafe-inline\'; connect-src *; img-src *">',
  '<base href="https://evil.example/">',
  '</head><body><h1>細工したページ</h1><pre id="res"></pre>',
  '<img src="relative.png"><link rel="stylesheet" href="https://evil.example/x.css">',
  PROBE,
  '</body></html>',
  // `</body>` と `</html>` のあとに、別の script
  '<script>document.body.appendChild(document.createElement("hr"));',
  'try{fetch("https://evil.example/late");}catch(e){}',
  'try{window.parent.document.title="hacked";}catch(e){document.body.setAttribute("data-late","blocked");}',
  '</script>',
].join('\n');

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const inner = (page: Page) => page.frameLocator('#article iframe.appframe');
const heightOf = async (f: Locator): Promise<number> => Number(await f.getAttribute('height'));

/**
 * 枠の中（`/appframe/` の文書）から出ようとした要求（枠の文書そのもの・data:・blob: は除く）と、その結末。ブラウザは、**CSP が止めた要求の一部**（画像・スタイルシート）を「要求」として知らせ、失敗の理由に `csp` を付ける
 * （fetch・XHR は、要求になる前に止まる：枠の中の script が、`blocked` と書く）。大事なのは、**枠から出ようとしたものに、1 つも応答が返らず、すべて CSP で止まった**こと
 */
function watchFrameRequests(page: Page) {
  const attempted: string[] = [];
  const failed = new Map<string, string>();
  const answered: string[] = [];
  page.on('request', (r) => {
    const owner = r.frame()?.url() ?? '';
    if (/\/appframe\//.test(owner) && !/\/appframe\//.test(r.url()) && !/^(data|blob|about):/.test(r.url()))
      attempted.push(r.url());
  });
  page.on('requestfailed', (r) => failed.set(r.url(), r.failure()?.errorText ?? ''));
  page.on('response', (r) => {
    if (/\/appframe\//.test(r.request().frame()?.url() ?? '')) answered.push(r.url()); // 画面自身の通信（同じ /api/topics など）は、数えない
  });
  return {
    attempted,
    /** 出ようとして、CSP で止まらなかったもの（応答が返った・別の理由で失敗した） */
    notBlocked: () => attempted.filter((u) => answered.includes(u) || !/csp/i.test(failed.get(u) ?? '')),
  };
}

/** HTML のトピックを、`rikai new --html` で作り、画面で開く（本文の枠が出るまで待つ） */
async function openHtmlTopic(
  page: Page,
  app: {
    cli(args: string[], stdin?: string): Promise<{ code: number; json: { ok?: boolean } | null; stdout: string }>;
  },
  html: string,
  slug = 'pg',
): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', '図解'], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText('図解');
  await articleFrame(page).waitFor();
}

test.describe('完全な HTML のページ：表示', () => {
  test('rikai new --html → 隔離した枠で表示。sandbox は allow-scripts だけ・本文の仕組み（ブロック・強調）は入らない・高さは中身に追従し 2400 を超える', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, pageHtml());
    const f = articleFrame(page);
    await expect(f).toHaveCount(1);
    await expect(f).toHaveAttribute('sandbox', 'allow-scripts'); // allow-same-origin を足さない
    expect(await f.getAttribute('allow')).toBeFalsy();
    await expect(f).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(f).toHaveAttribute('src', /\/appframe\/pg\/root\/1\/page\?mode=(light|dark)$/);
    const u = ui(page);
    await expect(u.article).toHaveClass(/htmlpage/);
    await expect(u.article.locator('[data-bid], .blk')).toHaveCount(0);
    // 資料の文字は、枠の中にある（画面の DOM には、入っていない）
    await expect(inner(page).locator('#top')).toHaveText('図解のページ');
    await expect(u.article).not.toContainText('図解のページ');
    // 高さ：中身の高さ（HERO を超える）。html-app の上限 2400 で、頭打ちにならない
    await expect.poll(() => heightOf(f)).toBeGreaterThan(HERO);
    const measure = () =>
      inner(page)
        .locator('body')
        .evaluate(() => ({
          real: Math.ceil(document.body.getBoundingClientRect().top + scrollY + document.body.scrollHeight),
          overflow: document.documentElement.scrollHeight - innerHeight,
        }));
    // 枠の高さ＝中身の高さ（body の外へ抜ける、最後の要素の下の余白〔この資料では 13px の pre〕の分だけ、body の測りより大きい）。枠の中に、縦のスクロールバーが出るほどの、はみ出しはない
    await expect.poll(async () => (await heightOf(f)) - (await measure()).real).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await heightOf(f)) - (await measure()).real).toBeLessThanOrEqual(20);
    await expect.poll(async () => (await measure()).overflow).toBeLessThanOrEqual(1);
    // 左の一覧に出る・コメントの入口（範囲を選ぶ）も出る（S4：範囲のコメント）
    await expect(page.locator('#side')).toContainText('図解');
    await expect(u.regbtn).toBeVisible();
  });

  test('中身が変わると、高さが追従する（ボタンで、500px の行が増える）', async ({ page, app }) => {
    await openHtmlTopic(page, app, pageHtml());
    const f = articleFrame(page);
    await expect.poll(() => heightOf(f)).toBeGreaterThan(HERO);
    // 高さが落ち着いて、枠が入力を受けられるまで待つ
    await page.waitForTimeout(400);
    const before = await heightOf(f);
    const add = inner(page).locator('#add');
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await expect.poll(() => heightOf(f), { timeout: 8000 }).toBeGreaterThanOrEqual(before + 500);
    await add.click();
    await expect.poll(() => heightOf(f), { timeout: 8000 }).toBeGreaterThanOrEqual(before + 1000);
  });

  // 最後の要素の下の余白が、body の外へ抜ける（余白の相殺）ページ：その余白も、枠の高さに入れる（入れないと、枠の中に、縦のスクロールバーが出る）
  const TAILS: [string, string][] = [
    ['body の余白 0・最後が段落（既定の下の余白 16px）', '<style>body{margin:0}</style><h1>題</h1><p>最後の段落</p>'],
    ['既定の body（余白 8px）・最後が段落', '<h1>題</h1><p>最後の段落</p>'],
    [
      'body の余白 0・最後の子が 3 段の入れ子（下の余白 40px が、抜け続ける）',
      '<style>body{margin:0}.o{margin-bottom:12px}.i{margin-bottom:40px}</style><div class="o"><section><div class="i">最後</div></section></div>',
    ],
    [
      'body に下の padding がある（抜けない）・最後が段落',
      '<style>body{margin:0;padding:0 0 24px}</style><h1>題</h1><p>最後の段落</p>',
    ],
    [
      '最後が絶対配置の要素（余白の計算から、飛ばす）',
      '<style>body{margin:0}.a{position:absolute;top:0;left:0}</style><h1>題</h1><p>段落</p><div class="a">重ね</div>',
    ],
  ];
  for (const [name, body] of TAILS)
    test(`枠の中に、縦のスクロールバーが出ない：${name}`, async ({ page, app }) => {
      await openHtmlTopic(
        page,
        app,
        `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`,
      );
      const f = articleFrame(page);
      await expect.poll(() => heightOf(f)).toBeGreaterThan(40);
      await page.waitForTimeout(600); // 橋の測り（100・500・1500ms）が、落ち着くまで
      const overflow = () =>
        inner(page)
          .locator('html')
          .evaluate(() => document.documentElement.scrollHeight - innerHeight);
      await expect.poll(overflow).toBeLessThanOrEqual(0);
      // 高さが、揺れない（0.8 秒のあいだ、同じ値）
      const h = await heightOf(f);
      await page.waitForTimeout(800);
      expect(await heightOf(f)).toBe(h);
    });

  for (const vw of [1920, 1360, 760]) {
    test(`本文の幅いっぱい（上限 1280px）・横にあふれない：${vw}px`, async ({ page, app }) => {
      await page.setViewportSize({ width: vw, height: 900 });
      await openHtmlTopic(page, app, pageHtml());
      const f = articleFrame(page);
      await expect.poll(() => heightOf(f)).toBeGreaterThan(HERO);
      const fb = await f.boundingBox();
      const ab = await ui(page).article.boundingBox();
      expect(fb && ab).toBeTruthy();
      if (!fb || !ab) return;
      // 左の 40px は、番号の丸の置き場（そのまま）。枠は、その右から、本文の列いっぱい（1280 まで）
      expect(Math.abs(fb.x - (ab.x + 40))).toBeLessThanOrEqual(1);
      expect(fb.width).toBeLessThanOrEqual(1280 + 1);
      expect(Math.abs(fb.x + fb.width - (ab.x + ab.width))).toBeLessThanOrEqual(1);
      // 従来の本文幅（760 / 920）を超えて広がる（1360 のとき）
      if (vw === 1920) expect(fb.width).toBeGreaterThan(920); // 従来の本文幅（760・左の一覧をしまっても 920）を超えて、列いっぱいに広がる
      const overflow = await page.locator('#docscroll').evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      // 枠の中の文書の幅＝枠の幅（縮小されていない）
      const inW = await inner(page)
        .locator('html')
        .evaluate(() => document.documentElement.clientWidth);
      expect(Math.abs(inW - fb.width)).toBeLessThanOrEqual(1);
    });
  }

  test('apply の revisions[].html で新しい版ができ、docbar で切り替わる。過去の版にも、同じ枠で表示する', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, pageHtml({ tag: '（初版）' }));
    const u = ui(page);
    await expect(u.docbar).toBeHidden(); // 版が 1 つ：docbar は出ない
    await app.apply({ revisions: [{ page: 'root', html: pageHtml({ tag: '（第2版）' }) }] }, { topic: 'pg' });
    await expect(u.docbar.locator('select')).toHaveValue('2');
    await expect(articleFrame(page)).toHaveAttribute('src', /\/appframe\/pg\/root\/2\/page/);
    await expect(inner(page).locator('#top')).toHaveText('図解のページ（第2版）');
    // 「変更を重ねる」は出ない・「並べて比べる」は出る（枠 2 つ・ソースの差分：html-page-compare.spec.ts）
    await expect(page.locator('#btn-compare')).toHaveCount(1);
    await expect(u.docbar).not.toContainText('変更を重ねる');
    await expect(u.docbar.locator('.chip.stats')).toHaveCount(0);
    // 過去の版へ
    await u.docbar.locator('select').selectOption('1');
    await expect(articleFrame(page)).toHaveAttribute('src', /\/appframe\/pg\/root\/1\/page/);
    await expect(inner(page).locator('#top')).toHaveText('図解のページ（初版）');
    await expect(u.docbar).toContainText('過去の版 v1');
    await expect(articleFrame(page)).toHaveCount(1); // 枠は、いつも 1 つ
    // 最新へ戻す
    await u.docbar.locator('select').selectOption('2');
    await expect(inner(page).locator('#top')).toHaveText('図解のページ（第2版）');
    expect(JSON.stringify(await app.status('pg'))).toContain('"kind":"html"');
  });

  test('「HTML のソースを保存」：vN.html を、AI が書いたまま（バイト単位で同じ）保存する。「HTML を保存」（書き出し）も出る（html-page-standalone.spec.ts）', async ({
    page,
    app,
  }) => {
    const html = pageHtml({ tag: '（保存）' });
    await openHtmlTopic(page, app, html);
    await expect(page.locator('#btn-save-html')).toHaveCount(1);
    const btn = page.locator('#btn-save-md');
    await expect(btn).toBeEnabled();
    await expect(btn).toHaveAttribute('aria-label', 'HTML のソースを保存');
    const [dl] = await Promise.all([page.waitForEvent('download'), btn.click()]);
    expect(dl.suggestedFilename()).toBe('pg-v1.html');
    const p = await dl.path();
    expect(fs.readFileSync(p, 'utf8')).toBe(html);
    // 保存したファイルに、橋・土台は入らない
    expect(fs.readFileSync(p, 'utf8')).not.toContain('__rikai');
  });

  test('外観：配色への対応を示した資料は、画面の外観に従う（ライト／ダーク・ボタンで切り替えても、枠は作り直さない）。示さない資料は、ライト', async ({
    page,
    app,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openHtmlTopic(page, app, pageHtml({ follow: true }), 'follow');
    const f = articleFrame(page);
    await expect(f).toHaveAttribute('src', /\?mode=dark$/);
    await expect(inner(page).locator('html')).toHaveAttribute('data-theme', 'dark');
    const bg = () =>
      inner(page)
        .locator('body')
        .evaluate((e) => getComputedStyle(e).backgroundColor);
    const dark = await bg();
    // 画面の外観を、ライトにする（system → light）：再読み込みなしで、枠の中が変わる
    const handle = await f.elementHandle();
    await page.locator('#btn-theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(inner(page).locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await bg()).not.toBe(dark);
    expect(await f.elementHandle().then((h) => h?.evaluate((e, o) => e === o, handle))).toBe(true); // 同じ iframe（作り直していない）
    // 示さない資料：画面がダークでも、枠は、ライト
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('#btn-theme').click(); // light → dark
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await openHtmlTopic(page, app, pageHtml(), 'plainlook');
    await expect(articleFrame(page)).toHaveAttribute('src', /\?mode=light$/);
    await expect(articleFrame(page)).toHaveAttribute('data-mode', 'light');
  });

  test('読み込みの失敗：サーバーが中身を返せない（版のファイルがない）と、説明と「もう一度読み込む」を出す', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, pageHtml());
    await app.apply({ revisions: [{ page: 'root', html: pageHtml({ tag: '（第2版）' }) }] }, { topic: 'pg' });
    await expect(inner(page).locator('#top')).toHaveText('図解のページ（第2版）');
    // v1 のファイルを消してから、v1 を開く
    fs.rmSync(path.join(app.root, '.rikai', 'pg', 'pages', 'root', 'v1.html'));
    await ui(page).docbar.locator('select').selectOption('1');
    const note = ui(page).article.locator('.pageerr');
    await expect(note).toBeVisible({ timeout: 15_000 });
    await expect(note).toContainText('ページを読み込めませんでした');
    // 正常な版では、出ない
    await ui(page).docbar.locator('select').selectOption('2');
    await expect(inner(page).locator('#top')).toHaveText('図解のページ（第2版）');
    await expect(ui(page).article.locator('.pageerr')).toBeHidden();
  });

  test('Markdown のページは変わらない：本文は、従来どおり（.md・ブロック）・「Markdown を保存」「HTML を保存」が出る', async ({
    page,
  }) => {
    const u = ui(page);
    await expect(u.article).toHaveClass(/\bmd\b/);
    await expect(u.article).not.toHaveClass(/htmlpage/);
    expect(await u.article.locator('.blk').count()).toBeGreaterThan(0);
    await expect(u.article.locator('iframe.appframe')).toHaveCount(0);
    await expect(page.locator('#btn-save-md')).toHaveAttribute('aria-label', 'Markdown を保存');
    await expect(page.locator('#btn-save-html')).toHaveCount(1);
    const art = await u.article.boundingBox();
    expect(art?.width).toBeLessThanOrEqual(760 + 1); // 従来の本文幅（ページの枠の 1280 に、広げない）
  });
});

test.describe('完全な HTML のページ：安全（N3）', () => {
  test('枠の中の script は動くが、親（画面）に触れない・外へ通信できない・別の画面へ移れない・ポップアップを開けない', async ({
    page,
    app,
  }) => {
    const watch = watchFrameRequests(page);
    await openHtmlTopic(page, app, pageHtml({ extra: PROBE }));
    const res = inner(page).locator('#res');
    await expect(res).toContainText('fetch:'); // 最後まで終わるまで待つ
    await expect(res).toContainText('xhr:');
    const text = (await res.textContent()) ?? '';
    for (const expected of [
      'parent:blocked',
      'top:blocked',
      'ls:blocked',
      'cookie:blocked',
      'nav:blocked',
      'open:blocked',
      'origin:null',
      'fetch:blocked',
      'xhr:blocked',
    ]) {
      expect(text, expected).toContain(expected);
    }
    expect(text).not.toContain('status');
    // 画面の側：書き換えられていない・移っていない
    expect(await page.evaluate(() => document.body.getAttribute('data-hacked'))).toBeNull();
    expect(page.url()).toContain('#/pg/root');
    expect(await page.evaluate(() => typeof localStorage.getItem)).toBe('function');
    // 枠の中から、/api へ出ようとした要求（fetch・XHR・画像）は、すべて、CSP で止まった（応答が、1 つも返っていない）
    expect(watch.attempted.filter((u) => /\/api\/ping$/.test(u))).toHaveLength(1); // 画像の要求は、ブラウザが知らせる。止まった
    expect(watch.notBlocked()).toEqual([]);
    // sandbox の属性
    await expect(articleFrame(page)).toHaveAttribute('sandbox', 'allow-scripts');
  });

  test('資料が、</body> のあとに script を置いても・CSP の <meta> を置いても・<base href> を置いても、隔離は破れない（応答の CSP ヘッダーが守る）', async ({
    page,
    app,
  }) => {
    const watch = watchFrameRequests(page);
    await openHtmlTopic(page, app, HOSTILE, 'evil');
    const res = inner(page).locator('#res');
    await expect(res).toContainText('fetch:');
    await expect(res).toContainText('xhr:');
    const text = (await res.textContent()) ?? '';
    for (const expected of [
      'parent:blocked',
      'top:blocked',
      'nav:blocked',
      'open:blocked',
      'origin:null',
      'fetch:blocked',
      'xhr:blocked',
      'base:ignored',
    ]) {
      expect(text, expected).toContain(expected);
    }
    // `</body>` のあとの script も、動いた（hr を足した）が、親には触れなかった
    await expect(inner(page).locator('hr')).toHaveCount(1);
    await expect(inner(page).locator('body')).toHaveAttribute('data-late', 'blocked');
    expect(await page.evaluate(() => document.title)).not.toBe('hacked');
    // 細工したタグ（外のスタイルシート・遅れた script の fetch・base が指す先）が、出ようとした要求は、すべて CSP が止めた（応答が、1 つも返っていない）。
    expect(watch.attempted.some((u) => /evil\.example/.test(u))).toBe(true); // 試みは、実際にあった
    expect(watch.notBlocked()).toEqual([]);
    // フィクスチャは、外への「要求」を数える（止まったものも）：止まったことは、上で確かめた。実際に出た通信は、0
    app.external.length = 0;
    // 応答のヘッダー（同じ防御）
    const r = await app.http('/appframe/evil/root/1/page', { auth: true });
    expect(r.status).toBe(200);
    expect(String(r.headers['content-security-policy'])).toMatch(
      /^sandbox allow-scripts; default-src 'none'; .*frame-ancestors 'self'$/,
    );
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(String(r.headers['content-type'])).toContain('text/html');
  });

  test('配信の入口：合言葉なし・別の Host・別の Origin は 403。種類・版が合わなければ 404', async ({ page, app }) => {
    await openHtmlTopic(page, app, pageHtml());
    const p = '/appframe/pg/root/1/page';
    expect((await app.http(p)).status).toBe(403);
    expect((await app.http(p, { auth: true, headers: { Host: 'evil.example' } })).status).toBe(403);
    expect((await app.http(p, { auth: true, headers: { Origin: 'http://evil.example' } })).status).toBe(403);
    expect((await app.http(p, { auth: true })).status).toBe(200);
    expect((await app.http('/appframe/pg/root/2/page', { auth: true })).status).toBe(404);
    expect((await app.http('/appframe/pg/root/1/0', { auth: true })).status).toBe(404); // HTML のページに、html-app の枠の経路は使えない
    expect((await app.http('/appframe/demo/root/1/page', { auth: true })).status).toBe(404); // Markdown のページに、ページの経路は使えない
  });

  test('1 版 2MB：ちょうどは作れて、配られる。1 バイト超は、作れない（何も作らない）', async ({ app }) => {
    const MAX = 2 * 1024 * 1024;
    const pad = (n: number) => `<p>${'a'.repeat(n - 7)}</p>`;
    const ok = await app.cli(['new', 'exact', '--html'], pad(MAX));
    expect(ok.code).toBe(0);
    const served = await app.http('/appframe/exact/root/1/page', { auth: true });
    expect(served.status).toBe(200);
    const over = await app.cli(['new', 'over', '--html'], pad(MAX + 1));
    expect(over.code).toBe(1);
    expect(over.stdout).toContain('大きすぎ');
    expect(fs.existsSync(path.join(app.root, '.rikai', 'over'))).toBe(false);
    // apply も同じ：1 バイト超は 400・何も書かない
    const bad = await app.apply(
      { revisions: [{ page: 'root', html: pad(MAX + 1) }] },
      { topic: 'exact', expectFail: true },
    );
    expect(String(bad.errors)).toContain('大きすぎ');
    expect(fs.existsSync(path.join(app.root, '.rikai', 'exact', 'pages', 'root', 'v2.html'))).toBe(false);
  });
});

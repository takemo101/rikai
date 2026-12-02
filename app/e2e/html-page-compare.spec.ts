// 完全な HTML のページ（`rikai new --html`）の「並べて比べる」（F44）：左右の版の**枠 2 つ**（実際の見た目）と、HTML のソースの差分。実際の Chrome・本物の枠。資料は作り物。
// 確かめること：枠が 2 つ（左右の版の中身）・隔離（`sandbox="allow-scripts"`）・幅と外観（ライト／ダーク）が左右そろう・ソースの差分（件数・行・行番号）・版の選択・閉じる／Esc・1360／760 で崩れない・
// 比べる画面の枠の中の script が、外・親に触れない・「変更を重ねる」は出ない・Markdown のページの「並べて比べる」は変わらない（compare.spec.ts）。
import type { Frame, Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';

const pageSrc = (n: number, extra = ''): string =>
  [
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>図解</title>',
    '<style>body{margin:0;padding:16px;font:16px sans-serif;color:var(--color-ink);background:var(--color-bg)}.box{height:300px;border:2px solid var(--color-accent)}',
    n >= 2 ? '.new{height:200px;background:var(--color-surface)}' : '',
    '</style></head><body>',
    `<h1 id="top">図解のページ 第${n}版</h1>`,
    `<p id="body">版 ${n} の本文</p>`,
    '<div class="box" id="box">図</div>',
    n >= 2 ? '<div class="new" id="new">第2版で足した節</div>' : '',
    '<pre id="res"></pre>',
    extra,
    '</body></html>',
  ].join('\n');

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const cframes = (page: Page): Locator => page.locator('#compare iframe.appframe');
const inner = (page: Page, i: 0 | 1): Frame => {
  const iframes = page.frames().filter((f) => f !== page.mainFrame() && /\/appframe\//.test(f.url()));
  return iframes[i] as Frame;
};
const heightOf = async (f: Locator): Promise<number> => Number(await f.getAttribute('height'));

async function openHtmlTopic(page: Page, app: RikaiApp, html: string, slug = 'pg'): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', '図解'], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText('図解');
  await articleFrame(page).waitFor();
}

/** v1・v2（・v3）を作って、最新版を開き、「並べて比べる」を開く（左 v<最新-1>・右 最新） */
async function openCompare(page: Page, app: RikaiApp, versions = 2, slug = 'pg'): Promise<void> {
  await openHtmlTopic(page, app, pageSrc(1), slug);
  for (let v = 2; v <= versions; v++) {
    await app.apply({ revisions: [{ page: 'root', html: pageSrc(v) }] }, { topic: slug });
    await expect(page.locator('#docbar select')).toHaveValue(String(v));
  }
  await page.locator('#btn-compare').click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(cframes(page)).toHaveCount(2);
}

test.describe('完全な HTML のページ：並べて比べる', () => {
  test('入口：「並べて比べる」が出る（「変更を重ねる」は出ない）。開くと、枠が 2 つ：左 v1・右 v2 の中身。隔離・読み取り専用。本文（#article）・コメントの入口は外れる', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, pageSrc(1));
    await app.apply({ revisions: [{ page: 'root', html: pageSrc(2) }] }, { topic: 'pg' });
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(page.locator('#btn-compare')).toBeVisible();
    await expect(page.locator('#btn-changes')).toHaveCount(0);
    await expect(page.locator('#docbar')).not.toContainText('変更を重ねる');
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(page.locator('#article')).toHaveCount(0);
    const [l, r] = [cframes(page).nth(0), cframes(page).nth(1)];
    await expect(l).toHaveAttribute('src', /\/appframe\/pg\/root\/1\/page\?mode=(light|dark)$/);
    await expect(r).toHaveAttribute('src', /\/appframe\/pg\/root\/2\/page\?mode=(light|dark)$/);
    for (const f of [l, r]) {
      await expect(f).toHaveAttribute('sandbox', 'allow-scripts'); // allow-same-origin を足さない
      expect(await f.getAttribute('allow')).toBe('');
    }
    await expect(page.frameLocator('#compare iframe').nth(0).locator('#top')).toHaveText('図解のページ 第1版');
    await expect(page.frameLocator('#compare iframe').nth(1).locator('#top')).toHaveText('図解のページ 第2版');
    await expect(page.frameLocator('#compare iframe').nth(0).locator('#new')).toHaveCount(0); // 左には、足した節がない
    await expect(page.frameLocator('#compare iframe').nth(1).locator('#new')).toHaveCount(1);
    // 枠ごとの道具（要素を選ぶ・この枠にコメント）はない・版の選択と札
    await expect(page.locator('#compare .apptools, #compare .cap')).toHaveCount(0);
    await expect(page.locator('#compare')).toContainText('読み取り専用');
    await expect(page.locator('[data-compare-select="left"]')).toHaveValue('1');
    await expect(page.locator('[data-compare-select="right"]')).toHaveValue('2');
    await expect(page.locator('#regbtn')).toBeHidden();
    // 左右が、横に並ぶ（同じ高さ・左が左）
    const lb = await l.boundingBox();
    const rb = await r.boundingBox();
    expect(lb && rb).toBeTruthy();
    if (!lb || !rb) return;
    expect(rb.x).toBeGreaterThan(lb.x + lb.width - 1);
    expect(Math.abs(rb.y - lb.y)).toBeLessThanOrEqual(2);
    // 枠の高さが、それぞれの中身に追従する（左のほうが、足した節の分、低い）
    await expect.poll(async () => (await heightOf(r)) - (await heightOf(l))).toBeGreaterThan(150);
  });

  test('幅の連動：比較用ツールバーで、左右の枠が、同じ幅（375・768・1280・自動）になる。本文より広い幅は、縮小して収める（枠は作り直さない）', async ({
    page,
    app,
  }) => {
    await openCompare(page, app);
    const bar = page.locator('#compare .cmptools');
    await expect(bar).toBeVisible();
    const handle = await cframes(page).nth(0).elementHandle();
    await bar.locator('[data-width="375"]').click();
    for (const i of [0, 1])
      await expect.poll(async () => (await cframes(page).nth(i).boundingBox())?.width).toBeCloseTo(375, 0);
    await expect(bar.locator('[data-width="375"]')).toHaveAttribute('aria-pressed', 'true');
    // 枠の中の文書の幅も、375（レイアウトは、その幅で計算される）
    for (const i of [0, 1] as const)
      await expect.poll(() => inner(page, i).evaluate(() => document.documentElement.clientWidth)).toBe(375);
    // 本文の列（左右の欄）より広い幅：縮小して（下限 50%）、枠の置き場（.appview）が、欄に収まる。縮小しきれない分は、置き場の中で横にスクロール（欄・本文は、あふれない）
    await bar.locator('[data-width="1280"]').click();
    for (const i of [0, 1] as const) {
      const ap = await page.locator('#compare .cmpcell.htmlpage .appview').nth(i).boundingBox();
      const cell = await page.locator('#compare .cmpcell.htmlpage').nth(i).boundingBox();
      expect(ap && cell).toBeTruthy();
      if (!ap || !cell) return;
      expect(ap.x + ap.width).toBeLessThanOrEqual(cell.x + cell.width + 1);
      expect(
        await cframes(page)
          .nth(i)
          .evaluate((e) => (e as HTMLElement).style.transform),
      ).toMatch(/^scale\(/); // 縮小している
      await expect.poll(() => inner(page, i).evaluate(() => document.documentElement.clientWidth)).toBe(1280); // 中のレイアウトは、1280 で計算
    }
    await bar.locator('[data-width="auto"]').click();
    for (const i of [0, 1])
      await expect.poll(async () => (await cframes(page).nth(i).boundingBox())?.width).toBeGreaterThan(400);
    expect(
      await cframes(page)
        .nth(0)
        .elementHandle()
        .then((h) => h?.evaluate((e, o) => e === o, handle)),
    ).toBe(true); // 同じ iframe
    // 横にあふれない
    expect(await page.locator('#docscroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('外観の連動：比較用ツールバーで、左右の枠が、同時にダーク／ライトになる（配色への対応を示したページ）。画面の外観を替えると、枠だけの選びは解ける', async ({
    page,
    app,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openCompare(page, app);
    const bg = (i: 0 | 1) => inner(page, i).evaluate(() => getComputedStyle(document.body).backgroundColor);
    await expect.poll(() => bg(0)).toBe('rgb(255, 255, 255)');
    await expect.poll(() => bg(1)).toBe('rgb(255, 255, 255)');
    const mode = page.locator('#compare .cmptools [data-frame-mode]');
    await mode.click();
    await expect(cframes(page).nth(0)).toHaveAttribute('data-mode', 'dark');
    await expect(cframes(page).nth(1)).toHaveAttribute('data-mode', 'dark');
    await expect.poll(() => bg(0)).toBe('rgb(9, 9, 11)');
    await expect.poll(() => bg(1)).toBe('rgb(9, 9, 11)');
    await expect(inner(page, 0).locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(inner(page, 1).locator('html')).toHaveAttribute('data-theme', 'dark');
    await mode.click();
    await expect.poll(() => bg(0)).toBe('rgb(255, 255, 255)');
    await expect.poll(() => bg(1)).toBe('rgb(255, 255, 255)');
    await expect(mode).toHaveAttribute('data-frame-mode', 'light');
  });

  test('ソースの差分：件数の札・折りたたみ（開くと、変更の行が +/−・行番号つきで出る。同じ行の続きは畳む）。同じ版を選ぶと「同じ」', async ({
    page,
    app,
  }) => {
    await openCompare(page, app);
    await expect(page.locator('#compare .cmpsum')).toContainText('ソースの変更');
    const d = page.locator('#compare details.cmpsrc');
    await expect(d).toBeVisible();
    await expect(d.locator('.srcdiff')).toHaveCount(0); // 開くまで、組み立てない
    await d.locator('summary').click();
    await expect(d.locator('.srcdiff')).toBeVisible();
    const ins = d.locator('.srcline[data-t="ins"]');
    const del = d.locator('.srcline[data-t="del"]');
    await expect(ins.filter({ hasText: '第2版' }).first()).toBeVisible();
    await expect(del.filter({ hasText: '第1版' }).first()).toBeVisible();
    await expect(ins.filter({ hasText: '第2版で足した節' })).toHaveCount(1);
    expect(await ins.first().locator('.srcsign').textContent()).toBe('+');
    expect(await del.first().locator('.srcsign').textContent()).toBe('−');
    // 件数の札と、折りたたみの見出しが、同じ数
    const chip = (await page.locator('#compare .cmpsum').textContent()) ?? '';
    const [, add, rem] = /追加 (\d+) 行・削除 (\d+) 行/.exec(chip) ?? [];
    expect(Number(add)).toBe(await ins.count());
    expect(Number(rem)).toBe(await del.count());
    await expect(d.locator('summary')).toContainText(`追加 ${add} 行・削除 ${rem} 行`);
    // 文字の色だけに頼らない：行番号（左・右）が見える
    expect(await ins.first().locator('.srcno').nth(1).textContent()).toMatch(/^\d+$/);
    // 同じ版
    await page.locator('[data-compare-select="left"]').selectOption('2');
    await expect(page.locator('#compare .srcsame')).toContainText('左右で同じ');
    await expect(cframes(page)).toHaveCount(2);
  });

  test('版の選択（3 版）：プルダウンで替えると、その版の枠になる（枠は 2 つのまま）。閉じる・Esc：本文に戻る（枠 1 つ）・枠の中にフォーカスがあっても Esc で閉じる', async ({
    page,
    app,
  }) => {
    await openCompare(page, app, 3);
    await expect(page.locator('[data-compare-select="left"]')).toHaveValue('2');
    await page.locator('[data-compare-select="left"]').selectOption('1');
    await expect(cframes(page).nth(0)).toHaveAttribute('src', /\/root\/1\/page/);
    await expect(page.frameLocator('#compare iframe').nth(0).locator('#top')).toHaveText('図解のページ 第1版');
    await expect(cframes(page)).toHaveCount(2);
    // 閉じる
    await page.locator('[data-compare-close]').click();
    await expect(page.locator('#compare')).toHaveCount(0);
    await expect(articleFrame(page)).toHaveCount(1);
    await expect(articleFrame(page)).toHaveAttribute('src', /\/root\/3\/page/);
    // 開き直して、Esc（画面側）
    await page.locator('#btn-compare').click();
    await expect(cframes(page)).toHaveCount(2);
    await page.locator('[data-compare-select="left"]').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
    // 枠の中にフォーカスがあるとき：枠の中の Esc の知らせで、閉じる
    await page.locator('#btn-compare').click();
    await expect(cframes(page)).toHaveCount(2);
    await inner(page, 0).locator('#top').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
  });

  for (const vw of [1360, 760]) {
    test(`崩れない：${vw}px。左右の枠が欄に収まる・横にあふれない・左右に並ぶ（760 以上）。幅のボタンを押しても`, async ({
      page,
      app,
    }) => {
      await page.setViewportSize({ width: vw, height: 900 });
      await openCompare(page, app);
      const cells = page.locator('#compare .cmpcell.htmlpage');
      const grid = await page.locator('#compare .cmpgrid').boundingBox();
      expect(grid).toBeTruthy();
      for (const w of ['auto', '375', '768', '1920']) {
        await page.locator(`#compare .cmptools [data-width="${w}"]`).click();
        for (const i of [0, 1]) {
          const c = await cells.nth(i).boundingBox();
          const f = await page.locator('#compare .cmpcell.htmlpage .appview').nth(i).boundingBox(); // 枠の置き場：縮小しきれない幅は、この中で横にスクロール
          expect(c && f && grid, `${w}`).toBeTruthy();
          if (!c || !f || !grid) return;
          expect(f.x, `${vw}/${w}：左`).toBeGreaterThanOrEqual(c.x - 1);
          expect(f.x + f.width, `${vw}/${w}：右`).toBeLessThanOrEqual(c.x + c.width + 1);
          expect(c.x + c.width, `${vw}/${w}：欄`).toBeLessThanOrEqual(grid.x + grid.width + 1);
        }
        expect(
          await page.locator('#docscroll').evaluate((e) => e.scrollWidth - e.clientWidth),
          `${vw}/${w}：横`,
        ).toBeLessThanOrEqual(1);
      }
      const lb = await cells.nth(0).boundingBox();
      const rb = await cells.nth(1).boundingBox();
      if (lb && rb) expect(rb.x).toBeGreaterThan(lb.x + 100); // 760 でも、左右に並ぶ（窓の幅でなく、欄の幅で、上下に替わる）
    });
  }

  test('安全：比べる画面の枠の中の script は、画面に触れない・外へ通信できない・別の画面へ移れない・ポップアップを開けない（左右とも）', async ({
    page,
    app,
  }) => {
    const origin = app.origin;
    const probe = [
      '<script>',
      'var res=[];function done(k,v){res.push(k+":"+v);document.getElementById("res").textContent=res.join(",");}',
      'try{done("parent",typeof window.parent.document.title);}catch(e){done("parent","blocked");}',
      'try{window.top.document.body.setAttribute("data-hacked","1");done("top","touched");}catch(e){done("top","blocked");}',
      'try{window.top.location.href="about:blank";done("nav","done");}catch(e){done("nav","blocked");}',
      'try{var w=window.open("about:blank");done("open",w?"opened":"blocked");}catch(e){done("open","blocked");}',
      'try{done("ls",typeof localStorage.length);}catch(e){done("ls","blocked");}',
      'done("origin",window.origin);',
      `fetch("${origin}/api/topics").then(function(r){done("fetch","LEAK"+r.status);}).catch(function(){done("fetch","blocked");});`,
      `try{var x=new XMLHttpRequest();x.open("GET","${origin}/api/topics");x.onerror=function(){done("xhr","blocked");};x.onload=function(){done("xhr","LEAK");};x.send();}catch(e){done("xhr","blocked");}`,
      '</script>',
    ].join('\n');
    await openHtmlTopic(page, app, pageSrc(1, probe), 'sec');
    await app.apply({ revisions: [{ page: 'root', html: pageSrc(2, probe) }] }, { topic: 'sec' });
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await page.locator('#btn-compare').click();
    await expect(cframes(page)).toHaveCount(2);
    for (const i of [0, 1] as const) {
      const res = inner(page, i).locator('#res');
      await expect(res).toContainText('fetch:');
      await expect(res).toContainText('xhr:');
      const text = (await res.textContent()) ?? '';
      for (const expected of [
        'parent:blocked',
        'top:blocked',
        'nav:blocked',
        'open:blocked',
        'ls:blocked',
        'origin:null',
        'fetch:blocked',
        'xhr:blocked',
      ])
        expect(text, `${i}：${expected}`).toContain(expected);
      expect(text).not.toContain('LEAK');
    }
    expect(await page.evaluate(() => document.body.getAttribute('data-hacked'))).toBeNull();
    expect(page.url()).toContain('#/sec/root');
    await expect(page.locator('#compare')).toBeVisible();
    app.external.length = 0;
  });

  test('枠の読み込みの失敗：左の版のファイルがない（版を取れる・枠の中身は読めない）と、その欄に説明と「もう一度読み込む」。右の枠は、そのまま', async ({
    page,
    app,
  }) => {
    test.setTimeout(90_000);
    await openHtmlTopic(page, app, pageSrc(1));
    await app.apply({ revisions: [{ page: 'root', html: pageSrc(2) }] }, { topic: 'pg' });
    await expect(page.locator('#docbar select')).toHaveValue('2');
    // 左（v1）の枠の文書だけ、配らない（サーバーが応答しない状態の代わり：画面のネットワークで、止める）
    await page.route('**/appframe/pg/root/1/page*', (r) => r.abort());
    await page.locator('#btn-compare').click();
    await expect(cframes(page)).toHaveCount(2);
    const note = page.locator('#compare .cmpcell.htmlpage').nth(0).locator('.pageerr');
    await expect(note).toBeVisible({ timeout: 20_000 });
    await expect(note).toContainText('ページを読み込めませんでした');
    await expect(page.locator('#compare .cmpcell.htmlpage').nth(1).locator('.pageerr')).toBeHidden();
    await expect(page.frameLocator('#compare iframe').nth(1).locator('#top')).toHaveText('図解のページ 第2版');
    // 配るようにして、「もう一度読み込む」
    await page.unroute('**/appframe/pg/root/1/page*');
    await note.getByRole('button', { name: 'もう一度読み込む' }).click();
    await expect(page.frameLocator('#compare iframe').nth(0).locator('#top')).toHaveText('図解のページ 第1版');
    await expect(note).toBeHidden();
  });
});

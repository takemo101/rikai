// 完全な HTML のページ（`rikai new <topic> --html`）の、上のバー（幅・外観・要素を選ぶ）と、要素のコメント（S2）。実際の Chrome・本物の枠（iframe）で確かめる。資料は、作り物。
// 確かめること：バーが枠の上に出る・幅を選ぶと枠の幅が変わる（375・768・1280・1920。本文より広いときは縮小）・外観を選ぶと枠の外観が変わる・「要素を選ぶ」→ 枠の中の要素を押す → 入力欄が開く（「枠から：…」）→ 送る →
// `poll` に `anchor.sel`・`frameMeta.pick`・`where`（vN.html の行）・**安全**（「要素を選ぶ」を押さずに、枠のコードが `pick` を送っても、下書きはできない。`block` を偽造した `pick` も）・ライト／ダーク・1360／760・Markdown のページにバーは出ない。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { EXPLAINER, SLIDES, TABS } from './page-samples';
import { clickUntilPicked, fillAndAdd, submitAll, ui } from './ui';

const PAGE = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>認証の流れ</title>',
  '<style>body{margin:0;font:16px sans-serif;color:var(--color-ink);background:var(--color-bg)}main{padding:16px}section{margin:0 0 24px}.card{border:1px solid #888;border-radius:8px;padding:12px}</style>',
  '</head><body><main>',
  '<h1 id="top">認証の流れ</h1>',
  '<section id="flow"><h2 id="flow-h">リクエストの流れ</h2><p id="flow-p">認証ミドルウェアが、トークンを検証してから、ハンドラーに渡す。</p>',
  '<div class="card" id="card">期限切れのトークンは 401 を返す。</div>',
  '<button id="go">試す</button> <span id="count">0</span></section>',
  '<script>var n=0;document.getElementById("go").addEventListener("click",function(){n++;document.getElementById("count").textContent=String(n);});</script>',
  '</main></body></html>',
].join('\n');

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const inner = (page: Page) => page.frameLocator('#article iframe.appframe');
const pickBtn = (page: Page): Locator => page.locator('#article .pagebar button[data-pick]');

async function openHtmlTopic(
  page: Page,
  app: { cli(args: string[], stdin?: string): Promise<{ code: number; stdout: string }> },
  html = PAGE,
  slug = 'pk',
): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', '認証'], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText('認証');
  await articleFrame(page).waitFor();
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/); // 枠の橋が動いた
  await expect(page.locator('#article .pagebar')).toBeVisible();
  await page.waitForTimeout(700); // 文字の索引（page-doc）が届き、位置づけが済むまで：選択モードの pick を照らす相手
}

/**
 * 「要素を選ぶ」を押して、枠の中の要素を、本物のマウスで押す（枠が選択モードを知るまで、押し直す）→ 入力欄が開く。
 * ボタンを押すと、本文は、バーが見える所へスクロールする：**押したあとで**、要素を見える所へ動かす
 */
async function pickElement(page: Page, selector: string): Promise<void> {
  await pickBtn(page).click();
  await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
  await showElement(page, selector);
  await clickUntilPicked(inner(page).locator(selector), ui(page).composer);
}

test.describe('完全な HTML のページ：上のバー', () => {
  test('枠の上に、幅（375・768・1280・1920・自動）・外観・「要素を選ぶ」。押す場所は 24px 以上', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app);
    const bar = page.locator('#article .pagebar');
    await expect(bar.locator('button[data-width]')).toHaveText(['375', '768', '1280', '1920', '自動']);
    await expect(bar.locator('button[data-frame-mode]')).toBeVisible();
    await expect(pickBtn(page)).toContainText('要素を選ぶ');
    // バーは、枠の真上（枠の上辺に続く帯）
    const bb = await bar.boundingBox();
    const fb = await articleFrame(page).boundingBox();
    expect(bb && fb && Math.abs(bb.y + bb.height - fb.y) <= 1).toBe(true);
    for (const b of await bar.locator('button').all()) {
      const r = await b.boundingBox();
      expect(r && r.width >= 24 && r.height >= 24, (await b.getAttribute('aria-label')) ?? undefined).toBe(true);
    }
  });

  test('幅を選ぶと、枠の幅が変わる（375・768・1280）。本文より広い 1920 は、枠の幅を 1920px のまま縮小して、本文の幅に収める。自動に戻せる', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openHtmlTopic(page, app);
    const f = articleFrame(page);
    const bar = page.locator('#article .pagebar');
    for (const w of [375, 768, 1280]) {
      await bar.locator(`button[data-width="${w}"]`).click();
      await expect(f).toHaveCSS('width', `${w}px`);
      await expect(bar.locator(`button[data-width="${w}"]`)).toHaveAttribute('aria-pressed', 'true');
      // 枠の中の文書は、その幅で組まれる
      await expect
        .poll(() =>
          inner(page)
            .locator('body')
            .evaluate(() => innerWidth),
        )
        .toBe(w);
    }
    await bar.locator('button[data-width="1920"]').click();
    await expect(f).toHaveCSS('width', '1920px');
    await expect
      .poll(() =>
        inner(page)
          .locator('body')
          .evaluate(() => innerWidth),
      )
      .toBe(1920);
    // 縮小して見せる（枠の中のレイアウトは、1920px のまま）：縮小率 = 本文の幅 ÷ 1920（下限 50%：それでも収まらないときは、置き場が横にスクロールする）
    const avail = await page.locator('#article .appview').evaluate((e) => e.clientWidth);
    const scale = await f.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
    expect(scale).toBeCloseTo(Math.max(0.5, avail / 1920), 2);
    expect(scale).toBeLessThan(1);
    await bar.locator('button[data-width="auto"]').click();
    await expect(f).not.toHaveAttribute('style', /width:\s*\d+px/);
  });

  test('外観を選ぶと、枠の外観が変わる（対応を示した資料：html の data-theme も変わる）', async ({ page, app }) => {
    await openHtmlTopic(page, app);
    const f = articleFrame(page);
    const btn = page.locator('#article .pagebar button[data-frame-mode]');
    const before = await f.getAttribute('data-mode');
    await btn.click();
    const after = before === 'dark' ? 'light' : 'dark';
    await expect(f).toHaveAttribute('data-mode', after);
    await expect.poll(() => inner(page).locator('html').getAttribute('data-theme')).toBe(after);
    await btn.click();
    await expect(f).toHaveAttribute('data-mode', before as string);
  });

  for (const [vw, scheme] of [
    [1360, 'light'],
    [760, 'light'],
    [760, 'dark'],
  ] as const) {
    test(`${vw}px・${scheme}：バーは、はみ出さず、折り返しても全部押せる（枠の中の幅の切り替えが、本文の幅に追従する）`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: vw, height: 900 });
      await openHtmlTopic(page, app);
      const bar = page.locator('#article .pagebar');
      const bb = await bar.boundingBox();
      const art = await page.locator('#article').boundingBox();
      expect(bb && art && bb.x + bb.width <= art.x + art.width + 1).toBe(true);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(scroll).toBeLessThanOrEqual(0);
      for (const b of await bar.locator('button').all()) {
        await expect(b).toBeVisible();
        const r = await b.boundingBox();
        expect(r && r.x >= (art?.x ?? 0) - 1 && r.x + r.width <= (art ? art.x + art.width : 9999) + 1).toBe(true);
      }
    });
  }

  test('Markdown のページには、バーは出ない（本文は、従来どおり）', async ({ page, app }) => {
    await app.switchTopic(page, 'mdp', '平文', '# 題\n\n本文です。\n');
    await expect(ui(page).article).toContainText('本文です。');
    await expect(page.locator('.pagebar')).toHaveCount(0);
  });
});

/** 枠の中の要素の矩形（画面の座標）。枠の左上 ＋ 座標 × 縮小率（幅の切り替え・ズーム） */
async function elementRect(page: Page, selector: string): Promise<Rect> {
  const loc = articleFrame(page);
  const b = await loc.boundingBox();
  if (!b) throw new Error('枠が見えません');
  const k = (await loc.evaluate((e) => (e as HTMLIFrameElement).offsetWidth))
    ? b.width / (await loc.evaluate((e) => (e as HTMLIFrameElement).offsetWidth))
    : 1;
  const r = await inner(page)
    .locator(selector)
    .evaluate((e) => {
      const q = e.getBoundingClientRect();
      return { x: q.left, y: q.top, width: q.width, height: q.height };
    });
  return { x: b.x + r.x * k, y: b.y + r.y * k, width: r.width * k, height: r.height * k };
}
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const near = (a: Rect | null, b: Rect, tol = 2): boolean =>
  !!a && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k as keyof Rect] - b[k as keyof Rect]) <= tol);
/** 本文の上に重ねた、ブロック（要素）の外枠（`.pgmk.pgblk`）：本文の見える範囲の、画面の座標 */
const blkMarks = (page: Page, cls = ''): Locator => page.locator(`#article .pgmarks .pgmk.pgblk${cls}`);

/** 外枠（`.pgmk.pgblk`）のどれかが、枠の中の要素に重なるまで待つ（本文のスクロール・再配置が落ち着くまで） */
async function expectMarkOn(page: Page, selector: string, tol = 2): Promise<void> {
  await expect
    .poll(
      async () => {
        const el = await elementRect(page, selector);
        const boxes = await Promise.all((await blkMarks(page).all()).map((m) => m.boundingBox()));
        return boxes.some((b) => near(b, el, tol));
      },
      { timeout: 8000 },
    )
    .toBe(true);
}

/** 枠の中の要素を、本文（`#docscroll`）の見える範囲の中ほどへ（枠の中の `scrollIntoView` は、枠をまたいで、本文を動かさないことがある：本文を、直接、スクロールする） */
async function showElement(page: Page, selector: string): Promise<void> {
  const r = await elementRect(page, selector);
  await page.evaluate(
    (mid) => {
      const sc = document.querySelector<HTMLElement>('#docscroll');
      if (!sc) return;
      const b = sc.getBoundingClientRect();
      sc.scrollBy({ top: mid - (b.top + sc.clientHeight / 2), behavior: 'instant' });
    },
    r.y + r.height / 2,
  );
  await page.waitForTimeout(300);
}

/** 「要素を選ぶ」→ 枠の中の要素を押す → 書いて追加（本物の画面の操作）。選んだ要素を、画面に見せてから押す */
async function addElementComment(page: Page, selector: string, text: string): Promise<void> {
  await pickElement(page, selector);
  await fillAndAdd(page, text);
}

test.describe('完全な HTML のページ：要素のコメントの位置（番号の丸・外枠・入力中の強調）', () => {
  test('説明ページのカード：入力中は破線の枠（pending）が要素に重なる。追加すると、実線の枠と番号の丸が、要素に重なる（2px 以内）。選ぶと、枠が強調される', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, EXPLAINER);
    const u = ui(page);
    const sel = '#case-expired h3';
    await pickElement(page, sel);
    await expect(blkMarks(page, '.pending')).toHaveCount(1); // 入力中の対象
    await expect
      .poll(async () => near(await blkMarks(page, '.pending').boundingBox(), await elementRect(page, sel)), {
        timeout: 8000,
      })
      .toBe(true);
    await fillAndAdd(page, 'この 15 分の根拠は？');
    await expect(blkMarks(page, '.pending')).toHaveCount(0);
    await expect(blkMarks(page)).toHaveCount(1);
    await expectMarkOn(page, sel);
    const el2 = await elementRect(page, sel);
    // 番号の丸：要素の上端の高さにそろい、枠の左の余白にある
    await expect(u.bno).toHaveCount(1);
    const badge = await u.bno.first().boundingBox();
    expect(badge && badge.y <= el2.y + el2.height + 2 && badge.y + badge.height >= el2.y - 2).toBe(true);
    expect(badge && badge.x + badge.width <= el2.x + 1).toBe(true);
    // 番号の丸を押す → カードが選ばれ、枠が強調される（active）
    await u.bno.first().click();
    await expect(blkMarks(page, '.active')).toHaveCount(1);
    // 印を隠すと、要素の外枠も隠れる（F56）。戻すと戻る
    await page.locator('#marks-toggle').click();
    await expect(blkMarks(page)).toBeHidden();
    await page.locator('#marks-toggle').click();
    await expect(blkMarks(page)).toBeVisible();
  });

  test('SVG の図の中の要素・スライドの節・箇条書きの項目：外枠は、選んだ要素そのもの（sel で決まる）に重なる', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, EXPLAINER, 'pe');
    const fig = '#flow-diagram svg text:has-text("401")';
    await addElementComment(page, fig, '401 の枝は、ログに残りますか？');
    await expect(blkMarks(page)).toHaveCount(1);
    await expectMarkOn(page, fig);
    await expect(ui(page).bno).toHaveCount(1);
  });

  test('スライド（aspect-ratio の節）：節・項目に付けた外枠と丸が重なる。幅を切り替える（縮小・再配置）と、外枠が要素に追従する', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openHtmlTopic(page, app, SLIDES, 'sl');
    const sel = '#step-delete';
    await addElementComment(page, sel, 'ここは、順序が逆ではないですか？');
    await expect(blkMarks(page)).toHaveCount(1);
    await expectMarkOn(page, sel);
    for (const w of ['768', '375', '1920']) {
      await page.locator(`#article .pagebar button[data-width="${w}"]`).click();
      await expect(articleFrame(page)).toHaveCSS('width', `${w}px`);
      await expectMarkOn(page, sel);
      await expect(ui(page).bno).toHaveCount(1);
    }
  });

  test('タブ：選んだ要素が隠れる（別のタブへ切り替える）と、外枠・丸は出ない（位置は、隠れた間だけ。カードは残る）。戻すと、戻る', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, TABS, 'tb');
    const u = ui(page);
    await addElementComment(page, '#panel-a p', 'A は、どれくらい速い？');
    await expect(blkMarks(page)).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    await inner(page).locator('#tab-b').click();
    await expect(inner(page).locator('#panel-a')).toBeHidden();
    await expect(blkMarks(page)).toHaveCount(0);
    await expect(u.bno).toHaveCount(0);
    await expect(u.threads).toHaveCount(1); // カードは、残る
    await inner(page).locator('#tab-a').click();
    await expect(blkMarks(page)).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    await expectMarkOn(page, '#panel-a p');
  });

  test('同じ要素に 2 つのコメント：外枠は同じ位置に 2 つ・丸は 1 つの組に並ぶ。それぞれのカードを選ぶと、その枠だけが強調される', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, EXPLAINER, 'dup');
    const u = ui(page);
    const sel = '#case-broken h3';
    await addElementComment(page, sel, '1 つ目の質問');
    await addElementComment(page, sel, '2 つ目の質問');
    await expect(u.threads).toHaveCount(2);
    await expect(blkMarks(page)).toHaveCount(2);
    await expect
      .poll(
        async () => {
          const el = await elementRect(page, sel);
          const boxes = await Promise.all((await blkMarks(page).all()).map((m) => m.boundingBox()));
          return boxes.length === 2 && boxes.every((b) => near(b, el));
        },
        { timeout: 8000 },
      )
      .toBe(true);
    // 同じ高さの丸は、1 つの組（`.bbadge`）に、横に並ぶ（重ならない）
    await expect(page.locator('#badges .bbadge')).toHaveCount(1);
    await expect(u.bno).toHaveCount(2);
    await u.threads.nth(0).locator('.th-head').click();
    await expect(blkMarks(page, '.active')).toHaveCount(1);
  });

  test('隣り合う別の要素（同じ行のカード 2 つ）：それぞれの外枠は、それぞれの要素に重なる（取り違えない）', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, EXPLAINER, 'adj');
    await addElementComment(page, '#case-missing h3', '左');
    await addElementComment(page, '#case-expired h3', '右');
    await expect(blkMarks(page)).toHaveCount(2);
    await expectMarkOn(page, '#case-missing h3');
    await expectMarkOn(page, '#case-expired h3');
  });

  test('要素が消えた（selector が見つからない・ブロックも無い）：外枠・丸は出ない（位置なし）。別の要素に付かない', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app, EXPLAINER, 'gone');
    const u = ui(page);
    // 一時の要素を足して、それに付ける
    await inner(page)
      .locator('body')
      .evaluate(() => {
        const d = document.createElement('div');
        d.id = 'tmpcard';
        d.textContent = '一時的なカード：すぐに消える。';
        d.style.cssText = 'padding:12px;border:1px solid #888;margin:12px 0';
        document.querySelector('#expiry')?.append(d);
      });
    await page.waitForTimeout(900); // 文字の索引の作り直し
    await addElementComment(page, '#tmpcard', '消える前に聞く');
    await expect(blkMarks(page)).toHaveCount(1);
    await inner(page)
      .locator('body')
      .evaluate(() => document.getElementById('tmpcard')?.remove());
    await expect(blkMarks(page)).toHaveCount(0, { timeout: 8000 });
    await expect(u.bno).toHaveCount(0);
    await expect(u.threads).toHaveCount(1); // カードは、残る（見つからない）
  });
});

test.describe('完全な HTML のページ：要素を選んでコメント', () => {
  test('ボタン → 枠の中の要素を押す → 入力欄が開き「枠から：要素を選びました…」。押した要素の click は動かない。送ると、poll に anchor.sel・frameMeta.pick・where が出る', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app);
    const u = ui(page);
    await pickElement(page, '#go');
    await expect(u.composer).toBeVisible();
    await expect(u.composer).toHaveAttribute('data-from-frame', '');
    await expect(u.composer).toContainText('枠から：button');
    await expect(u.composer).toContainText('要素を選びました');
    await expect(u.composer.locator('textarea')).toHaveValue(''); // 入力欄は、空
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'false'); // 1 つ選ぶと、終わる
    await expect(inner(page).locator('#count')).toHaveText('0'); // 選んだボタンは、押されていない
    await u.composer.locator('textarea').fill('この試すボタンは、何をしますか？');
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(u.composer).toHaveCount(0);
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first()).toContainText('枠から');
    // 自動では送らない
    expect((await app.pull('pk')).status).toBe('none');
    await submitAll(page);
    const round = await app.nextRound('pk');
    const item = round.items[0];
    expect(item.page).toBe('root');
    expect(item.anchor.sel).toBe('button#go'); // 橋の selector（id のある要素は、タグ＋#id）
    expect(item.anchor.label).toBe('枠から：button');
    expect(item.anchor.quote).toBe('');
    expect(item.new[0].text).toBe('この試すボタンは、何をしますか？');
    expect(item.new[0].frameMeta.pick.selector).toBe('button#go');
    expect(item.new[0].frameMeta.pick.tag).toBe('button');
    // `where`（S5a）：vN.html の行（試すボタンは 7 行目）と、見出しの階層
    expect(item.anchor.where).toEqual({ headings: ['認証の流れ', 'リクエストの流れ'], lines: [7, 7], version: 1 });
    expect(round.pages.root.file).toMatch(/v1\.html$/);
  });

  test('段落・見出し・カードも選べる：錨のブロックは、選んだ要素を含むブロック。sel は、id のある要素の #id', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app);
    const u = ui(page);
    for (const [id, tag] of [
      ['flow-h', 'h2'],
      ['flow-p', 'p'],
      ['card', 'div'],
    ] as const) {
      await pickElement(page, `#${id}`);
      await expect(u.composer).toContainText(`枠から：${tag}`);
      await u.composer.getByRole('button', { name: 'やめる' }).click();
      await expect(u.composer).toHaveCount(0);
    }
  });

  test('安全（F42）：「要素を選ぶ」を押していないとき、枠のコードが pick を送っても（洪水・block の偽造でも）、下書きはできない。押したあとも、偽の block は捨てられ、選択モードは続く', async ({
    page,
    app,
  }) => {
    await openHtmlTopic(page, app);
    const u = ui(page);
    const forge = (block: unknown, n = 1) =>
      inner(page)
        .locator('body')
        .evaluate(
          (_b, a) => {
            for (let i = 0; i < a.n; i++)
              parent.postMessage(
                {
                  __rikai: 1,
                  type: 'pick',
                  selector: '#card',
                  tag: 'div',
                  text: '偽',
                  rect: { x: 0, y: 0, w: 10, h: 10 },
                  styles: {},
                  frame: { w: 100, h: 100 },
                  ...(a.block === undefined ? {} : { block: a.block }),
                },
                '*',
              );
          },
          { block, n },
        );
    await forge(undefined, 200);
    await forge({ id: 'f0', hash: 'zz', tag: 'h1', text: '偽' }, 50);
    await page.waitForTimeout(300);
    await expect(u.composer).toHaveCount(0);
    // 押したあと：索引にない block の pick は、捨てられる
    await pickBtn(page).click();
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
    await forge({ id: 'f99', hash: 'zz', tag: 'p', text: '偽' }, 5);
    await forge({ id: 'f0', hash: 'zz', tag: 'h1', text: '偽' }, 5);
    await page.waitForTimeout(300);
    await expect(u.composer).toHaveCount(0);
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
    // 利用者の操作（本物のクリック）なら、通る
    await clickUntilPicked(inner(page).locator('#card'), u.composer);
    await expect(u.composer).toContainText('枠から：div');
  });

  test('Esc で選択モードを中止できる（下書きはできない）', async ({ page, app }) => {
    await openHtmlTopic(page, app);
    await pickBtn(page).click();
    await expect(page.locator('#article .pagebar .apppick')).toContainText('要素を押してください');
    await page.keyboard.press('Escape');
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(ui(page).composer).toHaveCount(0);
  });
});

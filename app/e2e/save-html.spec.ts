// 「HTML を保存」（F71）：実際の Chrome で、ボタンを押して、ファイルが落ちる → そのファイルを `file://` で、別のページに開いて、確かめる。
// 本文・表・コード・画像・図・数式が見える／コメント・番号・範囲の枠がない／ネットワーク要求 0・CSP 違反なし・ページエラーなし／ホストの文書のスクリプトは定数の 1 つだけ／枠が動き、枠の中のスクリプトが外へ出られない／
// ライト・ダーク（OS の設定）・AA／1360・760・420 で、はみ出さない／上のバーが、溢れない・重ならない。資料・コメントは、作り物。
import type { Page } from '@playwright/test';
import { HOST_SCRIPT } from '../src/web/doc/export/exportScript';
import { contrastOf, download, openFile, removeSaved, SLUG, saveBtn, seed } from './export-helpers';
import { EXPORT_TITLE, IMG_ALT, IMG_TITLE, MISSING_ALT } from './export-sample';
import { expect, test } from './fixtures';
import { DOC_BASIC, makePng } from './samples';
import { addTextComment, stableBox, submitAll, ui } from './ui';

test.afterAll(removeSaved);

test.describe('書き出した HTML を、file:// で開く：中身・安全・外への通信', () => {
  test('本文・表・コード・画像・図・数式が見える。コメント・番号・範囲の枠・強調がない。ネットワーク要求 0・CSP 違反なし・ページエラーなし・<script> 0。ファイル名・題', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const u = ui(page);
    await seed(page, app);
    await expect(u.bno).toHaveCount(2); // 画面には、コメントの番号の丸がある
    expect(await page.locator('#article mark.hl').count()).toBeGreaterThan(0);

    const saved = await download(page);
    expect(saved.name).toBe(`${SLUG}-v1.html`);
    await expect(u.toast).toContainText(/HTML を保存しました（\d+ KB）/);
    // 資料にない画像（missing.png）は、代わりの文字にして、トーストで知らせる
    await expect(u.toast).toContainText('missing.png');
    await expect(u.toast).toHaveClass(/err/);

    const o = await openFile(browser, saved.file);
    const p = o.page;
    // 題・ファイルの先頭の形
    expect(await p.title()).toBe(EXPORT_TITLE);
    expect(saved.html).toMatch(/^<!doctype html>\n<html lang="ja"( class="rk-has-toc")?><head><meta charset="utf-8">/);
    await expect(p.locator('meta[name="generator"]')).toHaveAttribute('content', /^rikai \d+\.\d+\.\d+/);
    await expect(p.locator('meta[name="viewport"]')).toHaveCount(1);
    // 本文
    await expect(p.locator('#article h1')).toHaveText(EXPORT_TITLE);
    await expect(p.locator('#article table th').first()).toBeVisible();
    await expect(p.locator('#article pre code')).toContainText('const meals = 3');
    await expect(p.locator('#article blockquote[data-alert="note"]')).toBeVisible();
    await expect(p.locator('#article li.task-item')).toHaveCount(2);
    // 画像：読み込まれている・alt・title・data:
    const img = p.locator(`#article img[alt="${IMG_ALT}"]`);
    await expect(img).toHaveAttribute('title', IMG_TITLE);
    await expect(img).toHaveAttribute('src', /^data:image\/png;base64,/);
    expect(await img.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(p.locator('#article img')).toHaveCount(1); // 外部の画像・ない画像は、`<img>` にならない
    await expect(p.locator('#article .img-blocked').nth(0)).toHaveText(
      `（画像を読み込めませんでした：${MISSING_ALT}）`,
    );
    await expect(p.locator('#article .img-blocked').nth(1)).toContainText('外部画像は表示しません');
    // 図（描画済み）・失敗した図は、失敗の表示のまま・インライン SVG・数式
    await expect(p.locator('#article .mermaid-block.rk-light svg')).toBeVisible();
    await expect(p.locator('#article .mermaid-error .mm-err')).toHaveText('図を描画できませんでした');
    await expect(p.locator('#article .drawio-block.rk-light svg')).toBeVisible();
    await expect(p.locator('#article > p > svg, #article > svg')).toBeVisible();
    await expect(p.locator('#article .math-inline .katex')).toBeVisible();
    await expect(p.locator('#article .math-block .katex')).toBeVisible();
    // 数式のフォントが効いている（data: の KaTeX フォントが、読み込まれた）
    const fonts = await p.evaluate(async () => {
      await document.fonts.ready;
      const faces = [...document.fonts].filter((f) => f.family.startsWith('KaTeX_'));
      return { n: faces.length, loaded: faces.filter((f) => f.status === 'loaded').map((f) => f.family) };
    });
    expect(fonts.n).toBeGreaterThan(0);
    expect(fonts.loaded).toContain('KaTeX_Main');
    expect(saved.html).not.toMatch(/url\(\s*(?!["']?(?:data:|#))/); // 外のフォント・画像を参照しない
    // 子ページへのリンクは、文字。外部リンクは残る
    await expect(p.locator('#article a[data-page], #article a.pagelink')).toHaveCount(0);
    await expect(p.locator('#article a[href="https://example.com/x"]')).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(p.locator('#article a[href^="mailto:"]')).toHaveCount(1);
    await expect(p.locator('#article')).toContainText('子ページ と');
    // コメント・番号の丸・範囲の枠・強調・差分の印・編集の部品は、ない。コメントの文字も、ファイルにない
    await expect(
      p.locator(
        'mark, .hl, .bno, #badges, .blk, .blk-thread, .diffbox, [data-tid], [data-bid], #threads, .cap, .apptools',
      ),
    ).toHaveCount(0);
    expect(saved.html).not.toContain('作り物のコメント');
    // ネットワーク要求 0・CSP 違反なし・ページエラーなし・ホストの文書のスクリプトは定数の 1 つだけ
    await p.waitForTimeout(500); // 枠の中のスクリプトが、試みを終えるまで
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors, 'CSP 違反・読み込みエラー').toEqual([]);
    expect(o.pageErrors, 'ページエラー').toEqual([]);
    // ホストの文書のスクリプトは、定数（HOST_SCRIPT）の 1 つだけ（枠の中は、別の文書）
    expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.textContent))).toEqual([HOST_SCRIPT]);
    await o.close();
  });

  test('html-app：枠の上下は、本文から 2em 離れ、見出しの帯と線で、前後の文章と区別できる（ライト・ダーク）', async ({
    page,
    app,
    browser,
  }) => {
    await seed(page, app, false);
    const saved = await download(page);
    for (const scheme of ['light', 'dark'] as const) {
      const o = await openFile(browser, saved.file, { scheme });
      const boxes = await o.page.evaluate(() =>
        [...document.querySelectorAll('#article .htmlapp')].map((h) => {
          const r = h.getBoundingClientRect();
          const prev = h.previousElementSibling?.getBoundingClientRect();
          const cap = h.querySelector('.appcap');
          const token = (name: string) => {
            const probe = document.createElement('i');
            probe.style.color = `var(${name})`;
            document.body.append(probe);
            const c = getComputedStyle(probe).color;
            probe.remove();
            return c;
          };
          const strong = token('--line-strong');
          return {
            up: prev ? r.top - prev.bottom : 99,
            cap: cap?.textContent ?? '',
            capBg: cap ? getComputedStyle(cap).backgroundColor : '',
            surface: token('--surface'),
            ring: getComputedStyle(h.querySelector('iframe') as Element).boxShadow,
            strong,
          };
        }),
      );
      expect(boxes.length).toBe(3);
      for (const b of boxes) {
        expect(b.up, `${scheme}：前の要素との距離（2em = 28px 以上）`).toBeGreaterThanOrEqual(28);
        expect(b.cap).toMatch(/^実行できる枠 \d$/);
        expect(b.capBg, `${scheme}：帯の地は --surface`).toBe(b.surface);
        expect(b.ring, `${scheme}：枠線は --line-strong`).toContain(b.strong);
      }
      await o.close();
    }
  });

  test('html-app：枠は隔離のまま動く（枠の中の UI を操作できる）。枠の中のスクリプトは、fetch・XHR・画像・親の DOM・top.location・window.open で、外へ出られない。rikai の橋は、定義されたまま（呼んでも、エラーにならない）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await seed(page, app, false);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    const p = o.page;
    const iframes = p.locator('#article iframe');
    await expect(iframes).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const f = iframes.nth(i);
      await expect(f).toHaveAttribute('sandbox', 'allow-scripts'); // allow-same-origin を、付けない
      await expect(f).not.toHaveAttribute('src', /.+/);
      await expect(f).toHaveAttribute('srcdoc', /http-equiv="Content-Security-Policy"/);
      await expect(f).toHaveAttribute('srcdoc', /connect-src 'none'/);
    }
    // 固定の高さ（height=200）・自動の高さ（測った高さ：200 より大きい）
    await expect(iframes.nth(0)).toHaveAttribute('height', '200');
    expect(Number(await iframes.nth(1).getAttribute('height'))).toBeGreaterThan(250);
    // 枠の中の UI が、操作できる
    const frames = p.frames().filter((f) => f !== p.mainFrame());
    const first = frames[0];
    if (!first) throw new Error('枠がありません');
    // 枠の中のスクリプトが付く前に押すと、効かない（負荷が高いとき）：変わるまで、押し直す
    await expect(async () => {
      await first.locator('#go').click({ timeout: 2000 });
      await expect(first.locator('#out')).toHaveText('押した', { timeout: 1500 });
    }).toPass({ timeout: 20_000 });
    // 橋（rikai）は、枠の中で定義されている：呼んでも、エラーにならない
    await expect(first.locator('#app')).toHaveAttribute('data-bridge', 'object');
    // 外へ出られない（枠の中から、試した結果）
    await expect(first.locator('#probe')).toHaveAttribute('data-result', /.+/);
    const result = JSON.parse((await first.locator('#probe').getAttribute('data-result')) as string);
    expect(result).toEqual({
      fetch: 'blocked',
      xhr: 'blocked',
      img: 'blocked',
      parentDoc: 'blocked',
      top: 'blocked',
      open: 'blocked',
    });
    // 親の文書は、書き換えられていない・移動もしていない
    expect(await p.title()).toBe(EXPORT_TITLE);
    expect(p.url()).toBe(`file://${saved.file}`);
    expect(o.requests, '外への要求（枠の中の試みを含む）').toEqual([]);
    expect(o.pageErrors).toEqual([]);
    expect(o.errors, '枠の中の試み以外の、CSP 違反').toEqual([]);
    await o.close();
  });

  test('ファイルに入れないもの：合言葉・ポート・パス・トピックの内部 ID・assets の元の名前・保存した日時。印刷の CSS は、外観のボタンを隠す 1 つだけ。画像の alt・title は残る', async ({
    page,
    app,
    browser,
  }) => {
    await page.setViewportSize({ width: 1360, height: 900 });
    const doc = `# 題\n\n本文 [子](page:child)\n\n![絵の説明](assets/secret-name.png "絵の題")\n`;
    await app.switchTopic(page, 'sh-b', '内部の名前', doc, { 'secret-name.png': makePng(40, 40) });
    await app.apply({ pages: [{ id: 'child', title: '子', parent: 'root', markdown: '# 子\n' }] }, { topic: 'sh-b' });
    await expect(page.locator('#article img')).toBeVisible();
    await addTextComment(page, '本文', '作り物のコメント');
    const token = (await page.context().cookies()).find((c) => c.name.startsWith('rikai_t_'))?.value ?? '';
    expect(token.length).toBeGreaterThan(8);
    const saved = await download(page);
    expect(saved.name).toBe('sh-b-v1.html');
    for (const bad of [
      token,
      new URL(app.origin).host,
      '127.0.0.1',
      'localhost',
      app.root,
      '.rikai',
      '/asset/',
      '作り物のコメント',
    ]) {
      expect(saved.html, `「${bad.slice(0, 6)}…」を含まない`).not.toContain(bad);
    }
    // トピックの名前は、Markdown・zip のファイル名（sh-b-v1.md・.zip）にだけ。assets の元の名前は、画像の data-rk-asset（zip の中の名前）にだけ
    expect(saved.html.replaceAll('sh-b-v1', '')).not.toContain('sh-b');
    expect(saved.html.replaceAll('data-rk-asset="secret-name.png"', '')).not.toContain('secret-name');
    expect(saved.html).toContain('data-rk-asset="secret-name.png"');
    expect(saved.html).not.toMatch(/\b20\d\d-\d\d-\d\d[T ]/); // 保存した日時
    expect(saved.html.match(/@media print/g)).toHaveLength(1); // 印刷の CSS は、外観のボタンを隠す 1 つだけ
    const o = await openFile(browser, saved.file);
    await expect(o.page.locator('#article img')).toHaveAttribute('alt', '絵の説明');
    await expect(o.page.locator('#article img')).toHaveAttribute('title', '絵の題');
    expect(await o.page.title()).toBe('題');
    expect(o.requests).toEqual([]);
    await o.close();
  });
});

test.describe('外観（OS の設定）：ライトが基本・ダークならダーク。AA。図はどちらの配色でも読める', () => {
  test('ライト／ダーク：背景・文字・図の配色の切り替え・AA（4.5:1）', async ({ page, app, browser }) => {
    test.setTimeout(120_000);
    await seed(page, app, false);
    const saved = await download(page);
    const seen: Record<string, { bg: string; fg: string; light: boolean; dark: boolean; min: number; worst: string }> =
      {};
    for (const scheme of ['light', 'dark'] as const) {
      const o = await openFile(browser, saved.file, { scheme });
      const p = o.page;
      const { min, worst } = await contrastOf(p);
      const vis = await p.evaluate(() => ({
        bg: getComputedStyle(document.body).backgroundColor,
        fg: getComputedStyle(document.querySelector('#article p') as Element).color,
        // 図は、ライト用・ダーク用の片方だけが見える
        light: [...document.querySelectorAll('.rk-light')].every((e) => e.getBoundingClientRect().height > 0),
        dark: [...document.querySelectorAll('.rk-dark')].every((e) => e.getBoundingClientRect().height > 0),
      }));
      seen[scheme] = { ...vis, min, worst };
      expect(min, `${scheme}：AA（4.5:1）。最も低いのは ${worst}`).toBeGreaterThanOrEqual(4.5);
      await o.close();
    }
    expect(seen.light?.bg).toBe('rgb(255, 255, 255)');
    expect(seen.dark?.bg).toBe('rgb(9, 9, 11)');
    expect(seen.light).toMatchObject({ light: true, dark: false });
    expect(seen.dark).toMatchObject({ light: false, dark: true });
    // 画面の配色の変数（--ink）と同じ値：ライトは #18181b・ダークは #fafafa
    expect(seen.light?.fg).toBe('rgb(24, 24, 27)');
    expect(seen.dark?.fg).toBe('rgb(250, 250, 250)');
  });
});

test.describe('幅：1360・760・420 で、はみ出さない（表・コード・図は、横にスクロール）', () => {
  test('ページの横スクロールがない・長い表・コード・図は、それぞれの中でスクロールする', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await seed(page, app, false);
    const saved = await download(page);
    for (const width of [1360, 760, 420]) {
      const o = await openFile(browser, saved.file, { width });
      const m = await o.page.evaluate((w) => {
        const inView = (e: Element) => e.getBoundingClientRect().right <= w + 0.5;
        const scrollers = [
          '#article table',
          '#article pre',
          '#article .drawio-block',
          '#article .mermaid-block.rk-light',
          '#article .math-block',
        ].map((s) => {
          const e = document.querySelector(s) as HTMLElement;
          return { s, ok: inView(e), overflowX: getComputedStyle(e).overflowX };
        });
        return {
          docW: document.documentElement.scrollWidth,
          article: inView(document.querySelector('#article') as Element),
          frames: [...document.querySelectorAll('iframe')].every(inView),
          imgs: [...document.querySelectorAll('#article img')].every(inView),
          scrollers,
        };
      }, width);
      expect(m.docW, `${width}：ページの横幅`).toBeLessThanOrEqual(width);
      expect(m.article && m.frames && m.imgs, `${width}：本文・枠・画像が、窓の内`).toBe(true);
      for (const s of m.scrollers) {
        expect(s.ok, `${width}：${s.s} が、窓の内`).toBe(true);
        expect(['auto', 'scroll'], `${width}：${s.s} は、中でスクロール`).toContain(s.overflowX);
      }
      await o.close();
    }
  });
});

test.describe('保存のボタン：押せる条件・版・終了したトピック・並べて比べる画面', () => {
  test('本文が届くまで押せない（理由は title）。届けば押せて、押した後に保存できる。Tab は、Markdown を保存の次', async ({
    page,
    app,
  }) => {
    await seed(page, app, false);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route('**/api/page/**', async (route) => {
      await gate;
      await route.continue();
    });
    await page.reload();
    const btn = saveBtn(page);
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveAttribute('title', '本文を読み込み中です');
    release();
    await expect(btn).toBeEnabled();
    await expect(btn).toHaveAttribute('title', /^HTML を保存：.*sh-v1\.html として保存します/);
    await page.locator('#btn-save-md').focus();
    await page.keyboard.press('Tab');
    await expect(btn).toBeFocused();
    const saved = await download(page);
    expect(saved.name).toBe('sh-v1.html');
  });

  test('過去の版を見ているとき：その版が入る（名前も -v1）。並べて比べる画面では、出ない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const u = ui(page);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'sh-c', '版', DOC_BASIC);
    await app.apply({ revisions: [{ page: 'root', markdown: DOC_BASIC.replace('三回', '四回') }] });
    await expect(page.locator('#docbar select option')).toHaveCount(2);
    // 最新版（v2）
    let saved = await download(page);
    expect(saved.name).toBe('sh-c-v2.html');
    expect(saved.html).toContain('四回');
    // 過去の版（v1）：その版の本文
    await page.evaluate(() => {
      location.hash = '#/sh-c/root/v1';
    });
    await expect(u.docbar.locator('.pastver')).toContainText('v1');
    saved = await download(page);
    expect(saved.name).toBe('sh-c-v1.html');
    expect(saved.html).toContain('三回');
    expect(saved.html).not.toContain('四回');
    const o = await openFile(browser, saved.file);
    await expect(o.page.locator('#article')).toContainText('三回');
    await expect(o.page.locator('#article .changed, #article .added, #article .diffbox')).toHaveCount(0); // 差分の印は、入らない
    await o.close();
    // v2 を、変更を重ねて見ていても、差分の印は入らない
    await page.evaluate(() => {
      location.hash = '#/sh-c/root/v2';
    });
    if ((await u.docbar.locator('#btn-changes').getAttribute('aria-pressed')) !== 'true')
      await u.docbar.locator('[data-mode="overlay"]').click();
    await expect(u.article.locator('.changed, .added').first()).toBeVisible();
    saved = await download(page);
    expect(saved.name).toBe('sh-c-v2.html');
    expect(saved.html).not.toMatch(/class="[^"]*\b(changed|added|diffbox|blk)\b/);
    // 並べて比べる画面では、出ない（Markdown を保存と同じ）
    await u.docbar.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(page.locator('#btn-save-html')).toHaveCount(0);
    await expect(page.locator('#btn-save-md')).toHaveCount(0);
    await u.docbar.locator('[data-mode="normal"]').click();
    await expect(page.locator('#btn-save-html')).toBeVisible();
  });

  test('終了したトピックでも、保存できる（閲覧専用でも、保存はできる）', async ({ page, app }) => {
    const u = ui(page);
    await app.switchTopic(page, 'sh-d', '終了', DOC_BASIC);
    await u.end.click();
    await u.enddlg.getByRole('button', { name: '終了する' }).click();
    await expect(u.closedbar).toBeVisible();
    const saved = await download(page);
    expect(saved.name).toBe('sh-d-v1.html');
    expect(saved.html).toContain('猫の観察日記');
  });
});

test.describe('サイズ：大きな画像・合計のサイズをトーストに', () => {
  test('5MB を超える画像 1 枚は、警告ではなく、そのまま埋め込む。保存後のトーストに、合計の大きさを出す', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    const big = Buffer.alloc(6 * 1024 * 1024, 7);
    await app.switchTopic(page, 'sh-e', '大きな画像', '# 題\n\n![大きな画像](assets/big.png)\n', { 'big.png': big });
    const saved = await download(page);
    expect(saved.html.length).toBeGreaterThan(8 * 1024 * 1024); // base64 で、約 1.33 倍
    expect(saved.html).toContain('data:image/png;base64,');
    await expect(ui(page).toast).toContainText(/HTML を保存しました（8\.\d MB）/);
    await expect(ui(page).toast).not.toHaveClass(/err/);
  });
});

test.describe('保存しても、画面は変わらない：本文の幅・番号の丸・範囲のコメントの位置', () => {
  test('保存の前後で、#article・番号の丸の位置・大きさが、同じ（差 0）。保存のあと、同じ画面で、コメントを付けられる', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    const u = ui(page);
    await seed(page, app);
    await expect(u.bno).toHaveCount(2);
    // 画面の枠（遅延読み込み）が、読み込まれて、高さが落ち着くまで：最後まで動かして、戻る
    await u.docscroll.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect(page.locator('#article .htmlapp iframe').nth(1)).toHaveAttribute('height', /^(2[6-9]\d|[3-9]\d\d)$/);
    await u.docscroll.evaluate((e) => e.scrollTo(0, 0));
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const measure = () =>
      page.evaluate(() => {
        const r = (e: Element) => {
          const b = e.getBoundingClientRect();
          return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100);
        };
        return {
          article: r(document.querySelector('#article') as Element),
          scrollH: (document.querySelector('#docscroll') as HTMLElement).scrollHeight,
          bno: [...document.querySelectorAll('#badges .bno')].map(r),
          marks: [...document.querySelectorAll('#article mark.hl')].map(r),
          bodyKids: document.body.children.length,
        };
      });
    const before = await measure();
    await download(page);
    await expect(u.toast).toContainText('HTML を保存しました');
    const after = await measure();
    expect(after).toEqual(before);
    await addTextComment(page, '注意書きの本文です', '保存のあとのコメント');
    await expect(u.bno).toHaveCount(3);
  });
});

test.describe('上のバー：保存のボタンを足しても、溢れない・重ならない', () => {
  const measure = (page: Page) =>
    page.evaluate(() => {
      const bar = document.querySelector('#top') as HTMLElement;
      const b = bar.getBoundingClientRect();
      const kids = Array.from(bar.children)
        .map((c) => ({ id: c.id || c.className, r: c.getBoundingClientRect() }))
        .filter((k) => k.r.width > 0);
      const overlaps: string[] = [];
      for (let i = 1; i < kids.length; i++) {
        const p = kids[i - 1];
        const k = kids[i];
        if (p && k && k.r.left < p.r.right - 0.5) overlaps.push(`${p.id}|${k.id}`);
      }
      const size = (id: string) => {
        const r = document.getElementById(id)?.getBoundingClientRect();
        return [Math.round(r?.width ?? 0), Math.round(r?.height ?? 0)];
      };
      return {
        h: Math.round(b.height),
        scroll: bar.scrollWidth,
        client: bar.clientWidth,
        over: Math.round(((kids[kids.length - 1]?.r.right ?? 0) - b.right) * 10) / 10,
        overlaps,
        clipped: Array.from(bar.querySelectorAll('button'))
          .filter((x) => x.scrollWidth > x.clientWidth + 1)
          .map((x) => x.id),
        titleW: Math.round((document.getElementById('top-title') as HTMLElement).getBoundingClientRect().width),
        html: size('btn-save-html'),
        md: size('btn-save-md'),
        bell: size('btn-notify'),
      };
    });

  test('窓 1360・1100・760・560・420・360 × 状態の札が多いとき：保存（Markdown・HTML）・外観・「AI に送る」・終了が、全部見えて、重ならない。バーは 1 行。押す場所は 24px 以上', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    const u = ui(page);
    await app.switchTopic(page, 'sh-f', '横幅の確認のための、少し長めの題名にしてみます', DOC_BASIC);
    await addTextComment(page, '猫は朝によく鳴きます', 'コメント');
    await submitAll(page); // AI の返信待ち（状態の札・コピー・案内）
    await expect(u.top).toContainText('AI の返信待ち');
    await addTextComment(page, '猫は一日に十六時間', '未送信の数が出る');
    let h0 = 0;
    const widths: Record<number, number> = {};
    for (const vw of [1360, 1100, 760, 560, 420, 360]) {
      await page.setViewportSize({ width: vw, height: 900 });
      await expect(saveBtn(page)).toBeVisible();
      await stableBox(page.locator('#top')); // 窓を替えた直後：上のバーの並びが落ち着いてから測る
      const m = await measure(page);
      const where = `窓 ${vw}`;
      if (!h0) h0 = m.h;
      widths[vw] = m.titleW;
      expect(m.h, `${where}：バーの高さ`).toBe(h0);
      expect(m.scroll, `${where}：scrollWidth ≤ clientWidth`).toBeLessThanOrEqual(m.client);
      expect(m.over, `${where}：右端`).toBeLessThanOrEqual(0.5);
      expect(m.overlaps, `${where}：重なり`).toEqual([]);
      expect(m.clipped, `${where}：名前が切れたボタン`).toEqual([]);
      expect(m.html, `${where}：HTML を保存は、ベル・Markdown を保存と同じ大きさ`).toEqual(m.bell);
      expect(m.md).toEqual(m.bell);
      expect(m.html[0], `${where}：24px 以上`).toBeGreaterThanOrEqual(24);
      expect(m.html[1]).toBeGreaterThanOrEqual(24);
      await expect(saveBtn(page)).toHaveText('');
      await expect(saveBtn(page)).toHaveAttribute('aria-label', 'HTML を保存');
      for (const id of ['#btn-submit', '#btn-end', '#btn-theme', '#btn-save-md', '#btn-save-html'])
        await expect(page.locator(id)).toBeInViewport({ ratio: 1 });
    }
    test.info().annotations.push({ type: '題の幅（px）', description: JSON.stringify(widths) });
  });
});

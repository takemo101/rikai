// 書き出した HTML の「Markdown をダウンロード」（F71）の e2e：実際の Chrome で、書き出したファイルを `file://` で開き、ボタンを押して、落ちたファイルを受け取る。
// 内容は、サーバーの `pages/<page>/v<n>.md` と、バイト単位で一致する（BOM・CRLF・絵文字・`</template>`・`</script>`・`<img onerror>` を含んでも）。ファイル名・悪性の資料でスクリプトが動かない・
// 外への通信 0・CSP 違反 0・スクリプトは定数の 1 つだけ・ボタンの配置（目次・外観のボタンと重ならない）・AA・印刷・キーボード・スクリプトなし。資料は作り物。
import fs from 'node:fs';
import path from 'node:path';
import type { Download, Locator, Page } from '@playwright/test';
import { HOST_SCRIPT } from '../src/web/doc/export/exportScript';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';

test.afterAll(removeSaved);

const mdBtn = (p: Page): Locator => p.getByRole('button', { name: 'Markdown をダウンロード' });
const themeBtn = (p: Page): Locator => p.getByRole('button', { name: 'ライトとダークを切り替える' });

/** 悪性の入力を含む Markdown：BOM・CRLF・絵文字・テンプレート／スクリプトの閉じ・イベント属性・コメントの開始・末尾の空白（改行なし） */
const NASTY = [
  '\uFEFF# 悪性の入力を含む資料\r\n',
  '\r\n',
  '## 一つ目\r\n\r\n',
  '本文です。😀👨‍👩‍👧‍👦 &amp; < > " \'\r\n\r\n',
  '</template><script>window.__pwned=1</script>\r\n\r\n',
  '<img src=x onerror="window.__pwned=2">\r\n\r\n',
  '</script><!-- コメント\r\n\r\n',
  '## 二つ目\r\n\r\n',
  '最後の行（改行なし・末尾の空白）  ',
].join('');

/** 資料をディスクに直接書いて（BOM・CRLF を、そのまま）、画面を開き直す */
async function openRaw(page: Page, app: RikaiApp, slug: string, md: string): Promise<string> {
  await page.setViewportSize({ width: 1360, height: 900 });
  await app.switchTopic(page, slug, '題', '# 題\n\n本文\n');
  const file = path.join(app.root, '.rikai', slug, 'pages', 'root', 'v1.md');
  fs.writeFileSync(file, md);
  await page.reload();
  await expect(page.getByRole('button', { name: 'HTML を保存' })).toBeEnabled();
  return file;
}

/** ボタンを押して、落ちたファイル（名前・バイト列）を受け取る */
async function press(p: Page, how: 'click' | 'enter' | 'space' = 'click'): Promise<{ name: string; bytes: Buffer }> {
  const wait = p.waitForEvent('download');
  if (how === 'click') await mdBtn(p).click();
  else {
    await mdBtn(p).focus();
    await p.keyboard.press(how === 'enter' ? 'Enter' : 'Space');
  }
  const dl: Download = await wait;
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync((await dl.path()) as string) };
}

test.describe('ダウンロードの中身', () => {
  test('悪性の入力を含む Markdown：ファイル名は <トピック>-v<版>.md・中身は、サーバーのファイルと、バイト単位で一致（BOM・CRLF・絵文字・</template>・末尾の空白）。スクリプトは動かない（定数の 1 つだけ）・外への通信 0・CSP 違反 0', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const disk = await openRaw(page, app, 'md-a', NASTY);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    const p = o.page;
    p.on('dialog', async (d) => {
      await d.dismiss();
      throw new Error('ダイアログが出た（スクリプトが動いた）');
    });
    expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.textContent))).toEqual([HOST_SCRIPT]);
    expect(await p.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    const r = await press(p);
    expect(r.name).toBe('md-a-v1.md');
    expect(r.bytes.equals(fs.readFileSync(disk))).toBe(true);
    expect(r.bytes.equals(Buffer.from(NASTY, 'utf8'))).toBe(true);
    expect(Array.from(r.bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // BOM が、残っている
    expect(r.bytes.toString('utf8')).toContain('</template><script>window.__pwned=1</script>');
    expect(await p.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await p.waitForTimeout(400);
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors, 'CSP 違反・読み込みエラー').toEqual([]);
    expect(o.pageErrors).toEqual([]);
    expect(saved.html).not.toContain('<script>window.__pwned');
    // 本文は、画面と同じ無害化（スクリプト・イベント属性は、入らない）
    expect(await p.locator('#article script, #article [onerror]').count()).toBe(0);
    await o.close();
  });

  test('ボタンのファイル名・ブラウザの download（Blob の URL）が、file:// で動く。2 回押しても、同じ内容（URL は、解いてある）。空の Markdown は、0 バイトのファイル', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openRaw(page, app, 'md-b', '');
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    for (let i = 0; i < 2; i++) {
      const r = await press(o.page);
      expect(r.name).toBe('md-b-v1.md');
      expect(r.bytes.length).toBe(0);
    }
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    await o.close();
  });

  test('過去の版・子ページ：書き出した版の Markdown（名前は -v1・-<ページ>-v1）。最新版のものではない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'md-c', '版', '# 版\n\n最初の版の本文です。\n');
    await app.apply({ revisions: [{ page: 'root', markdown: '# 版\n\n二つ目の版の本文です。\n' }] });
    await app.apply({
      pages: [{ id: 'sub-1', title: '子', parent: 'root', markdown: '# 子\n\n子ページの本文です。\n' }],
    });
    await expect(page.locator('#docbar select option')).toHaveCount(2);
    for (const [hash, name, text] of [
      ['#/md-c/root/v1', 'md-c-v1.md', '最初の版'],
      ['#/md-c/root/v2', 'md-c-v2.md', '二つ目の版'],
      ['#/md-c/sub-1', 'md-c-sub-1-v1.md', '子ページの本文'],
    ] as const) {
      await page.evaluate((h) => {
        location.hash = h;
      }, hash);
      await expect(page.locator('#article')).toContainText(text);
      const saved = await download(page);
      const o = await openFile(browser, saved.file);
      const r = await press(o.page);
      expect(r.name).toBe(name);
      expect(r.bytes.toString('utf8')).toContain(text);
      await o.close();
    }
  });
});

test.describe('ボタンの見た目・配置・操作', () => {
  const SMALL = '# 資料\n\n## 見出し一\n\n本文\n\n## 見出し二\n\n本文\n'; // 目次ボタン（左上）も出る

  test('右上：外観のボタンの左 8px。目次ボタン（左上）・外観のボタンと重ならない（1360・1100・760・420）。36×36px・名前（aria-label）と title（ファイル名・画像は含まれません）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openRaw(page, app, 'md-d', SMALL);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    const p = o.page;
    await expect(mdBtn(p)).toHaveAttribute('title', /md-d-v1\.md として保存します$/);
    for (const width of [1360, 1100, 760, 420]) {
      await p.setViewportSize({ width, height: 900 });
      const g = await p.evaluate(() => {
        const r = (id: string) => {
          const b = (document.getElementById(id) as HTMLElement).getBoundingClientRect();
          return { l: b.left, r: b.right, t: b.top, w: b.width, h: b.height };
        };
        return { toc: r('rk-toc-toggle'), theme: r('rk-theme'), md: r('rk-md-btn'), vw: innerWidth };
      });
      const where = `窓 ${width}`;
      expect([g.md.w, g.md.h], `${where}：36×36`).toEqual([36, 36]);
      expect(g.md.t, where).toBe(12);
      expect(g.theme.r, `${where}：外観は右端`).toBe(g.vw - 12);
      expect(g.theme.l - g.md.r, `${where}：外観との間隔 8px`).toBe(8);
      expect(g.md.l, `${where}：目次のボタンと重ならない`).toBeGreaterThan(g.toc.r);
      expect(g.md.r, where).toBeLessThanOrEqual(g.theme.l);
    }
    await o.close();
  });

  test('ライト・ダーク（OS・外観のボタン）：アイコンが地に対して AA（4.5:1）。フォーカスの輪がある。印刷では隠れる。スクリプトなしでは出ない（押しても何も起きないので）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await openRaw(page, app, 'md-e', SMALL);
    const saved = await download(page);
    for (const scheme of ['light', 'dark'] as const) {
      const o = await openFile(browser, saved.file, { scheme });
      const p = o.page;
      const ratio = () =>
        mdBtn(p).evaluate((e) => {
          const parse = (s: string): number[] => (s.match(/-?[0-9.]+/g) || []).map(Number);
          const lum = ([r, g, b]: number[]): number => {
            const q = (v: number): number => {
              const c = v / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * q(r as number) + 0.7152 * q(g as number) + 0.0722 * q(b as number);
          };
          const cs = getComputedStyle(e);
          const a = lum(parse(cs.color));
          const b = lum(parse(cs.backgroundColor));
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
      expect(await ratio(), `${scheme}`).toBeGreaterThanOrEqual(4.5);
      await themeBtn(p).click();
      expect(await ratio(), `${scheme} → 切り替え後`).toBeGreaterThanOrEqual(4.5);
      await mdBtn(p).focus();
      await p.keyboard.press('Tab');
      await p.keyboard.press('Shift+Tab');
      await expect(mdBtn(p)).toBeFocused();
      const ring = await mdBtn(p).evaluate((e) => {
        const cs = getComputedStyle(e);
        return [cs.outlineStyle, parseFloat(cs.outlineWidth)];
      });
      expect(ring).toEqual(['solid', 2]);
      await p.emulateMedia({ media: 'print' });
      await expect(mdBtn(p)).toBeHidden();
      await o.close();
    }
    const n = await openFile(browser, saved.file, { js: false });
    await expect(mdBtn(n.page)).toBeHidden();
    await n.close();
  });

  test('キーボード：Tab で、外観のボタンの次に届く。Enter・Space で、ダウンロードされる（どちらも、同じ内容）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const disk = await openRaw(page, app, 'md-f', SMALL);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    const p = o.page;
    await themeBtn(p).focus();
    await p.keyboard.press('Tab');
    await expect(mdBtn(p)).toBeFocused();
    for (const how of ['enter', 'space'] as const) {
      const r = await press(p, how);
      expect(r.name).toBe('md-f-v1.md');
      expect(r.bytes.equals(fs.readFileSync(disk))).toBe(true);
    }
    await o.close();
  });
});

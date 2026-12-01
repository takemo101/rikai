// 書き出した HTML の「Markdown をダウンロード」：画像（assets）がある資料は、zip でまとめて（F71）。実際の Chrome：書き出したファイルを `file://` で開き、ボタンを押して、落ちた zip を、
// 実際の `unzip -t`・展開で確かめる（Markdown・画像が、元のファイルと、バイト単位で一致・ファイル名・ファイル数）。画像がない資料は `.md`（save-html-md.spec.ts）。
// 悪性の `data-rk-asset`（`../x`・`a/b`・空・長い・制御文字）は、書き出されない・zip に入らない。資料・画像は、作り物。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Download, Page } from '@playwright/test';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, test } from './fixtures';
import { makePng, makeSquarePng } from './samples';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-zip-e2e-'));
test.afterAll(() => {
  removeSaved();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const mdBtn = (p: Page) => p.getByRole('button', { name: 'Markdown をダウンロード' });

/** ボタンを押して、落ちたファイルを、`tmp` に保存して返す */
async function press(p: Page): Promise<{ name: string; file: string }> {
  const wait = p.waitForEvent('download');
  await mdBtn(p).click();
  const dl: Download = await wait;
  const file = path.join(tmp, `${Math.random().toString(36).slice(2)}-${dl.suggestedFilename()}`);
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file };
}

/** 実際の `unzip` で、検査・展開・一覧 */
function unzip(file: string): { ok: boolean; out: string; list: string[]; dir: string } {
  const t = spawnSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' });
  const dir = `${file}.d`;
  spawnSync('/usr/bin/unzip', ['-o', '-q', file, '-d', dir]);
  const list = execFileSync('/usr/bin/unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
  return { ok: t.status === 0 && t.stdout.includes('No errors detected'), out: t.stdout + t.stderr, list, dir };
}

const A = 'c-49c8b5dc9b3edfc5.png';
const B = 'c-0123456789abcdef.png';
const BIG = 'c-bbbbbbbbbbbbbbbb.png';

test.describe('画像がある資料：zip でダウンロード', () => {
  test('<トピック>-v<版>.zip：unzip -t が通る・Markdown（BOM・CRLF のまま）と assets の画像が、元のファイルと、バイト単位で一致。同じ画像を 2 回参照しても、1 つ。ファイル数・名前', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    const imgA = makePng(240, 80);
    const imgB = makeSquarePng(100, 60, { x: 10, y: 10, w: 30, h: 20 });
    const imgBig = Buffer.concat([makePng(400, 300), Buffer.alloc(3_000_000, 5)]); // 約 3MB（PNG の後ろの余分なバイトは、無視される）
    await app.switchTopic(page, 'zp-a', '画像つき', '# 画像つき\n\n本文\n', { [A]: imgA, [B]: imgB, [BIG]: imgBig });
    const md = `\uFEFF# 画像つき\r\n\r\n![一](assets/${A})\r\n\r\n![二](assets/${B})\r\n\r\n![また一](assets/${A})\r\n\r\n![大](assets/${BIG})\r\n\r\n末尾  `;
    const disk = path.join(app.root, '.rikai', 'zp-a', 'pages', 'root', 'v1.md');
    fs.writeFileSync(disk, md);
    await page.reload();
    await expect(page.getByRole('button', { name: 'HTML を保存' })).toBeEnabled();
    await expect(page.locator('#article img')).toHaveCount(4);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    const p = o.page;
    await expect(mdBtn(p)).toHaveAttribute('title', /zp-a-v1\.zip にまとめて保存します/);
    const r = await press(p);
    expect(r.name).toBe('zp-a-v1.zip');
    const z = unzip(r.file);
    expect(z.ok, z.out).toBe(true);
    expect(z.list).toEqual(['zp-a-v1.md', `assets/${A}`, `assets/${B}`, `assets/${BIG}`]);
    expect(fs.readFileSync(path.join(z.dir, 'zp-a-v1.md')).equals(fs.readFileSync(disk))).toBe(true);
    expect(fs.readFileSync(path.join(z.dir, 'zp-a-v1.md')).equals(Buffer.from(md, 'utf8'))).toBe(true);
    for (const [n, src] of [
      [A, imgA],
      [B, imgB],
      [BIG, imgBig],
    ] as const)
      expect(fs.readFileSync(path.join(z.dir, 'assets', n)).equals(src), n).toBe(true);
    // HTML の大きさ：画像を二重に埋め込んでいない（画像のバイトの base64 が、本文の img だけ）
    const b64 = imgA.toString('base64');
    expect(saved.html.split(b64).length - 1).toBe(2); // A を 2 回参照：img 2 つ
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('取得できなかった画像（assets にない）は、zip に入らない（Markdown の参照は、壊れる）。title に、その数。zip は、残りで作られる', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    const imgA = makePng(50, 50);
    await app.switchTopic(
      page,
      'zp-b',
      '欠け',
      `# 欠け\n\n![一](assets/${A})\n\n![ない](assets/c-ffffffffffffffff.png)\n`,
      { [A]: imgA },
    );
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    await expect(mdBtn(o.page)).toHaveAttribute('title', /読み込めなかった画像 1 枚は含まれません/);
    const z = unzip((await press(o.page)).file);
    expect(z.ok, z.out).toBe(true);
    expect(z.list).toEqual(['zp-b-v1.md', `assets/${A}`]);
    await o.close();
  });

  test('悪性の data-rk-asset：資料の生の HTML に書かれた値（../x・a/b・空・長い・制御文字）は、書き出されない。zip に入らない・外へ書かれない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    const evil = ['../evil1.png', 'a/evil2.png', '', 'x'.repeat(300), 'a\u0001b.png', '..\\evil3.png'];
    const imgs = evil.map((v) => `<img src="assets/${A}" data-rk-asset="${v}">`).join('\n\n');
    await app.switchTopic(page, 'zp-c', '悪性', `# 悪性\n\n${imgs}\n\n![本物](assets/${B})\n`, {
      [A]: makePng(30, 30),
      [B]: makePng(40, 40),
    });
    const saved = await download(page);
    for (const v of ['evil1', 'evil2', 'evil3']) expect(saved.html).not.toContain(v);
    const o = await openFile(browser, saved.file);
    const names = await o.page
      .locator('img[data-rk-asset]')
      .evaluateAll((n) => n.map((e) => e.getAttribute('data-rk-asset')));
    expect(names).toEqual(
      [A, B]
        .filter((x) => x === A || x === B)
        .slice(0, 0)
        .concat([A, A, A, A, A, A, B]),
    );
    const z = unzip((await press(o.page)).file);
    expect(z.ok, z.out).toBe(true);
    expect(z.list).toEqual(['zp-c-v1.md', `assets/${A}`, `assets/${B}`]);
    expect(fs.existsSync(path.join(path.dirname(z.dir), 'evil1.png'))).toBe(false);
    await o.close();
  });

  test('開いた HTML の属性を、あとから書き換えられても（../x・a/b・予約名）、zip を作る側が、その画像を入れない（zip slip）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(
      page,
      'zp-d',
      '改ざん',
      `# 改ざん\n\n![一](assets/${A})\n\n![二](assets/${B})\n\n![三](assets/c-1111111111111111.png)\n`,
      {
        [A]: makePng(30, 30),
        [B]: makePng(40, 40),
        'c-1111111111111111.png': makePng(20, 20),
      },
    );
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    await o.page.evaluate(() => {
      const imgs = document.querySelectorAll('img[data-rk-asset]');
      imgs[0]?.setAttribute('data-rk-asset', '../evil.png');
      imgs[1]?.setAttribute('data-rk-asset', 'NUL.png');
      imgs[2]?.setAttribute('data-rk-asset', 'ok-name.png');
    });
    const z = unzip((await press(o.page)).file);
    expect(z.ok, z.out).toBe(true);
    expect(z.list).toEqual(['zp-d-v1.md', 'assets/ok-name.png']);
    expect(fs.existsSync(path.join(path.dirname(z.dir), 'evil.png'))).toBe(false);
    await o.close();
  });

  test('安全でない名前（Windows の予約名など）の画像しかない資料：zip にしない（.md だけ・title に「画像は含まれません」）。画像は、HTML には、ふつうに出る', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'zp-e', '名前', '# 名前\n\n![絵](assets/CON.png)\n', {
      'CON.png': makePng(30, 30),
    });
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    await expect(o.page.locator('#article img')).toHaveCount(1);
    expect(await o.page.locator('#article img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(
      0,
    );
    await expect(mdBtn(o.page)).toHaveAttribute('title', /画像は含まれません/);
    const r = await press(o.page);
    expect(r.name).toBe('zp-e-v1.md');
    expect(fs.readFileSync(r.file).toString('utf8')).toContain('CON.png');
    await o.close();
  });
});

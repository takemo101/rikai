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

// ---- 日本語・空白・記号を含む画像名（0.2.3）：本文・書き出した HTML・zip の 3 か所とも、同じ画像が出る ----
// 以前は、marked が `%XX` に直した URL を、`mdToFragment` がもう一度エンコードして（`%` → `%25`）、`/asset/…` が 404 になった（本文も、HTML も、zip も、画像が入らなかった）。
// 画像は作り物。幅を、名前ごとに変えて、「その名前の画像」が、取り違えなく出ていることも確かめる

interface NameCase {
  /** `alt`（本文で、どの参照かを見分ける） */
  alt: string;
  /** `assets/` に置く、ファイルの名前 */
  file: string;
  /** Markdown の、画像の参照（`![alt](…)` の `…`） */
  ref: string;
  /** PNG の幅（`naturalWidth` で、取り違えを見つける） */
  width: number;
  /** zip に入る名前（安全な名前だけ。`?` など Windows で使えない文字を含む名前は、入らない） */
  inZip: boolean;
}

const NAME_CASES: NameCase[] = [
  { alt: 'c1', file: '設計 図.png', ref: '<assets/設計 図.png>', width: 101, inZip: true },
  { alt: 'c2', file: '設計 図.png', ref: 'assets/設計%20図.png', width: 101, inZip: true },
  { alt: 'c3', file: '設計.png', ref: 'assets/%E8%A8%AD%E8%A8%88.png', width: 102, inZip: true },
  { alt: 'c4', file: '設計.png', ref: 'assets/設計.png', width: 102, inZip: true },
  { alt: 'c5', file: '😀 絵文字.png', ref: '<assets/😀 絵文字.png>', width: 103, inZip: true },
  { alt: 'c6', file: "図 #1 (最終) 'v2'.png", ref: "<assets/図 %231 (最終) 'v2'.png>", width: 104, inZip: true },
  { alt: 'c7', file: '100%.png', ref: 'assets/100%25.png', width: 105, inZip: true },
  { alt: 'c8', file: 'q?.png', ref: 'assets/q%3F.png', width: 106, inZip: false },
  {
    alt: 'c9',
    file: `${'長い名前'.repeat(12)}.png`,
    ref: `assets/${'長い名前'.repeat(12)}.png`,
    width: 107,
    inZip: true,
  },
  { alt: 'c10', file: 'plain-name.png', ref: 'assets/plain-name.png', width: 108, inZip: true },
];

const nameMd = (): string => `# 画像名\n\n${NAME_CASES.map((c) => `![${c.alt}](${c.ref})`).join('\n\n')}\n`;
const nameAssets = (): Record<string, Buffer> =>
  Object.fromEntries(NAME_CASES.map((c) => [c.file, makePng(c.width, 40)]));

/** `#article img` の、alt ごとの状態（表示できたか・取り違えていないか） */
async function imgStates(p: Page): Promise<Record<string, { w: number; data: boolean }>> {
  const out: Record<string, { w: number; data: boolean }> = {};
  for (const c of NAME_CASES) {
    const img = p.locator(`#article img[alt="${c.alt}"]`);
    if ((await img.count()) !== 1) continue;
    await img.scrollIntoViewIfNeeded();
    out[c.alt] = await img.evaluate((i: HTMLImageElement) => ({
      w: i.naturalWidth,
      data: i.src.startsWith('data:image/png;base64,'),
    }));
  }
  return out;
}

test.describe('日本語・空白・記号を含む画像名', () => {
  test('本文：どの書き方でも、その名前の画像が表示される', async ({ page, app }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'zn-a', '画像名', nameMd(), nameAssets());
    await expect(page.locator('#article img')).toHaveCount(NAME_CASES.length);
    await expect
      .poll(async () => Object.fromEntries(Object.entries(await imgStates(page)).map(([k, v]) => [k, v.w])))
      .toEqual(Object.fromEntries(NAME_CASES.map((c) => [c.alt, c.width])));
  });

  test('空白を含む名前の、裸の参照（<> も %20 もない）は、Markdown の規則どおり画像にならない（文字のまま）', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'zn-b', '裸', '# 裸\n\n![裸](assets/設計 図.png)\n', {
      '設計 図.png': makePng(50, 50),
    });
    await expect(page.locator('#article p', { hasText: '![裸](assets/設計 図.png)' })).toBeVisible();
    await expect(page.locator('#article img')).toHaveCount(0);
  });

  test('書き出した HTML：画像が、data: で入る（取り違えず・file:// で表示）。zip：安全な名前は、assets/<名前> で入り、Markdown の参照が、展開後に効く', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, 'zn-c', '画像名', nameMd(), nameAssets());
    await expect(page.locator('#article img')).toHaveCount(NAME_CASES.length);
    const saved = await download(page);
    const o = await openFile(browser, saved.file);
    await expect(o.page.locator('#article img')).toHaveCount(NAME_CASES.length);
    await expect
      .poll(async () => Object.fromEntries(Object.entries(await imgStates(o.page)).map(([k, v]) => [k, v.w])))
      .toEqual(Object.fromEntries(NAME_CASES.map((c) => [c.alt, c.width])));
    expect(Object.values(await imgStates(o.page)).every((s) => s.data)).toBe(true);
    expect(o.requests).toEqual([]);

    const r = await press(o.page);
    expect(r.name).toBe('zn-c-v1.zip');
    const z = unzip(r.file);
    expect(z.ok, z.out).toBe(true);
    // 名前を、実際の展開（Apple の ditto）の結果で見る：日本語・空白・絵文字が、そのまま、ファイル名になる
    const ditto = `${r.file}.ditto`;
    expect(spawnSync('/usr/bin/ditto', ['-x', '-k', r.file, ditto]).status).toBe(0);
    const onDisk = fs
      .readdirSync(path.join(ditto, 'assets'))
      .map((n) => n.normalize('NFC'))
      .sort();
    const want = [...new Set(NAME_CASES.filter((c) => c.inZip).map((c) => c.file))].sort();
    expect(onDisk).toEqual(want);
    for (const c of NAME_CASES.filter((x) => x.inZip))
      expect(fs.readFileSync(path.join(ditto, 'assets', c.file)).equals(makePng(c.width, 40)), c.file).toBe(true);
    // Markdown の参照：展開した md の `![…](…)` を、Markdown の規則（`<>` を外す・`%XX` を戻す）で読み、展開した画像に当たる
    const md = fs.readFileSync(path.join(ditto, 'zn-c-v1.md'), 'utf8');
    for (const c of NAME_CASES.filter((x) => x.inZip)) {
      const m = new RegExp(`!\\[${c.alt}\\]\\((.+)\\)`).exec(md);
      const target = decodeURIComponent((m?.[1] ?? '').replace(/^<|>$/g, ''));
      expect(fs.existsSync(path.join(ditto, target.normalize('NFC'))), `${c.alt}: ${target}`).toBe(true);
    }
    // 入らない名前（`?`）は、HTML には data: で入っているが、zip には入らない
    expect(z.list.some((n) => n.includes('q'))).toBe(false);
    await o.close();
  });
});

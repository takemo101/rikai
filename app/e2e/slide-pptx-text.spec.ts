// 「PowerPoint で保存」の「文字を編集できる（試験的）」方式（ハイブリッド）の e2e：実際の Chrome・本物の隔離した枠。複雑な 18 枚のデッキで、ボタン → 保存のしかたを選ぶ → 保存 → **ZIP を展開して**、
// ①スライドの見える文字（`aside.notes` を除く）の 95% 以上が、テキストボックスに入っている ②テキストボックスが、舞台の中に収まる ③**背景の画像の、テキストボックスの矩形の中に、文字のインクがない**（矩形の外周の地の色との一致 98% 以上）
// ④画像のみの方式は、いままでどおり（`slide-pptx.spec.ts`） ⑤1 スライドの文字の行が上限を超えたら、失敗 ⑥外への通信 0（fixtures が、どの試験の終わりにも確かめる）。
// **壊して確認**：画像のみの方式の画像（文字が写っている）に、同じ矩形を当てると、③が落ちる（この検査が、インクを見つけられること）。見ている窓の文書は、撮影で変わらない（文字は透明にならない）。
// `PPTX_TEXT_OUT=<dir>` のときは、保存した .pptx を、そこへ残す（Keynote・python-pptx で、目で確かめる用）。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { articleFrame, innerFrame, openHtml } from './page-ui';
import { type Png, readPng } from './png';
import { RICH_DECK, RICH_N } from './slide-export-samples';
import { deckOf } from './slide-thumb-samples';
import { stableBox } from './ui';

const OUT = process.env.PPTX_TEXT_OUT ?? '';
const REAL_DECK = '/tmp/RichDeck/page.html';
const tmpDirs: string[] = [];
test.afterAll(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

const saveBtn = (page: Page): Locator => page.locator('#btn-save-pptx');
const toastEl = (page: Page): Locator => page.locator('#toast');
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1], html: string, n: number): Promise<void> {
  await openHtml(page, app, html, 'pt', '文字の見本');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(`1 / ${n}`);
  await stableBox(articleFrame(page));
}

interface Box {
  /** px（1920×1080 の舞台） */
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  sz: number;
  algn: string;
}
interface Saved {
  dir: string;
  file: string;
  ms: number;
  size: number;
}

async function saveAs(page: Page, mode: 'text' | 'image', name: string): Promise<Saved> {
  const t0 = Date.now();
  const wait = page.waitForEvent('download', { timeout: 180_000 });
  await saveBtn(page).click();
  await page.locator(`#pptx-mode-${mode}`).click();
  const dl = await wait;
  const ms = Date.now() - t0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-pptx-text-'));
  tmpDirs.push(dir);
  const file = path.join(dir, dl.suggestedFilename());
  await dl.saveAs(file);
  const t = spawnSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' });
  expect(t.status, t.stdout + t.stderr).toBe(0);
  const out = path.join(dir, 'x');
  execFileSync('/usr/bin/unzip', ['-o', '-q', file, '-d', out]);
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.copyFileSync(file, path.join(OUT, `${name}.pptx`));
  }
  return { dir: out, file, ms, size: fs.statSync(file).size };
}

const unesc = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** スライド `n`（1 始まり）のテキストボックスを、XML から読む（EMU → px） */
function boxesOf(s: Saved, n: number): Box[] {
  const xml = fs.readFileSync(path.join(s.dir, `ppt/slides/slide${n}.xml`), 'utf8');
  const out: Box[] = [];
  for (const m of xml.matchAll(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>/g)) {
    const sp = m[0];
    if (!sp.includes('txBox="1"')) continue;
    const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sp);
    const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp);
    const t = /<a:t>([\s\S]*?)<\/a:t>/.exec(sp);
    const sz = /<a:rPr [^>]*sz="(\d+)"/.exec(sp);
    const al = /<a:pPr algn="(\w+)"/.exec(sp);
    if (!off || !ext || !t || !sz || !al) throw new Error(`テキストボックスの形が想定外（スライド ${n}）`);
    out.push({
      x: Number(off[1]) / 6350,
      y: Number(off[2]) / 6350,
      w: Number(ext[1]) / 6350,
      h: Number(ext[2]) / 6350,
      text: unesc(t[1] ?? ''),
      sz: Number(sz[1]),
      algn: al[1] ?? '',
    });
  }
  return out;
}
const media = (s: Saved, n: number): Png => readPng(fs.readFileSync(path.join(s.dir, `ppt/media/image${n}.png`)));

/** 矩形の中の画素が、周り（矩形の 2〜4px 外側の枠）の地の色と一致する割合。地の色＝外周で、いちばん多い色（量子化：8 刻み） */
function quiet(png: Png, b: Box, tol = 28): { ratio: number; total: number } {
  const x0 = Math.max(0, Math.floor(b.x));
  const y0 = Math.max(0, Math.floor(b.y));
  const x1 = Math.min(png.width, Math.ceil(b.x + b.w));
  const y1 = Math.min(png.height, Math.ceil(b.y + b.h));
  const q = (v: number): number => Math.round(v / 8) * 8;
  const votes = new Map<string, number>();
  const ring = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
    const [r, g, bl] = png.pixel(x, y);
    const k = `${q(r)},${q(g)},${q(bl)}`;
    votes.set(k, (votes.get(k) ?? 0) + 1);
  };
  for (const d of [3, 4])
    for (let x = x0 - d; x <= x1 + d; x++) {
      ring(x, y0 - d);
      ring(x, y1 + d);
    }
  for (const d of [3, 4])
    for (let y = y0 - d; y <= y1 + d; y++) {
      ring(x0 - d, y);
      ring(x1 + d, y);
    }
  const top = [...votes].sort((a, c) => c[1] - a[1])[0];
  if (!top) return { ratio: 1, total: 0 };
  const [br, bg, bb] = top[0].split(',').map(Number) as [number, number, number];
  let same = 0;
  let total = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const [r, g, bl] = png.pixel(x, y);
      total++;
      if (Math.abs(r - br) <= tol && Math.abs(g - bg) <= tol && Math.abs(bl - bb) <= tol) same++;
    }
  return { ratio: total ? same / total : 1, total };
}

/**
 * 枠の中の、各スライドの見える文字（`aside.notes`・script・style・template・title・desc〔SVG の読み上げ用〕を除く）。空白は除く。
 * `text`＝テキストボックスになるはずの文字・`rotated`＝回転・縦書きの文字（画像のまま残す：テキストボックスにしない）
 */
const frameTexts = (page: Page): Promise<Array<{ text: string; rotated: string }>> =>
  innerFrame(page).evaluate(() =>
    [...document.querySelectorAll('section.slide')].map((s) => {
      const out = { text: '', rotated: '' };
      const skip = 'aside.notes,script,style,template,title,desc,metadata';
      const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
      // 見えていないスライド（display: none）は、計算済みの transform・画面上の行列が取れない：書かれた transform（属性・style）と writing-mode で見る
      const turned = /(?:rotate|skew)\(\s*(?!-?(?:0|180|360)(?:deg)?\s*[,)])/i;
      const rot = (el: Element | null): boolean => {
        for (let e = el; e && e !== s.parentElement; e = e.parentElement) {
          if (getComputedStyle(e).writingMode !== 'horizontal-tb') return true;
          const t = `${e.getAttribute('transform') ?? ''} ${e.getAttribute('style') ?? ''}`;
          if (turned.test(t) || /matrix\(\s*[^,)]+,\s*(?!0[,\s])[^,)]+,/.test(t)) return true;
        }
        return false;
      };
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest(skip)) continue;
        const t = (n.textContent ?? '').replace(/\s+/g, '');
        if (rot(el)) out.rotated += t;
        else out.text += t;
      }
      return out;
    }),
  );

/** 期待する文字のうち、実際の文字（テキストボックス）に、足りている割合（文字ごとの個数の、小さいほう） */
function coverage(expected: string, actual: string): number {
  const have = new Map<string, number>();
  for (const ch of actual) have.set(ch, (have.get(ch) ?? 0) + 1);
  let hit = 0;
  let all = 0;
  for (const ch of expected) {
    all++;
    const n = have.get(ch) ?? 0;
    if (n > 0) {
      hit++;
      have.set(ch, n - 1);
    }
  }
  return all ? hit / all : 1;
}

const DECKS: Array<[string, () => { html: string; n: number } | null]> = [
  ['RICH_DECK（e2e の見本：18 枚）', () => ({ html: RICH_DECK, n: RICH_N })],
  [
    'RichDeck（/tmp/RichDeck/page.html：18 枚）',
    () => (fs.existsSync(REAL_DECK) ? { html: fs.readFileSync(REAL_DECK, 'utf8'), n: 18 } : null),
  ],
];

for (const [name, load] of DECKS) {
  test.describe(`文字を編集できる保存：${name}`, () => {
    test('文字が、テキストボックスに入る（95% 以上）・舞台の中・背景の画像には、その矩形に、文字のインクがない（98% 以上）。見ている文書は、変わらない。壊して確認：画像のみの画像では、③が落ちる', async ({
      page,
      app,
    }) => {
      const d = load();
      test.skip(!d, `${REAL_DECK} がない`);
      if (!d) return;
      test.setTimeout(300_000);
      await app.open(page);
      await openDeck(page, app, d.html, d.n);
      const before = await innerFrame(page).evaluate(() => document.documentElement.outerHTML);
      const colorBefore = await innerFrame(page).evaluate(
        () => getComputedStyle(document.querySelector('section.slide h2') as Element).color,
      );
      const text = await saveAs(page, 'text', name.startsWith('RichDeck') ? 'real-text' : 'rich-text');
      await expect(toastEl(page)).toContainText('PowerPoint を保存しました');
      await expect(toastEl(page)).toContainText('を編集できます');
      // 見ている文書は、撮影で、変わらない（文字は、透明にならない）
      const colorAfter = await innerFrame(page).evaluate(
        () => getComputedStyle(document.querySelector('section.slide h2') as Element).color,
      );
      expect(colorAfter).toBe(colorBefore);
      expect(colorAfter).not.toBe('rgba(0, 0, 0, 0)');
      expect(await innerFrame(page).evaluate(() => document.documentElement.outerHTML)).toBe(before);

      const texts = await frameTexts(page);
      expect(texts).toHaveLength(d.n);
      const rotated = texts.map((t) => t.rotated).join('');
      let lines = 0;
      let boxed = 0;
      let inkTotal = 0;
      let inkSame = 0;
      const worst: string[] = [];
      const outside: string[] = [];
      let total = 0;
      const perSlide: number[] = [];
      for (let n = 1; n <= d.n; n++) {
        const boxes = boxesOf(text, n);
        lines += boxes.length;
        perSlide.push(boxes.length);
        // ① 文字の取りこぼし
        const cov = coverage(texts[n - 1]?.text ?? '', boxes.map((b) => b.text.replace(/\s+/g, '')).join(''));
        expect(
          cov,
          `スライド ${n}：文字の ${(cov * 100).toFixed(1)}% が、テキストボックスに入った`,
        ).toBeGreaterThanOrEqual(0.95);
        boxed += cov;
        // ② 舞台の中（2px までの誤差）。資料自身が、舞台からはみ出している文字（高すぎる図で、上へ押し出された見出し）は、はみ出したまま：はみ出す箱は 5% まで・それでも、箱の中心は舞台の中
        for (const b of boxes) {
          expect(b.sz, `スライド ${n}「${b.text}」`).toBeGreaterThanOrEqual(200);
          expect(['l', 'ctr', 'r']).toContain(b.algn);
          expect(b.x + b.w / 2, `スライド ${n}「${b.text}」`).toBeGreaterThan(0);
          expect(b.x + b.w / 2, `スライド ${n}「${b.text}」`).toBeLessThan(1920);
          expect(b.y + b.h / 2, `スライド ${n}「${b.text}」`).toBeGreaterThan(0);
          expect(b.y + b.h / 2, `スライド ${n}「${b.text}」`).toBeLessThan(1080);
          if (b.x < -2 || b.y < -2 || b.x + b.w > 1922 || b.y + b.h > 1082)
            outside.push(`${n}:「${b.text.slice(0, 10)}」`);
        }
        total += boxes.length;
        // ③ 背景の画像に、文字のインクがない
        const png = media(text, n);
        expect([png.width, png.height]).toEqual([1920, 1080]);
        for (const b of boxes) {
          const q = quiet(png, b);
          inkTotal += q.total;
          inkSame += q.ratio * q.total;
          if (q.ratio < 0.9 && worst.length < 6)
            worst.push(`${n}:「${b.text.slice(0, 12)}」${(q.ratio * 100).toFixed(0)}%`);
        }
      }
      expect(outside.length / total, `舞台からはみ出す箱：${outside.join(' / ')}`).toBeLessThanOrEqual(0.05);
      const quietRatio = inkSame / inkTotal;
      console.log(
        `[${name}] ${text.ms}ms ・ ${(text.size / 1024 / 1024).toFixed(2)}MB ・ 行 ${lines}（スライドごと：${perSlide.join(',')}）・文字の入った割合 ${((boxed / d.n) * 100).toFixed(1)}% ・ 背景の無地の割合 ${(quietRatio * 100).toFixed(2)}% ・ 低い所：${worst.join(' / ')} ・ 舞台からはみ出す箱：${outside.join(' / ')} ・ 回転・縦書きで、画像のまま残した文字：${rotated}`,
      );
      expect(quietRatio, `背景の画像に、インクが残っている：${worst.join(' / ')}`).toBeGreaterThanOrEqual(0.98);

      // 壊して確認：画像のみの方式の画像（文字が写っている）に、同じ矩形を当てると、③が落ちる
      await expect(saveBtn(page)).toBeEnabled();
      const image = await saveAs(page, 'image', name.startsWith('RichDeck') ? 'real-image' : 'rich-image');
      let bad = 0;
      let all = 0;
      for (let n = 1; n <= d.n; n++) {
        const png = media(image, n);
        for (const b of boxesOf(text, n)) {
          const q = quiet(png, b);
          bad += (1 - q.ratio) * q.total;
          all += q.total;
        }
      }
      console.log(`[${name}] 画像のみの画像に、同じ矩形を当てた：無地の割合 ${((1 - bad / all) * 100).toFixed(1)}%`);
      expect(
        1 - bad / all,
        '画像のみの画像には、文字のインクが写っている（検査が、インクを見つけられる）',
      ).toBeLessThan(0.9);
      // 画像のみの方式の ZIP には、テキストボックスがない
      for (let n = 1; n <= d.n; n++) expect(boxesOf(image, n)).toHaveLength(0);
      expect(image.size).toBeGreaterThan(0);
    });
  });
}

test('文字の行が 1 枚に 800 を超えるスライドは、保存しない（番号と題を言う）。上限の内側（800 行）は、保存できる。画像のみの方式は、同じスライドでも、保存できる', async ({
  page,
  app,
}) => {
  test.setTimeout(240_000);
  const slide = (n: number): string =>
    `  <section class="slide" id="m${n}" data-slide-id="m${n}" data-title="行が多い ${n} 枚目" style="background:#fff"><h2>行が多い ${n}</h2>${'<p style="margin:0;font-size:1px;line-height:1px">あ</p>'.repeat(n === 1 ? 801 : 5)}</section>\n`;
  await app.open(page);
  await openDeck(page, app, deckOf(slide(1), slide(2)), 2);
  await saveBtn(page).click();
  await page.locator('#pptx-mode-text').click();
  await expect(toastEl(page)).toContainText('PowerPoint を保存できませんでした', { timeout: 60_000 });
  await expect(toastEl(page)).toContainText('1「行が多い 1 枚目」');
  await expect(toastEl(page)).not.toContainText('2「行が多い 2 枚目」');
  await expect(saveBtn(page)).toBeEnabled();
  // 画像のみは、通る
  const image = await saveAs(page, 'image', 'many-image');
  expect(fs.existsSync(path.join(image.dir, 'ppt/slides/slide2.xml'))).toBe(true);
});

test('保存のしかたの選択：開く・Esc で閉じる（焦点はボタンへ）・外を押すと閉じる・選ぶまで、撮らない。説明の文が出る。24px 以上。ライト・ダーク', async ({
  page,
  app,
}) => {
  test.setTimeout(120_000);
  await app.open(page);
  await openDeck(page, app, RICH_DECK, RICH_N);
  const pop = page.locator('.pptxpop');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await saveBtn(page).click();
    await expect(pop).toBeVisible();
    await expect(pop).toContainText('文字を編集できる（試験的）');
    await expect(pop).toContainText(
      '図は画像、文字は編集できます。書体が入っていない環境では、位置や折り返しがずれることがあります',
    );
    await expect(pop).toContainText('画像のみ（見た目をそのまま）');
    for (const opt of await pop.locator('button').all()) {
      const b = await opt.boundingBox();
      expect(b?.height).toBeGreaterThanOrEqual(24);
    }
    const pb = await pop.boundingBox();
    expect(pb && pb.x >= 0 && pb.x + pb.width <= 1360).toBe(true);
    if (process.env.PPTX_SHOTS) await page.screenshot({ path: `${process.env.PPTX_SHOTS}/choice-1360-${scheme}.png` });
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await expect(saveBtn(page)).toBeFocused();
    await expect(page.locator('#pptx-progress')).toHaveCount(0);
  }
  await saveBtn(page).click();
  await expect(pop).toBeVisible();
  await page.locator('#top-title').click({ force: true });
  await expect(pop).toHaveCount(0);
  // 狭い窓：「表示」のメニューの中に、同じ 2 項目
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator('#btn-view').click();
  await expect(page.locator('#btn-pptx-menu-text')).toBeVisible();
  await expect(page.locator('#btn-pptx-menu-image')).toBeVisible();
  const mb = await page.locator('#btn-pptx-menu-text').boundingBox();
  expect(mb?.height).toBeGreaterThanOrEqual(24);
  if (process.env.PPTX_SHOTS) await page.screenshot({ path: `${process.env.PPTX_SHOTS}/choice-375-menu.png` });
  await page.locator('#btn-pptx-menu-text').click();
  await expect(toastEl(page)).toContainText('PowerPoint を保存しました', { timeout: 120_000 });
});

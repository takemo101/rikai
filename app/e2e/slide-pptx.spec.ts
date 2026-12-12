// 「PowerPoint で保存」（F75：ハイブリッド）の e2e：実際の Chrome・本物の隔離した枠。複雑な 18 枚のデッキ（`slide-export-samples.ts`・`/tmp/RichDeck/page.html`）で、ボタン → 進み具合 → ダウンロード → **ZIP を展開して**、
// スライド数・各画像が 1920×1080 の PNG・画像がアプリの舞台の同じスライド（文字を透明にしたもの）と画素が近い・解説が発表者ノートに入る・代替テキスト・外への通信 0（fixtures が、どの試験の終わりにも確かめる）を確かめる。
// 文字：①スライドの見える文字（`aside.notes` を除く）の 95% 以上が、テキストボックスに入っている ②テキストボックスが、舞台の中に収まる ③**背景の画像の、テキストボックスの矩形の中に、文字のインクがない**（矩形の外周の地の色との一致 98% 以上）
// ④1 スライドの文字の行が上限（800）を超えたら、失敗。**壊して確認**：アプリの舞台（文字がある）に、同じ矩形を当てると、③が落ちる（この検査が、インクを見つけられること）。見ている窓の文書は、撮影で変わらない（文字は透明にならない）。
// そのほか：やめる・撮っている最中の操作で壊れない（見ている位置は変わらない）・撮れないスライド（要素 1500 超）があればファイルを作らずエラー（番号と題）・スライドのないページにはボタンがない・狭い窓（「表示」のメニュー）・ダーク。
// `PPTX_TEXT_OUT=<dir>` のときは、保存した .pptx を、そこへ残す（Keynote・python-pptx で、目で確かめる用）。
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { articleFrame, innerFrame, openHtml } from './page-ui';
import { near, type Png, readPng } from './png';
import { RICH_DECK, RICH_N, RICH_NO_NOTES, richNote } from './slide-export-samples';
import { deckOf, SLIDE_1, SLIDE_2, SLIDE_HEAVY } from './slide-thumb-samples';

/** 撮るのに時間がかかる 8 枚（要素が 1400 個ずつ：1 枚 0.2 秒前後）。背景色が、スライドごとに決まっている：撮った画像の色で、どのスライドの絵かが分かる */
const SLOW_COLORS = ['#ffcc00', '#00aa66', '#3366ff', '#aa33cc', '#cc3333', '#33aacc', '#888800', '#ff6600'] as const;
const rgb = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const SLOW_DECK = deckOf(
  ...SLOW_COLORS.map(
    (c, i) =>
      `  <section class="slide" id="w${i + 1}" data-slide-id="w${i + 1}" data-title="重い ${i + 1} 枚目" style="background:${c}"><h2>重い ${i + 1} 枚目</h2><div class="grid">${'<i></i>'.repeat(1400)}</div></section>\n`,
  ),
);
const SLOW_N = SLOW_COLORS.length;

import { stableBox } from './ui';

const SHOTS = process.env.PPTX_SHOTS ?? '';
const OUT = process.env.PPTX_TEXT_OUT ?? '';
const REAL_DECK = '/tmp/RichDeck/page.html';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const tmpDirs: string[] = [];
test.afterAll(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

const saveBtn = (page: Page): Locator => page.locator('#btn-save-pptx');
const progress = (page: Page): Locator => page.locator('#pptx-progress');
const toastEl = (page: Page): Locator => page.locator('#toast');
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const card = (page: Page, n: number): Locator => page.locator('.slide-list .sl-card').nth(n - 1);

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1], html = RICH_DECK, n = RICH_N): Promise<void> {
  await openHtml(page, app, html, 'pp', 'PowerPoint の見本');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(`1 / ${n}`);
  await stableBox(articleFrame(page));
}

/** n 枚目へ（左の一覧）。位置・枠が落ち着くまで待つ */
async function goTo(page: Page, n: number, total = RICH_N): Promise<void> {
  await card(page, n).click();
  await expect(count(page)).toHaveText(`${n} / ${total}`);
  await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveCount(1);
  await stableBox(articleFrame(page));
}

interface Saved {
  name: string;
  /** 展開した先 */
  dir: string;
  file: string;
  /** 押してから、ダウンロードが始まるまでの時間（ms） */
  ms: number;
  size: number;
}

/** ボタン（`start`：押す動作）を押して、落ちたファイルを受け取り、実際の `unzip` で展開する */
async function saveAndUnzip(
  page: Page,
  start: () => Promise<void> = () => saveBtn(page).click(),
  keep = '',
): Promise<Saved> {
  const t0 = Date.now();
  const wait = page.waitForEvent('download', { timeout: 120_000 });
  await start();
  const dl = await wait;
  const ms = Date.now() - t0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-pptx-'));
  tmpDirs.push(dir);
  const file = path.join(dir, dl.suggestedFilename());
  await dl.saveAs(file);
  const t = spawnSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' });
  expect(t.status, t.stdout + t.stderr).toBe(0);
  const out = path.join(dir, 'x');
  execFileSync('/usr/bin/unzip', ['-o', '-q', file, '-d', out]);
  if (OUT && keep) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.copyFileSync(file, path.join(OUT, `${keep}.pptx`));
  }
  return { name: dl.suggestedFilename(), dir: out, file, ms, size: fs.statSync(file).size };
}

const readText = (s: Saved, rel: string): string => fs.readFileSync(path.join(s.dir, rel), 'utf8');
const exists = (s: Saved, rel: string): boolean => fs.existsSync(path.join(s.dir, rel));
const media = (s: Saved, n: number): Buffer => fs.readFileSync(path.join(s.dir, `ppt/media/image${n}.png`));
/** 属性 `descr`（代替テキスト）。XML の実体参照を戻す */
const alt = (s: Saved, n: number): string => {
  const m = /<p:cNvPr id="2" name="[^"]*" descr="([^"]*)"/.exec(readText(s, `ppt/slides/slide${n}.xml`));
  return (m?.[1] ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
};

// ---- 画素の比較（`slide-still.spec.ts` の流儀：縮小・ずれ・縁の濃さの違いを吸収する） ----

/** `p`（1920×1080）を、`w`×`h` に縮める（箱の平均）。アプリの舞台は、窓に合わせて縮んでいる：同じ大きさで比べる */
function shrink(p: Png, w: number, h: number): Png {
  const px = new Array<[number, number, number]>(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * p.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / w));
      const y0 = Math.floor((y * p.height) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / h));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const c = p.pixel(xx, yy);
          r += c[0];
          g += c[1];
          b += c[2];
          n++;
        }
      px[y * w + x] = [r / n, g / n, b / n];
    }
  return { width: w, height: h, pixel: (x, y) => px[y * w + x] as [number, number, number] };
}

/** 2 つの PNG（同じ大きさ）の、「相手に見つからない画素」の割合（両方向の大きい方）。周り `reach` px 以内に、色の差が `tol` 以下の画素があれば、「見つかった」 */
function diff(a: Png, b: Png, tol: number, reach: number, inset = 0): number {
  const w = Math.min(a.width, b.width) - inset * 2;
  const h = Math.min(a.height, b.height) - inset * 2;
  const near = (p: [number, number, number], q: [number, number, number]): boolean =>
    Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol && Math.abs(p[2] - q[2]) <= tol;
  const lost = (from: Png, to: Png): number => {
    let bad = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = from.pixel(x + inset, y + inset);
        let found = near(p, to.pixel(x + inset, y + inset));
        for (let dy = -reach; dy <= reach && !found; dy++)
          for (let dx = -reach; dx <= reach && !found; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            found = near(p, to.pixel(xx + inset, yy + inset));
          }
        if (!found) bad++;
      }
    return bad / (w * h);
  };
  return Math.max(lost(a, b), lost(b, a));
}
const TOL = 48;
const REACH = 3;
const MAX_RATIO = 0.02;

/** 枠の中の、各スライドの題（一覧に出る題：`data-title`・なければ最初の見出し） */
const slideTitles = (page: Page): Promise<string[]> =>
  innerFrame(page).evaluate(() =>
    [...document.querySelectorAll('section.slide')].map(
      (s) => s.getAttribute('data-title') || (s.querySelector('h1,h2')?.textContent ?? '').trim(),
    ),
  );

test.describe('PowerPoint で保存：複雑な 18 枚のデッキ', () => {
  test('ボタン → 進み具合（status・やめる）→ 保存。ZIP の中身：18 枚・各画像は 1920×1080 の PNG・解説はノート・代替テキスト・見ている位置は変わらない', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app);
    await goTo(page, 7); // 見ている位置は、最初ではない：撮影が、ここを動かさない
    const btn = saveBtn(page);
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-label', 'PowerPoint で保存');
    await expect(btn).toHaveAttribute(
      'title',
      'いま見ている版のスライドを、PowerPoint のファイルとして保存します（文字は編集できます（図は画像です）。書体が入っていない環境では、位置や折り返しがずれることがあります。解説は、発表者ノートに入ります。コメントは含みません）',
    );
    const box = await btn.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);
    // 隣の「HTML を保存」と同じ大きさ
    const html = await page.locator('#btn-save-html').boundingBox();
    expect([box?.width, box?.height]).toEqual([html?.width, html?.height]);
    await shot(page, 'button-1360-light');

    // スライドの切り替え（`data-rk-cur` の付け替え）が、撮影の間に、見える形で起きないこと：位置の通知が、1 つも来ない
    await innerFrame(page).evaluate(() => {
      const w = window as unknown as { __cur: string[] };
      w.__cur = [];
      new MutationObserver((l) => {
        for (const r of l) w.__cur.push(`${r.type}:${r.attributeName}:${(r.target as Element).id}`);
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-rk-cur'] });
    });
    const saved = await saveAndUnzip(page, async () => {
      await saveBtn(page).click();
      await expect(progress(page)).toBeVisible();
      await expect(progress(page)).toHaveAttribute('role', 'status');
      await expect(progress(page)).toContainText(/\d+ \/ 18 枚を作成中…/);
      await expect(btn).toBeDisabled();
      await expect(page.getByRole('button', { name: 'PowerPoint の作成をやめる' })).toBeVisible();
      await shot(page, 'progress-1360-light');
    });
    test.info().annotations.push({ type: '18 枚の所要時間（ms）', description: String(saved.ms) });
    test.info().annotations.push({ type: 'ファイルの大きさ（バイト）', description: String(saved.size) });

    // 保存のあと：進み具合は消え、ボタンは戻り、トーストで知らせる。見ている位置は 7 枚目のまま
    await expect(progress(page)).toHaveCount(0);
    await expect(btn).toBeEnabled();
    await expect(toastEl(page)).toContainText(`PowerPoint を保存しました（${RICH_N} 枚`);
    await expect(count(page)).toHaveText(`7 / ${RICH_N}`);
    await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveAttribute('id', 'r7');
    // 付け替えは、起きた（別のスライドを撮った）が、すべて同期の 1 タスクの中で、元に戻っている：終わったあと、現在のスライドの印は 1 つだけ
    const log = await innerFrame(page).evaluate(() => (window as unknown as { __cur: string[] }).__cur);
    expect(log.length).toBeGreaterThan(0);
    expect(await innerFrame(page).locator('[data-rk-cur]').count()).toBe(1);

    expect(saved.name).toBe('pp-v1.pptx');
    // 部品：18 枚・画像 18・ノートは、解説のあるスライドだけ
    for (const rel of [
      '[Content_Types].xml',
      'ppt/presentation.xml',
      'ppt/slideMasters/slideMaster1.xml',
      'docProps/core.xml',
    ])
      expect(exists(saved, rel), rel).toBe(true);
    const pres = readText(saved, 'ppt/presentation.xml');
    expect(pres.match(/<p:sldId /g)).toHaveLength(RICH_N);
    expect(pres).toContain('<p:sldSz cx="12192000" cy="6858000"/>');
    const titles = await slideTitles(page);
    expect(titles).toHaveLength(RICH_N);
    const seen = new Set<string>();
    for (let n = 1; n <= RICH_N; n++) {
      expect(exists(saved, `ppt/slides/slide${n}.xml`), `slide${n}`).toBe(true);
      const img = media(saved, n);
      const p = readPng(img);
      expect([p.width, p.height], `${n} 枚目の画像`).toEqual([1920, 1080]);
      // 画像は、文字を透明にして撮る：見本の 18 枚は、図の違いが少ない。文字（テキストボックス）も合わせて、別の絵であること
      seen.add(
        crypto
          .createHash('sha256')
          .update(img)
          .update(readText(saved, `ppt/slides/slide${n}.xml`).replace(/<p:cNvPr id="2"[^>]*>/, ''))
          .digest('hex'),
      );
      // 代替テキスト：題と本文の文字（300 字まで）
      const a = alt(saved, n);
      expect(a, `${n} 枚目の代替テキスト`).toContain(titles[n - 1] as string);
      expect(a.length).toBeLessThanOrEqual(300);
      expect(a).toContain(`${n} 枚目の本文`);
      expect(readText(saved, `ppt/slides/slide${n}.xml`)).toContain(`name="${n}. `);
      // 解説は、発表者ノートに入る（解説のないスライドには、ノートがない）
      const hasNote = !(RICH_NO_NOTES as readonly number[]).includes(n);
      expect(exists(saved, `ppt/notesSlides/notesSlide${n}.xml`), `${n} 枚目のノート`).toBe(hasNote);
      if (hasNote) {
        const note = readText(saved, `ppt/notesSlides/notesSlide${n}.xml`);
        expect(note).toContain(`${n} 枚目の解説`);
        expect(note).not.toContain('<p>'); // 解説は文字だけ（HTML のタグは入らない）
      }
    }
    expect(seen.size, '18 枚とも、別の絵（同じスライドを何度も撮っていない）').toBe(RICH_N);
    expect(richNote(1)).toContain('解説'); // サンプルの確認
    // core.xml：題・作成者なし
    const core = readText(saved, 'docProps/core.xml');
    expect(core).toContain('<dc:title>PowerPoint の見本</dc:title>');
    expect(core).not.toMatch(/creator|lastModifiedBy/);
  });

  test('画像は、アプリの舞台の同じスライド（文字を透明にしたもの）と、画素が近い（1 枚目・7 枚目・12 枚目・18 枚目）', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app);
    const saved = await saveAndUnzip(page);
    // 画像は、文字を透明にして撮ってある：見ている枠の文字も、透明にして（この試験の間だけ）比べる
    await innerFrame(page).evaluate(() => {
      const st = document.createElement('style');
      st.id = 'e2e-hide-text';
      st.textContent =
        '*{color:transparent!important;-webkit-text-fill-color:currentcolor!important;text-shadow:none!important;text-decoration-color:transparent!important}svg text,svg tspan{fill:transparent!important;stroke:none!important}*::marker{color:var(--rk-mc,transparent)!important}';
      document.head.append(st);
    });
    for (const n of [1, 7, 12, 18]) {
      await goTo(page, n);
      await page.mouse.move(2, 2);
      const app$ = readPng(await articleFrame(page).screenshot());
      const exp$ = shrink(readPng(media(saved, n)), app$.width, app$.height);
      const ratio = diff(app$, exp$, TOL, REACH);
      test.info().annotations.push({ type: `${n} 枚目：違う画素の割合`, description: ratio.toFixed(5) });
      expect(ratio, `${n} 枚目（${app$.width}×${app$.height}）`).toBeLessThan(MAX_RATIO);
    }
  });

  test('やめる（撮るのに時間がかかる 8 枚）：ダウンロードは起きない・進み具合は消え・ボタンは戻る・トーストで知らせる・見ている位置は変わらない。続けて、もう一度押せば、最後まで保存できる', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app, SLOW_DECK, SLOW_N);
    await goTo(page, 4, SLOW_N);
    let downloads = 0;
    page.on('download', () => downloads++);
    await saveBtn(page).click();
    await expect(progress(page)).toBeVisible();
    await expect(progress(page)).toContainText(/[1-5] \/ 8 枚を作成中…/); // まだ、途中
    await page.getByRole('button', { name: 'PowerPoint の作成をやめる' }).click();
    await expect(progress(page)).toHaveCount(0);
    await expect(toastEl(page)).toContainText('PowerPoint の保存を、やめました');
    await expect(saveBtn(page)).toBeEnabled();
    await expect(count(page)).toHaveText(`4 / ${SLOW_N}`);
    await expect(innerFrame(page).locator('[data-rk-cur]')).toHaveCount(1);
    expect(downloads).toBe(0);
    // 撮っている最中に中止した 1 枚の応答が残っていても、次の保存は、最後まで通る（枠が使用中でも、順番を待つ）
    const saved = await saveAndUnzip(page);
    expect(exists(saved, `ppt/slides/slide${SLOW_N}.xml`)).toBe(true);
    expect(downloads).toBe(1);
  });

  test('撮っている最中に、利用者が別のスライドへ移っても、壊れない（撮るのに時間がかかる 8 枚）：どの画像も、そのスライドの色・見ている位置は、利用者が移した先・現在のスライドの印は 1 つ', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app, SLOW_DECK, SLOW_N);
    const saved = await saveAndUnzip(page, async () => {
      await saveBtn(page).click();
      await expect(progress(page)).toContainText(/[1-4] \/ 8 枚を作成中…/);
      await card(page, 5).click(); // 撮影の最中に、次々と移る
      await card(page, 2).click();
      await card(page, 7).click();
      await card(page, 3).click();
    });
    await expect(count(page)).toHaveText(`3 / ${SLOW_N}`);
    await expect(innerFrame(page).locator('[data-rk-cur]')).toHaveCount(1);
    await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveAttribute('id', 'w3');
    for (let n = 1; n <= SLOW_N; n++) {
      const p = readPng(media(saved, n));
      expect([p.width, p.height]).toEqual([1920, 1080]);
      expect(near(p.pixel(1900, 1070), rgb(SLOW_COLORS[n - 1] as string), 8), `${n} 枚目の色`).toBe(true);
    }
  });

  test('ダーク：画像は、ダークの色で撮れる（枠の外観を、そのまま写す）', async ({ page, app }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openDeck(page, app);
    await shot(page, 'button-1360-dark');
    const saved = await saveAndUnzip(page);
    const dark = readPng(media(saved, 2));
    const [r, g, b] = dark.pixel(1900, 20); // スライドの縁の背景（`--color-bg`）
    expect(Math.max(r, g, b), `背景が暗い（${r},${g},${b}）`).toBeLessThan(90);
  });
});

test.describe('撮れないスライド', () => {
  test('要素が多すぎるスライド（1500 超）が 1 枚でもあれば、ファイルを作らず、エラー：番号と題を言う。ボタンは戻る', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await app.open(page);
    const html = deckOf(SLIDE_1, SLIDE_2, SLIDE_HEAVY);
    await openDeck(page, app, html, 3);
    let downloads = 0;
    page.on('download', () => downloads++);
    await saveBtn(page).click();
    await expect(toastEl(page)).toContainText('PowerPoint を保存できませんでした', { timeout: 60_000 });
    await expect(toastEl(page)).toContainText('3「要素が多い 4 枚目（撮らない）」');
    await expect(toastEl(page)).toContainText('1500');
    await expect(toastEl(page)).not.toContainText('1「黄色の 1 枚目」');
    await expect(progress(page)).toHaveCount(0);
    await expect(saveBtn(page)).toBeEnabled();
    await shot(page, 'error-1360-light');
    expect(downloads).toBe(0);
    // 撮れなかったことが、別のスライドの撮影を壊さない：見ている位置・現在のスライドの印は、そのまま
    await expect(count(page)).toHaveText('1 / 3');
    await expect(innerFrame(page).locator('[data-rk-cur]')).toHaveCount(1);
  });
});

test.describe('ボタンが出る場所', () => {
  test('スライドのあるページ（deck）では、「HTML のソースを保存」の場所が「PowerPoint で保存」になる：「HTML を保存」の左隣。deck でない HTML ページ・Markdown のページは、これまでどおり', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await app.open(page);
    const md = page.locator('#btn-save-md');
    const htmlBtn = page.locator('#btn-save-html');
    // Markdown のページ（`app` の最初のトピック）：「Markdown を保存」
    await expect(md).toBeVisible();
    await expect(md).toHaveAttribute('aria-label', 'Markdown を保存');
    await expect(saveBtn(page)).toHaveCount(0);
    await expect(page.locator('#btn-pptx-menu')).toHaveCount(0);
    // 規約のない HTML ページ：「HTML のソースを保存」（PowerPoint はない）
    await app.addTopic('plain', '規約のないページ', '# 見出し\n\n本文');
    await openHtml(page, app, EXPLAINER, 'ex', '図解');
    await expect(htmlBtn).toBeVisible();
    await expect(md).toHaveAttribute('aria-label', 'HTML のソースを保存');
    await expect(saveBtn(page)).toHaveCount(0);
    const mdBox = await md.boundingBox();
    const htmlBox = await htmlBtn.boundingBox();
    const slot = (htmlBox?.x ?? 0) - ((mdBox?.x ?? 0) + (mdBox?.width ?? 0)); // 「HTML を保存」の左の、すきま
    // スライドのあるページ：「HTML のソースを保存」はない。同じ場所に「PowerPoint で保存」
    await openHtml(page, app, RICH_DECK, 'dk', 'デッキ');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await expect(saveBtn(page)).toBeVisible();
    await expect(md).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'HTML のソースを保存' })).toHaveCount(0);
    const [h, p] = await Promise.all([htmlBtn.boundingBox(), saveBtn(page).boundingBox()]);
    expect(p && h && Math.abs(p.y - h.y) < 1 && p.x < h.x).toBe(true); // 同じ行・「HTML を保存」の左
    expect(Math.abs((h?.x ?? 0) - ((p?.x ?? 0) + (p?.width ?? 0)) - slot)).toBeLessThan(1); // 隣。すきまも、いつもと同じ
    expect(await saveBtn(page).evaluate((e) => e.nextElementSibling?.id)).toBe('btn-save-html');
    // 別のページへ移ると、また元に戻る
    await page.evaluate((slug) => {
      location.hash = `#/${slug}/root`;
    }, app.slug);
    await expect(saveBtn(page)).toHaveCount(0);
    await expect(md).toHaveAttribute('aria-label', 'Markdown を保存');
  });

  test('狭い窓（360・375px）の deck のページ：上のバーに、「PowerPoint で保存」は出ない（メニューの中）・「HTML のソースを保存」もない。バーは、はみ出さず、1 行・押す場所は 24px 以上', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    await app.open(page);
    await openDeck(page, app);
    let h0 = 0;
    for (const w of [1360, 560, 420, 375, 360]) {
      await page.setViewportSize({ width: w, height: 800 });
      await expect(page.locator('#btn-save-html')).toBeVisible();
      await expect(page.locator('#btn-save-md')).toHaveCount(0);
      if (w <= 560) await expect(saveBtn(page)).toBeHidden();
      else await expect(saveBtn(page)).toBeVisible();
      const m = await page.locator('#top').evaluate((e) => {
        const r = e.getBoundingClientRect();
        const kids = [...e.querySelectorAll<HTMLElement>('button')]
          .filter((b) => b.offsetWidth > 0)
          .map((b) => b.getBoundingClientRect());
        return {
          h: Math.round(r.height),
          scroll: e.scrollWidth,
          client: e.clientWidth,
          over: Math.max(0, ...kids.map((k) => k.right - r.right)),
          small: kids.filter((k) => k.width < 24 || k.height < 24).length,
        };
      });
      if (!h0) h0 = m.h;
      expect(m.h, `窓 ${w}：1 行`).toBe(h0);
      expect(m.scroll, `窓 ${w}`).toBeLessThanOrEqual(m.client);
      expect(m.over, `窓 ${w}：右端`).toBeLessThanOrEqual(0.5);
      expect(m.small, `窓 ${w}：24px 未満の押す場所`).toBe(0);
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator('#btn-view').click();
    await expect(page.locator('#btn-pptx-menu')).toBeVisible();
  });

  test('狭い窓（375px）：上のバーに置かず、「表示」のメニューの中。そこから保存できる（メニューは閉じ・進み具合は、画面に出る）。広い窓では、メニューのほうは見えない', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app);
    // 広い窓：メニューの中のボタンは、見えない
    await page.locator('#btn-view').click();
    await expect(page.locator('#btn-pptx-menu')).toBeHidden();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(saveBtn(page)).toBeHidden();
    const bar = await page.locator('#top').evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
    expect(bar.scroll).toBeLessThanOrEqual(bar.client);
    await page.locator('#btn-view').click();
    const item = page.locator('#btn-pptx-menu');
    await expect(item).toBeVisible();
    await expect(item).toHaveText('PowerPoint で保存');
    await expect(page.locator('.viewpptx')).toHaveCount(1); // 選択はない：1 項目
    const ib = await item.boundingBox();
    expect(ib?.height).toBeGreaterThanOrEqual(24);
    await shot(page, 'menu-375-light');
    const saved = await saveAndUnzip(page, async () => {
      await item.click();
      await expect(page.locator('.viewpop')).toHaveCount(0); // メニューは閉じる
      await expect(progress(page)).toBeVisible();
      await expect(progress(page)).toContainText(/\d+ \/ 18 枚を作成中…/);
      const r = await progress(page).boundingBox();
      expect(r && r.x >= 0 && r.x + r.width <= 375).toBe(true); // はみ出さない
      await shot(page, 'progress-375-light');
    });
    expect(exists(saved, `ppt/slides/slide${RICH_N}.xml`)).toBe(true);
    await expect(progress(page)).toHaveCount(0);
    await shot(page, 'done-375-light');
  });
});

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

const mediaPng = (s: Saved, n: number): Png => readPng(media(s, n));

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

/** 矩形の中の画素が、周り（矩形の 2〜4px 外側の枠）の地の色と一致する割合。地の色＝外周で、いちばん多い色（量子化：8 刻み） */
function quiet(png: Png, b: Box, tol = 28, rings: readonly number[] = [3, 4]): { ratio: number; total: number } {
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
  for (const d of rings)
    for (let x = x0 - d; x <= x1 + d; x++) {
      ring(x, y0 - d);
      ring(x, y1 + d);
    }
  for (const d of rings)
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
  test.describe(`文字（テキストボックス）：${name}`, () => {
    test('文字が、テキストボックスに入る（95% 以上）・舞台の中・背景の画像には、その矩形に、文字のインクがない（98% 以上）。見ている文書は、変わらない。壊して確認：文字のある舞台では、③が落ちる', async ({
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
      const text = await saveAndUnzip(page, undefined, name.startsWith('RichDeck') ? 'real-text' : 'rich-text');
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
        const png = mediaPng(text, n);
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

      // 壊して確認：文字のある舞台（見ている枠のスクリーンショット）に、同じ矩形を当てると、③が落ちる（検査が、インクを見つけられる）
      let bad = 0;
      let all = 0;
      for (const n of [1, 3, 6, 12]) {
        await goTo(page, n, d.n);
        await page.mouse.move(2, 2);
        const shot$ = readPng(await articleFrame(page).screenshot());
        const k = shot$.width / 1920;
        for (const b of boxesOf(text, n)) {
          const q = quiet(shot$, { ...b, x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }, 28, [2, 3]);
          bad += (1 - q.ratio) * q.total;
          all += q.total;
        }
      }
      console.log(`[${name}] 文字のある舞台に、同じ矩形を当てた：無地の割合 ${((1 - bad / all) * 100).toFixed(1)}%`);
      expect(1 - bad / all, '文字のある舞台には、インクがある（検査が、インクを見つけられる）').toBeLessThan(0.9);
    });
  });
}

/** 文字の行が多いスライド（行の高さ 1px：800 行が、舞台の中に収まる）。`lines` 行の `p` */
const manyLines = (n: number, lines: number): string =>
  `  <section class="slide" id="m${n}" data-slide-id="m${n}" data-title="行が多い ${n} 枚目" style="background:#fff;display:block;padding:0"><h2>行が多い ${n}</h2>${'<p style="margin:0;font-size:4px;line-height:1px">あ</p>'.repeat(lines)}</section>\n`;

test('文字の行が 1 枚に 800 を超えるスライドは、保存しない（番号と題を言う：行の上限の案内つき）。ほかのスライドは、失敗に数えない', async ({
  page,
  app,
}) => {
  test.setTimeout(240_000);
  await app.open(page);
  await openDeck(page, app, deckOf(manyLines(1, 801), manyLines(2, 5)), 2);
  let downloads = 0;
  page.on('download', () => downloads++);
  await saveBtn(page).click();
  await expect(toastEl(page)).toContainText('PowerPoint を保存できませんでした', { timeout: 60_000 });
  const msg = (await toastEl(page).textContent()) ?? '';
  expect(msg).toContain('1「行が多い 1 枚目」');
  expect(msg).toContain('800 行');
  expect(msg).not.toContain('2「行が多い 2 枚目」');
  await expect(saveBtn(page)).toBeEnabled();
  expect(downloads).toBe(0);
});

test('文字の行が 1 枚にちょうど 800 のスライドは、保存できる（上限の内側）', async ({ page, app }) => {
  test.setTimeout(240_000);
  await app.open(page);
  await openDeck(page, app, deckOf(manyLines(1, 799), manyLines(2, 5)), 2); // 見出し 1 行 + 799 行 = 800 行
  const saved = await saveAndUnzip(page);
  expect(exists(saved, 'ppt/slides/slide2.xml')).toBe(true);
  expect(boxesOf(saved, 1)).toHaveLength(800);
});

// 目で確かめる用の撮影（`PPTX_SHOTS=<dir>` のときだけ：ダークの進み具合・エラー・狭い窓のメニュー）。見た目の確認で、assert は、最小
test.describe('画面の撮影（PPTX_SHOTS）', () => {
  test.skip(!SHOTS, 'PPTX_SHOTS が未指定');

  test('ダーク：進み具合・エラーのトースト（1360）・狭い窓（375）のメニュー・進み具合・エラー', async ({
    page,
    app,
  }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openDeck(page, app, SLOW_DECK, SLOW_N);
    await saveBtn(page).click();
    await expect(progress(page)).toBeVisible();
    await shot(page, 'progress-1360-dark');
    await page.getByRole('button', { name: 'PowerPoint の作成をやめる' }).click();
    await expect(toastEl(page)).toContainText('やめました');
    await shot(page, 'cancelled-1360-dark');
    await page.setViewportSize({ width: 375, height: 800 });
    await page.locator('#btn-view').click();
    await shot(page, 'menu-375-dark');
    await page.locator('#btn-pptx-menu').click();
    await expect(progress(page)).toBeVisible();
    await shot(page, 'progress-375-dark');
    await page.getByRole('button', { name: 'PowerPoint の作成をやめる' }).click();
    await expect(progress(page)).toHaveCount(0);
    // エラー（撮れないスライド）
    await app.addTopic('bad', '撮れないデッキ', '# 見出し');
    await openHtml(page, app, deckOf(SLIDE_1, SLIDE_2, SLIDE_HEAVY), 'bd', '撮れないデッキ');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await page.locator('#btn-view').click();
    await page.locator('#btn-pptx-menu').click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-375-dark');
    await page.setViewportSize({ width: 1360, height: 900 });
    await saveBtn(page).click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-1360-dark');
  });

  test('ライト：狭い窓（375）のエラー・取り消し', async ({ page, app }) => {
    test.setTimeout(240_000);
    await app.open(page);
    await openDeck(page, app, deckOf(SLIDE_1, SLIDE_2, SLIDE_HEAVY), 3);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.locator('#btn-view').click();
    await page.locator('#btn-pptx-menu').click();
    await expect(toastEl(page)).toContainText('保存できませんでした', { timeout: 60_000 });
    await shot(page, 'error-375-light');
  });
});

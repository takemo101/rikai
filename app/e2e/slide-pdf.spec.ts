// 「PDF で保存」（F76）の e2e：実際の Chrome・本物の隔離した枠（`/appframe/print`）。複雑な 18 枚のデッキ（`slide-export-samples.ts`）で、ボタン → 使い捨ての枠 → 書き出した HTML が枠の中で印刷の準備を終える → `window.print()` を呼ぶ。
// **実際の印刷の画面は、自動化できない**（ヘッドレスの Chrome の `print()` は、`beforeprint` のあと、何も返さない）：枠の中の `window.print` を、**`addInitScript` で差し替える**（枠の文書が作られる前に動く：**実行部〔本物のコード〕に、試験用の入口は作らない**。実行部は、`print` を、差し替えられたものとして持つ）。
// 差し替えた `print` は、その時点の枠の状態（`document.title`・`data-rk-deck`・スライド数・資料の JS が試した結果）と、枠が受け取った HTML を、親へ知らせる。
// **PDF そのものの確かめ**：枠が受け取った HTML を、別のページに `setContent` して、`page.pdf()`（`pdftotext`・`pdftoppm` で、ページ数・大きさ・文字・背景を確かめる）。同じ文書を、枠の窓で、`Emulation.setEmulatedMedia`（print）にして、印刷の CSS の効きも確かめる。
// 安全：資料の JS が、親に触れない・外へ通信できない・ポップアップ・移動・ダウンロード・`alert` ができない（敵対的な資料）／枠の `sandbox` は `allow-scripts allow-modals` だけ・ほかの枠は `allow-scripts` のまま・印刷が終われば枠は残らない／外への通信 0（fixtures が、どの試験の終わりにも確かめる）。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { download } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';
import { articleFrame, openHtml, openHtmlTopic } from './page-ui';
import { type Png, readPng } from './png';
import { RICH_DECK, RICH_N } from './slide-export-samples';

const SHOTS = process.env.PDF_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const tmpDirs: string[] = [];
test.afterAll(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-pdf-'));
  tmpDirs.push(d);
  return d;
};
const hasTool = (name: string): boolean => spawnSync('which', [name]).status === 0;

const pdfBtn = (page: Page) => page.locator('#btn-save-pdf');
const printFrames = (page: Page) => page.locator('iframe[data-rikai-print]');
const toastEl = (page: Page) => page.locator('#toast');
const opened = (page: Page) => page.locator('#pdf-opened');

/** 印刷の枠（`/appframe/print`）の窓 */
const printFrame = (page: Page) => {
  const f = page.frames().find((x) => x.url().endsWith('/appframe/print'));
  if (!f) throw new Error('印刷の枠がありません');
  return f;
};

type Mode = 'auto' | 'hold' | 'ignore';
interface Print {
  __e2e: 'print';
  title: string;
  deck: boolean;
  slides: number;
  ready: string;
  html: string;
  adv: Record<string, string> | null;
  href: string;
}
/**
 * `window.print` の差し替え（枠の文書が作られる前に動く）。`auto`：`beforeprint`・`afterprint` を出して返る（印刷の画面が、すぐ閉じた）／`hold`：`beforeprint` だけ（印刷の画面を、開いたまま）／`ignore`：何もしない（ブラウザが止めた）。
 * 枠の外（最上位の窓）では、枠から来た記録を `window.__prints` に溜める。
 */
async function recordPrint(page: Page, mode: Mode): Promise<void> {
  await page.addInitScript((m: Mode) => {
    const w = window as unknown as { __prints?: unknown[]; __adv?: Record<string, string> };
    if (location.pathname === '/appframe/print') {
      let html = '';
      addEventListener('message', (e) => {
        const d = e.data as { type?: string; html?: unknown } | null;
        if (d && d.type === 'print-doc' && typeof d.html === 'string') html = d.html;
      });
      window.print = () => {
        parent.postMessage(
          {
            __e2e: 'print',
            title: document.title,
            deck: document.documentElement.hasAttribute('data-rk-deck'),
            slides: document.querySelectorAll('section.slide').length,
            ready: document.readyState,
            html,
            adv: w.__adv ?? null,
            href: location.href,
          },
          '*',
        );
        if (m === 'ignore') return;
        dispatchEvent(new Event('beforeprint'));
        if (m === 'auto') dispatchEvent(new Event('afterprint'));
      };
    } else if (window === window.top) {
      w.__prints = [];
      addEventListener('message', (e) => {
        const d = e.data as { __e2e?: string } | null;
        if (d && d.__e2e === 'print') w.__prints?.push(d);
      });
    }
  }, mode);
}
const prints = (page: Page): Promise<Print[]> =>
  page.evaluate(() => (window as unknown as { __prints: unknown[] }).__prints) as Promise<Print[]>;
const lastPrint = async (page: Page): Promise<Print> => {
  await expect.poll(async () => (await prints(page)).length).toBeGreaterThan(0);
  return (await prints(page)).at(-1) as Print;
};

/** 枠の個数の最大を数える（押した直後から）：同時に 2 つにならないことの観測 */
const watchFrames = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __maxFrames: number };
    w.__maxFrames = 0;
    const count = () => {
      w.__maxFrames = Math.max(w.__maxFrames, document.querySelectorAll('iframe[data-rikai-print]').length);
    };
    new MutationObserver(count).observe(document.body, { childList: true, subtree: true });
  });
const maxFrames = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __maxFrames: number }).__maxFrames);

async function openDeck(page: Page, app: RikaiApp, html = RICH_DECK, slug = 'pp', title = 'PDF の見本'): Promise<void> {
  await app.open(page);
  await openHtml(page, app, html, slug, title);
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(pdfBtn(page)).toBeVisible();
}

/** PDF（バッファ）を調べる：ページ数・1 ページ目の大きさ（pt） */
function pdfInfo(pdf: Buffer): { pages: number; w: number; h: number } {
  const text = pdf.toString('latin1');
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  return {
    pages: (text.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length,
    w: Number(box?.[1]),
    h: Number(box?.[2]),
  };
}
/** 書き出した HTML を、別のページで開いて印刷した PDF（`preferCSSPageSize`：`@page` の 1920×1080 を使う）。色は、`printBackground` を、ここでは、切る：印刷の画面の「背景のグラフィック」が、チェックなしのとき */
async function printToPdf(
  page: Page,
  html: string,
  opts: { colorScheme?: 'light' | 'dark'; printBackground?: boolean } = {},
): Promise<Buffer> {
  const p = await page.context().newPage();
  try {
    await p.emulateMedia({ colorScheme: opts.colorScheme ?? 'light' });
    await p.setContent(html);
    await p.waitForFunction(() => document.documentElement.hasAttribute('data-rk-deck'));
    return await p.pdf({ preferCSSPageSize: true, printBackground: opts.printBackground ?? false });
  } finally {
    await p.close();
  }
}
/** PDF を PNG にする（`pdftoppm`）：ページ（1 始まり）の画像 */
function pdfPng(pdf: Buffer, pageNo: number, name: string, dpi = 24): { file: string; png: Png } {
  const dir = tmp();
  const file = path.join(dir, `${name}.pdf`);
  fs.writeFileSync(file, pdf);
  execFileSync('pdftoppm', [
    '-png',
    '-r',
    String(dpi),
    '-f',
    String(pageNo),
    '-l',
    String(pageNo),
    file,
    path.join(dir, name),
  ]);
  const out = fs.readdirSync(dir).find((f) => f.startsWith(`${name}-`) && f.endsWith('.png'));
  if (!out) throw new Error('PNG ができません');
  const png = path.join(dir, out);
  if (SHOTS) fs.copyFileSync(png, `${SHOTS}/${name}-p${pageNo}.png`);
  return { file: png, png: readPng(fs.readFileSync(png)) };
}

test.use({ reducedMotion: 'reduce' });

test.describe('「PDF で保存」', () => {
  test('スライドのあるページ（deck）だけに出る：Markdown・規約のない HTML には出ない。「HTML を保存」の隣・名前・説明・24px 以上', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await expect(pdfBtn(page)).toHaveCount(0); // Markdown（既定のトピック）
    await openHtml(page, app, '<!doctype html><title>図</title><h1>図解</h1><p>本文</p>', 'plain', '図解');
    await expect(page.locator('#btn-save-html')).toBeVisible();
    await expect(pdfBtn(page)).toHaveCount(0);
    await openDeck(page, app);
    const b = pdfBtn(page);
    await expect(b).toHaveAttribute('aria-label', 'PDF で保存');
    await expect(b).toHaveAttribute(
      'title',
      /送信先を「PDF に保存」にしてください（1 スライドが 1 ページ。文字は選べます。コメントは含みません）/,
    );
    const box = await b.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);
    const html = await page.locator('#btn-save-html').boundingBox();
    expect(box?.x).toBeGreaterThan((html?.x ?? 0) + (html?.width ?? 0) - 1); // 「HTML を保存」の右隣
    expect(Math.abs((box?.y ?? 0) - (html?.y ?? 99))).toBeLessThan(2);
    await shot(page, 'button-light');
    // 別のページ（規約のない HTML）へ戻ると、消える
    await page.evaluate(() => {
      location.hash = '#/plain/root';
    });
    await expect(pdfBtn(page)).toHaveCount(0);
  });

  test('比べる画面（版を並べる）では出ない', async ({ page, app }) => {
    await app.open(page);
    await openHtmlTopic(page, app, RICH_DECK.replace('複雑なデッキ', '版 1'), 'cmp', '比較');
    await app.apply(
      { revisions: [{ page: 'root', html: RICH_DECK.replace('複雑なデッキ', '版 2') }] },
      { topic: 'cmp' },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(pdfBtn(page)).toBeVisible();
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(pdfBtn(page)).toHaveCount(0);
  });

  test('押す（印刷の画面がすぐ閉じる）：枠は、隔離（sandbox は `allow-scripts allow-modals` だけ）・画面の外。印刷の時点で、書き出しの文書が整い（`<title>`・スライドの実行部・18 枚）、終われば、枠は消え、ボタンが戻る。2 回押しても、枠は 1 つ', async ({
    page,
    app,
  }) => {
    await recordPrint(page, 'auto');
    await openDeck(page, app);
    await watchFrames(page);
    const seen: string[] = [];
    page.on('framenavigated', (f) => seen.push(f.url()));
    await page.evaluate(() => {
      const b = document.getElementById('btn-save-pdf') as HTMLButtonElement;
      b.click();
      b.click(); // 同じ入口から、続けて押しても
    });
    const p = await lastPrint(page);
    expect(p.title).toBe('pp-v1'); // `<トピック>-v<版>`（root のページ：ページ名は省く）：印刷の画面の、既定のファイル名
    expect(p.deck).toBe(true); // 資料の実行部が動いた（印刷の CSS は、`html[data-rk-deck]` の下）
    expect(p.slides).toBe(RICH_N);
    expect(p.ready).toBe('complete'); // 読み込みが終わってから、印刷
    expect(p.href).toMatch(/\/appframe\/print$/);
    await expect(printFrames(page)).toHaveCount(0); // `afterprint` で片付いた
    await expect(pdfBtn(page)).toBeEnabled();
    await expect(pdfBtn(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(opened(page)).toHaveCount(0);
    expect(await maxFrames(page)).toBe(1);
    expect((await prints(page)).length).toBe(1); // 印刷は 1 回だけ
    await expect(toastEl(page)).not.toHaveClass(/show|err/);
    // もう一度押せる
    await pdfBtn(page).click();
    await expect.poll(async () => (await prints(page)).length).toBe(2);
    await expect(printFrames(page)).toHaveCount(0);
  });

  test('印刷の画面を開いたまま（`afterprint` なし）：枠は残り、札が出る・ボタンは押せない。枠の属性は、隔離のまま。ほかの枠の sandbox は変わらない。「閉じる」で、枠が消える', async ({
    page,
    app,
  }) => {
    await recordPrint(page, 'hold');
    await openDeck(page, app);
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible();
    await expect(opened(page)).toHaveAttribute('role', 'status');
    await expect(opened(page)).toContainText('印刷の画面を開きました。送信先を「PDF に保存」にしてください');
    await expect(pdfBtn(page)).toBeDisabled();
    await shot(page, 'opened-light');
    // 枠：隔離・画面の外・フォーカスされない・読み上げられない
    const f = printFrames(page);
    await expect(f).toHaveCount(1);
    await expect(f).toHaveAttribute('sandbox', 'allow-scripts allow-modals');
    await expect(f).not.toHaveAttribute('srcdoc', /.*/);
    await expect(f).toHaveAttribute('aria-hidden', 'true');
    await expect(f).toHaveAttribute('tabindex', '-1');
    const rect = await f.evaluate((e) => e.getBoundingClientRect().right);
    expect(rect).toBeLessThan(0); // 画面の外（左）
    // ほかの枠（本文の枠）の sandbox は、`allow-scripts` だけのまま
    const others = await page
      .locator('iframe:not([data-rikai-print])')
      .evaluateAll((l) => l.map((e) => e.getAttribute('sandbox')));
    expect(others.length).toBeGreaterThan(0);
    for (const s of others) expect(s).toBe('allow-scripts');
    // 枠の中は、オリジンのない文書（`allow-same-origin` なし）：自分の `origin` が `null`・`localStorage` に触れない
    const iso = await printFrame(page).evaluate(() => {
      let ls = 'ok';
      try {
        localStorage.length;
      } catch (e) {
        ls = (e as Error).name;
      }
      let par = 'ok';
      try {
        parent.document.title;
      } catch (e) {
        par = (e as Error).name;
      }
      return { origin: String(location.origin === 'null' ? 'null' : window.origin), ls, par };
    });
    expect(iso).toEqual({ origin: 'null', ls: 'SecurityError', par: 'SecurityError' });
    // 札の「閉じる」
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
    await expect(opened(page)).toHaveCount(0);
    await expect(pdfBtn(page)).toBeEnabled();
    await expect(toastEl(page)).not.toHaveClass(/err/);
  });

  test('ブラウザが印刷を止めた（`print()` が何もしない）：10 秒で、枠を片付け、エラーのトースト（書き出した HTML を、ブラウザの印刷で）', async ({
    page,
    app,
  }) => {
    test.setTimeout(60_000);
    await recordPrint(page, 'ignore');
    await openDeck(page, app);
    await pdfBtn(page).click();
    await expect(printFrames(page)).toHaveCount(1);
    await expect(pdfBtn(page)).toBeDisabled();
    await expect(toastEl(page)).toContainText(
      '印刷の画面を開けませんでした。ブラウザの印刷（Ctrl／⌘+P）を、書き出した HTML で、お使いください',
      { timeout: 20_000 },
    );
    await expect(toastEl(page)).toHaveClass(/err/);
    await expect(printFrames(page)).toHaveCount(0);
    await expect(pdfBtn(page)).toBeEnabled();
    await shot(page, 'blocked-toast-light');
  });

  test('本物の `print()`（差し替えなし）：枠の中の実行部が、`allow-modals` つきの枠から、実際に `beforeprint` まで進める（印刷の画面を開いた：札が出る）', async ({
    page,
    app,
  }) => {
    await openDeck(page, app);
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible({ timeout: 15_000 });
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
  });

  test('PDF（枠が受け取った HTML を、`page.pdf()`）：ページ数＝スライド数・1 ページ 1920×1080px（1440×810pt）・文字は選べる（`pdftotext`）・操作帯・外観ボタン・解説は出ない', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    test.skip(!hasTool('pdftotext') || !hasTool('pdftoppm'), 'poppler がありません');
    await recordPrint(page, 'auto');
    await openDeck(page, app);
    await pdfBtn(page).click();
    const { html } = await lastPrint(page);
    const pdf = await printToPdf(page, html);
    if (SHOTS) fs.writeFileSync(`${SHOTS}/rich.pdf`, pdf);
    const info = pdfInfo(pdf);
    expect(info.pages).toBe(RICH_N);
    expect(info.w).toBeCloseTo(1440, 0);
    expect(info.h).toBeCloseTo(810, 0);
    const file = path.join(tmp(), 'rich.pdf');
    fs.writeFileSync(file, pdf);
    // 文字は、選べる・検索できる（画像でない）：`pdftotext`（空白は、読み順の違いで揺れるので、除いて比べる）
    const text = execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, '');
    for (const n of [1, 7, 18]) expect(text).toContain(`${n}枚目の見出し：主張の文`);
    expect(text).toContain('第7章');
    expect(text).not.toContain('全部を縦に並べる'); // 操作帯
    expect(text).not.toContain('解説（AIの補足）');
    expect(text).not.toContain('つまずきやすい所'); // 解説（`aside.notes`）の本文
    // 先頭の 3 ページを、画像にして見る（1 ページ目：幅 1920px → 24dpi で 480px）
    for (const n of [1, 2, 3]) {
      const { png } = pdfPng(pdf, n, 'rich');
      expect(png.width).toBe(480);
      expect(png.height).toBe(270);
    }
    // ダーク（OS）でも、書き出しは、同じ 18 ページ
    const dark = await printToPdf(page, html, { colorScheme: 'dark' });
    expect(pdfInfo(dark).pages).toBe(RICH_N);
    if (SHOTS) pdfPng(dark, 1, 'rich-dark');
  });

  test('背景の色：印刷の画面の「背景のグラフィック」が、チェックなし（`printBackground: false`）でも、スライドの背景色が出る（`print-color-adjust: exact`）', async ({
    page,
    app,
  }) => {
    test.setTimeout(120_000);
    test.skip(!hasTool('pdftoppm'), 'poppler がありません');
    const colors = ['#cc3333', '#33aa66', '#3366cc'];
    const deck = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>色</title><style>body{margin:0}section.slide{width:1920px;height:1080px;box-sizing:border-box;padding:96px;font:72px/1.4 sans-serif;color:#fff}</style></head><body>${colors
      .map((c, i) => `<section class="slide" id="c${i}" style="background:${c}"><h2>色 ${i + 1}</h2></section>`)
      .join('')}</body></html>`;
    await recordPrint(page, 'auto');
    await openDeck(page, app, deck, 'col', '色の見本');
    await pdfBtn(page).click();
    const { html } = await lastPrint(page);
    const pdf = await printToPdf(page, html, { printBackground: false });
    expect(pdfInfo(pdf).pages).toBe(3);
    colors.forEach((c, i) => {
      const { png } = pdfPng(pdf, i + 1, 'color');
      const [r, g, b] = png.pixel(5, 5);
      const want = [1, 3, 5].map((k) => Number.parseInt(c.slice(k, k + 2), 16));
      expect([r, g, b].map((v, k) => Math.abs(v - (want[k] ?? 0)) < 12)).toEqual([true, true, true]);
    });
    // 差を確かめる：同じ HTML から `print-color-adjust` の規則を消すと、背景は出ない（白）
    const noAdjust = html.replace(/-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important/g, '');
    expect(noAdjust).not.toBe(html);
    const plain = await printToPdf(page, noAdjust, { printBackground: false });
    const [r, g, b] = pdfPng(plain, 1, 'color-off').png.pixel(5, 5);
    expect([r, g, b]).toEqual([255, 255, 255]);
  });

  test('枠の中の印刷の CSS（`Emulation.setEmulatedMedia` で print）：すべてのスライドが 1920×1080 で出て、操作帯・外観ボタン・解説は出ない（枠の窓の中で確かめる）', async ({
    page,
    app,
  }) => {
    await recordPrint(page, 'hold');
    await openDeck(page, app);
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible();
    const frame = printFrame(page);
    const cdp = await page.context().newCDPSession(frame);
    await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
    const r = await frame.evaluate(() => {
      const slides = [...document.querySelectorAll('section.slide')];
      const shown = (sel: string): boolean => {
        const e = document.querySelector(sel);
        return !!e && getComputedStyle(e).display !== 'none';
      };
      return {
        print: matchMedia('print').matches,
        sizes: slides.map((e) => [
          Math.round(e.getBoundingClientRect().width),
          Math.round(e.getBoundingClientRect().height),
        ]),
        bar: shown('#rk-deck-bar'),
        theme: shown('#rk-theme'),
        notes: shown('aside.notes'),
        adjust: getComputedStyle(slides[0] as Element).getPropertyValue('print-color-adjust'),
        // 資料自身のレイアウト（縦の flex・`gap`・`justify-content`）が、そのまま効く：印刷の CSS が、`display` を、上書きしない
        displays: slides.map((e) => getComputedStyle(e).display),
        centered: getComputedStyle(slides[0] as Element).justifyContent,
        gap: getComputedStyle(slides[0] as Element).rowGap,
      };
    });
    expect(r.print).toBe(true);
    expect(r.sizes).toHaveLength(RICH_N);
    for (const s of r.sizes) expect(s).toEqual([1920, 1080]);
    expect(r.bar).toBe(false);
    expect(r.theme).toBe(false);
    expect(r.notes).toBe(false);
    expect(r.adjust).toBe('exact');
    expect(new Set(r.displays)).toEqual(new Set(['flex']));
    expect(r.centered).toBe('center'); // 1 枚目は `.mid`
    expect(r.gap).toBe('32px');
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
  });

  test('敵対的な資料（本物の `print()`・差し替えなし）：資料の JS は、枠で一切動かない。マーカー・子 `iframe` の `alert`・知らせの偽造・`Promise` の差し替え・`on*`・`javascript:`・SVG の `<script>`・`noscript`・`meta refresh` の、どれも、何も起こさない。枠は、印刷の画面が閉じるまで、残る', async ({
    page,
    app,
    context,
  }) => {
    test.setTimeout(90_000);
    const evil = `<!doctype html><html onload="window.__x=1"><head><meta charset="utf-8"><title>敵</title><style>body{margin:0}section.slide{width:1920px;height:1080px}</style>
<meta http-equiv="refresh" content="0;url=http://127.0.0.1:1/refresh">
<script>
(function () {
  window.__x = 1;
  function t(f) { try { f(); } catch (e) {} }
  t(function () { parent.postMessage({ marker: 'head-script' }, '*'); });
  t(function () { parent.postMessage({ __rikai: 1, type: 'print-begin' }, '*'); parent.postMessage({ __rikai: 1, type: 'print-end' }, '*'); parent.postMessage({ __rikai: 1, type: 'print-returned' }, '*'); });
  t(function () { Promise.prototype.then = function () { return this; }; });
  t(function () {
    var f = document.createElement('iframe'); f.srcdoc = '<script>alert("child-srcdoc")<\\/script>'; document.documentElement.append(f);
    var g = document.createElement('iframe'); document.documentElement.append(g);
    setInterval(function () { t(function () { g.contentWindow.alert('child-blank'); }); }, 0);
  });
  document.title = 'pwned';
  setInterval(function () { alert('own'); confirm('own'); }, 0);
})();
</script>
<script type="module">window.__x = 2; parent.postMessage({ marker: 'module' }, '*');</script>
<script id="rk-deck">window.__x = 3; parent.postMessage({ marker: 'claims-our-id' }, '*');</script>
<script type="application/json" id="d">{"a":1}</script>
</head>
<body onload="window.__x = 4; parent.postMessage({ marker: 'body-onload' }, '*')">
<section class="slide" onclick="alert(1)" style="background:#fff"><h2>一</h2>
 <img src="x" onerror="window.__x = 5; parent.postMessage({ marker: 'onerror' }, '*')">
 <a href="javascript:parent.postMessage({marker:'js-url'},'*')">link</a>
 <svg onload="parent.postMessage({marker:'svg-onload'},'*')" viewBox="0 0 10 10"><script>parent.postMessage({ marker: 'svg-script' }, '*')</script><foreignObject><div onclick="1">中<script>parent.postMessage({ marker: 'fo-script' }, '*')</script></div></foreignObject></svg>
 <noscript><p title="</noscript><img src=x onerror=parent.postMessage({marker:'noscript'},'*')>">x</p></noscript>
 <iframe srcdoc="<script>parent.postMessage({marker:'iframe'},'*')</script>"></iframe>
 <form action="http://127.0.0.1:1/form"><button formaction="javascript:parent.postMessage({marker:'formaction'},'*')">送る</button></form>
</section><section class="slide" style="background:#eee"><h2>二</h2></section></body></html>`;
    const dialogs: string[] = [];
    const popups: string[] = [];
    const downloads: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.type());
      void d.dismiss();
    });
    context.on('page', (p) => popups.push(p.url()));
    page.on('download', (d) => downloads.push(d.suggestedFilename()));
    // 枠から出た要求（枠の文書自身を除く）：画像 `<img src=x>` は、CSP（`img-src data:`）が止める（要求は、記録されても、サーバーは、応えない）
    const fromPrintFrame: string[] = [];
    const answered: string[] = [];
    const inPrintFrame = (r: { frame(): { url(): string }; url(): string }): boolean => {
      try {
        return r.frame().url().endsWith('/appframe/print') && !r.url().endsWith('/appframe/print');
      } catch {
        return false;
      }
    };
    page.on('request', (r) => {
      if (inPrintFrame(r)) fromPrintFrame.push(r.url());
    });
    page.on('response', (r) => {
      if (inPrintFrame(r.request())) answered.push(r.url());
    });
    await page.addInitScript(() => {
      if (window !== window.top) return;
      const w = window as unknown as { __msgs: string[] };
      w.__msgs = [];
      // 印刷の枠の窓から来たものだけを記録する（資料は、画面の本文の枠でも動く：そちらは、この試験の対象外）
      addEventListener('message', (e) => {
        const fromPrint = [...document.querySelectorAll('iframe[data-rikai-print]')].some(
          (f) => (f as HTMLIFrameElement).contentWindow === e.source,
        );
        if (!fromPrint) return;
        try {
          w.__msgs.push(JSON.stringify(e.data));
        } catch {}
      });
    });
    // 資料は、画面の本文の枠（`allow-scripts` だけ）でも動く：敵対的な資料は、枠の橋を壊すので、橋を待たずに開く（この試験は、印刷の枠を見る）
    await app.open(page);
    await openHtmlTopic(page, app, evil, 'evil', '敵対');
    await expect(pdfBtn(page)).toBeVisible();
    const url0 = page.url();
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible({ timeout: 15_000 }); // 本物の `beforeprint`（ヘッドレスの `print()` は、そのあと返らない）
    await page.waitForTimeout(1500); // 資料の `setInterval` が、もし動くなら、何十回も走る時間
    const inside = await printFrame(page).evaluate(() => ({
      x: (window as unknown as { __x?: number }).__x ?? null,
      title: document.title,
      scripts: [...document.querySelectorAll('script')].map((s) => s.attributes.length),
      handlers: [...document.querySelectorAll('*')].filter((e) => e.getAttributeNames().some((n) => /^on/i.test(n)))
        .length,
      iframes: document.querySelectorAll('iframe,object,embed,noscript,template').length,
      slides: document.querySelectorAll('section.slide').length,
      alertIsNative: /\[native code\]/.test(String(window.alert)),
      ours: document.querySelectorAll('[id="rk-deck"]').length,
    }));
    expect(inside.x).toBeNull(); // 資料の `window.__x` は、立たない
    expect(inside.title).toBe('evil-v1'); // 資料の `document.title = 'pwned'` は、動かない（こちらの `<title>`）
    expect(inside.scripts).toEqual([0]); // スクリプトは、こちらの実行部（属性なし）の 1 つだけ
    expect(inside.handlers).toBe(0);
    expect(inside.iframes).toBe(0);
    expect(inside.slides).toBe(2); // スライドの内容は、残る
    expect(inside.alertIsNative).toBe(false); // こちらの実行部が、無効にしたまま
    expect(inside.ours).toBe(1); // `rk-deck` の `id` を持つのは、こちらの `<style>` だけ
    const msgs = await page.evaluate(() => (window as unknown as { __msgs: string[] }).__msgs);
    expect(msgs.filter((m) => m.includes('marker'))).toEqual([]); // 資料の知らせは、印刷の枠からは、1 つも、親に届かない
    expect(msgs.length).toBeGreaterThan(0); // 記録は、動いている（こちらの実行部の知らせは、届く）
    for (const m of msgs) expect(m).toMatch(/"type":"print-(ready|call|begin|returned)"/); // 本物の知らせだけ（`print-end` は、偽でも本物でも、届かない：ヘッドレスの `print()` は、返らない）
    expect(dialogs).toEqual([]); // `alert`・`confirm`：直接も、子 `iframe` からも、出ない
    expect(popups).toEqual([]);
    expect(downloads).toEqual([]);
    expect(page.url()).toBe(url0);
    expect(answered).toEqual([]); // サーバーまで届いた要求は、ない（外へ・同じオリジンへ、出ていない）
    expect(fromPrintFrame.filter((u) => !u.endsWith('/appframe/x'))).toEqual([]); // 記録されるのは、CSP が止めた `<img src=x>` だけ
    // 偽の `print-end` が、枠を、片付けていない：枠も札も、残っている（資料が、枠の寿命を決められない）
    await expect(printFrames(page)).toHaveCount(1);
    await expect(opened(page)).toBeVisible();
    await shot(page, 'evil-opened');
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(dialogs).toEqual([]);
    expect(app.external).toEqual([]);
  });

  test('資料のスクリプトを取り除いても、スライドの見た目は同じ：スクリプトのない 18 枚のデッキは、「HTML を保存」の書き出し（資料のスクリプトを含む）と、ページ数・画素が一致。見た目に関わらないスクリプトを足しても、同じ（知らせは出る）', async ({
    page,
    app,
  }) => {
    test.setTimeout(180_000);
    test.skip(!hasTool('pdftoppm'), 'poppler がありません');
    const quiet = RICH_DECK.replace(
      '</body>',
      '<script>document.body.dataset.ready = "1"; window.__n = 0;</script></body>',
    );
    await recordPrint(page, 'auto');
    await app.open(page);
    for (const [src, slug, notice] of [
      [RICH_DECK, 'same1', false],
      [quiet, 'same2', true],
    ] as const) {
      await openHtml(page, app, src, slug, '同じ見た目');
      await expect(pdfBtn(page)).toBeVisible();
      const before = (await prints(page)).length;
      await pdfBtn(page).click();
      await expect.poll(async () => (await prints(page)).length).toBe(before + 1);
      const printed = (await prints(page)).at(-1) as Print;
      if (notice) await expect(toastEl(page)).toContainText('資料のスクリプトは、印刷では動かしません');
      else await expect(toastEl(page)).not.toContainText('資料のスクリプトは');
      const saved = await download(page);
      const a = await printToPdf(page, saved.html); // 「HTML を保存」の書き出し（資料のスクリプトが、動く）
      const b = await printToPdf(page, printed.html); // 印刷の枠に渡したもの（取り除いたあと）
      expect(pdfInfo(b).pages).toBe(pdfInfo(a).pages);
      expect(pdfInfo(b).pages).toBe(RICH_N);
      for (const n of [1, 2, 3, 12]) {
        const pa = pdfPng(a, n, `cmp-a-${slug}`).png;
        const pb = pdfPng(b, n, `cmp-b-${slug}`).png;
        expect([pb.width, pb.height]).toEqual([pa.width, pa.height]);
        let diff = 0;
        for (let y = 0; y < pa.height; y++)
          for (let x = 0; x < pa.width; x++)
            if (pa.pixel(x, y).some((v, k) => Math.abs(v - (pb.pixel(x, y)[k] ?? 0)) > 2)) diff++;
        expect(diff, `${slug} p${n}`).toBe(0);
      }
      if (hasTool('pdftotext')) {
        const file = path.join(tmp(), 'b.pdf');
        fs.writeFileSync(file, b);
        const text = execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, '');
        expect(text).toContain('7枚目の見出し：主張の文');
      }
    }
  });

  test('JavaScript で内容を描く資料：スライドの枠（`section.slide`）は静的でも、中身を JS で入れていると、PDF の該当部分は空になる。印刷の前に、知らせる（トースト・札）', async ({
    page,
    app,
  }) => {
    test.skip(!hasTool('pdftotext'), 'poppler がありません');
    const drawn = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>描く</title><style>body{margin:0}section.slide{width:1920px;height:1080px;font:72px sans-serif;padding:96px;box-sizing:border-box}</style></head><body><section class="slide"><h2>静的な見出し</h2><div id="a"></div></section><section class="slide"><div id="b"></div></section><script>document.getElementById('a').textContent='JSで描いた文字ＡＡＡ';document.getElementById('b').textContent='JSで描いた文字ＢＢＢ';</script></body></html>`;
    await recordPrint(page, 'hold');
    await openDeck(page, app, drawn, 'drawn', '描く資料');
    await pdfBtn(page).click();
    await expect(toastEl(page)).toContainText(
      '資料のスクリプトは、印刷では動かしません。JavaScript で描いた部分は、PDF に出ないことがあります',
    );
    await expect(toastEl(page)).not.toHaveClass(/err/);
    await expect(opened(page)).toContainText('（資料のスクリプトは、動かしていません）');
    await shot(page, 'scripts-notice');
    const { html } = await lastPrint(page);
    const pdf = await printToPdf(page, html);
    const file = path.join(tmp(), 'drawn.pdf');
    fs.writeFileSync(file, pdf);
    const text = execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, '');
    expect(text).toContain('静的な見出し');
    expect(text).not.toContain('JSで描いた文字');
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
  });

  test('狭い窓（375px）：上のバーには出ず、「表示」のメニューの中のボタンになる。押すと、メニューが閉じて、印刷が始まる（ダーク）', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await recordPrint(page, 'hold');
    await app.open(page);
    await openHtml(page, app, RICH_DECK, 'pp', 'PDF の見本');
    await expect(pdfBtn(page)).toBeHidden(); // 上のバーでは、隠れる（CSS）
    await page.locator('#btn-view').click();
    const item = page.locator('#btn-pdf-menu');
    await expect(item).toBeVisible();
    await expect(item).toHaveText('PDF で保存');
    const box = await item.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(24);
    await shot(page, 'menu-375-dark');
    await item.click();
    await expect(page.locator('.viewpop')).toHaveCount(0);
    await expect(opened(page)).toBeVisible();
    await shot(page, 'opened-375-dark');
    const bar = await opened(page).boundingBox();
    expect(bar?.x).toBeGreaterThanOrEqual(0);
    expect((bar?.x ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual(375);
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
  });

  test('ダーク（1360px）：ボタン・札・エラーのトーストが読める（スクリーンショットで確かめる）', async ({
    page,
    app,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await recordPrint(page, 'hold');
    await openDeck(page, app);
    await shot(page, 'button-dark');
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible();
    await shot(page, 'opened-dark');
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
    expect(await articleFrame(page).count()).toBe(1);
  });

  test('OS がダークでも、印刷の間は、ライト（PDF は白地）：印刷の枠の外観は、印刷の画面が開く時点で `light`（画面の外観は、変わらない）', async ({
    page,
    app,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await recordPrint(page, 'hold');
    await openDeck(page, app);
    await pdfBtn(page).click();
    await expect(opened(page)).toBeVisible();
    const frame = printFrame(page);
    expect(await frame.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
    expect(await frame.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe('rgb(0, 0, 0)');
    expect(await frame.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true); // OS はダークのまま（外観のスクリプトは、ダークを選んだ）
    await opened(page).getByRole('button', { name: '印刷の画面の案内を閉じる' }).click();
    await expect(printFrames(page)).toHaveCount(0);
  });
});

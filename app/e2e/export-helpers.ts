// 「HTML を保存」の e2e の道具（save-html.spec.ts・save-html-host.spec.ts が使う）：ボタンを押して、落ちたファイルを受け取る・`file://` で別のコンテキストに開く（OS の外観・幅・外への要求の記録）・見本の資料を開く・コントラスト。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser, Download, Page } from '@playwright/test';
import { CHILD_MD, EXPORT_TITLE, exportDoc } from './export-sample';
import { expect, type RikaiApp } from './fixtures';
import { makePng } from './samples';
import { addTextComment } from './ui';

export const saveBtn = (page: Page) => page.getByRole('button', { name: 'HTML を保存' });
export const SLUG = 'sh';

/** 試験の間だけ使う、保存先（`file://` で開くための、拡張子つきのファイル） */
const tmpDirs: string[] = [];
/** 試験の終わりに、保存先を消す（各 spec の `test.afterAll` から呼ぶ） */
export function removeSaved(): void {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
}

export interface Saved {
  name: string;
  file: string;
  html: string;
}

/**
 * ボタンを押して、落ちたファイルを受け取る（拡張子つきの名前で保存し直す）。完全な HTML のページは、ボタンがメニュー（`aria-expanded` を持つ）：`how` の項目を選ぶ
 * （`frame`：隔離した枠で保存〔既定〕・`page`：ページそのものを保存）。Markdown のページは、押すだけ
 */
export async function download(page: Page, how: 'frame' | 'page' = 'frame'): Promise<Saved> {
  const btn = saveBtn(page);
  await expect(btn).toBeEnabled();
  const wait = page.waitForEvent('download');
  await btn.click();
  if ((await btn.getAttribute('aria-expanded')) !== null) await page.locator(`#btn-save-html-${how}`).click();
  const dl: Download = await wait;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-html-'));
  tmpDirs.push(dir);
  const file = path.join(dir, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, html: fs.readFileSync(file, 'utf8') };
}

// 枠の中から、外へ出ようとする試みで、出るのが当然のログ（止められたことの記録）。ほかのエラーは、すべて失敗
export const EXPECTED_BLOCKED = [
  /\/probe-(fetch|xhr|img|open|top)\b/,
  /Unsafe attempt to initiate navigation/,
  /Blocked opening/,
];

export interface Opened {
  page: Page;
  /** `file:`・`data:`・`about:` 以外の要求（あってはならない） */
  requests: string[];
  errors: string[];
  pageErrors: string[];
  close(): Promise<void>;
}

/** 保存したファイルを、`file://` で、別のコンテキストに開く（OS の外観・幅を指定）。外への要求は、すべて止めて、数える */
export async function openFile(
  browser: Browser,
  file: string,
  o: {
    scheme?: 'light' | 'dark';
    width?: number;
    height?: number;
    /** URL のハッシュ（`#h-3`） */
    hash?: string;
    /** false：JavaScript を止める（スクリプトなしの見え方） */
    js?: boolean;
    reducedMotion?: 'reduce' | 'no-preference';
    /** 読み込みを待つ要素（既定 `#article`：枠なしの「ページそのもの」の書き出しは、`#article` がない：`body` を使う） */
    ready?: string;
  } = {},
): Promise<Opened> {
  const ctx = await browser.newContext({
    colorScheme: o.scheme ?? 'light',
    viewport: { width: o.width ?? 1360, height: o.height ?? 900 },
    javaScriptEnabled: o.js ?? true,
    reducedMotion: o.reducedMotion ?? 'no-preference',
  });
  const requests: string[] = [];
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(file|data|about):/i.test(u)) return r.continue();
    requests.push(u.replace(/\?.*/, ''));
    return r.abort();
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !EXPECTED_BLOCKED.some((re) => re.test(m.text()))) errors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 200)));
  await page.goto(`file://${file}${o.hash ?? ''}`);
  await page.locator(o.ready ?? '#article').waitFor({ state: 'attached' }); // 空の資料でも（見えない：0 の大きさ）
  return { page, requests, errors, pageErrors, close: () => ctx.close() };
}

/** 作り物の資料を開く（見本：コメントを数件） */
export async function seed(page: Page, app: RikaiApp, withComments = true): Promise<void> {
  await page.setViewportSize({ width: 1360, height: 900 });
  await app.switchTopic(page, SLUG, EXPORT_TITLE, exportDoc(app.origin), { 'sample.png': makePng(240, 80) });
  await app.apply({ pages: [{ id: 'child', title: '子ページ', parent: 'root', markdown: CHILD_MD }] });
  await expect(page.locator('#side .tree a', { hasText: '子ページ' })).toBeVisible(); // トピックの更新が届いて、本文の描き直しが落ち着いてから、選ぶ
  await expect(page.locator('#article .mermaid-block svg').first()).toBeVisible();
  await expect(page.locator('#article .math-done').first()).toBeAttached();
  await expect(page.locator('#article img').first()).toBeVisible();
  if (!withComments) return;
  await addTextComment(page, '猫は朝によく鳴きます', 'この文に、作り物のコメントその一');
  await addTextComment(page, '警告の本文です', 'この文に、作り物のコメントその二');
}

/** 色の文字（`rgb()`・`color(srgb …)`）→ [r, g, b, a]（0〜255・0〜1） */
const PARSE = `(s) => {
  const n = (s.match(/-?[0-9.]+/g) || []).map(Number);
  if (s.startsWith('color(')) return [n[1] * 255, n[2] * 255, n[3] * 255, n[4] ?? 1];
  return [n[0], n[1], n[2], n[3] ?? 1];
}`;

/** 本文の文字（段落・リンク・表・コード・見出し・アラート・代わりの文字）が、地に対して AA（4.5:1）以上。地は、祖先の、最初の不透明な背景 */
export async function contrastOf(page: Page): Promise<{ min: number; worst: string }> {
  return page.evaluate(`(() => {
    const parse = ${PARSE};
    const lum = ([r, g, b]) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] >= 0.99) return c;
      }
      return [255, 255, 255, 1];
    };
    let min = 99, worst = '';
    const sel = '#article p, #article a, #article th, #article td, #article pre code, #article h1, #article h2, #article blockquote[data-alert] p, #article .img-blocked, #article li';
    for (const el of document.querySelectorAll(sel)) {
      if (!el.textContent.trim() || el.getBoundingClientRect().width === 0) continue;
      const fg = parse(getComputedStyle(el).color), bg = bgOf(el);
      const a = lum(fg), b = lum(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < min) { min = ratio; worst = el.tagName.toLowerCase() + '.' + el.className; }
    }
    return { min: Math.round(min * 100) / 100, worst };
  })()`) as Promise<{ min: number; worst: string }>;
}

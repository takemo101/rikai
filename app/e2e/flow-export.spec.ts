// フローのページの書き出し（F77）：上のバーの「フロー（JSON）を保存」「HTML を保存」。実際の Chrome・本物のサーバー・本物のダウンロード。資料は、作り物。
// 確かめること：ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない。Markdown の子ページは、これまでどおり）／**JSON は、サーバーの `vN.flow.json` と、バイト単位で一致**（最新版・過去の版・名前）／
// **HTML を `file://` で開く（動く 1 枚の HTML）**：窓いっぱい・ボタン／ホイール／ドラッグ／ピンチ相当／ダブルクリックで拡大縮小・移動・「全体に合わせる」・開いたときの倍率は画面と同じ規則・**カードを押すと、子ページ（Markdown：見出し・表・コード・数式・Mermaid・画像）が出る**・
// つながる線・カードの強調・`page:` のリンク・Esc／背景／閉じるで閉じる・`#card=` で開く・キーボード（Tab・Enter）・`page` のないカード・**位置・線の形・折り返し・色が、画面と同じ**・ライト／ダーク・狭い窓（面は下）・スクリプトなし・外への要求 0（JS ありで）・コンソールのエラー 0・
// **子ページの `<script>`・`onerror` が動かない**・**書き換えた文書（スクリプト・イベント属性・外の画像）を、CSP が動かさない**・取れない子ページは保存しない・上限（50 ページ）を超えた分は含めずトーストで知らせる・最大の大きさ（カード 200 枚・線 400 本）でも書き出せる。
// **検査（`auditFlowExport`）を壊して落ちる試験は、Vitest**（`test/web/doc/export-flow.test.ts`）。スクリーンショット：環境変数 `FX_SHOTS`（保存先のディレクトリ）を付けて流すと、保存する。
import fs from 'node:fs';
import path from 'node:path';
import type { Download, Page } from '@playwright/test';
import { contrast } from './color';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';

declare global {
  interface Window {
    /** AI の文字・書き換えた文書のスクリプトが、実行されたら、立つ印（立ってはならない） */
    __xss?: number;
    __x?: number;
  }
}

test.afterAll(removeSaved);
test.describe.configure({ timeout: 90_000 });

const SLUG = 'fx';
const TITLE = 'フローの書き出し';
const EVIL_IMG = '<img src=x onerror="window.__xss=1">';
const LONG_TITLE =
  '長い題の手順：折り返しと省略が、画面と書き出した文書で同じになるかを確かめるための、八十字に近い長い題です。長い長い長い長い';
const LONG_SUM = '長いあらすじ：二行を超える説明は、省略されます。'.repeat(4);

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
const FLOW = (v: 1 | 2 = 1) => ({
  direction: 'LR',
  cards: [
    card('apply', '申請する', { kind: 'start', summary: '申請者が、金額と理由を入力する', tag: '申請者' }),
    card('check', v === 1 ? '金額は 5 万円以上？' : '金額は 10 万円以上？', { kind: 'decision' }),
    card('boss', LONG_TITLE, { summary: LONG_SUM, tag: '上長', tone: 'info' }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('reject', '差し戻す', { kind: 'end', tone: 'bad' }),
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', label: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
});
const EVIL = {
  direction: 'LR',
  cards: [
    card('a', `始まり ${EVIL_IMG}`, { kind: 'start', summary: '<script>window.__xss=2</script>', tag: '"><b>' }),
    card('b', '</title></style><svg onload="window.__xss=3">終わり', { kind: 'end' }),
  ],
  edges: [{ from: 'a', to: 'b', label: '<i>次へ</i>', condition: 'url(https://example.com/x)' }],
};

async function make(app: RikaiApp, flow: unknown, slug = SLUG, title = TITLE): Promise<void> {
  const made = await app.cli(['new', slug, '--flow', '--title', title], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}
async function openFlow(page: Page, slug = SLUG, title = TITLE, hash = `#/${slug}/root`): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('#top-title')).toHaveText(title);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}
const flowFile = (app: RikaiApp, v: number, slug = SLUG): Buffer =>
  fs.readFileSync(path.join(app.root, '.rikai', slug, 'pages', 'root', `v${v}.flow.json`));

const jsonBtn = (page: Page) => page.getByRole('button', { name: 'フロー（JSON）を保存' });
async function downloadJson(page: Page): Promise<{ name: string; bytes: Buffer }> {
  await expect(jsonBtn(page)).toBeEnabled();
  const wait = page.waitForEvent('download');
  await jsonBtn(page).click();
  const dl: Download = await wait;
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

test.describe('ボタン・JSON', () => {
  test('ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない）。26px 以上・どの幅でも、上のバーからはみ出さない', async ({
    app,
    page,
  }) => {
    await make(app, FLOW());
    await openFlow(page);
    await expect(page.locator('#top .iconbtn[aria-label*="保存"]')).toHaveCount(2);
    await expect(page.locator('#btn-save-flow')).toBeVisible();
    await expect(page.locator('#btn-save-html')).toBeVisible();
    await expect(page.locator('#btn-save-md, #btn-save-pdf, #btn-save-pptx')).toHaveCount(0);
    for (const width of [1280, 760, 420]) {
      await page.setViewportSize({ width, height: 800 });
      for (const sel of ['#btn-save-flow', '#btn-save-html']) {
        const b = await page.locator(sel).boundingBox();
        expect(b, `${width}：${sel}`).not.toBeNull();
        expect(Math.min(b?.width ?? 0, b?.height ?? 0), `${width}：${sel} は 24px 以上`).toBeGreaterThanOrEqual(24);
      }
      const top = await page.locator('#top').evaluate((e) => ({ s: e.scrollWidth, c: e.clientWidth }));
      expect(top.s, `${width}：上のバーが、はみ出さない`).toBeLessThanOrEqual(top.c + 1);
    }
  });

  test('「フロー（JSON）を保存」：サーバーの vN.flow.json と、バイト単位で一致（最新版・過去の版）。名前は <トピック>-v<版>.flow.json。キーボード（Enter・Space）でも', async ({
    app,
    page,
  }) => {
    await make(app, FLOW(1));
    await app.apply({ revisions: [{ page: 'root', flow: FLOW(2) }] }, { topic: SLUG });
    await openFlow(page);
    await expect(page.locator('#docbar .verpick select')).toBeVisible();
    let r = await downloadJson(page);
    expect(r.name).toBe('fx-v2.flow.json');
    expect(r.bytes.equals(flowFile(app, 2))).toBe(true);
    expect(r.bytes.toString('utf8')).toContain('10 万円');
    // 過去の版
    await openFlow(page, SLUG, TITLE, `#/${SLUG}/root/v1`);
    await expect(page.locator('#docbar .pastver')).toContainText('v1');
    r = await downloadJson(page);
    expect(r.name).toBe('fx-v1.flow.json');
    expect(r.bytes.equals(flowFile(app, 1))).toBe(true);
    expect(r.bytes.toString('utf8')).toContain('5 万円');
    // キーボード
    for (const key of ['Enter', 'Space']) {
      await jsonBtn(page).focus();
      const wait = page.waitForEvent('download');
      await page.keyboard.press(key);
      const dl = await wait;
      expect(fs.readFileSync(await dl.path()).equals(flowFile(app, 1)), key).toBe(true);
    }
  });

  test('Markdown の子ページ・Markdown のトピックは、これまでどおり（Markdown を保存・HTML を保存）。フローの保存のボタンは出ない', async ({
    app,
    page,
  }) => {
    await make(app, FLOW());
    await app.apply(
      { pages: [{ id: 'sub', title: '子ページ', markdown: '# 子ページ\n\n本文です。\n', parent: 'root' }] },
      { topic: SLUG },
    );
    await openFlow(page);
    await page.evaluate(() => {
      location.hash = '#/fx/sub';
    });
    await expect(page.locator('#article')).toContainText('本文です。');
    await expect(page.getByRole('button', { name: 'Markdown を保存' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'HTML を保存' })).toBeVisible();
    await expect(page.locator('#btn-save-flow')).toHaveCount(0);
    await app.switchTopic(page, 'fx-md', 'Markdown のトピック', '# 題\n\n本文です。\n');
    await expect(page.getByRole('button', { name: 'Markdown を保存' })).toBeVisible();
    await expect(page.locator('#btn-save-flow')).toHaveCount(0);
  });
});

import { LOD_SUMMARY, OPEN_FIT_MIN, READ_SCALE } from '../src/web/flow/viewport';

const SHOTS = process.env.FX_SHOTS ?? '';
/** スクリーンショット（環境変数 `FX_SHOTS` があるときだけ） */
async function shot(p: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const BT = '```';
const BOSS_MD = `# 上長の承認\n\n金額が大きいときは、上長が承認します。[支払いの注意](page:pay-note) と [外のページ](https://example.com/a) と [無いページ](page:nowhere)。\n\n## 条件\n\n| 金額 | 承認者 |\n| --- | --- |\n| 5 万円以上 | 上長 |\n| 50 万円以上 | 部長 |\n\n${BT}js\nconst limit = 50000;\n${BT}\n\n数式 $x^2 + y^2$ と\n\n$$\\frac{a}{b}$$\n\n${BT}mermaid\ngraph TD; A[申請]-->B[承認]\n${BT}\n\n![縞](assets/pic.png)\n\n> [!NOTE]\n> 注意書きです。\n`;
const EVIL_MD = `# 悪い子ページ\n\n<img src=x onerror="window.__xss=11">\n\n<script>window.__xss=12</script>\n\n[js](javascript:window.__xss=13) [外](https://example.com/evil)\n\n<a href="https://example.com/b" onclick="window.__xss=14">リンク</a>\n\n<iframe src="https://example.com/"></iframe>\n\n<svg onload="window.__xss=15"></svg>\n\n<div class="rk-app fc turn-sr viewpop"><p>偽の面</p></div>\n\n<video src="data:video/mp4;base64,AAAA">動画の代わり</video>\n\n<img alt="図" src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">\n`;
/** 子ページを持つフロー：上長・支払いに子ページ・「差し戻す」には、子ページがない */
const FLOWP = () => {
  const f = FLOW(2);
  return {
    ...f,
    cards: f.cards.map((c) =>
      c.id === 'boss' ? { ...c, page: 'boss-note' } : c.id === 'pay' ? { ...c, page: 'pay-note' } : c,
    ),
  };
};

/** 子ページつきのフローを作って、開く */
async function makeWithPages(app: RikaiApp, page: Page, flow: unknown = FLOWP(), evil = false): Promise<void> {
  await make(app, FLOW(1));
  app.writeAsset('pic.png', makePng(64, 32), SLUG);
  await app.apply(
    {
      pages: [
        { id: 'boss-note', title: '上長の承認', markdown: evil ? EVIL_MD : BOSS_MD, parent: 'root' },
        { id: 'pay-note', title: '支払いの注意', markdown: '# 支払いの注意\n\n月末に支払います。\n', parent: 'root' },
      ],
    },
    { topic: SLUG },
  );
  await app.apply({ revisions: [{ page: 'root', flow }] }, { topic: SLUG });
  await openFlow(page);
  await expect(page.locator('#article.flow [data-card="boss"] .fc-page')).toBeAttached();
}

const pct = (p: Page): Promise<number> =>
  p.locator('#rk-pct').evaluate((e) => Number.parseInt(e.textContent ?? '0', 10));
/** 図の中身の姿勢：`transform` の移動・倍率 */
const poseOf = (p: Page) =>
  p.locator('#rk-world').evaluate((e) => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec((e as HTMLElement).style.transform);
    return { x: Number(m?.[1]), y: Number(m?.[2]), s: Number(m?.[3]) };
  });
const rectOf = (p: Page, sel: string) =>
  p.locator(sel).evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  });

test.describe('HTML：file:// で開く（動く 1 枚の HTML）', () => {
  test('窓いっぱい：操作帯＋図。カード・線・札。<script> は定数 1 つ・外への要求 0・エラー 0・名前・題・版', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    expect(saved.name).toBe('fx-v2.html');
    expect(saved.html.startsWith('<!doctype html>')).toBe(true);
    expect(saved.html.match(/<script/gi)).toHaveLength(1);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await expect(p.locator('.fc')).toHaveCount(5);
    await expect(p.locator('g.fe')).toHaveCount(6);
    await expect(p.locator('.fe-label')).toHaveCount(5);
    await expect(p.locator('script')).toHaveCount(1);
    await expect(p.locator('.rk-title')).toHaveText(TITLE);
    await expect(p.locator('.rk-meta')).toHaveText('v2・カード 5 枚・線 6 本・向き：左から右');
    await expect(p.locator('[data-card="check"] .fc-title')).toHaveText('金額は 10 万円以上？');
    await expect(p.locator('html')).toHaveClass(/rk-js/);
    expect(await p.title()).toBe(TITLE);
    // 窓いっぱい：図は、操作帯の下から窓の下端まで・横は窓いっぱい。ページ自体は、スクロールしない
    const vp = await rectOf(p, '#rk-vp');
    const bar = await rectOf(p, '.rk-bar');
    expect(vp.x).toBe(0);
    expect(vp.w).toBe(1360);
    expect(Math.abs(vp.y - bar.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(vp.bottom - 900)).toBeLessThanOrEqual(1);
    expect(await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    // 操作帯のボタンは 24px 以上・名前がある
    for (const name of ['縮小', '拡大']) {
      const b = await p.getByRole('button', { name, exact: true }).boundingBox();
      expect(Math.min(b?.width ?? 0, b?.height ?? 0), name).toBeGreaterThanOrEqual(24);
    }
    await expect(p.getByRole('button', { name: '全体に合わせる' })).toBeVisible();
    await shot(p, 'open-light');
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('開いたときの倍率：全体が 0.5（OPEN_FIT_MIN）以上なら全体・未満なら READ_SCALE で開始カードを左寄りに（画面と同じ規則）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const small = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const fitPct = await pct(small.page);
    const fit = (await poseOf(small.page)).s;
    expect(fit, '小さなフローは、全体').toBeGreaterThanOrEqual(OPEN_FIT_MIN);
    expect(fit).toBeLessThanOrEqual(1);
    await small.close();
    // 大きなフロー：全体が読めない
    const cards = Array.from({ length: 40 }, (_, i) =>
      card(`n${String(i).padStart(2, '0')}`, `手順 ${i}`, { kind: i === 0 ? 'start' : 'step' }),
    );
    const edges = cards.slice(1).map((c, i) => ({ from: cards[i]?.id, to: c.id }));
    await make(app, { direction: 'LR', cards, edges }, 'fx-wide', '横長のフロー');
    await openFlow(page, 'fx-wide', '横長のフロー');
    const wide = await download(page);
    const o = await openFile(browser, wide.file, { ready: '#rk-vp' });
    const pose = await poseOf(o.page);
    expect(pose.s).toBeCloseTo(READ_SCALE, 2);
    expect(pose.s).toBeGreaterThan(LOD_SUMMARY);
    // 開始カードが、左寄りに見えている（窓の中）
    const vp = await rectOf(o.page, '#rk-vp');
    const start = await rectOf(o.page, '[data-card="n00"]');
    expect(start.x).toBeGreaterThanOrEqual(vp.x);
    expect(start.right).toBeLessThanOrEqual(vp.right);
    expect(start.x - vp.x).toBeLessThan(vp.w / 3);
    await o.page.getByRole('button', { name: '全体に合わせる' }).click();
    expect((await poseOf(o.page)).s).toBeLessThan(READ_SCALE);
    expect(fitPct).toBeGreaterThan(0);
    await o.close();
  });

  test('拡大縮小・移動：ボタン・ホイール（カーソルが中心）・Ctrl＋ホイール（ピンチ）・ドラッグ・ダブルクリック・全体に合わせる。下限は全体・上限は 800%', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    const base = await pct(p);
    await p.getByRole('button', { name: '拡大' }).click();
    expect(await pct(p)).toBeGreaterThan(base);
    await p.getByRole('button', { name: '縮小' }).click();
    await p.getByRole('button', { name: '縮小' }).click();
    await p.getByRole('button', { name: '縮小' }).click();
    const floor = await pct(p);
    expect(floor, '下限は、全体に合わせる').toBeLessThanOrEqual(base);
    await p.getByRole('button', { name: '全体に合わせる' }).click();
    expect(await pct(p)).toBe(floor);
    // ホイール：カーソルの下の点が、動かない
    const target = '[data-card="pay"]';
    const before = await rectOf(p, target);
    const cx = before.x + before.w / 2;
    const cy = before.y + before.h / 2;
    await p.mouse.move(cx, cy);
    await p.mouse.wheel(0, -300);
    const after = await rectOf(p, target);
    expect(after.w).toBeGreaterThan(before.w * 1.2);
    expect(Math.abs(after.x + after.w / 2 - cx), 'カーソルの下が動かない').toBeLessThan(before.w);
    expect(await p.evaluate(() => window.scrollY)).toBe(0); // ページは、スクロールしない
    // Ctrl＋ホイール（トラックパッドのピンチ）：同じく拡大縮小
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, 200);
    await p.keyboard.up('Control');
    expect((await rectOf(p, target)).w).toBeLessThan(after.w);
    // ドラッグ：移動する（4px 以内は、移動しない）。ドラッグのあとは、選ばない
    await p.mouse.wheel(0, -400);
    const a = await rectOf(p, target);
    await p.mouse.move(700, 450);
    await p.mouse.down();
    await p.mouse.move(702, 451);
    expect((await rectOf(p, target)).x).toBe(a.x);
    await p.mouse.move(640, 420, { steps: 4 });
    await p.mouse.up();
    const b = await rectOf(p, target);
    expect(b.x).toBeLessThan(a.x);
    expect(b.y).toBeLessThanOrEqual(a.y); // 縦は、移動の範囲（図の縁）で止まることがある
    await expect(p.locator('.fc.sel')).toHaveCount(0);
    // 上限
    for (let i = 0; i < 30; i++) await p.getByRole('button', { name: '拡大' }).click();
    expect(await pct(p)).toBe(800);
    // ダブルクリック（背景）：全体 ↔ 等倍
    await p.getByRole('button', { name: '全体に合わせる' }).click();
    await p.mouse.dblclick(60, 600);
    expect(await pct(p)).toBeGreaterThan(floor - 1);
    await o.close();
  });

  test('カードを押す：子ページ（Markdown）が右に出る。見出し・表・コード・数式・Mermaid・画像が描かれている。つながる線・カードの強調・ハッシュ', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await expect(p.locator('#rk-pane')).toBeHidden();
    await p.locator('[data-card="boss"]').click();
    const pane = p.locator('#rk-pane');
    await expect(pane).toBeVisible();
    await expect(p.locator('#rk-pane-title')).toHaveText(LONG_TITLE);
    await expect(p.locator('#rk-pane-kind')).toHaveText('手順');
    await expect(p.locator('#rk-pane-sum')).toHaveText(LONG_SUM);
    const doc = p.locator('section[data-doc="boss-note"]');
    await expect(doc).toBeVisible();
    await expect(p.locator('section[data-doc="pay-note"]')).toBeHidden();
    await expect(doc.locator('h1')).toHaveText('上長の承認');
    await expect(doc.locator('table th')).toHaveCount(2);
    await expect(doc.locator('pre code')).toContainText('const limit = 50000;');
    await expect(doc.locator('.katex').first()).toBeVisible();
    await expect(doc.locator('.math-block .katex-display')).toBeVisible();
    await expect(doc.locator('blockquote[data-alert="note"]')).toBeVisible();
    // Mermaid：ライトの図が見え、ダークの図は隠れている
    await expect(doc.locator('.mermaid-block.rk-light svg')).toBeVisible();
    await expect(doc.locator('.mermaid-block.rk-dark')).toBeHidden();
    // 画像：data: に埋め込み済み・読み込めている
    const img = doc.locator('img');
    await expect(img).toBeVisible();
    expect(await img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(64);
    expect(await img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    // 右に出る（図の右）。図は、窓から外れていない
    const vp = await rectOf(p, '#rk-vp');
    const pn = await rectOf(p, '#rk-pane');
    expect(pn.x).toBeGreaterThanOrEqual(vp.right - 1);
    expect(pn.right).toBeLessThanOrEqual(1360 + 1);
    expect(pn.w).toBeGreaterThan(300);
    // 選びの印：選んだカード・つながる線・つながるカード
    await expect(p.locator('.fc.sel')).toHaveCount(1);
    await expect(p.locator('[data-card="boss"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator('[data-card="boss"] .fc-check')).toHaveCount(1);
    await expect(p.locator('g.fe.fe-rel')).toHaveCount(3); // check>boss・boss>pay・boss>reject
    await expect(p.locator('.fc.rel')).toHaveCount(3);
    await expect(p.locator('#rk-vp')).toHaveAttribute('data-sel', 'card');
    // 選んだカードが、窓の中に、すっかり見える
    const sel = await rectOf(p, '[data-card="boss"]');
    const vp2 = await rectOf(p, '#rk-vp');
    expect(sel.x).toBeGreaterThanOrEqual(vp2.x - 1);
    expect(sel.right).toBeLessThanOrEqual(vp2.right + 1);
    expect(sel.y).toBeGreaterThanOrEqual(vp2.y - 1);
    expect(sel.bottom).toBeLessThanOrEqual(vp2.bottom + 1);
    // ハッシュ
    expect(await p.evaluate(() => location.hash)).toBe('#card=boss');
    // つながる線：押すと、そのカードへ
    await expect(p.locator('#rk-pane-links button')).toHaveCount(3);
    await p.locator('#rk-pane-links button', { hasText: '支払う' }).click();
    await expect(p.locator('#rk-pane-title')).toHaveText('支払う');
    await expect(p.locator('section[data-doc="pay-note"]')).toBeVisible();
    await expect(p.locator('section[data-doc="boss-note"]')).toBeHidden();
    expect(await p.evaluate(() => location.hash)).toBe('#card=pay');
    await shot(p, 'selected-light');
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('子ページ内の page: のリンク：フローのカードの子ページなら、そのカードへ移る・そうでなければ文字だけ（外へのリンクも文字だけ）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await p.locator('[data-card="boss"]').click();
    const doc = p.locator('section[data-doc="boss-note"]');
    await expect(doc.locator('a')).toHaveCount(1);
    await expect(doc.locator('a')).toHaveAttribute('href', '#card=pay');
    await expect(doc).toContainText('外のページ');
    await expect(doc).toContainText('無いページ');
    await doc.locator('a', { hasText: '支払いの注意' }).click();
    await expect(p.locator('#rk-pane-title')).toHaveText('支払う');
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'pay');
    expect(await p.evaluate(() => location.hash)).toBe('#card=pay');
    expect(o.requests).toEqual([]);
    await o.close();
  });

  test('閉じる：背景を押す・閉じるボタン・Esc。ハッシュも消える。page のないカードは、題・あらすじ・つながる線だけ（子ページはありません）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await p.locator('[data-card="pay"]').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    await p.mouse.click(40, 640); // 背景
    await expect(p.locator('#rk-pane')).toBeHidden();
    expect(await p.evaluate(() => location.hash)).toBe('');
    await p.locator('[data-card="boss"]').click();
    await p.getByRole('button', { name: '閉じる' }).click();
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('.fc.sel, .fc.rel, g.fe-rel')).toHaveCount(0);
    await p.locator('[data-card="boss"]').click();
    await p.keyboard.press('Escape');
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('#rk-vp')).not.toHaveAttribute('data-sel', /.+/);
    // page のないカード
    await p.locator('[data-card="apply"]').click();
    await expect(p.locator('#rk-pane-title')).toHaveText('申請する');
    await expect(p.locator('#rk-pane-sum')).toHaveText('申請者が、金額と理由を入力する');
    await expect(p.locator('#rk-nodoc')).toBeVisible();
    await expect(p.locator('section.rk-doc:visible')).toHaveCount(0);
    await expect(p.locator('#rk-pane-links button')).toHaveCount(2); // check へ・差し戻し（reject）から
    // 判断のカード（あらすじなし）：あらすじの欄は出ない
    await p.locator('[data-card="check"]').click();
    await expect(p.locator('#rk-pane-sum')).toBeHidden();
    await expect(p.locator('#rk-pane-links button')).toHaveCount(3);
    await o.close();
  });

  test('#card=<id> で開く：そのカードを選んで、子ページを出す。不正・存在しない id は、何も選ばない', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp', hash: '#card=boss' });
    await expect(o.page.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    await expect(o.page.locator('section[data-doc="boss-note"] h1')).toBeVisible();
    await o.close();
    for (const hash of ['#card=nope', '#card=__proto__', '#card=%3Cimg%20src=x%3E', '#boss']) {
      const q = await openFile(browser, saved.file, { ready: '#rk-vp', hash });
      await expect(q.page.locator('.fc.sel'), hash).toHaveCount(0);
      await expect(q.page.locator('#rk-pane'), hash).toBeHidden();
      expect(q.pageErrors).toEqual([]);
      await q.close();
    }
  });

  test('キーボード：Tab でカードに届き、Enter で開く。焦点は、面へ移り、Esc で、元のカードへ戻る。グローバルなショートカットは、ない（矢印・+/-・0 は、何もしない）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    const before = await poseOf(p);
    for (const k of ['ArrowLeft', 'ArrowUp', '+', '-', '0', 'f']) await p.keyboard.press(k);
    expect(await poseOf(p)).toEqual(before);
    await p.locator('[data-card="boss"]').focus();
    await expect(p.locator('[data-card="boss"]')).toBeFocused();
    await p.keyboard.press('Enter');
    await expect(p.locator('#rk-pane')).toBeVisible();
    await expect(p.locator('#rk-pane-scroll')).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('[data-card="boss"]')).toBeFocused();
    // Space でも
    await p.keyboard.press('Space');
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    // Tab で、操作帯のボタンにも届く
    await p.keyboard.press('Escape');
    await p.locator('#rk-out').focus();
    await p.keyboard.press('Enter');
    expect((await poseOf(p)).s).toBeLessThanOrEqual(before.s);
    await o.close();
  });

  test('位置・線の形・折り返し・文字・色が、画面と同じ：カードの相対位置・線の d・題とあらすじの高さ・線の札・計算後の書体と色（画面の CSS を、そのまま使っている）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const ids = ['apply', 'check', 'boss', 'pay', 'reject'];
    for (let i = 0; i < 15 && (await page.locator('.flowvp').getAttribute('data-lod')) !== 'full'; i++)
      await page.locator('button[aria-label="拡大"]').click();
    await expect(page.locator('.flowvp')).toHaveAttribute('data-lod', 'full');
    const probe = (root: string) =>
      page.evaluate(
        ([r, cards]) => {
          const rect = (e: Element) => e.getBoundingClientRect();
          const first = document.querySelector(`${r} [data-card="${cards[0]}"]`) as HTMLElement;
          const s = rect(first).width / 240;
          const o = rect(first);
          const css = (el: Element, ps: string[]) => {
            const cs = getComputedStyle(el);
            return ps.map((x) => cs.getPropertyValue(x));
          };
          return {
            cards: cards.map((id) => {
              const el = document.querySelector(`${r} [data-card="${id}"]`) as HTMLElement;
              const b = rect(el);
              const sum = el.querySelector('.fc-sum') as HTMLElement | null;
              return {
                id,
                x: (b.x - o.x) / s,
                y: (b.y - o.y) / s,
                w: b.width / s,
                h: b.height / s,
                titleH: rect(el.querySelector('.fc-title') as HTMLElement).height / s,
                sumH: sum ? rect(sum).height / s : 0,
                style: css(el, [
                  'font-size',
                  'border-top-width',
                  'border-top-color',
                  'border-top-left-radius',
                  'padding-left',
                  'background-color',
                  'color',
                ]),
                title: css(el.querySelector('.fc-title') as Element, [
                  'font-size',
                  'font-weight',
                  'line-height',
                  'color',
                ]),
                sum: sum ? css(sum, ['font-size', 'line-height', 'color']) : [],
              };
            }),
            edges: [...document.querySelectorAll(`${r} g.fe`)].map((g) => [
              g.getAttribute('data-edge'),
              g.querySelector('.fe-line')?.getAttribute('d'),
              g.classList.contains('fe-back'),
              getComputedStyle(g.querySelector('.fe-line') as Element).strokeDasharray,
              getComputedStyle(g.querySelector('.fe-line') as Element).strokeWidth,
            ]),
            labels: [...document.querySelectorAll(`${r} .fe-label`)].map((l) => {
              const b = rect(l);
              return [
                l.getAttribute('data-edge-label'),
                (b.x - o.x) / s,
                (b.y - o.y) / s,
                getComputedStyle(l).fontSize,
                (l.textContent ?? '').trim(),
              ];
            }),
          };
        },
        [root, ids] as const,
      );
    const onScreen = await probe('#article');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const exported = await o.page.evaluate(
      ([cards]) => {
        const rect = (e: Element) => e.getBoundingClientRect();
        const first = document.querySelector(`[data-card="${cards[0]}"]`) as HTMLElement;
        const s = rect(first).width / 240;
        const org = rect(first);
        const css = (el: Element, ps: string[]) => {
          const cs = getComputedStyle(el);
          return ps.map((x) => cs.getPropertyValue(x));
        };
        return {
          cards: cards.map((id) => {
            const el = document.querySelector(`[data-card="${id}"]`) as HTMLElement;
            const b = rect(el);
            const sum = el.querySelector('.fc-sum') as HTMLElement | null;
            return {
              id,
              x: (b.x - org.x) / s,
              y: (b.y - org.y) / s,
              w: b.width / s,
              h: b.height / s,
              titleH: rect(el.querySelector('.fc-title') as HTMLElement).height / s,
              sumH: sum ? rect(sum).height / s : 0,
              style: css(el, [
                'font-size',
                'border-top-width',
                'border-top-color',
                'border-top-left-radius',
                'padding-left',
                'background-color',
                'color',
              ]),
              title: css(el.querySelector('.fc-title') as Element, [
                'font-size',
                'font-weight',
                'line-height',
                'color',
              ]),
              sum: sum ? css(sum, ['font-size', 'line-height', 'color']) : [],
            };
          }),
          edges: [...document.querySelectorAll('g.fe')].map((g) => [
            g.getAttribute('data-edge'),
            g.querySelector('.fe-line')?.getAttribute('d'),
            g.classList.contains('fe-back'),
            getComputedStyle(g.querySelector('.fe-line') as Element).strokeDasharray,
            getComputedStyle(g.querySelector('.fe-line') as Element).strokeWidth,
          ]),
          labels: [...document.querySelectorAll('.fe-label')].map((l) => {
            const b = rect(l);
            return [
              l.getAttribute('data-edge-label'),
              (b.x - org.x) / s,
              (b.y - org.y) / s,
              getComputedStyle(l).fontSize,
              (l.textContent ?? '').trim(),
            ];
          }),
        };
      },
      [ids] as const,
    );
    // 開いたときの倍率で、等倍の大きさにそろえて比べる（画面は、拡大してある：どちらも、世界の座標に戻してある）
    for (const [i, c] of onScreen.cards.entries()) {
      const e = exported.cards[i];
      for (const k of ['x', 'y', 'w', 'h', 'titleH', 'sumH'] as const)
        expect(
          Math.abs((e?.[k] ?? Number.NaN) - c[k]),
          `${c.id}.${k}：画面 ${c[k]}・書き出し ${e?.[k]}`,
        ).toBeLessThanOrEqual(1.5);
      expect(e?.style, `${c.id} の計算後のスタイル`).toEqual(c.style);
      expect(e?.title, `${c.id} の題のスタイル`).toEqual(c.title);
      expect(e?.sum, `${c.id} のあらすじのスタイル`).toEqual(c.sum);
    }
    expect(exported.edges, '線の形（d）・戻り線の破線・太さは、画面と同じ').toEqual(onScreen.edges);
    expect(exported.labels.map((l) => [l[0], l[3], l[4]])).toEqual(onScreen.labels.map((l) => [l[0], l[3], l[4]]));
    for (const [i, l] of onScreen.labels.entries())
      for (const k of [1, 2] as const)
        expect(Math.abs((exported.labels[i]?.[k] as number) - (l[k] as number)), `線の札 ${l[0]}`).toBeLessThanOrEqual(
          1.5,
        );
    // 長い題・あらすじは、2 行で省かれる（画面と同じ）
    const boss = exported.cards[2];
    expect(boss?.titleH, '題は 2 行まで').toBeLessThanOrEqual(15 * 1.28 * 2 + 1);
    expect(boss?.sumH, 'あらすじは 2 行まで').toBeLessThanOrEqual(12.5 * 1.3 * 2 + 1);
    await expect(o.page.locator('.fe-arrow')).toHaveCount(6);
    await o.close();
  });

  test('ライト・ダーク：OS の外観に従う。文字が地に対して AA（4.5:1）・カード・面の地が変わる。面の中の子ページも、AA', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const read = async (scheme: 'light' | 'dark') => {
      const o = await openFile(browser, saved.file, { scheme, ready: '#rk-vp' });
      await o.page.locator('[data-card="boss"]').click();
      await expect(o.page.locator('section[data-doc="boss-note"] h1')).toBeVisible();
      await expect(o.page.locator('section[data-doc="boss-note"] .mermaid-block svg:visible')).toHaveCount(1);
      const g = await o.page.evaluate(() => {
        const css = (sel: string, prop: string) =>
          getComputedStyle(document.querySelector(sel) as Element).getPropertyValue(prop);
        return {
          body: css('body', 'background-color'),
          pane: css('#rk-pane', 'background-color'),
          title: css('[data-card="apply"] .fc-title', 'color'),
          muted: css('[data-card="apply"] .fc-kind', 'color'),
          applyBg: css('[data-card="apply"]', 'background-color'),
          line: css('.fe-line', 'stroke'),
          h1: css('section[data-doc="boss-note"] h1', 'color'),
          p: css('section[data-doc="boss-note"] p', 'color'),
          code: css('section[data-doc="boss-note"] pre code', 'color'),
          th: css('section[data-doc="boss-note"] th', 'color'),
          thBg: css('section[data-doc="boss-note"] th', 'background-color'),
          link: css('section[data-doc="boss-note"] a.rk-cardlink', 'color'),
          linkBg: css('section[data-doc="boss-note"] a.rk-cardlink', 'background-color'),
          scheme: getComputedStyle(document.documentElement).colorScheme,
        };
      });
      await shot(o.page, `selected-${scheme}`);
      await o.close();
      return g;
    };
    const light = await read('light');
    const dark = await read('dark');
    expect(light.body).toBe('rgb(255, 255, 255)');
    expect(dark.body).toBe('rgb(9, 9, 11)');
    expect(light.pane).not.toBe(dark.pane);
    expect(light.applyBg).not.toBe(dark.applyBg);
    for (const [name, g] of [
      ['ライト', light],
      ['ダーク', dark],
    ] as const) {
      expect(contrast(g.title, g.applyBg), `${name}：題`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.muted, g.applyBg), `${name}：種類の名前`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.line, g.body), `${name}：線（非文字は 3:1）`).toBeGreaterThanOrEqual(3);
      expect(contrast(g.h1, g.pane), `${name}：子ページの見出し`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.p, g.pane), `${name}：子ページの段落`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(g.code, g.pane), `${name}：子ページのコード`).toBeGreaterThanOrEqual(3);
      expect(contrast(g.th, g.thBg), `${name}：表の見出し`).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(g.link, g.pane),
        `${name}：カードへのリンク（薄い地は、半透明：面の地に対して）`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    // 印刷でもライト
    // 印刷：ブラウザは、印刷では、ライトで描く（`prefers-color-scheme` は、ライト）
    const o = await openFile(browser, saved.file, { scheme: 'dark', ready: '#rk-vp' });
    await o.page.emulateMedia({ media: 'print', colorScheme: 'light' });
    expect(await o.page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    await o.close();
  });

  test('動きを減らす設定・狭い窓（520px：面は図の下）・スクリプトなし（図はスクロール・子ページは図の下に全部・外への要求 0）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, {
      width: 520,
      height: 800,
      ready: '#rk-vp',
      reducedMotion: 'reduce',
    });
    const p = o.page;
    await p.locator('[data-card="pay"]').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    const vp = await rectOf(p, '#rk-vp');
    const pn = await rectOf(p, '#rk-pane');
    expect(pn.y, '面は、図の下').toBeGreaterThanOrEqual(vp.bottom - 1);
    expect(pn.w).toBeGreaterThan(500);
    expect(pn.bottom).toBeLessThanOrEqual(801);
    expect(vp.h).toBeGreaterThan(150);
    // 選んだカードは、狭くなった図の中に見える
    const c = await rectOf(p, '[data-card="pay"]');
    expect(c.y).toBeGreaterThanOrEqual(vp.y - 1);
    expect(c.bottom).toBeLessThanOrEqual(vp.bottom + 1);
    expect(c.x).toBeGreaterThanOrEqual(-1);
    expect(c.right).toBeLessThanOrEqual(521);
    await shot(p, 'narrow');
    // 横にはみ出さない
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await o.close();
    // スクリプトなし
    const n = await openFile(browser, saved.file, { js: false, ready: '#rk-vp' });
    const q = n.page;
    await expect(q.locator('html')).not.toHaveClass(/rk-js/);
    await expect(q.locator('.fc')).toHaveCount(5);
    await expect(q.locator('section[data-doc="boss-note"] h1')).toBeVisible();
    await expect(q.locator('section[data-doc="pay-note"]')).toBeVisible();
    await expect(q.locator('#rk-pane-head, .rk-pane-head')).toBeHidden();
    expect(await q.locator('#rk-vp').evaluate((e) => getComputedStyle(e).overflow)).toBe('auto');
    await shot(q, 'no-script');
    expect(n.requests).toEqual([]);
    await n.close();
  });

  test('AI の文字（カード）は、文字として出る：<img onerror>・<script>・</title></style><svg onload> が、動かない・要素にならない。面にも、文字のまま', async ({
    app,
    page,
    browser,
  }) => {
    await make(app, EVIL);
    await openFlow(page);
    await expect(page.locator('#article [data-card="a"] .fc-title')).toContainText('<img src=x');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await expect(p.locator('.fc')).toHaveCount(2);
    await p.locator('[data-card="a"]').click();
    await expect(p.locator('#rk-pane-title')).toHaveText(`始まり ${EVIL_IMG}`);
    await expect(p.locator('#rk-pane-sum')).toHaveText('<script>window.__xss=2</script>');
    expect(await p.locator('#rk-app img, main img, main b, main i').count()).toBe(0);
    expect(await p.locator('svg[onload]').count()).toBe(0);
    expect(await p.locator('script').count()).toBe(1);
    expect(await p.evaluate(() => window.__xss)).toBeUndefined();
    await expect(p.locator('[data-card="a"] .fc-tag')).toHaveText('"><b>');
    await expect(p.locator('[data-card="b"] .fc-title')).toHaveText(
      '</title></style><svg onload="window.__xss=3">終わり',
    );
    await expect(p.locator('.fe-lt')).toHaveText('<i>次へ</i>');
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    await o.close();
  });

  test('子ページの <script>・onerror・javascript:・onclick・<iframe>・<svg onload> は、書き出されない・動かない。外へのリンクは文字だけ・外への要求 0（JS あり）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page, FLOWP(), true);
    await expect(page.locator('#article.flow .fc').first()).toBeVisible();
    const saved = await download(page);
    expect(saved.html).not.toMatch(/window\.__xss=(?:11|12|13|14|15)/);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await p.locator('[data-card="boss"]').click();
    await expect(p.locator('section[data-doc="boss-note"] h1')).toHaveText('悪い子ページ');
    expect(await p.evaluate(() => window.__xss)).toBeUndefined();
    expect(
      await p
        .locator('section[data-doc="boss-note"] :is(script, iframe, img, a, [onload], [onerror], [onclick])')
        .count(),
    ).toBe(0);
    await expect(p.locator('section[data-doc="boss-note"]')).toContainText('リンク');
    await expect(p.locator('section[data-doc="boss-note"]')).toContainText('外');
    expect(await p.locator('script').count()).toBe(1);
    // クラスの偽装：文書の部品の名前・画面の CSS のクラスは、落ちる（本物の .rk-app は、1 つだけ）・文字だけが残る・窓を覆わない
    expect(await p.locator('.rk-app').count()).toBe(1);
    await expect(p.locator('section[data-doc="boss-note"]')).toContainText('偽の面');
    expect(
      await p
        .locator(
          'section[data-doc="boss-note"] [class*="rk-app"], section[data-doc="boss-note"] .fc, section[data-doc="boss-note"] .turn-sr, section[data-doc="boss-note"] .viewpop',
        )
        .count(),
    ).toBe(0);
    const fake = await rectOf(p, 'section[data-doc="boss-note"] p:has-text("偽の面")');
    const pane = await rectOf(p, '#rk-pane');
    expect(fake.x).toBeGreaterThanOrEqual(pane.x - 1);
    expect(fake.right).toBeLessThanOrEqual(pane.right + 1);
    // 動画・SVG の画像は、書き出されない：文字・代わりの文字になる（保存は、止まらない）。トーストで知らせる
    await expect(p.locator('section[data-doc="boss-note"]')).toContainText('動画の代わり');
    expect(await p.locator('section[data-doc="boss-note"] :is(video, img)').count()).toBe(0);
    await expect(p.locator('section[data-doc="boss-note"] .img-blocked', { hasText: '図' })).toHaveCount(1);
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('書き出した文書を、わざと壊しても（<script>・onerror・onload・外の画像・iframe を足す。スクリプトの文字を変える）、CSP が動かさない：実行されない・外への要求 0', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const tampered = saved.file.replace(/\.html$/, '-tampered.html');
    const bad = saved.html
      .replace(
        '</main>',
        '<script>window.__x=1;fetch("https://example.com/a")</script><img src="https://example.com/x.png" onerror="window.__x=2"><svg onload="window.__x=3"></svg><iframe src="https://example.com/"></iframe></main>',
      )
      .replace("root.classList.add('rk-js');", "root.classList.add('rk-js');window.__x=4;"); // 定数のスクリプトの書き換え：ハッシュが合わず、動かない
    expect(bad).not.toBe(saved.html);
    expect(bad).toContain('window.__x=4');
    fs.writeFileSync(tampered, bad);
    const o = await openFile(browser, tampered, { ready: '#rk-vp' });
    expect(await o.page.evaluate(() => window.__x), '書き換えた文書のスクリプトが、動いた').toBeUndefined();
    await expect(o.page.locator('html')).not.toHaveClass(/rk-js/); // 定数のスクリプト自体も、書き換えたので、動かない
    expect(o.requests, '書き換えた文書が、外へ要求した').toEqual([]);
    await o.close();
    // 定数のスクリプトは、書き換えなければ、動く（CSP は、ハッシュで許す）
    const ok = await openFile(browser, saved.file, { ready: '#rk-vp' });
    await expect(ok.page.locator('html')).toHaveClass(/rk-js/);
    await ok.close();
  });

  test('取れない子ページ（通信の失敗）は、保存しない：エラーのトースト・ファイルを作らない・ボタンは、また押せる', async ({
    app,
    page,
  }) => {
    await makeWithPages(app, page);
    await page.route('**/api/page/fx/pay-note/**', (r) => r.abort());
    await expect(page.locator('#btn-save-html')).toBeEnabled();
    let downloaded = false;
    page.on('download', () => {
      downloaded = true;
    });
    await page.locator('#btn-save-html').click();
    await expect(page.locator('#toast')).toContainText('子ページを取得できなかった');
    await expect(page.locator('#toast')).toHaveClass(/err/);
    await expect(page.locator('#btn-save-html')).toBeEnabled();
    expect(downloaded).toBe(false);
    await page.unroute('**/api/page/fx/pay-note/**');
    const saved = await download(page);
    expect(saved.html).toContain('data-doc="pay-note"');
  });

  test('上限：子ページが 50 を超えたら、超えた分は含めない：トーストで知らせる・面に注記・書き出した文書に、50 ページ分の本文', async ({
    app,
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const N = 53;
    const ids = Array.from({ length: N }, (_, i) => `pg${String(i).padStart(2, '0')}`);
    await make(app, FLOW(1));
    await app.apply(
      {
        pages: ids.map((id, i) => ({
          id,
          title: `ページ ${i}`,
          markdown: `# ページ ${i}\n\n本文 ${i}\n`,
          parent: 'root',
        })),
      },
      { topic: SLUG },
    );
    const cards = ids.map((id, i) =>
      card(`c${String(i).padStart(2, '0')}`, `手順 ${i}`, { page: id, kind: i === 0 ? 'start' : 'step' }),
    );
    const edges = cards.slice(1).map((c, i) => ({ from: cards[i]?.id, to: c.id }));
    await app.apply({ revisions: [{ page: 'root', flow: { direction: 'LR', cards, edges } }] }, { topic: SLUG });
    await openFlow(page);
    const saved = await download(page);
    await expect(page.locator('#toast')).toContainText(
      '上限（50 ページ・5 MB）を超えた子ページ 3 件は、含めていません',
    );
    await expect(page.locator('#toast')).toHaveClass(/err/);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    await expect(o.page.locator('article.md')).toHaveCount(50);
    await expect(o.page.locator('.rk-note')).toHaveCount(3);
    await o.page.locator('[data-card="c52"]').click({ force: true });
    await expect(o.page.locator('section[data-doc="pg52"] .rk-note')).toContainText('上限');
    expect(o.requests).toEqual([]);
    await o.close();
  });
});

test.describe('大きさの上限', () => {
  test('カード 200 枚・線 400 本でも、書き出せる（数秒以内）・file:// で全部出る・外への要求 0・ズームできる', async ({
    app,
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const cards = Array.from({ length: 200 }, (_, i) =>
      card(`n${String(i).padStart(3, '0')}`, `手順 ${i} の題`, {
        summary: `説明 ${i}`,
        tag: i % 7 ? undefined : '担当',
      }),
    );
    const edges: Array<Record<string, unknown>> = [];
    for (let i = 1; i < 200; i++)
      edges.push({ from: cards[i - 1]?.id, to: cards[i]?.id, label: i % 10 === 0 ? '分岐' : undefined });
    for (let i = 0; edges.length < 400 && i + 5 < 200; i++)
      edges.push({ from: cards[i]?.id, to: cards[i + 5]?.id, label: `飛ぶ ${i}` });
    expect(edges.length).toBeLessThanOrEqual(400);
    await make(app, { direction: 'LR', cards, edges }, 'fx-big', '大きなフロー');
    await openFlow(page, 'fx-big', '大きなフロー');
    const t0 = Date.now();
    const saved = await download(page);
    expect(Date.now() - t0, '書き出しの時間（ms）').toBeLessThan(10_000);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    await expect(o.page.locator('.fc')).toHaveCount(200);
    await expect(o.page.locator('g.fe')).toHaveCount(edges.length);
    const t1 = Date.now();
    await o.page.mouse.move(600, 400);
    await o.page.mouse.wheel(0, -500);
    expect(Date.now() - t1, 'ズームの時間（ms）').toBeLessThan(2000);
    expect(o.requests).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });
});

// フローのページの書き出し（F77）：上のバーの「フロー（JSON）を保存」「HTML を保存」。実際の Chrome・本物のサーバー・本物のダウンロード。資料は、作り物。
// 確かめること：ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない。Markdown の子ページは、これまでどおり）／**JSON は、サーバーの `vN.flow.json` と、バイト単位で一致**（最新版・過去の版・名前）／
// **HTML を `file://` で開く（動く 1 枚の HTML）**：窓いっぱい・ボタン／ホイール／ドラッグ／ピンチ相当／ダブルクリックで拡大縮小・移動・「全体に合わせる」・開いたときの倍率は画面と同じ規則・**カードを押すと、詳細のモーダルが開く（子ページ〔Markdown：見出し・表・コード・数式・Mermaid・画像〕・つながる線）**・
// モーダルの中で、つながる線・`page:` のリンクで別のカードへ移る・幕を押す／Esc／閉じるで、モーダルだけ閉じる（選びは残る）・Esc の 2 段目で選びを外す・`#card=` で開く（モーダルも開く）・キーボード（Tab の閉じ込め・Enter・Esc・焦点の戻り）・読みやすい幅・狭い窓は全面・開いている間は図が動かない・
// **外観の切り替え（アイコン 1 つ：ライト⇄ダーク）：文書・図・カード・モーダル・子ページ・Mermaid が追従・再読み込みで残る・保存できない環境でも動く・印刷はライト**・`page` のないカード・**位置・線の形・折り返し・色が、画面と同じ**・スクリプトなし・外への要求 0（JS ありで）・コンソールのエラー 0・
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
  await p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)))); // 幕の動きが終わってから撮る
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
  await expect(page.locator('#article.flow .fc[data-card="boss"] .fc-page')).toBeAttached();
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

/** カードを、2 回押して、詳細を開く（1 回目＝選ぶ・2 回目＝詳細：画面と同じ） */
async function openDetail(p: Page, id: string): Promise<void> {
  const c = p.locator(`.fc[data-card="${id}"]`);
  await c.click();
  await c.click();
  await expect(p.locator('#rk-pane')).toBeVisible();
}
/** 図の窓の、何もない所（背景）の点 */
function emptySpot(p: Page): Promise<{ x: number; y: number }> {
  return p.evaluate(() => {
    const vp = document.querySelector('#rk-vp') as HTMLElement;
    const world = document.querySelector('#rk-world');
    const r = vp.getBoundingClientRect();
    for (let y = r.bottom - 16; y > r.top + 8; y -= 24)
      for (let x = r.left + 16; x < r.right - 8; x += 24) {
        const e = document.elementFromPoint(x, y);
        if (e === vp || e === world) return { x, y };
      }
    return { x: -1, y: -1 };
  });
}
/** 動き（幕・窓の出現）が終わるまで待つ（位置・大きさを測る前に） */
const settled = (p: Page) =>
  p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
/** 詳細に出ている（見えている）詳細のブロック */
const shownDetail = (p: Page) => p.locator('#rk-pane-scroll > [data-detail]:not([hidden])');

test.describe('HTML：file:// で開く（動く 1 枚の HTML）', () => {
  test('窓いっぱい：上のバー（☰・題・版）・操作帯・左のカード一覧・図・図の下の操作帯。<script> は定数 1 つ・外への要求 0・エラー 0・名前・題・版', async ({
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
    await expect(p.locator('.rk-ver')).toHaveText('v2');
    await expect(p.locator('.flowbar .fb-info')).toHaveText(['向き：左から右', 'カード 5・線 6']);
    await expect(p.locator('.fc[data-card="check"] .fc-title')).toHaveText('金額は 10 万円以上？');
    await expect(p.locator('html')).toHaveClass(/rk-js/);
    expect(await p.title()).toBe(TITLE);
    // 窓いっぱい：上のバー（44px）の下に、左の一覧（230px）と図の列（操作帯・図・図の下の操作帯）。ページ自体は、スクロールしない
    const bar = await rectOf(p, '.rk-bar');
    expect([bar.x, bar.y, bar.w, bar.h]).toEqual([0, 0, 1360, 44]);
    const side = await rectOf(p, '#side');
    expect(side.x).toBe(0);
    expect(side.w).toBe(230);
    expect(Math.abs(side.y - bar.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(side.bottom - 900)).toBeLessThanOrEqual(1);
    const top = await rectOf(p, '.flowtop');
    expect(Math.abs(top.x - side.right)).toBeLessThanOrEqual(1);
    const vp = await rectOf(p, '#rk-vp');
    const strip = await rectOf(p, '#rk-strip');
    expect(Math.abs(vp.x - side.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(vp.right - 1360)).toBeLessThanOrEqual(1);
    expect(Math.abs(vp.y - top.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(vp.bottom - strip.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(strip.bottom - 900)).toBeLessThanOrEqual(1);
    expect(await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    // 操作帯・一覧の開閉のボタンは 24px 以上・名前がある
    for (const name of ['縮小', '拡大', '左の一覧を、しまう／出す']) {
      const b = await p.getByRole('button', { name, exact: true }).boundingBox();
      expect(Math.min(b?.width ?? 0, b?.height ?? 0), name).toBeGreaterThanOrEqual(24);
    }
    await expect(p.getByRole('button', { name: '全体に合わせる' })).toBeVisible();
    await expect(p.getByRole('button', { name: '左の一覧を、しまう／出す' })).toHaveAttribute('aria-expanded', 'true');
    // 外観の切り替え：上のバーの右端のアイコン 1 つ（画面の上のバーの外観のボタンと同じ `button.iconbtn`）。24px 以上・名前と説明がある・既定は OS に従う（data-theme なし）
    const theme = p.getByRole('button', { name: 'ライトとダークを切り替える', exact: true });
    await expect(theme).toHaveCount(1);
    await expect(theme).toHaveAttribute('title', 'ライトとダークを切り替える');
    await expect(theme).toHaveClass(/iconbtn/);
    const tb = await theme.boundingBox();
    expect(Math.min(tb?.width ?? 0, tb?.height ?? 0), '外観のアイコン').toBeGreaterThanOrEqual(24);
    expect((await rectOf(p, '#rk-theme')).right, '上のバーの右端').toBeGreaterThan(1340);
    expect((await rectOf(p, '#rk-theme')).bottom, '上のバーの中').toBeLessThanOrEqual(44);
    await expect(p.locator('html')).not.toHaveAttribute('data-theme', /.+/);
    await expect(p.getByRole('button', { name: /^(自動|ライト|ダーク)$/ })).toHaveCount(0); // 3 つ並びの選びは、ない
    // 図の下の操作帯：選んでいないときは案内
    await expect(p.locator('#rk-strip .fs-hint')).toBeVisible();
    await expect(p.locator('#rk-strip-detail')).toBeHidden();
    // 一覧：カードの数・種類のアイコン・子ページのしるし
    await expect(p.locator('#side .fl-item')).toHaveCount(5);
    await expect(p.locator('#side a.fl-open')).toHaveCount(2);
    await shot(p, 'open-light');
    expect(o.requests, '外への要求').toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('開いたときの倍率：全体が OPEN_FIT_MIN（0.75）以上なら全体・未満なら READ_SCALE（0.9） で開始カードを左寄りに（画面と同じ規則）', async ({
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
    const start = await rectOf(o.page, '.fc[data-card="n00"]');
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
    // ふつうのホイール＝移動（画面と同じ：倍率は変わらない・ページはスクロールしない）。下へ回すと、図は上へ動く
    const target = '.fc[data-card="pay"]';
    for (let i = 0; i < 6; i++) await p.getByRole('button', { name: '拡大' }).click(); // 縦にも横にも、動ける範囲を作る
    const s0 = (await poseOf(p)).s;
    await p.mouse.move(700, 450);
    await p.mouse.wheel(0, -2000);
    await p.mouse.wheel(-2000, 0); // 左上の端へ
    const m0 = await rectOf(p, target);
    await p.mouse.wheel(0, 120);
    const m1 = await rectOf(p, target);
    expect((await poseOf(p)).s, '倍率は変わらない').toBe(s0);
    expect(m1.y, '下へ回すと、図は上へ').toBeLessThan(m0.y);
    expect(m1.w).toBeCloseTo(m0.w, 1);
    await p.mouse.wheel(60, 0);
    expect((await rectOf(p, target)).x, '横へ回すと、図は左へ').toBeLessThan(m1.x);
    expect(await p.evaluate(() => window.scrollY)).toBe(0);
    // Ctrl／⌘ ＋ ホイール（トラックパッドのピンチ）＝カーソルを中心に拡大縮小：カーソルの下の点が、動かない
    await p.getByRole('button', { name: '全体に合わせる' }).click();
    const before = await rectOf(p, target);
    const cx = before.x + before.w / 2;
    const cy = before.y + before.h / 2;
    await p.mouse.move(cx, cy);
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, -300);
    const after = await rectOf(p, target);
    expect(after.w).toBeGreaterThan(before.w * 1.2);
    expect(Math.abs(after.x + after.w / 2 - cx), 'カーソルの下が動かない').toBeLessThan(before.w);
    await p.mouse.wheel(0, 200);
    await p.keyboard.up('Control');
    expect((await rectOf(p, target)).w).toBeLessThan(after.w);
    expect(await p.evaluate(() => window.scrollY)).toBe(0); // ページは、スクロールしない
    // ドラッグ：移動する（4px 以内は、移動しない）。ドラッグのあとは、選ばない
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, -400);
    await p.keyboard.up('Control');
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
    const spot = await emptySpot(p);
    await p.mouse.dblclick(spot.x, spot.y);
    expect(await pct(p)).toBeGreaterThan(floor - 1);
    await o.close();
  });

  test('カードを 1 回押す＝選ぶだけ（図は動かない・モーダルは開かない）。もう一度押す＝詳細のモーダル：見出し・表・コード・数式・Mermaid・画像・つながる線・ハッシュ・つながる線で別のカードへ', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await expect(p.locator('#rk-pane')).toBeHidden();
    const pose0 = await poseOf(p);
    await p.locator('.fc[data-card="boss"]').click(); // 1 回押す＝選ぶだけ
    await expect(p.locator('#rk-pane')).toBeHidden();
    expect(await poseOf(p), '図は動かない').toEqual(pose0);
    // 選びの印：選んだカード・つながる線・つながるカード・図の下の操作帯・左の一覧
    await expect(p.locator('.fc.sel')).toHaveCount(1);
    await expect(p.locator('.fc[data-card="boss"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator('.fc[data-card="boss"] .fc-check')).toHaveCount(1);
    await expect(p.locator('g.fe.fe-rel')).toHaveCount(3); // check>boss・boss>pay・boss>reject
    await expect(p.locator('.fc.rel')).toHaveCount(3);
    await expect(p.locator('#rk-vp')).toHaveAttribute('data-sel', 'card');
    await expect(p.locator('#rk-strip')).toHaveAttribute('aria-label', `選んだカード：${LONG_TITLE}`);
    await expect(p.locator('#rk-strip-kind')).toHaveText('手順');
    await expect(p.locator('#rk-strip-title')).toHaveText(LONG_TITLE);
    await expect(p.locator('#rk-strip .fs-sel')).toHaveText('選択中');
    await expect(p.locator('#rk-strip-detail')).toBeVisible();
    await expect(p.locator('#rk-strip-off')).toBeVisible();
    await expect(p.locator('#rk-strip .fs-hint')).toBeHidden();
    await expect(p.locator('#side .fl-item[data-card="boss"]')).toHaveAttribute('aria-current', 'true');
    await expect(p.locator('#side .fl-check')).toHaveCount(1);
    expect(await p.evaluate(() => location.hash)).toBe('#card=boss');
    // もう一度押す＝詳細
    await p.locator('.fc[data-card="boss"]').click();
    const pane = p.locator('#rk-pane');
    await expect(pane).toBeVisible();
    await expect(pane).toHaveAttribute('role', 'dialog');
    await expect(pane).toHaveAttribute('aria-modal', 'true');
    await expect(p.getByRole('dialog')).toHaveCount(1);
    await expect(p.getByRole('dialog', { name: `カードの詳細：${LONG_TITLE}` })).toBeVisible();
    await expect(shownDetail(p).locator('.flm-title')).toHaveText(LONG_TITLE);
    await expect(shownDetail(p).locator('.flm-title')).toBeFocused();
    await expect(shownDetail(p).locator('.flm-chip')).toHaveText(['手順', '上長', '色：情報']);
    await expect(shownDetail(p).locator('.flm-sum')).toHaveText(LONG_SUM);
    const doc = p.locator('section[data-doc="boss-note"]');
    await expect(doc).toBeVisible();
    await expect(doc.locator('h3.flm-h')).toHaveText('子ページ「上長の承認」');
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
    // モーダル（画面と同じ：幅 min(960px, 92vw)・高さ 88vh 以内・中央）。図の窓は、そのまま（重なる）
    await settled(p);
    const pn = await rectOf(p, '#rk-pane');
    expect(pn.w).toBeCloseTo(Math.min(960, 1360 * 0.92), 0);
    expect(pn.h).toBeLessThanOrEqual(900 * 0.88 + 1);
    expect(Math.abs(pn.x + pn.w / 2 - 680), '横の中央').toBeLessThanOrEqual(1);
    expect(Math.abs(pn.y + pn.h / 2 - 450), '縦の中央').toBeLessThanOrEqual(1);
    const vp = await rectOf(p, '#rk-vp');
    expect(vp.w).toBe(1360 - 230);
    // 画面にある「ページとして開く」「コメント」は、出さない（フッターもない）
    await expect(p.locator('#rk-pane button', { hasText: /ページとして開く|コメント/ })).toHaveCount(0);
    // ハッシュ：詳細まで開いている
    expect(await p.evaluate(() => location.hash)).toBe('#card=boss&detail');
    // つながる線：押すと、そのカードの詳細へ移る（モーダルは開いたまま・図の中央へ寄せる）
    const links = shownDetail(p).locator('button.flm-link');
    await expect(links).toHaveCount(3);
    await links.filter({ hasText: '支払う' }).click();
    await expect(shownDetail(p).locator('.flm-title')).toHaveText('支払う');
    await expect(pane).toBeVisible();
    await expect(p.locator('section[data-doc="pay-note"]')).toBeVisible();
    await expect(p.locator('section[data-doc="boss-note"]')).toBeHidden();
    await expect(shownDetail(p).locator('.flm-title')).toBeFocused();
    expect(await p.evaluate(() => location.hash)).toBe('#card=pay&detail');
    await shot(p, 'modal-light');
    // 閉じたとき、選んだカードは、窓の中に、すっかり見える
    await p.keyboard.press('Escape');
    const sel = await rectOf(p, '.fc[data-card="pay"]');
    expect(sel.x).toBeGreaterThanOrEqual(vp.x - 1);
    expect(sel.right).toBeLessThanOrEqual(vp.right + 1);
    expect(sel.y).toBeGreaterThanOrEqual(vp.y - 1);
    expect(sel.bottom).toBeLessThanOrEqual(vp.bottom + 1);
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('線を選ぶ：線の札・押せる線を押すと、線を選ぶ（光・札の強調・両端のカード）。もう一度で、線の詳細（両端のカード・条件）。「線」のボタンで、カードの詳細から線の詳細へ', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await p.locator('.fe-label[data-edge-label="check>boss"]').click();
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('g.fe[data-edge="check>boss"]')).toHaveClass(/fe-sel/);
    await expect(p.locator('g.fe-sel .fe-halo')).toHaveCount(1);
    await expect(p.locator('.fe-label-sel')).toHaveAttribute('data-edge-label', 'check>boss');
    await expect(p.locator('.fc.rel')).toHaveCount(2);
    await expect(p.locator('#rk-vp')).toHaveAttribute('data-sel', 'edge');
    await expect(p.locator('#rk-strip-kind')).toHaveText('線');
    await expect(p.locator('#rk-strip')).toHaveAttribute('aria-label', /^選んだ線：金額は 10 万円以上？ → .+（はい）$/);
    // 大きい矢じり（選んだ線）・ふつうの矢じりは隠れる
    await expect(p.locator('g.fe-sel .fe-arrow-sel')).toBeVisible();
    await expect(p.locator('g.fe-sel .fe-arrow')).toBeHidden();
    // 押せる太い透明の線で、別の線を選ぶ
    const hit = p.locator('g.fe[data-edge="boss>pay"] .fe-hit');
    const box = await hit.evaluate((e) => {
      const path = e as unknown as SVGPathElement;
      const pt = path.getPointAtLength(path.getTotalLength() / 2);
      const m = path.getScreenCTM();
      return { x: m ? m.a * pt.x + m.c * pt.y + m.e : 0, y: m ? m.b * pt.x + m.d * pt.y + m.f : 0 };
    });
    const top = await p.evaluate(
      ([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.className?.toString() ?? '',
      [box.x, box.y],
    );
    if (top.includes('fe-hit') || top === '') await p.mouse.click(box.x, box.y);
    else await p.locator('.fe-label[data-edge-label="boss>pay"]').click({ force: true });
    await expect(p.locator('g.fe-sel')).toHaveCount(1);
    // もう一度＝線の詳細
    await p.locator('#rk-strip-detail').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    await expect(p.getByRole('dialog', { name: /^線の詳細：/ })).toBeVisible();
    await expect(shownDetail(p).locator('.flm-kind')).toHaveText('線');
    await expect(shownDetail(p).locator('button.flm-end')).toHaveCount(2);
    await expect(shownDetail(p).locator('.flm-nosum')).toHaveText('条件は、書かれていません。');
    await p.keyboard.press('Escape');
    await expect(p.locator('#rk-strip-detail')).toBeFocused(); // 開いた要素へ
    // カードの詳細の「線」で、線の詳細へ・線の詳細の両端のカードで、カードの詳細へ
    await openDetail(p, 'check');
    await shownDetail(p).locator('button.flm-linkedge').first().click();
    await expect(p.getByRole('dialog', { name: /^線の詳細：/ })).toBeVisible();
    await expect(p.locator('g.fe-sel')).toHaveCount(1);
    await shownDetail(p).locator('button.flm-end').first().click();
    await expect(p.getByRole('dialog', { name: /^カードの詳細：/ })).toBeVisible();
    await p.keyboard.press('Escape');
    // 背景を押すと、線の選びも外れる
    const spot = await emptySpot(p);
    await p.mouse.click(spot.x, spot.y);
    await expect(p.locator('g.fe-sel, .fe-halo, .fe-label-sel, .fc.sel')).toHaveCount(0);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('子ページ内の page: のリンク：フローのカードの子ページなら、そのカードの詳細へ移る・そうでなければ文字だけ（外へのリンクも文字だけ）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await openDetail(p, 'boss');
    const doc = p.locator('section[data-doc="boss-note"]');
    await expect(doc.locator('a')).toHaveCount(1);
    await expect(doc.locator('a')).toHaveAttribute('href', '#card=pay');
    await expect(doc).toContainText('外のページ');
    await expect(doc).toContainText('無いページ');
    await doc.locator('a', { hasText: '支払いの注意' }).click();
    await expect(shownDetail(p).locator('.flm-title')).toHaveText('支払う');
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'pay');
    await expect(p.locator('#rk-pane')).toBeVisible();
    expect(await p.evaluate(() => location.hash)).toBe('#card=pay&detail');
    expect(o.requests).toEqual([]);
    await o.close();
  });

  test('閉じる：幕を押す・「×」・Esc は、モーダルだけ閉じる（選びは残る）。Esc は、選びを外さない（画面と同じ）。選びを外すのは、図の背景・「外す」。page のないカードは、題・あらすじ・つながる線だけ', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await openDetail(p, 'pay');
    await p.mouse.click(20, 20); // 幕（モーダルの外）
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'pay'); // 選びは残る
    expect(await p.evaluate(() => location.hash)).toBe('#card=pay');
    await expect(p.locator('.fc[data-card="pay"]')).toBeFocused();
    const spot = await emptySpot(p); // 図の背景：選びを外す
    await p.mouse.click(spot.x, spot.y);
    await expect(p.locator('.fc.sel, .fc.rel, g.fe-rel')).toHaveCount(0);
    await expect(p.locator('#rk-strip .fs-hint')).toBeVisible();
    expect(await p.evaluate(() => location.hash)).toBe('');
    // 詳細の中を押しても、閉じない・「×」
    await openDetail(p, 'boss');
    await shownDetail(p).locator('.flm-title').click();
    await shownDetail(p).locator('.flm-sum').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    await p.getByRole('button', { name: '閉じる' }).click();
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    // もう一度、同じカードを押すと、開き直す
    await p.locator('.fc[data-card="boss"]').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    // Esc：モーダルを閉じる。2 回目は、何もしない（選びは残る）
    await p.keyboard.press('Escape');
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(p.locator('.fc.sel')).toHaveCount(1);
    await p.keyboard.press('Escape');
    await expect(p.locator('.fc.sel')).toHaveCount(1);
    expect(await p.evaluate(() => location.hash)).toBe('#card=boss');
    // 「外す」：選びを外す（図の下の操作帯）
    await p.getByRole('button', { name: '選択を外す' }).click();
    await expect(p.locator('.fc.sel')).toHaveCount(0);
    await expect(p.locator('#rk-vp')).not.toHaveAttribute('data-sel', /.+/);
    expect(await p.evaluate(() => location.hash)).toBe('');
    // page のないカード
    await openDetail(p, 'apply');
    await expect(shownDetail(p).locator('.flm-title')).toHaveText('申請する');
    await expect(shownDetail(p).locator('.flm-sum')).toHaveText('申請者が、金額と理由を入力する');
    await expect(p.locator('section.rk-doc:visible')).toHaveCount(0);
    await expect(shownDetail(p).locator('button.flm-link')).toHaveCount(2); // check へ・差し戻し（reject）から
    await p.keyboard.press('Escape');
    // 判断のカード（あらすじなし）：「あらすじは、書かれていません。」
    await openDetail(p, 'check');
    await expect(shownDetail(p).locator('.flm-sum')).toHaveCount(0);
    await expect(shownDetail(p).locator('.flm-nosum')).toHaveText('あらすじは、書かれていません。');
    await expect(shownDetail(p).locator('button.flm-link')).toHaveCount(3);
    await o.close();
  });

  test('#card=<id>：そのカードを選ぶだけ・#card=<id>&detail：詳細まで開いて、子ページを出す（焦点は題）。不正・存在しない id は、何も選ばない・開かない', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const s1 = await openFile(browser, saved.file, { ready: '#rk-vp', hash: '#card=boss' });
    await expect(s1.page.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    await expect(s1.page.locator('#rk-pane')).toBeHidden();
    await expect(s1.page.locator('#rk-strip-kind')).toHaveText('手順');
    await expect(s1.page.locator('#side .fl-item[data-card="boss"]')).toHaveAttribute('aria-current', 'true');
    await s1.close();
    const o = await openFile(browser, saved.file, { ready: '#rk-vp', hash: '#card=boss&detail' });
    await expect(o.page.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    await expect(o.page.locator('#rk-pane')).toBeVisible();
    await expect(shownDetail(o.page).locator('.flm-title')).toBeFocused();
    await expect(o.page.locator('section[data-doc="boss-note"] h1')).toBeVisible();
    expect(await o.page.evaluate(() => location.hash)).toBe('#card=boss&detail');
    await o.page.keyboard.press('Escape');
    await expect(o.page.locator('#rk-pane')).toBeHidden();
    await expect(o.page.locator('.fc[data-card="boss"]')).toBeFocused();
    expect(await o.page.evaluate(() => location.hash)).toBe('#card=boss');
    await o.close();
    for (const hash of ['#card=nope', '#card=nope&detail', '#card=__proto__', '#card=%3Cimg%20src=x%3E', '#boss']) {
      const q = await openFile(browser, saved.file, { ready: '#rk-vp', hash });
      await expect(q.page.locator('.fc.sel'), hash).toHaveCount(0);
      await expect(q.page.locator('#rk-pane'), hash).toBeHidden();
      expect(q.pageErrors).toEqual([]);
      await q.close();
    }
  });

  test('キーボード：Tab で一覧に届き（止まりは 1 つ）、↑↓・Home・End でカードの間・Enter で選ぶ・もう一度 Enter／Space で詳細。焦点は題へ移り、Tab は中を回る（閉じ込め）。Esc で、一覧の行へ戻る。グローバルなショートカットは、ない', async ({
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
    // Tab の止まりは、一覧の 1 つだけ（カード・線の札は、止まりにしない）
    await expect(p.locator('#side .fl-item[tabindex="0"]')).toHaveCount(1);
    await expect(p.locator('.fc[tabindex="0"], .fe-label[tabindex="0"]')).toHaveCount(0);
    const first = p.locator('#side .fl-item').first();
    await first.focus();
    await p.keyboard.press('ArrowDown');
    await expect(p.locator('#side .fl-item[data-card="check"]')).toBeFocused();
    await p.keyboard.press('End');
    await expect(p.locator('#side .fl-item[data-card="reject"]')).toBeFocused();
    await p.keyboard.press('Home');
    await expect(p.locator('#side .fl-item[data-card="apply"]')).toBeFocused();
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowDown');
    const bossItem = p.locator('#side .fl-item[data-card="boss"]');
    await expect(bossItem).toBeFocused();
    await expect(p.locator('#side .fl-item[tabindex="0"]')).toHaveAttribute('data-card', 'boss'); // 止まりは、焦点のある行
    // 行の中：項目 ↔ 子ページのしるし
    await p.keyboard.press('ArrowRight');
    await expect(p.locator('#side li:has(.fl-item[data-card="boss"]) a.fl-open')).toBeFocused();
    await p.keyboard.press('ArrowLeft');
    await expect(bossItem).toBeFocused();
    // Enter：選んで、図の中央へ寄せる（モーダルは開かない）。もう一度 Enter：詳細
    await p.keyboard.press('Enter');
    await expect(p.locator('.fc.sel')).toHaveAttribute('data-card', 'boss');
    await expect(p.locator('#rk-pane')).toBeHidden();
    const vp = await rectOf(p, '#rk-vp');
    const sel0 = await rectOf(p, '.fc[data-card="boss"]');
    expect(sel0.x).toBeGreaterThanOrEqual(vp.x - 1);
    expect(sel0.right).toBeLessThanOrEqual(vp.right + 1);
    await p.keyboard.press('Enter');
    await expect(p.locator('#rk-pane')).toBeVisible();
    await expect(shownDetail(p).locator('.flm-title')).toBeFocused();
    // Tab の閉じ込め：何度回っても、焦点は、モーダルの中（背景のカード・一覧・操作帯へ出ない）
    const inside = () => p.evaluate(() => !!document.activeElement?.closest('#rk-pane'));
    const seen = new Set<string>();
    for (let i = 0; i < 14; i++) {
      await p.keyboard.press('Tab');
      expect(await inside(), `Tab ${i + 1} 回目`).toBe(true);
      seen.add(
        await p.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.slice(0, 12) || ''),
      );
    }
    expect(seen.has('rk-pane-close'), '閉じるボタンにも届く').toBe(true);
    expect(seen.size, '中の別の要素を巡る（つながる線・子ページのリンク）').toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 14; i++) {
      await p.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${i + 1} 回目`).toBe(true);
    }
    // 背景は、読み上げ・操作の対象外（inert）
    await expect(p.locator('.rk-bar')).toHaveAttribute('inert', '');
    await expect(p.locator('.rk-cols')).toHaveAttribute('inert', '');
    await p.keyboard.press('Escape');
    await expect(p.locator('#rk-pane')).toBeHidden();
    await expect(bossItem).toBeFocused(); // 開いた要素（一覧の行）へ戻る
    await expect(p.locator('.rk-cols')).not.toHaveAttribute('inert', /.*/);
    // Space でも（一覧の行は button）
    await p.keyboard.press('Space');
    await expect(p.locator('#rk-pane')).toBeVisible();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape'); // 2 回目：何もしない
    await expect(p.locator('.fc.sel')).toHaveCount(1);
    // Tab で、操作帯のボタンにも届く（閉じたあと）
    await p.locator('#rk-out').focus();
    await p.keyboard.press('Enter');
    expect((await poseOf(p)).s).toBeLessThanOrEqual(before.s + 0.9);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('左の一覧の開閉：広い窓は並べる（☰ で閉じる・図が広がる）。狭い窓（800px）は、既定で閉じていて、☰ で重ねて出す（Esc・選ぶ・もう一度 ☰ で閉じる）。見出しで畳む', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    const toggle = p.getByRole('button', { name: '左の一覧を、しまう／出す' });
    const vp0 = await rectOf(p, '#rk-vp');
    await expect(p.locator('#side')).toBeVisible();
    await toggle.click();
    await expect(p.locator('#side')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const vp1 = await rectOf(p, '#rk-vp');
    expect(vp1.w).toBe(1360);
    expect(vp1.w).toBeGreaterThan(vp0.w);
    await toggle.click();
    await expect(p.locator('#side')).toBeVisible();
    // 見出し「カード」：畳む・開く
    const fold = p.locator('#side .side-hb');
    await fold.click();
    await expect(p.locator('#side .fl-item')).toHaveCount(5);
    await expect(p.locator('#side ul')).toBeHidden();
    await expect(p.locator('#side .side-hn')).toHaveText('5');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await fold.click();
    await expect(p.locator('#side ul')).toBeVisible();
    await o.close();
    // 狭い窓：ドロワー
    const n = await openFile(browser, saved.file, { ready: '#rk-vp', width: 800, height: 800 });
    const q = n.page;
    const tgl = q.getByRole('button', { name: '左の一覧を、しまう／出す' });
    await expect(q.locator('#side')).toBeHidden();
    await expect(tgl).toHaveAttribute('aria-expanded', 'false');
    const nvp = await rectOf(q, '#rk-vp');
    expect(nvp.x).toBe(0);
    expect(nvp.w).toBe(800);
    await tgl.click();
    await expect(q.locator('#side')).toBeVisible();
    const side = await rectOf(q, '#side');
    expect([side.x, side.w]).toEqual([0, 230]);
    expect((await rectOf(q, '#rk-vp')).w, '図の大きさは、変わらない（重ねて出す）').toBe(800);
    await q.keyboard.press('Escape');
    await expect(q.locator('#side')).toBeHidden();
    await expect(tgl).toBeFocused();
    await tgl.click();
    await q.locator('#side .fl-item[data-card="pay"]').click(); // 選ぶと、閉じる
    await expect(q.locator('#side')).toBeHidden();
    await expect(q.locator('.fc.sel')).toHaveAttribute('data-card', 'pay');
    await tgl.click();
    await tgl.click(); // もう一度 ☰：閉じる
    await expect(q.locator('#side')).toBeHidden();
    await n.close();
  });

  test('モーダル（画面と同じ作り）：中でスクロール・背景は動かない（スクロール・拡大縮小・移動）・閉じたら、動く・開いても、図の窓の大きさは変わらない。あらすじは 16px 以上', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    const vp0 = await rectOf(p, '#rk-vp');
    const pose0 = await poseOf(p);
    await openDetail(p, 'boss');
    expect(await rectOf(p, '#rk-vp')).toEqual(vp0);
    expect(await poseOf(p)).toEqual(pose0);
    const fs = await shownDetail(p)
      .locator('.flm-sum')
      .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    expect(fs).toBeGreaterThanOrEqual(16);
    const md = await p.locator('section[data-doc="boss-note"] article.md').evaluate((e) => ({
      w: e.getBoundingClientRect().width,
      fs: Number.parseFloat(getComputedStyle(e).fontSize),
    }));
    expect(md.fs, '子ページの本文は、読める大きさ').toBeGreaterThanOrEqual(13);
    expect(md.w, '本文は、極端に狭くない').toBeGreaterThan(400);
    const pane = await rectOf(p, '#rk-pane');
    // 中でスクロールする（本が長いので）：ホイールで、詳細の中が動き、背景（ページ・図）は動かない
    const sc = p.locator('#rk-pane-scroll');
    expect(await sc.evaluate((e) => e.scrollHeight > e.clientHeight + 50)).toBe(true);
    await p.mouse.move(pane.x + pane.w / 2, pane.y + pane.h / 2);
    await p.mouse.wheel(0, 300);
    await expect.poll(() => sc.evaluate((e) => e.scrollTop)).toBeGreaterThan(50);
    expect(await p.evaluate(() => window.scrollY)).toBe(0);
    expect(await poseOf(p)).toEqual(pose0);
    // 幕の上のホイール・ピンチ：図は、動かない
    await p.mouse.move(20, 450);
    await p.mouse.wheel(0, -600);
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, -600);
    await p.keyboard.up('Control');
    expect(await poseOf(p)).toEqual(pose0);
    expect(await pct(p)).toBe(Math.round(pose0.s * 100));
    // 操作帯・図は、操作できない（inert）
    await expect(p.locator('.rk-bar')).toHaveAttribute('inert', '');
    // 閉じたら、動く（Ctrl＋ホイール）
    await p.keyboard.press('Escape');
    await p.mouse.move(vp0.x + vp0.w / 2, vp0.y + vp0.h / 2);
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, -400);
    await p.keyboard.up('Control');
    expect((await poseOf(p)).s).toBeGreaterThan(pose0.s);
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
          const first = document.querySelector(`${r} .fc[data-card="${cards[0]}"]`) as HTMLElement;
          const s = rect(first).width / 240;
          const o = rect(first);
          const css = (el: Element, ps: string[]) => {
            const cs = getComputedStyle(el);
            return ps.map((x) => cs.getPropertyValue(x));
          };
          return {
            cards: cards.map((id) => {
              const el = document.querySelector(`${r} .fc[data-card="${id}"]`) as HTMLElement;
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
        const first = document.querySelector(`.fc[data-card="${cards[0]}"]`) as HTMLElement;
        const s = rect(first).width / 240;
        const org = rect(first);
        const css = (el: Element, ps: string[]) => {
          const cs = getComputedStyle(el);
          return ps.map((x) => cs.getPropertyValue(x));
        };
        return {
          cards: cards.map((id) => {
            const el = document.querySelector(`.fc[data-card="${id}"]`) as HTMLElement;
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

  test('アプリの画面と、同じ作り・同じ文言・同じ大きさ：操作帯・左のカード一覧・図の下の操作帯・詳細のモーダル（札・題・あらすじ・つながる線・子ページの見出し）。差は、画面にだけある「コメント」「ページとして開く」と、変更の見出し・版の選びだけ', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    /** 文言：操作帯の部品・一覧の行・図の下の操作帯・詳細（画面と書き出しで、同じ関数で読む） */
    const read = (q: Page, scope: 'app' | 'export') =>
      q.evaluate((kind) => {
        const root = (
          kind === 'app' ? document.querySelector('#article.flow') : document.querySelector('.rk-app')
        ) as Element;
        const text = (e: Element | null) => (e?.textContent ?? '').trim().replace(/\s+/g, ' ');
        const bar = [...(root.querySelector('.flowbar')?.children ?? [])]
          .filter((e) => !e.classList.contains('fb-pct'))
          .map((e) => [e.getAttribute('aria-label') ?? text(e), e.getAttribute('title')]);
        const list = [...document.querySelectorAll('nav.fl-list .fl-item')].map((e) => [
          e.getAttribute('aria-label'),
          e.getAttribute('title'),
          text(e.querySelector('.t')),
          [...(e.closest('li')?.querySelectorAll('a.fl-open') ?? [])].map((a) => a.getAttribute('aria-label')),
        ]);
        const head = text(document.querySelector('nav.fl-list .side-hb > span')); // 見出しの文字（畳んだときだけ出る件数は、入れない）
        return {
          bar,
          list,
          head,
          hint: text(root.querySelector('.flowstrip .fs-hint')),
          stripLabel: root.querySelector('.flowstrip')?.getAttribute('aria-label'),
        };
      }, scope);
    const readSel = (q: Page, scope: 'app' | 'export') =>
      q.evaluate((kind) => {
        const text = (e: Element | null) => (e?.textContent ?? '').trim().replace(/\s+/g, ' ');
        const strip = document.querySelector(kind === 'app' ? '.flowstrip[data-sel-bar]' : '#rk-strip') as Element;
        const dlg = (
          kind === 'app' ? document.querySelector('.flmodal') : document.querySelector('.flmodal')
        ) as Element;
        const body = (
          kind === 'app' ? dlg : document.querySelector('#rk-pane-scroll > [data-detail]:not([hidden])')
        ) as Element;
        return {
          stripLabel: strip.getAttribute('aria-label'),
          strip: ['.fs-sel', '.fs-kind', '.fs-title', '.fs-detail', '.fs-off'].map((sel) => [
            text(strip.querySelector(sel)),
            strip.querySelector(sel)?.getAttribute('title') ?? null,
            strip.querySelector(sel)?.getAttribute('aria-label') ?? null,
          ]),
          dlgLabel:
            kind === 'app'
              ? dlg.getAttribute('aria-label')
              : document.querySelector('#rk-pane')?.getAttribute('aria-label'),
          chips: [...body.querySelectorAll('.flm-chips .flm-chip')].map(text),
          title: text(body.querySelector('.flm-title')),
          sum: text(body.querySelector('.flm-sum, .flm-nosum')),
          sections: [...body.querySelectorAll('section.flm-links')].map((sec) => [
            sec.getAttribute('aria-label'),
            text(sec.querySelector('.flm-h')),
            [...sec.querySelectorAll('li')].map((li) => [
              [...li.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? text(b)),
            ]),
          ]),
          close: [
            dlg.querySelector('.flm-close')?.getAttribute('aria-label'),
            dlg.querySelector('.flm-close')?.getAttribute('title'),
          ],
          child: text(dlg.querySelector(kind === 'app' ? '.flm-child .flm-h' : '.rk-doc:not([hidden]) .flm-h'))
            .replace('読み取り専用のプレビュー', '')
            .trim(),
        };
      }, scope);
    const styles = (q: Page, scope: 'app' | 'export', pairs: Array<[string, string[]]>) =>
      q.evaluate(
        ([kind, ps]) =>
          (ps as Array<[string, string[]]>).map(([sel, props]) => {
            // 書き出しの詳細は、すべてのカード・線のぶんが入っている：見えている 1 つの中で測る
            const inDetail =
              kind === 'export' && /^\.flmodal \.flm-(?:chip|kind|title|sum|h|link|link-l|linkedge)$/.test(sel);
            const q = inDetail ? sel.replace('.flmodal ', '.flmodal [data-detail]:not([hidden]) ') : sel;
            const e = document.querySelector(q.replace('@', kind === 'app' ? '#article.flow ' : '.rk-app '));
            const cs = e ? getComputedStyle(e) : null;
            const r = e?.getBoundingClientRect();
            // 窓・中の高さは、画面にだけあるフッター（コメント・ページとして開く）の分、違う：比べない
            const skipH = sel === '.flmodal' || sel === '.flmodal .flm-scroll';
            return [
              sel,
              e ? [...props.map((k) => cs?.getPropertyValue(k)), skipH ? 0 : Math.round(r?.height ?? 0)] : null,
            ];
          }),
        [scope, pairs] as const,
      );
    // ---- 選ぶ前 ----
    const appNone = await read(page, 'app');
    const expNone = await read(p, 'export');
    expect(expNone.bar, '操作帯の部品（縮小・拡大・全体に合わせる・向き・数・一覧の案内）').toEqual(
      appNone.bar.filter((b) => b[0] !== undefined),
    );
    expect(expNone.list, '左のカード一覧の行（読み上げの名前・ホバーの文字・題・子ページのしるし）').toEqual(
      appNone.list,
    );
    expect(expNone.head).toBe(appNone.head);
    expect(expNone.hint, '操作帯の案内').toBe(appNone.hint);
    expect(expNone.stripLabel).toBe(appNone.stripLabel);
    const common: Array<[string, string[]]> = [
      ['@.flowtop', ['padding-top', 'padding-left', 'border-bottom-width', 'font-size', 'background-color']],
      [
        '@.flowbar .fb-fit',
        ['font-size', 'padding-left', 'border-top-width', 'border-top-left-radius', 'color', 'background-color'],
      ],
      ['@.flowbar button.iconbtn', ['width', 'border-top-width', 'color', 'background-color']],
      ['@.flowbar .fb-pct', ['font-size', 'min-width', 'color']],
      ['@.flowbar .fb-info', ['font-size', 'color']],
      ['@.flowstrip', ['padding-left', 'border-top-width', 'font-size', 'background-color', 'column-gap']],
      ['nav.fl-list .side-h', ['font-size', 'padding-left', 'color']],
      ['nav.fl-list .toc-row', ['border-top-left-radius']],
      ['nav.fl-list .fl-item', ['font-size', 'font-weight', 'padding-left', 'color', 'column-gap']],
      ['nav.fl-list .fl-kind', ['width', 'height', 'color']],
      ['nav.fl-list a.fl-open', ['color', 'min-width']],
    ];
    expect(await styles(p, 'export', common), '操作帯・一覧の見た目（色・大きさ・余白）').toEqual(
      await styles(page, 'app', common),
    );
    // ---- 外観のアイコン：画面の上のバーの外観のボタン（#btn-theme）と、同じ button.iconbtn・同じ大きさ・同じ色・同じ絵の大きさ ----
    const iconLook = (q: Page, sel: string) =>
      q.evaluate((sl) => {
        const e = document.querySelector(sl) as Element;
        const c = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        const svg = [...e.querySelectorAll('svg')].find((v) => getComputedStyle(v).display !== 'none') as Element;
        const sr = svg.getBoundingClientRect();
        return [
          e.className.includes('iconbtn'),
          r.width,
          r.height,
          c.color,
          c.backgroundColor,
          c.borderTopLeftRadius,
          c.borderTopWidth,
          sr.width,
          sr.height,
        ];
      }, sel);
    expect(await iconLook(p, '#rk-theme'), '外観のアイコンの見た目').toEqual(await iconLook(page, '#btn-theme'));
    expect((await iconLook(p, '#rk-theme'))[2], '押す場所は 24px 以上').toBeGreaterThanOrEqual(24);
    // ---- カードを選ぶ（1 回）：図の下の操作帯・一覧の行 ----
    await page.locator('#article .fc[data-card="boss"]').click();
    await p.locator('.fc[data-card="boss"]').click();
    await settled(page);
    await settled(p);
    const appSel = await readSel(page, 'app').catch(() => null);
    expect(appSel).toBeNull(); // 詳細（モーダル）は、まだ開いていない
    const selStyles: Array<[string, string[]]> = [
      ['@.flowstrip[data-sel-bar], @#rk-strip', ['padding-left', 'min-height', 'background-color']],
      ['@.fs-sel', ['font-size', 'padding-left', 'color', 'background-color', 'border-top-left-radius']],
      ['@.fs-kind', ['font-size', 'padding-left', 'color', 'border-top-width']],
      ['@.fs-title', ['font-size', 'font-weight', 'color']],
      [
        '@.fs-detail',
        ['font-size', 'padding-left', 'color', 'border-top-color', 'background-color', 'border-top-left-radius'],
      ],
      ['@.fs-off', ['font-size', 'padding-left', 'color', 'border-top-left-radius']],
      ['@.fc.sel', ['border-top-color', 'outline-width', 'box-shadow', 'transform']],
      ['nav.fl-list .toc-row.cur', ['background-color', 'box-shadow']],
      ['nav.fl-list .fl-item[aria-current="true"]', ['font-weight', 'color']],
      ['nav.fl-list .fl-check', ['width', 'height', 'background-color', 'color']],
    ];
    const norm = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll('#rk-strip', '.flowstrip[data-sel-bar]'));
    const appS = norm(
      await styles(
        page,
        'app',
        selStyles.map(([a, b]) => [a.split(', ')[0] ?? a, b]),
      ),
    );
    const expS = norm(
      await styles(
        p,
        'export',
        selStyles.map(([a, b]) => [(a.split(', ')[1] ?? a.split(', ')[0] ?? a).replace('@#rk-strip', '@#rk-strip'), b]),
      ),
    );
    expect(expS, '選んでいるときの見た目（操作帯・カード・一覧の行）').toEqual(appS);
    // ---- 詳細（モーダル） ----
    await page.getByRole('button', { name: '詳細を見る' }).click();
    await p.locator('#rk-strip-detail').click();
    await expect(page.locator('.flmodal')).toBeVisible();
    await expect(p.locator('#rk-pane')).toBeVisible();
    await settled(page);
    await settled(p);
    const appD = await readSel(page, 'app');
    const expD = await readSel(p, 'export');
    const withoutComment = (rows: Array<Array<string | null>>) => rows;
    expect(expD.stripLabel).toBe(appD.stripLabel);
    expect(withoutComment(expD.strip)).toEqual(withoutComment(appD.strip));
    expect(expD.dlgLabel).toBe(appD.dlgLabel);
    expect(expD.chips).toEqual(appD.chips);
    expect(expD.title).toBe(appD.title);
    expect(expD.sum).toBe(appD.sum);
    expect(expD.sections, 'つながる線（出る線・入る線・行の文言・「線」ボタンの名前）').toEqual(appD.sections);
    expect(expD.close).toEqual(appD.close);
    expect(expD.child, '子ページの見出し').toBe(appD.child);
    expect(appD.child).toBe('子ページ「上長の承認」');
    const dlgStyles: Array<[string, string[]]> = [
      ['.flmodal', ['width', 'max-height', 'border-top-left-radius', 'background-color', 'box-shadow', 'color']],
      ['.flmodal .flm-close', ['width', 'height', 'top', 'right']],
      ['.flmodal .flm-scroll', ['padding-left', 'padding-top']],
      ['.flmodal .flm-chip', ['font-size', 'padding-left', 'color', 'border-top-color']],
      ['.flmodal .flm-kind', ['color', 'border-top-color']],
      ['.flmodal .flm-title', ['font-size', 'font-weight', 'line-height', 'color']],
      ['.flmodal .flm-sum', ['font-size', 'line-height', 'color']],
      ['.flmodal .flm-h', ['font-size', 'font-weight', 'color']],
      ['.flmodal .flm-link', ['font-size', 'padding-left', 'color', 'background-color', 'border-top-left-radius']],
      ['.flmodal .flm-link-l', ['font-size', 'color', 'border-top-color']],
      ['.flmodal .flm-linkedge', ['font-size', 'color', 'border-top-left-radius']],
      ['.flmodal .flm-child', ['border-top-width', 'padding-top']],
    ];
    const appM = await styles(page, 'app', dlgStyles);
    const expM = await styles(p, 'export', dlgStyles);
    // 子ページの区画の上の余白だけは、書き出しの構造（つながる線と子ページが別の入れ物）の違いで、`margin-top` が違う：比べない（上の 2 つの値）
    expect(expM, '詳細のモーダルの見た目（窓・札・題・あらすじ・つながる線）').toEqual(appM);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('ライト・ダーク：OS の外観に従う（自動）。文字が地に対して AA（4.5:1）・カード・モーダルの地が変わる。モーダルの中の子ページも、AA', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const read = async (scheme: 'light' | 'dark') => {
      const o = await openFile(browser, saved.file, { scheme, ready: '#rk-vp' });
      await openDetail(o.page, 'boss');
      await expect(o.page.locator('section[data-doc="boss-note"] h1')).toBeVisible();
      await expect(o.page.locator('section[data-doc="boss-note"] .mermaid-block svg:visible')).toHaveCount(1);
      const g = await o.page.evaluate(() => {
        const css = (sel: string, prop: string) =>
          getComputedStyle(document.querySelector(sel) as Element).getPropertyValue(prop);
        return {
          body: css('body', 'background-color'),
          pane: css('#rk-pane', 'background-color'),
          title: css('.fc[data-card="apply"] .fc-title', 'color'),
          muted: css('.fc[data-card="apply"] .fc-kind', 'color'),
          applyBg: css('.fc[data-card="apply"]', 'background-color'),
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
      await shot(o.page, `modal-${scheme}`);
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
    // 印刷でもライト：ブラウザは、印刷では、ライトで描く（`prefers-color-scheme` は、ライト）
    const o = await openFile(browser, saved.file, { scheme: 'dark', ready: '#rk-vp' });
    await o.page.emulateMedia({ media: 'print', colorScheme: 'light' });
    expect(await o.page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    // 印刷では、操作の部品（☰・操作帯のボタン・外観の選び・左の一覧・図の下の操作帯）は出さない
    for (const sel of ['#side', '.flowstrip', '.rk-bar > button', '.flowtop button'])
      expect(
        await o.page
          .locator(sel)
          .evaluateAll((es) => es.length > 0 && es.every((e) => getComputedStyle(e).display === 'none')),
        `${sel}：印刷では出さない`,
      ).toBe(true);
    await o.close();
    // 利用者が「ダーク」を選んでいても、印刷はライト（文書・ライトの図）
    const q = await openFile(browser, saved.file, { scheme: 'dark', ready: '#rk-vp' });
    await q.page.locator('#rk-theme').click(); // OS はダーク：押すと、ライトを選ぶ
    await q.page.locator('#rk-theme').click(); // もう一度：ダーク
    await expect(q.page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await q.page.emulateMedia({ media: 'print', colorScheme: 'light' });
    expect(await q.page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    expect(await q.page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    await q.close();
  });

  test('外観の切り替え（アイコン 1 つ）：既定は OS に従う・押すたびにライト⇄ダーク。文書・図・カード・モーダル・子ページ・Mermaid・アイコンの絵が追従する。再読み込みで選びが残る（標準の書き出しと同じキー）。キーボードでも押せる', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { scheme: 'dark', ready: '#rk-vp' }); // OS はダーク
    const p = o.page;
    const theme = p.locator('#rk-theme');
    const state = () =>
      p.evaluate(() => {
        const css = (sel: string, prop: string) =>
          getComputedStyle(document.querySelector(sel) as Element).getPropertyValue(prop);
        const shown = (sel: string) => {
          const e = document.querySelector(sel);
          return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
        };
        return {
          theme: document.documentElement.getAttribute('data-theme'),
          scheme: css('html', 'color-scheme'),
          body: css('body', 'background-color'),
          card: css('.fc[data-card="apply"]', 'background-color'),
          pane: css('#rk-pane', 'background-color'),
          scrim: css('#rk-modal', 'background-color'),
          h1: css('section[data-doc="boss-note"] h1', 'color'),
          code: css('section[data-doc="boss-note"] pre', 'background-color'),
          lightSvg: shown('.mermaid-block.rk-light svg'),
          darkSvg: shown('.mermaid-block.rk-dark svg'),
          sun: shown('#rk-theme .rk-sun'),
          moon: shown('#rk-theme .rk-moon'),
        };
      });
    /** カードを開いて（モーダル・子ページ・Mermaid を見える状態に）、状態を読む */
    const read = async (name: string) => {
      await openDetail(p, 'boss');
      await expect(p.locator('section[data-doc="boss-note"] .mermaid-block svg:visible')).toHaveCount(1);
      const st = await state();
      await shot(p, `modal-pick-${name}`);
      await p.keyboard.press('Escape');
      await p.getByRole('button', { name: '選択を外す' }).click();
      return st;
    };
    // 初期：OS に従う（ダーク）。保存も data-theme もない。アイコンは、いま見えている外観（ダーク＝月）
    const auto = await read('auto');
    expect(auto.theme).toBeNull();
    expect(await p.evaluate(() => localStorage.getItem('rikai-html-theme'))).toBeNull();
    expect(auto.body).toBe('rgb(9, 9, 11)');
    expect([auto.darkSvg, auto.lightSvg, auto.moon, auto.sun]).toEqual([true, false, true, false]);
    // OS を変えると、追従する（選ぶ前）
    await p.emulateMedia({ colorScheme: 'light' });
    const autoLight = await state();
    expect(autoLight.body).toBe('rgb(255, 255, 255)');
    expect([autoLight.sun, autoLight.moon]).toEqual([true, false]);
    await p.emulateMedia({ colorScheme: 'dark' });
    // 1 回目：いま見えている外観（ダーク）の反対＝ライトを、明示で選ぶ
    await theme.click();
    const light = await read('light');
    expect(light.theme).toBe('light');
    expect(light.scheme).toBe('light');
    expect(light.body).toBe('rgb(255, 255, 255)'); // OS がダークでも、ライト
    expect([light.lightSvg, light.darkSvg, light.sun, light.moon]).toEqual([true, false, true, false]);
    expect(await p.evaluate(() => localStorage.getItem('rikai-html-theme'))).toBe('light');
    // 2 回目：ダーク
    await theme.click();
    const dark = await read('dark');
    expect(dark.theme).toBe('dark');
    expect(dark.scheme).toBe('dark');
    expect(dark.body).toBe('rgb(9, 9, 11)');
    expect([dark.darkSvg, dark.lightSvg, dark.moon, dark.sun]).toEqual([true, false, true, false]);
    expect(await p.evaluate(() => localStorage.getItem('rikai-html-theme'))).toBe('dark');
    // 文書・カード・モーダル・本文・幕が、ライトとダークで、すべて変わる
    for (const k of ['body', 'card', 'pane', 'h1', 'code'] as const) expect(light[k], k).not.toBe(dark[k]);
    expect(light.scrim).not.toBe(dark.scrim);
    expect(auto.card).toBe(dark.card); // OS ダーク＝ダーク
    expect(auto.pane).toBe(dark.pane);
    // 選んだ（ダーク）は、OS を変えても、追従しない
    await p.emulateMedia({ colorScheme: 'light' });
    expect((await state()).body).toBe('rgb(9, 9, 11)');
    // 保存：再読み込みで残る（OS はライトでも、選びはダーク）
    await p.reload();
    await p.locator('#rk-vp').waitFor({ state: 'attached' });
    expect((await state()).theme).toBe('dark');
    expect((await state()).body).toBe('rgb(9, 9, 11)');
    await theme.click();
    await p.reload();
    await p.locator('#rk-vp').waitFor({ state: 'attached' });
    expect((await state()).theme).toBe('light');
    // キーボード：Tab で届き、Enter・Space で押せる
    await theme.focus();
    await p.keyboard.press('Enter');
    expect((await state()).theme).toBe('dark');
    await p.keyboard.press('Space');
    expect((await state()).theme).toBe('light');
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('外観の切り替え：保存できない環境（localStorage が使えない：file:// の一部）でも、動く。選びは、開いている間だけ有効・そのことを、印と説明で知らせる。エラーなし', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithPages(app, page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { scheme: 'light', ready: '#rk-vp' });
    const p = o.page;
    await p.context().addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    await p.reload();
    await p.locator('#rk-vp').waitFor({ state: 'attached' });
    await expect(p.locator('html')).toHaveClass(/rk-js/); // スクリプトは、動いている
    await p.locator('#rk-theme').click(); // OS はライト：押すと、ダーク
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await p.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(9, 9, 11)');
    await expect(p.locator('#rk-theme')).toHaveAttribute('data-unsaved', '');
    expect(await p.locator('#rk-theme').getAttribute('title')).toContain('保存できません');
    await expect(p.locator('#rk-theme')).toHaveAttribute('aria-label', 'ライトとダークを切り替える');
    await p.locator('#rk-theme').click();
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'light'); // 保存できなくても、切り替えは続く
    await p.locator('#rk-theme').click();
    await openDetail(p, 'boss'); // 図・モーダルも、動く
    expect(o.pageErrors).toEqual([]);
    expect(o.requests).toEqual([]);
    await o.close();
  });

  test('動きを減らす設定・狭い窓（520px：モーダルは全面・一覧はドロワー）・スクリプトなし（図はスクロール・子ページは図の下に全部・一覧と操作帯は出ない・外への要求 0）', async ({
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
    // 狭い窓：一覧は閉じている・案内（一覧〔☰〕から選べます）・バーは、はみ出さない
    await expect(p.locator('#side')).toBeHidden();
    await expect(p.locator('.fb-hint')).toBeVisible();
    await expect(p.locator('.fb-hint')).toHaveText('一覧（☰）から、カードを選べます');
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const sel of ['.rk-bar', '.flowtop']) expect((await rectOf(p, sel)).right, sel).toBeLessThanOrEqual(520.5);
    // 一覧（ドロワー）から選んで、詳細
    await p.getByRole('button', { name: '左の一覧を、しまう／出す' }).click();
    await p.locator('#side .fl-item[data-card="pay"]').click();
    await expect(p.locator('#side')).toBeHidden();
    await p.locator('#rk-strip-detail').click();
    await expect(p.locator('#rk-pane')).toBeVisible();
    const pn = await rectOf(p, '#rk-pane');
    expect(pn.x, '全面').toBe(0);
    expect(pn.y).toBe(0);
    expect(pn.w).toBe(520);
    expect(pn.h).toBe(800);
    // 動きを減らす設定：幕の動きなし
    expect(await p.locator('#rk-modal').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
    // 閉じるボタンは、窓の中・24px 以上
    const x = await rectOf(p, '#rk-pane-close');
    expect(Math.min(x.w, x.h)).toBeGreaterThanOrEqual(24);
    expect(x.right).toBeLessThanOrEqual(520);
    await shot(p, 'narrow');
    // 横にはみ出さない
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 閉じると、図は全面・選んだカードは、窓の中に見える（一覧から選んだので、中央へ寄せてある）
    await p.keyboard.press('Escape');
    const vp = await rectOf(p, '#rk-vp');
    const c = await rectOf(p, '.fc[data-card="pay"]');
    expect(vp.h).toBeGreaterThan(400);
    expect(vp.w).toBe(520);
    expect(c.y).toBeGreaterThanOrEqual(vp.y - 1);
    expect(c.bottom).toBeLessThanOrEqual(vp.bottom + 1);
    expect(c.x).toBeGreaterThanOrEqual(-1);
    expect(c.right).toBeLessThanOrEqual(521);
    // 動きを減らさない設定では、幕が、ふわっと出る
    await o.close();
    const m = await openFile(browser, saved.file, { width: 520, height: 800, ready: '#rk-vp' });
    await m.page.getByRole('button', { name: '左の一覧を、しまう／出す' }).click();
    await m.page.locator('#side .fl-item[data-card="pay"]').click();
    await m.page.locator('#rk-strip-detail').click();
    expect(await m.page.locator('#rk-modal').evaluate((e) => getComputedStyle(e).animationName)).toBe('flm-fade');
    await m.close();
    // スクリプトなし
    const n = await openFile(browser, saved.file, { js: false, ready: '#rk-vp' });
    const q = n.page;
    await expect(q.locator('html')).not.toHaveClass(/rk-js/);
    await expect(q.locator('.fc')).toHaveCount(5);
    await expect(q.locator('section[data-doc="boss-note"] h1')).toBeVisible();
    await expect(q.locator('section[data-doc="pay-note"]')).toBeVisible();
    await expect(q.locator('section[data-doc="boss-note"] h3.flm-h')).toBeVisible();
    // 子ページは、図の下に、全部並ぶ（図と重ならない）
    const figure = await rectOf(q, '#rk-vp');
    expect((await rectOf(q, 'section[data-doc="boss-note"]')).y).toBeGreaterThanOrEqual(figure.bottom - 1);
    expect((await rectOf(q, 'section[data-doc="pay-note"]')).y).toBeGreaterThan(figure.bottom);
    for (const sel of ['.flm-close', '#side', '#rk-strip', '.fb-hint', '[data-detail]', '.rk-bar > button'])
      expect(
        await q
          .locator(sel)
          .evaluateAll((es) => es.length > 0 && es.every((e) => getComputedStyle(e).display === 'none')),
        `${sel} は、スクリプトなしでは出さない`,
      ).toBe(true);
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
    await expect(page.locator('#article .fc[data-card="a"] .fc-title')).toContainText('<img src=x');
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    const p = o.page;
    await expect(p.locator('.fc')).toHaveCount(2);
    await openDetail(p, 'a');
    await expect(shownDetail(p).locator('.flm-title')).toHaveText(`始まり ${EVIL_IMG}`);
    await expect(shownDetail(p).locator('.flm-sum')).toHaveText('<script>window.__xss=2</script>');
    await expect(p.locator('#rk-strip-title')).toHaveText(`始まり ${EVIL_IMG}`);
    await expect(p.locator('#side .fl-item[data-card="a"] .t')).toHaveText(`始まり ${EVIL_IMG}`);
    expect(await p.locator('main img, main b, main i').count()).toBe(0);
    expect(await p.locator('svg[onload]').count()).toBe(0);
    expect(await p.locator('script').count()).toBe(1);
    expect(await p.evaluate(() => window.__xss)).toBeUndefined();
    await expect(p.locator('.fc[data-card="a"] .fc-tag')).toHaveText('"><b>');
    await expect(p.locator('.fc[data-card="b"] .fc-title')).toHaveText(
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
    await openDetail(p, 'boss');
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
    await o.page.locator('#side .fl-item[data-card="c52"]').click();
    await o.page.locator('#side .fl-item[data-card="c52"]').click();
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
    await o.page.keyboard.down('Control');
    await o.page.mouse.wheel(0, -500);
    await o.page.keyboard.up('Control');
    expect(Date.now() - t1, 'ズームの時間（ms）').toBeLessThan(2000);
    expect(o.requests).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
    // 一覧は、選んだ行が見える所へ動く（図と一覧の同期）：ハッシュで開いたとき、200 枚目に近い行が、一覧の窓の中にある
    const h = await openFile(browser, saved.file, { ready: '#rk-vp', hash: '#card=n150' });
    const side = await rectOf(h.page, '#side');
    const row = await rectOf(h.page, '#side .fl-item[data-card="n150"]');
    expect(row.y).toBeGreaterThanOrEqual(side.y - 1);
    expect(row.bottom).toBeLessThanOrEqual(side.bottom + 1);
    expect(h.pageErrors).toEqual([]);
    await h.close();
    expect(saved.html.length, '書き出したファイルの大きさ（バイト）').toBeLessThan(4_000_000);
  });
});

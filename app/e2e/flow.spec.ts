// フローのページ（F77。FL1：表示・画面）。実際の Chrome・本物のマウス・キーで確かめる。資料は、作り物。
// 確かめること：カードと線が出る（枚数・向き〔LR／TB〕・種類の形・色調）・配置の部品は、フローを開いたときだけ読む（Markdown のページでは読まない）・
// カード・線（札・押せる線）の選択と詳細・背景で外す・ドラッグで移動・ホイール／ボタンで拡大縮小・密度（LOD）・左のカード一覧（矢印キー・Tab の止まり）・
// カードを開いて子ページへ移る／戻ると選びと姿勢が残る・ダーク・狭い窓・最大表示・コメントの印を隠す・AI の文字が文字として出る（`<img onerror>` を実行しない）・外への通信 0 件。
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';

declare global {
  interface Window {
    /** AI の文字が、実行されたら、立つ印（立ってはならない） */
    __xss?: number;
  }
}

const SLUG = 'fl';
const TITLE = '経費の申請';

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
const EXPENSE = (over: { direction?: 'LR' | 'TB'; pages?: boolean; evil?: boolean } = {}) => ({
  direction: over.direction ?? 'LR',
  cards: [
    card('apply', '申請する', { kind: 'start', summary: '申請者が、金額と理由を入力する', tag: '申請者' }),
    card('check', over.evil ? '金額は？<img src=x onerror="window.__xss=1">' : '金額は 5 万円以上？', {
      kind: 'decision',
      ...(over.pages ? { page: 'check-rules' } : {}),
      ...(over.evil ? { summary: '<script>window.__xss=2</script>' } : {}),
    }),
    card('boss', '上長が承認する', {
      summary: '3 営業日以内に判断する',
      tag: '上長',
      tone: 'info',
      ...(over.pages ? { page: 'boss-approval' } : {}),
    }),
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

/** 大きなフロー：n 枚の鎖（10 枚ごとに分岐して合流）。縮小したときの密度（LOD）を試す */
function bigFlow(n: number) {
  const cards = Array.from({ length: n }, (_, i) =>
    card(`n${String(i).padStart(3, '0')}`, `手順 ${i}`, { summary: `説明 ${i}` }),
  );
  const edges = [];
  for (let i = 1; i < n; i++)
    edges.push({ from: cards[i - 1]?.id, to: cards[i]?.id, label: i % 10 === 0 ? '分岐' : undefined });
  for (let i = 10; i + 3 < n; i += 10) edges.push({ from: cards[i]?.id, to: cards[i + 3]?.id });
  return { direction: 'LR', cards, edges };
}

async function make(app: RikaiApp, flow: unknown, slug = SLUG, title = TITLE): Promise<void> {
  const made = await app.cli(['new', slug, '--flow', '--title', title], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}

/** 子ページつきのフロー：作ってから、`apply` で、子ページ 2 枚（Markdown）と、`page` つきの新しい版を足す */
async function makeWithPages(app: RikaiApp): Promise<void> {
  await make(app, EXPENSE());
  await app.apply(
    {
      pages: [
        { id: 'check-rules', title: '判断の規則', markdown: '# 判断の規則\n\n5 万円で分かれます。\n', parent: 'root' },
        { id: 'boss-approval', title: '上長の承認', markdown: '# 上長の承認\n\n3 営業日以内。\n', parent: 'root' },
      ],
      revisions: [{ page: 'root', flow: EXPENSE({ pages: true }) }],
    },
    { topic: SLUG },
  );
}

async function openFlow(page: Page, slug = SLUG, title = TITLE): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText(title);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}

const cardOf = (page: Page, id: string) => page.locator(`#article [data-card="${id}"]`);
const listOf = (page: Page, id: string) => page.locator(`nav.fl-list [data-card="${id}"]`);
const pct = async (page: Page): Promise<number> =>
  Number.parseInt((await page.locator('.fb-pct').textContent()) ?? '0', 10);
const worldTransform = (page: Page): Promise<string> =>
  page.locator('.flowworld').evaluate((e) => (e as HTMLElement).style.transform);
/** 姿勢が落ち着くまで待つ（詳細の帯が出て、窓の大きさが変わると、姿勢が、範囲に収め直される）：続けて 2 回、同じ値 */
async function settledTransform(page: Page): Promise<string> {
  let last = '';
  await expect
    .poll(async () => {
      const now = await worldTransform(page);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return last;
}
const box = async (loc: Locator) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return b;
};

test.describe.configure({ timeout: 60_000 });

test('フローが出る：カード 5 枚・線 6 本・向き LR（段が左から右へ）。種類は形・名前の文字で区別・色調は枠の色が違う。配置の部品は、開いたときだけ読む', async ({
  app,
  page,
}) => {
  const loaded: string[] = [];
  page.on('request', (r) => {
    if (/\/assets\/layout\.js/.test(r.url())) loaded.push(r.url());
  });
  await make(app, EXPENSE());
  expect(loaded, 'Markdown のページを開いただけでは、配置の部品を読まない').toEqual([]);
  await openFlow(page);
  expect(loaded).toHaveLength(1);

  await expect(page.locator('#article .fc')).toHaveCount(5);
  await expect(page.locator('#article g.fe')).toHaveCount(6);
  await expect(page.locator('.fb-info').first()).toHaveText('向き：左から右');
  // LR：段が、左から右へ
  const x = async (id: string) => (await box(cardOf(page, id))).x;
  expect(await x('apply')).toBeLessThan(await x('check'));
  expect(await x('check')).toBeLessThan(await x('boss'));
  expect(await x('boss')).toBeLessThan(await x('pay'));
  // 全体表示で、すべてのカードが窓に収まる
  const vp = await box(page.locator('.flowvp'));
  for (const id of ['apply', 'check', 'boss', 'pay', 'reject']) {
    const b = await box(cardOf(page, id));
    expect(b.x).toBeGreaterThanOrEqual(vp.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
    expect(b.y).toBeGreaterThanOrEqual(vp.y - 1);
    expect(b.y + b.height).toBeLessThanOrEqual(vp.y + vp.height + 1);
  }
  // 種類：形（開始＝丸みの強い箱・判断＝切り欠きの SVG・終了＝二重の枠）と、名前の文字
  const radius = (id: string) =>
    cardOf(page, id).evaluate((e) => Number.parseFloat(getComputedStyle(e).borderTopLeftRadius));
  expect(await radius('apply')).toBeGreaterThan(40);
  expect(await radius('boss')).toBeLessThan(12);
  await expect(cardOf(page, 'check').locator('svg.fc-shape polygon')).toHaveCount(1);
  expect(await cardOf(page, 'pay').evaluate((e) => getComputedStyle(e).boxShadow)).toContain('inset');
  for (const [id, name] of [
    ['apply', '開始'],
    ['check', '判断'],
    ['boss', '手順'],
    ['pay', '終了'],
  ] as const)
    await expect(cardOf(page, id)).toContainText(name);
  await expect(cardOf(page, 'apply')).toContainText('申請者');
  // 色調：枠の色が違う（良い＝緑・悪い＝赤・情報＝青・標準＝灰）
  const border = (id: string) => cardOf(page, id).evaluate((e) => getComputedStyle(e).borderTopColor);
  const colors = [await border('pay'), await border('reject'), await border('boss'), await border('apply')];
  expect(new Set(colors).size).toBe(4);
  // 線の札：label・condition。札のない線は、札を出さない
  await expect(page.locator('[data-edge-label="check>boss"]')).toContainText('はい');
  await expect(page.locator('[data-edge-label="check>boss"]')).toContainText('amount >= 50000');
  await expect(page.locator('[data-edge-label="apply>check"]')).toHaveCount(0);
});

test('向き TB：段が、上から下へ。新しい版（apply）で、向きと位置が変わる。文字だけ直した版は、カードの位置が動かない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  // 配置の座標（カードの左上。外接を原点にした世界の座標：窓の大きさ・拡大縮小に依らない）
  const pos = async () =>
    Promise.all(
      ['apply', 'check', 'boss', 'pay', 'reject'].map((id) =>
        cardOf(page, id).evaluate((e) => [
          Number.parseFloat((e as HTMLElement).style.left),
          Number.parseFloat((e as HTMLElement).style.top),
        ]),
      ),
    );
  const lr = await pos();
  // 文字だけ直した版（v2）：位置は、同じ
  const edited = EXPENSE();
  edited.cards[0] = card('apply', '申請を出す（直した題）', { kind: 'start', summary: '別のあらすじ', tag: '申請者' });
  await app.apply({ revisions: [{ page: 'root', flow: edited }] }, { topic: SLUG });
  await expect(cardOf(page, 'apply')).toContainText('申請を出す');
  expect(await pos()).toEqual(lr);
  // 向きを変えた版（v3）
  await app.apply({ revisions: [{ page: 'root', flow: { ...EXPENSE({ direction: 'TB' }) } }] }, { topic: SLUG });
  await expect(page.locator('.fb-info').first()).toHaveText('向き：上から下');
  await expect
    .poll(async () => (await box(cardOf(page, 'boss'))).y)
    .toBeGreaterThan((await box(cardOf(page, 'check'))).y);
  expect((await box(cardOf(page, 'apply'))).y).toBeLessThan((await box(cardOf(page, 'check'))).y);
});

test('選ぶ：カード・線の札・押せる線（本物のマウスで、線の上を押す）を選ぶと詳細が出る。背景を押すと外す。ドラッグのあとは外さない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await expect(page.locator('.flowdetail')).toHaveCount(0);

  await cardOf(page, 'boss').click();
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
  await expect(listOf(page, 'boss')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.flowdetail')).toContainText('上長が承認する');
  await expect(page.locator('.flowdetail')).toContainText('3 営業日以内に判断する');
  // つながる線（選ぶと、その線）
  await page.locator('.fd-links button', { hasText: '承認' }).click();
  await expect(page.locator('g.fe-sel')).toHaveCount(1);
  await expect(page.locator('[data-edge-label="boss>pay"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.flowdetail')).toContainText('承認');

  // 線の札
  await page.locator('[data-edge-label="check>boss"]').click();
  await expect(page.locator('.flowdetail')).toContainText('amount >= 50000');

  // 押せる線（札のない線）：線の中ほどを、本物のマウスで押す
  const pt = await page.locator('[data-edge="apply>check"] .fe-hit').evaluate((p) => {
    const path = p as unknown as SVGPathElement;
    const m = path.getPointAtLength(path.getTotalLength() / 2);
    const c = path.getScreenCTM() as DOMMatrix;
    return { x: m.x * c.a + m.y * c.c + c.e, y: m.x * c.b + m.y * c.d + c.f };
  });
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('g.fe-sel')).toHaveAttribute('data-edge', 'apply>check');
  await expect(page.locator('.flowdetail')).toContainText('線');

  // 背景を押すと外す
  const vp = await box(page.locator('.flowvp'));
  await page.mouse.click(vp.x + 6, vp.y + 6);
  await expect(page.locator('.flowdetail')).toHaveCount(0);

  // ドラッグ（拡大してから、背景をつかんで動かす）：移動する・選びは外れない
  await cardOf(page, 'pay').click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  const before = await worldTransform(page);
  const vp2 = await box(page.locator('.flowvp'));
  await page.mouse.move(vp2.x + 8, vp2.y + vp2.height - 8);
  await page.mouse.down();
  await page.mouse.move(vp2.x + 80, vp2.y + vp2.height - 60, { steps: 6 });
  await page.mouse.up();
  expect(await worldTransform(page)).not.toBe(before);
  await expect(page.locator('.flowdetail')).toContainText('支払う');
});

test('拡大縮小：ボタン・ホイール（カーソルを中心に）・全体に合わせる・密度（LOD：縮小が進むと、あらすじ→題を出さない）', async ({
  app,
  page,
}) => {
  await make(app, bigFlow(60));
  await openFlow(page);
  const vp = page.locator('.flowvp');
  const fit = await pct(page);
  expect(fit).toBeLessThan(35); // 60 枚の鎖は、窓に収めると、小さい
  await expect(vp).toHaveAttribute('data-lod', 'box');
  await expect(cardOf(page, 'n000').locator('.fc-title')).toBeHidden();
  // ボタンで拡大
  const b = await box(vp);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -300);
  await expect.poll(() => pct(page)).toBeGreaterThan(fit * 2);
  // 読める倍率まで：題が出る→あらすじも出る
  while ((await pct(page)) < 60) await page.getByRole('button', { name: '拡大', exact: true }).click();
  await expect(vp).toHaveAttribute('data-lod', 'full');
  await expect(page.locator('#article .fc:visible .fc-sum').first()).toBeVisible();
  await page.getByRole('button', { name: '縮小', exact: true }).click();
  // 全体に合わせる：元の倍率
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  expect(await pct(page)).toBe(fit);
  await expect(vp).toHaveAttribute('data-lod', 'box');
  // 下限は全体に合わせる（これ以上、縮まない）
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => pct(page)).toBe(fit);
});

test('左のカード一覧：1 枚 1 行・Tab の止まりは 1 つ・矢印／Home／End で動く・押すと選んで中央へ・子ページのしるし', async ({
  app,
  page,
}) => {
  await makeWithPages(app);
  await openFlow(page);
  const items = page.locator('nav.fl-list .fl-item');
  await expect(items).toHaveCount(5);
  await expect(page.locator('nav.fl-list')).toHaveAccessibleName('フローのカードの一覧');
  const stops = await items.evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex === 0).length);
  expect(stops).toBe(1);
  await expect(listOf(page, 'check').locator('xpath=..').locator('a.fl-open')).toHaveAttribute(
    'href',
    `#/${SLUG}/check-rules`,
  );

  await items.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.nth(4)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(4)).toBeFocused(); // 端で止まる
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
  // Tab は、一覧の外へ出る（一覧の中の行を、1 つずつ通らない）
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowRight'); // 子ページのリンク
  await expect(listOf(page, 'boss').locator('xpath=..').locator('a.fl-open')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('nav.fl-list'))).toBe(false);

  // 押す（Enter）：選んで、中央へ寄せる（拡大して、右の端へ動かした窓で、選んだカードが、窓に、すっかり見える）
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  await page.getByRole('button', { name: '拡大', exact: true }).hover();
  const vp0 = await box(page.locator('.flowvp'));
  await page.mouse.move(vp0.x + vp0.width - 8, vp0.y + vp0.height / 2);
  await page.mouse.down();
  await page.mouse.move(vp0.x + 8, vp0.y + vp0.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(cardOf(page, 'apply')).not.toBeInViewport({ ratio: 0.5 });
  await items.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(cardOf(page, 'apply')).toHaveAttribute('aria-pressed', 'true');
  await expect(cardOf(page, 'apply')).toBeInViewport({ ratio: 1 });
});

test('カードを開く：ダブルクリックで子ページへ（パンくずつき）・戻ると、選んでいたカードと拡大の姿勢が残る。page のないカードは動かない。詳細の「開く」・ブラウザの戻る', async ({
  app,
  page,
}) => {
  await makeWithPages(app);
  await openFlow(page);
  await cardOf(page, 'apply').dblclick(); // page がない
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/root$`));
  // 拡大して、カードを選び、開く
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  await listOf(page, 'boss').click();
  await expect(page.locator('.flowdetail')).toBeVisible();
  const zoom = await pct(page);
  const transform = await settledTransform(page);
  await cardOf(page, 'boss').dblclick();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/boss-approval$`));
  await expect(page.locator('#article')).toContainText('3 営業日以内。');
  await expect(page.locator('#article')).not.toHaveClass(/\bflow\b/);
  await expect(page.locator('#docbar .crumbs')).toContainText('上長の承認');
  await expect(page.locator('#btn-save-md')).toBeVisible(); // Markdown のページは、いつもどおり
  // パンくず → フロー：選びと姿勢が戻る
  await page.locator('#docbar .crumbs a').first().click();
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
  await expect(listOf(page, 'boss')).toHaveAttribute('aria-current', 'true');
  expect(await pct(page)).toBe(zoom);
  // 姿勢：倍率は同じ・位置は、ほぼ同じ（戻ったときの窓の大きさの、わずかな違いで、移動の範囲に収め直される：10px 以内）
  const nums = (t: string): number[] => (t.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const [x0 = 0, y0 = 0, k0 = 0] = nums(transform);
  const [x1 = 0, y1 = 0, k1 = 0] = nums(await settledTransform(page));
  expect(k1).toBeCloseTo(k0, 5);
  expect(Math.abs(x1 - x0)).toBeLessThanOrEqual(10);
  expect(Math.abs(y1 - y0)).toBeLessThanOrEqual(10);
  // 詳細の「開く」・ブラウザの戻る
  await listOf(page, 'check').click(); // 拡大した窓では、カードが、窓の端（左の一覧の取っ手の下）にあるので、一覧から選ぶ
  await page.getByRole('button', { name: /子ページ「判断の規則」を開く/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/check-rules$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/root$`));
  await expect(cardOf(page, 'check')).toHaveAttribute('aria-pressed', 'true');
  // 左のページの木に、フローのアイコンと、子ページ
  await expect(page.locator('#side .tree a', { hasText: '上長の承認' })).toBeVisible();
  await expect(page.locator('#side .tree a.cur svg.lucide-workflow')).toHaveCount(1);
});

test('「並べて比べる」「Markdown の保存」は、フローでは出さない（切り替えは「通常｜変更を重ねる」だけ：`flow-compare.spec.ts`。保存は「フロー（JSON）」「HTML」：`flow-export.spec.ts`）。版の選択は使える（過去の版を開ける）', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await app.apply({ revisions: [{ page: 'root', flow: EXPENSE({ direction: 'TB' }) }] }, { topic: SLUG });
  await openFlow(page);
  await expect(page.locator('#docbar .verpick select')).toBeVisible();
  await expect(page.locator('#docbar .modeseg button')).toHaveCount(2); // 通常｜変更を重ねる
  await expect(page.locator('#btn-compare')).toHaveCount(0);
  await expect(page.locator('#btn-save-md')).toHaveCount(0);
  await expect(page.locator('#btn-save-flow, #btn-save-html')).toHaveCount(2);
  await expect(page.locator('#actbar')).toBeHidden();
  await expect(page.locator('#regbtn')).toBeHidden();
  await page.locator('#docbar .verpick select').selectOption('1');
  await expect(page.locator('.fb-info').first()).toHaveText('向き：左から右');
  await expect(page.locator('#docbar .pastver')).toBeVisible();
});

test('AI の文字は、文字として出る：<img onerror>・<script> を実行しない（要素にならない）。外への通信 0 件', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE({ evil: true }));
  await openFlow(page);
  await expect(cardOf(page, 'check')).toContainText('<img src=x onerror="window.__xss=1">');
  await cardOf(page, 'check').click();
  await expect(page.locator('.flowdetail')).toContainText('<script>window.__xss=2</script>');
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('#app img[src="x"], #article script, #article img').count()).toBe(0);
  expect(app.external).toEqual([]);
});

test('ダーク：文字・枠・線が読める（コントラスト）。ライトとダークで、カードの地が変わる', async ({ app, page }) => {
  await make(app, EXPENSE());
  await openFlow(page);
  const read = async () => {
    const t = await cardOf(page, 'boss').evaluate((e) => {
      const s = getComputedStyle(e);
      const title = getComputedStyle(e.querySelector('.fc-title') as Element);
      const sum = getComputedStyle(e.querySelector('.fc-sum') as Element);
      return { bg: s.backgroundColor, ink: title.color, muted: sum.color, border: s.borderTopColor };
    });
    const line = await page
      .locator('.fe-line')
      .first()
      .evaluate((e) => getComputedStyle(e).stroke);
    const paper = await page.locator('.flowvp').evaluate((e) => getComputedStyle(e).backgroundColor);
    return { ...t, line, paper };
  };
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await read();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(async () => (await read()).paper).not.toBe(light.paper);
  const dark = await read();
  expect(dark.bg).not.toBe(light.bg);
  expect(contrast(dark.ink, dark.bg)).toBeGreaterThan(7);
  expect(contrast(dark.muted, dark.bg)).toBeGreaterThan(4.5);
  expect(contrast(light.muted, light.bg)).toBeGreaterThan(4.5);
  expect(contrast(dark.line, dark.paper)).toBeGreaterThan(3); // 線（図形）は 3:1
  expect(contrast(light.line, light.paper)).toBeGreaterThan(3);
  expect(contrast(dark.border, dark.paper)).toBeGreaterThan(3);
  // 選んだカードの輪（アクセント）も、見える
  await cardOf(page, 'boss').click();
  const ring = await cardOf(page, 'boss').evaluate((e) => getComputedStyle(e).outlineColor);
  expect(contrast(ring, dark.paper)).toBeGreaterThan(3);
});

test('狭い窓（520px）：図は使える（ボタン・ドラッグ）・一覧（☰）の案内が出る・一覧のドロワーから選ぶと、閉じて選ぶ', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await page.setViewportSize({ width: 520, height: 800 });
  await openFlow(page);
  await expect(page.locator('.fb-hint')).toBeVisible();
  await expect(page.locator('.fb-hint')).toContainText('一覧（☰）');
  const vp = await box(page.locator('.flowvp'));
  expect(vp.width).toBeGreaterThan(200); // 右のコメント欄が、列を取る（Markdown のページと同じ）
  expect(vp.height).toBeGreaterThan(300);
  // ボタンは 24px 以上
  for (const name of ['縮小', '拡大']) {
    const b = await box(page.getByRole('button', { name, exact: true }));
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(24);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.locator('#btn-side').click();
  await expect(page.locator('nav.fl-list')).toBeVisible();
  await listOf(page, 'pay').click();
  await expect(cardOf(page, 'pay')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('nav.fl-list')).toBeHidden(); // ドロワーは、選んだら閉じる
  await expect(page.locator('.flowdetail')).toContainText('支払う');
});

test('最大表示（F74）：図が窓いっぱい・選びが残る。Esc の順は、いつもどおり（最大表示を解く）。印を隠しても、図は変わらない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await cardOf(page, 'boss').click();
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  const win = page.viewportSize() ?? { width: 1360, height: 900 };
  await expect.poll(async () => (await box(page.locator('.flowvp'))).width).toBeGreaterThan(win.width - 4);
  await expect(page.locator('#docbar')).toBeHidden();
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
  // 印を隠す（最大表示の帯）：図は、そのまま
  await page.locator('.max-marks').click();
  await expect(page.locator('body')).toHaveClass(/hide-marks/);
  await expect(page.locator('#article .fc')).toHaveCount(5);
  await expect(cardOf(page, 'boss')).toBeVisible();
  await page.locator('.max-marks').click();
  await expect(page.locator('body')).not.toHaveClass(/hide-marks/);
  // Esc：最大表示を解く（選びは、Esc の段ではない：残る）
  await page.keyboard.press('Escape');
  await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
});

test('Markdown のページは、変わらない：本文の番号づけが出る。フローの一覧・図は出ない。フローから戻っても、同じ', async ({
  app,
  page,
}) => {
  await expect(page.locator('#article .blk').first()).toBeVisible();
  await expect(page.locator('#article.flow')).toHaveCount(0);
  await expect(page.locator('nav.fl-list')).toHaveCount(0);
  await make(app, EXPENSE());
  await openFlow(page);
  await expect(page.locator('nav.fl-list')).toBeVisible();
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${app.slug}/root`);
  await expect(page.locator('#article .blk').first()).toBeVisible();
  await expect(page.locator('#article.flow')).toHaveCount(0);
  await expect(page.locator('nav.fl-list')).toHaveCount(0);
  await expect(page.locator('#btn-save-md')).toBeVisible();
});

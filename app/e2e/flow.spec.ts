// フローのページ（F77。FL1：表示・画面）。実際の Chrome・本物のマウス・キーで確かめる。資料は、作り物。
// 確かめること：カードと線が出る（枚数・向き〔LR／TB〕・種類の形・色調）・配置の部品は、フローを開いたときだけ読む（Markdown のページでは読まない）・
// カード・線（札・押せる線）の選択と詳細・背景で外す・ドラッグで移動・ホイール／ボタンで拡大縮小・密度（LOD）・左のカード一覧（矢印キー・Tab の止まり）・
// カードを開いて子ページへ移る／戻ると選びと姿勢が残る・ダーク・狭い窓・最大表示・コメントの印を隠す・AI の文字が文字として出る（`<img onerror>` を実行しない）・外への通信 0 件。
// デモで見つかった直し：トピックを切り替えても、左のカード一覧が消えない・開いたときの倍率（全体が 0.75 以上なら全体・未満なら 0.9 で、開始カードを見せる）・図の上のクリックで、図が動かない（一覧から選んだときだけ寄せる）・
// 小さい全体表示からのダブルクリックで、子ページが開く・詳細の帯は図に重なる（窓が縮まない）・窓が一時的に 0 になっても、姿勢が戻らない。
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

/**
 * 横長（LR）・縦長（TB）のフロー：17 枚（開始 1 つ＋手順の鎖。途中に判断・近道）。全体に合わせると、題が読めない小ささになる（LR で、窓の幅の 6 分の 1 ほど）。
 * `w03` に子ページ（`child-a`）。デモ（経費精算・物語）と同じ形：版 2 で、子ページを足す
 */
const WIDE_IDS = Array.from({ length: 17 }, (_, i) => `w${String(i).padStart(2, '0')}`);
function wideFlow(direction: 'LR' | 'TB' = 'LR', withPage = false) {
  const cards = WIDE_IDS.map((id, i) =>
    card(id, i === 0 ? '始まりの手順' : `手順 ${i} を行う`, {
      kind: i === 0 ? 'start' : i === 16 ? 'end' : i % 5 === 0 ? 'decision' : 'step',
      summary: `手順 ${i} の説明`,
      ...(withPage && i === 3 ? { page: 'child-a' } : {}),
    }),
  );
  const edges: Array<Record<string, unknown>> = WIDE_IDS.slice(1).map((id, i) => ({ from: WIDE_IDS[i], to: id }));
  edges.push({ from: 'w05', to: 'w08', label: '近道' }, { from: 'w10', to: 'w13', label: '飛ばす' });
  return { direction, cards, edges };
}
async function makeWide(app: RikaiApp, direction: 'LR' | 'TB' = 'LR'): Promise<void> {
  await make(app, wideFlow(direction));
  await app.apply(
    {
      pages: [{ id: 'child-a', title: '手順 3 の絵コンテ', markdown: '# 手順 3\n\n場面です。\n', parent: 'root' }],
      revisions: [{ page: 'root', flow: wideFlow(direction, true) }],
    },
    { topic: SLUG },
  );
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
/** 姿勢が落ち着くまで待つ（窓の大きさが変わると、姿勢が、範囲に収め直される）：続けて 2 回、同じ値 */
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
  // 全体表示で、すべてのカードが窓に収まる（開いたときは、全体が 0.75 未満なら、読める倍率〔0.9〕で開く：窓の幅しだい。ここでは、全体に合わせて確かめる）
  await page.getByRole('button', { name: '全体に合わせる' }).click();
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

test('選ぶ：カード・線の札・押せる線（本物のマウスで、線の上を押す）を選ぶと、操作帯に出る。もう一度押す・「詳細を見る」で、詳細（モーダル）。背景を押すと外す。ドラッグのあとは外さない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await expect(page.locator('.flowdetail')).toHaveCount(0); // 図の下の詳細の帯は、ない
  await expect(page.locator('.flmodal')).toHaveCount(0);

  await cardOf(page, 'boss').click();
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
  await expect(listOf(page, 'boss')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.flowstrip')).toContainText('上長が承認する');
  await expect(page.locator('.flmodal')).toHaveCount(0); // 1 回押すだけでは、詳細は開かない
  await page.getByRole('button', { name: '詳細を見る' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('上長が承認する');
  await expect(modal).toContainText('3 営業日以内に判断する');
  // つながる線（押すと、そのカードの詳細へ移る）
  await modal.locator('.flm-link', { hasText: '支払う' }).click();
  await expect(modal.locator('.flm-title')).toHaveText('支払う');
  await expect(cardOf(page, 'pay')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.flmodal')).toHaveCount(0);
  await expect(cardOf(page, 'pay')).toHaveAttribute('aria-pressed', 'true'); // 閉じても、選びは残る

  // 線の札
  await page.locator('[data-edge-label="check>boss"]').click();
  await expect(page.locator('.flowstrip')).toContainText('線');
  await page.getByRole('button', { name: '詳細を見る' }).click();
  await expect(page.getByRole('dialog')).toContainText('amount >= 50000');
  await page.keyboard.press('Escape');

  // 押せる線（札のない線）：線の中ほどを、本物のマウスで押す（全体に合わせて、線が窓の中に見えるように）
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  const pt = await page.locator('[data-edge="apply>check"] .fe-hit').evaluate((p) => {
    const path = p as unknown as SVGPathElement;
    const m = path.getPointAtLength(path.getTotalLength() / 2);
    const c = path.getScreenCTM() as DOMMatrix;
    return { x: m.x * c.a + m.y * c.c + c.e, y: m.x * c.b + m.y * c.d + c.f };
  });
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('g.fe-sel')).toHaveAttribute('data-edge', 'apply>check');
  await expect(page.locator('.flowstrip')).toContainText('線');

  // 背景を押すと外す
  const vp = await box(page.locator('.flowvp'));
  await page.mouse.click(vp.x + 6, vp.y + 6);
  await expect(page.locator('.flowstrip[data-sel-bar]')).toHaveCount(0);

  // ドラッグ（拡大してから、背景をつかんで動かす）：移動する・選びは外れない
  await cardOf(page, 'pay').click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  const before = await worldTransform(page);
  const vp2 = await box(page.locator('.flowvp'));
  await page.mouse.move(vp2.x + 8, vp2.y + vp2.height / 2);
  await page.mouse.down();
  await page.mouse.move(vp2.x + 80, vp2.y + vp2.height / 2 - 40, { steps: 6 });
  await page.mouse.up();
  expect(await worldTransform(page)).not.toBe(before);
  await expect(page.locator('.flowstrip')).toContainText('支払う');
});

test('拡大縮小：ボタン・Ctrl＋ホイール（カーソルを中心に）・全体に合わせる・密度（LOD：縮小が進むと、あらすじ→題を出さない）。ふつうのホイールは、移動', async ({
  app,
  page,
}) => {
  await make(app, bigFlow(60));
  await openFlow(page);
  const vp = page.locator('.flowvp');
  expect(await pct(page)).toBe(90); // 開いたときは、読める倍率（全体が 0.75 未満のとき）
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  const fit = await pct(page);
  expect(fit).toBeLessThan(35); // 60 枚の鎖は、窓に収めると、小さい
  await expect(vp).toHaveAttribute('data-lod', 'box');
  await expect(cardOf(page, 'n000').locator('.fc-title')).toBeHidden();
  // ボタンで拡大
  const b = await box(vp);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect.poll(() => pct(page)).toBeGreaterThan(fit * 2);
  // 読める倍率まで：題が出る→あらすじも出る
  while ((await pct(page)) < 70) await page.getByRole('button', { name: '拡大', exact: true }).click();
  await expect(vp).toHaveAttribute('data-lod', 'full');
  await expect(page.locator('#article .fc:visible .fc-sum').first()).toBeVisible();
  await page.getByRole('button', { name: '縮小', exact: true }).click();
  // 全体に合わせる：元の倍率
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  expect(await pct(page)).toBe(fit);
  await expect(vp).toHaveAttribute('data-lod', 'box');
  // 下限は全体に合わせる（これ以上、縮まない）
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 1500);
  await page.keyboard.up('Control');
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

test('カードを開く：ダブルクリックで詳細（モーダル）・「ページとして開く」で子ページへ（パンくずつき）・戻ると、選んでいたカードと拡大の姿勢が残る。page のないカードには、「ページとして開く」がない・ブラウザの戻る', async ({
  app,
  page,
}) => {
  await makeWithPages(app);
  await openFlow(page);
  await cardOf(page, 'apply').dblclick(); // page がない：詳細は開くが、移らない
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/root$`));
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ページとして開く' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // 拡大して、カードを選び、開く
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  await listOf(page, 'boss').click();
  await expect(page.locator('.flowstrip[data-sel-bar]')).toBeVisible();
  const zoom = await pct(page);
  const transform = await settledTransform(page);
  await cardOf(page, 'boss').dblclick();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/root$`)); // 詳細を開くだけ
  await page.getByRole('button', { name: 'ページとして開く' }).click();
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
  // 詳細の「ページとして開く」・ブラウザの戻る
  await listOf(page, 'check').click(); // 拡大した窓では、カードが、窓の端（左の一覧の取っ手の下）にあるので、一覧から選ぶ（もう一度押すと、詳細）
  await listOf(page, 'check').click();
  await page.getByRole('button', { name: 'ページとして開く' }).click();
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
  await page.getByRole('button', { name: '詳細を見る' }).click();
  await expect(page.getByRole('dialog')).toContainText('<script>window.__xss=2</script>');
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
  await expect(page.locator('.flowstrip')).toContainText('支払う');
  // 狭い窓の詳細は、全面
  await page.getByRole('button', { name: '詳細を見る' }).click();
  const m = await box(page.getByRole('dialog'));
  expect(m.width).toBeGreaterThanOrEqual(519);
  expect(m.height).toBeGreaterThanOrEqual(799);
  await expect(page.getByRole('dialog')).toContainText('支払う');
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

// ───────── デモで見つかった 4 つ（フローの直し） ─────────

/** 人の、ダブルクリック：1 回目と 2 回目の間は、間（既定 150ms）を置く（描き直し・窓の大きさの測り直しが、はさまる） */
async function humanDblclick(page: Page, x: number, y: number, gap = 150): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(gap);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}
const center = (b: { x: number; y: number; width: number; height: number }) => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2,
});

test('トピックを切り替えても、左のカード一覧は消えない（左のトピック一覧のリンクで、別のフローへ・戻っても）。リロードしなくても、出る', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await make(app, wideFlow('LR'), 'story', '物語の分岐');
  await openFlow(page);
  await expect(page.locator('nav.fl-list .fl-item')).toHaveCount(5);

  await page.locator('#side a.topic-link', { hasText: '物語の分岐' }).click();
  await expect(page.locator('#top-title')).toHaveText('物語の分岐');
  await expect(page.locator('#article.flow [data-card="w00"]')).toBeVisible();
  await expect(page.locator('nav.fl-list .fl-item')).toHaveCount(17);
  await listOf(page, 'w02').click(); // 一覧から選べる（選びが、図へ届く）
  await expect(cardOf(page, 'w02')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#side a.topic-link', { hasText: TITLE }).click();
  await expect(page.locator('#top-title')).toHaveText(TITLE);
  await expect(page.locator('nav.fl-list .fl-item')).toHaveCount(5);
  await page.locator('#side a.topic-link', { hasText: '物語の分岐' }).click();
  await expect(page.locator('nav.fl-list .fl-item')).toHaveCount(17);
});

test('開いたときの倍率：全体が収まる倍率が 0.75 以上なら全体に合わせ、未満なら 0.9（読める倍率）。開始カードを、左寄り・中央の高さで見せる。「全体に合わせる」は、これまでどおり', async ({
  app,
  page,
}) => {
  await makeWide(app);
  await openFlow(page);
  const vp = page.locator('.flowvp');
  expect(await pct(page)).toBe(90);
  await expect(vp).toHaveAttribute('data-lod', 'full');
  // 開始カード：左寄り（窓の左端の近く）・中央の高さ。題・あらすじが、読める（隠れていない）
  const v = await box(vp);
  const start = await box(cardOf(page, 'w00'));
  expect(start.x).toBeGreaterThanOrEqual(v.x);
  expect(start.x - v.x).toBeLessThan(80);
  expect(Math.abs(center(start).y - center(v).y)).toBeLessThan(v.height * 0.1); // 中央の高さ（図が窓より低いときは、図が中央：開始カードは、その近く）
  await expect(cardOf(page, 'w00').locator('.fc-title')).toBeVisible();
  await expect(cardOf(page, 'w00').locator('.fc-sum')).toBeVisible();
  // 「全体に合わせる」：純粋な全体（0.4 未満・密度が荒い）
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  expect(await pct(page)).toBeLessThan(50);
  await expect(vp).toHaveAttribute('data-lod', 'box');
  for (const id of WIDE_IDS) {
    const b = await box(cardOf(page, id));
    const w = await box(vp);
    expect(b.x).toBeGreaterThanOrEqual(w.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(w.x + w.width + 1);
  }
  // 縮小の下限は、全体に合わせる（開いた倍率ではない）
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => pct(page)).toBeLessThan(50);
});

test('開いたときの倍率（縦長・TB）：開始カードを、上寄り・中央の横位置で見せる。小さなフロー（全体が 0.75 以上）は、全体に合わせて開く', async ({
  app,
  page,
}) => {
  await makeWide(app, 'TB');
  await openFlow(page);
  expect(await pct(page)).toBe(90);
  const v = await box(page.locator('.flowvp'));
  const start = await box(cardOf(page, 'w00'));
  expect(start.y - v.y).toBeLessThan(80);
  expect(Math.abs(center(start).x - center(v).x)).toBeLessThan(v.width * 0.1); // 中央の横位置（図が窓より狭いときは、図が中央：開始カードは、その近く）
  // 小さなフロー（2 枚）：全体に合わせて開く（読める大きさのまま、全体が収まる）
  const small = {
    direction: 'LR',
    cards: [card('s1', '申請する', { kind: 'start' }), card('s2', '支払う', { kind: 'end' })],
    edges: [{ from: 's1', to: 's2' }],
  };
  await make(app, small, 'small', '小さなフロー');
  await openFlow(page, 'small', '小さなフロー');
  expect(await pct(page)).toBeGreaterThanOrEqual(75);
  const vp = await box(page.locator('.flowvp'));
  for (const id of ['s1', 's2']) {
    const b = await box(cardOf(page, id));
    expect(b.x).toBeGreaterThanOrEqual(vp.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
  }
});

test('カードの選び：図の上のクリックでは、図は動かない（拡大も移動もしない）。一覧から選んだときだけ、中央へ寄せる（読める倍率 0.9 まで：開いた倍率のままなら、倍率は変えない）', async ({
  app,
  page,
}) => {
  await makeWide(app);
  await openFlow(page);
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  const fit = await pct(page);
  const before = await settledTransform(page);
  const b = await box(cardOf(page, 'w08'));
  await page.mouse.click(center(b).x, center(b).y);
  await expect(cardOf(page, 'w08')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  expect(await worldTransform(page)).toBe(before); // 選んでも、図は動かない
  expect(await pct(page)).toBe(fit);
  // 一覧から：中央へ寄せる（全体が読めないほど小さいので、0.9 まで）
  await listOf(page, 'w12').click();
  await expect.poll(() => pct(page)).toBe(90);
  await expect(cardOf(page, 'w12')).toBeInViewport({ ratio: 0.99 });
  // もう 0.9 以上のときは、倍率を変えない（動かすだけ）
  await listOf(page, 'w15').click();
  expect(await pct(page)).toBe(90);
});

test('小さい全体表示から、カードをダブルクリックして、詳細が開く → 「ページとして開く」で子ページへ（1 回目の選びで、図は動かない：2 回目も、同じカードの上に当たる）', async ({
  app,
  page,
}) => {
  await makeWide(app);
  await openFlow(page);
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  expect(await pct(page)).toBeLessThan(50);
  await settledTransform(page);
  const b = await box(cardOf(page, 'w03'));
  await humanDblclick(page, center(b).x, center(b).y);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'ページとして開く' }).click();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/child-a$`));
  await expect(page.locator('#article')).toContainText('場面です。');
});

test('開いた直後（0.9）の位置からも、カードをダブルクリックして、詳細が開く → 子ページへ。拡大していても同じ', async ({
  app,
  page,
}) => {
  await makeWide(app);
  await openFlow(page);
  await page.getByRole('button', { name: '拡大', exact: true }).click();
  await listOf(page, 'w03').click(); // 開いた倍率（0.9）では、4 枚目は窓の外：一覧から、中央へ寄せる
  await settledTransform(page);
  const b = await box(cardOf(page, 'w03'));
  await humanDblclick(page, center(b).x, center(b).y);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'ページとして開く' }).click();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/child-a$`));
});

test('操作帯は、図を覆わない・図を押さない：図の窓の下に、いつも同じ高さで置く（選んでも、選びを外しても、図の窓の大きさ・位置が変わらない）。細い 1 行・影も覆い（グラデーション）もない', async ({
  app,
  page,
}) => {
  await makeWide(app, 'TB');
  await openFlow(page);
  const vp = page.locator('.flowvp');
  const strip = page.locator('.flowstrip');
  const before = await box(vp);
  const stripBefore = await box(strip);
  const t0 = await settledTransform(page);
  // 図の窓の下に、重ならずに続く・細い 1 行
  expect(stripBefore.y).toBeGreaterThanOrEqual(before.y + before.height - 1);
  expect(stripBefore.height).toBeLessThanOrEqual(56);
  // 図の下の端のカード（すっかり見えている中で、いちばん下）を選ぶ
  const bottom = await page.locator('#article .fc').evaluateAll((els, vpBox) => {
    const rows = els
      .map((e) => ({ id: e.getAttribute('data-card'), r: e.getBoundingClientRect() }))
      .filter(
        (c) =>
          c.r.top >= vpBox.y &&
          c.r.bottom <= vpBox.y + vpBox.height &&
          c.r.left >= vpBox.x &&
          c.r.right <= vpBox.x + vpBox.width,
      )
      .sort((a, b) => b.r.bottom - a.r.bottom);
    return rows[0]?.id ?? null;
  }, before);
  expect(bottom).toBeTruthy();
  const low = await box(cardOf(page, bottom as string));
  await page.mouse.click(center(low).x, center(low).y);
  await expect(page.locator('.flowstrip[data-sel-bar]')).toBeVisible();
  expect(await box(vp)).toEqual(before); // 窓は、縮まない
  expect(await worldTransform(page)).toBe(t0); // 図は、動かない
  const sel = await box(strip);
  expect(sel.y).toBe(stripBefore.y); // 帯は、同じ場所・同じ高さ
  expect(sel.height).toBe(stripBefore.height);
  // 選んだカードを覆わない（帯は、図の外）
  const card = await box(cardOf(page, bottom as string));
  expect(card.y + card.height).toBeLessThanOrEqual(sel.y + 1);
  // 覆い・影を持たない（白いグラデーションのような覆いが、図の上に出ない）
  const look = await strip.evaluate((e) => {
    const cs = getComputedStyle(e);
    const before = getComputedStyle(e, '::before');
    const after = getComputedStyle(e, '::after');
    return {
      shadow: cs.boxShadow,
      image: cs.backgroundImage,
      position: cs.position,
      before: before.content,
      after: after.content,
    };
  });
  expect(look.shadow).toBe('none');
  expect(look.image).toBe('none');
  expect(look.position).not.toBe('absolute');
  expect(look.position).not.toBe('fixed');
  expect(['none', 'normal']).toContain(look.before);
  expect(['none', 'normal']).toContain(look.after);
  // 図の窓の下端の、すぐ上の点は、図（窓・カード・線）の要素：帯ではない
  const top = await page.evaluate(
    (r) => document.elementFromPoint(r.x + r.w / 2, r.y + r.h - 2)?.closest('.flowstrip') != null,
    { x: before.x, y: before.y, w: before.width, h: before.height },
  );
  expect(top).toBe(false);
  // 背景を押して外す：窓も帯も、そのまま
  await page.mouse.click(before.x + before.width - 6, before.y + before.height / 2);
  await expect(page.locator('.flowstrip[data-sel-bar]')).toHaveCount(0);
  expect(await box(vp)).toEqual(before);
  expect((await box(strip)).height).toBe(stripBefore.height);
});

test('図の窓が、一時的に 0 の大きさになっても（隠れて、また出る）、姿勢は、全体表示に戻らない（開いた倍率・動かした位置が、残る）', async ({
  app,
  page,
}) => {
  await makeWide(app);
  await openFlow(page);
  expect(await pct(page)).toBe(90);
  await page.getByRole('button', { name: '拡大', exact: true }).click();
  const zoomed = await pct(page);
  const t0 = await settledTransform(page);
  const vp = page.locator('.flowvp');
  await vp.evaluate((e) => ((e as HTMLElement).style.display = 'none'));
  await page.waitForTimeout(150);
  await vp.evaluate((e) => ((e as HTMLElement).style.display = ''));
  await page.waitForTimeout(150);
  expect(await pct(page)).toBe(zoomed);
  expect(await settledTransform(page)).toBe(t0);
});

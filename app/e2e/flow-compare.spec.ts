// フローの「変更を重ねる」（F77・FL3）。実際の Chrome・本物のマウスで確かめる。資料は、作り物。
// 確かめること：版 2（カードの追加・削除・題の変更・線のつなぎ替え）→ 追加・変更・削除の印（削除したカードは、図に残る）・v1 では出ない・同じカード・線の `id` が、重ねる前後で同じ・
// 変えた項目の一覧（数・題・押すとカードへ移る：拡大していても、中央へ寄る）・「通常」へ戻す・「通常｜変更を重ねる」だけ（「並べて比べる」は出さない）・3 版目は、2 版目との差・過去の版・ダーク・狭い窓・外への通信 0 件。
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';

const SLUG = 'fc';
const TITLE = '経費の申請';

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });

/** 版 1：申請 → 判断 →（はい）上長 →（承認）支払い／（いいえ・`skip`）支払い／（却下）差し戻し →（再申請・`retry`）申請 */
const V1 = {
  direction: 'LR',
  cards: [
    card('apply', '申請する', { kind: 'start' }),
    card('check', '金額は 5 万円以上？', { kind: 'decision' }),
    card('boss', '上長が承認する', { summary: '3 営業日以内に判断する' }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('reject', '差し戻す', { kind: 'end', tone: 'bad' }),
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい' },
    { id: 'skip', from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', label: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
};

/** 版 2：`boss` の題を変える（変更）・`audit` を足す（追加）・`reject` を消す（削除）・`skip` の先を `audit` へ（つなぎ替え：`id` つき＝変更）・`boss>pay` を `boss>audit`＋`audit>pay` へ */
const V2 = {
  direction: 'LR',
  cards: [
    card('apply', '申請する', { kind: 'start' }),
    card('check', '金額は 5 万円以上？', { kind: 'decision' }),
    card('boss', '部長が承認する', { summary: '3 営業日以内に判断する' }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('audit', '監査する', { summary: '抜き取りで確認する' }),
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい' },
    { id: 'skip', from: 'check', to: 'audit', label: 'いいえ' },
    { from: 'boss', to: 'audit', label: '承認' },
    { from: 'audit', to: 'pay' },
  ],
};

/** 版 3：`audit` の題だけを変える（`reject` は、版 2 にもない：版 3 では、削除として出ない） */
const V3 = { ...V2, cards: V2.cards.map((c) => (c.id === 'audit' ? { ...c, title: '抜き取りで監査する' } : c)) };

async function make(app: RikaiApp, flow: unknown = V1): Promise<void> {
  const made = await app.cli(['new', SLUG, '--flow', '--title', TITLE], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}
const revise = (app: RikaiApp, flow: unknown) => app.apply({ revisions: [{ page: 'root', flow }] }, { topic: SLUG });

async function openFlow(page: Page, hash = `#/${SLUG}/root`): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('#top-title')).toHaveText(TITLE);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}

const cardOf = (page: Page, id: string) => page.locator(`#article [data-card="${id}"]`);
const edgeOf = (page: Page, id: string) => page.locator(`#article g.fe[data-edge="${id}"]`);
const item = (page: Page, target: 'card' | 'edge', id: string) =>
  page.locator(`.flowchg [data-target="${target}"][data-id="${id}"]`);
const toggle = (page: Page) => page.locator('.flowchg button.fch-head');
/** 変えた項目の一覧を、広げる（既定は、たたんである。広げていれば、そのまま） */
async function openChanges(page: Page): Promise<void> {
  if ((await toggle(page).getAttribute('aria-expanded')) !== 'true') await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
}
const box = async (loc: Locator) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return b;
};

type Mark = 'add' | 'del' | 'chg';
/** 要素（その外・中を含む）に付いた印のクラス（`flow-mark-add|del|chg`）。なければ null */
const markOf = (loc: Locator): Promise<Mark | null> =>
  loc.evaluate((el) => {
    for (const m of ['add', 'del', 'chg'] as const) {
      const c = `.flow-mark-${m}`;
      if (el.matches(c) || el.closest(c) || el.querySelector(c)) return m;
    }
    return null;
  });

/** 図の `id` の一覧（カード・線）：重ねる前後の比べに使う */
const idsOf = async (page: Page) => ({
  cards: (
    await page.locator('#article [data-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-card')))
  ).sort(),
  edges: (
    await page.locator('#article g.fe[data-edge]').evaluateAll((els) => els.map((e) => e.getAttribute('data-edge')))
  ).sort(),
});

test.describe.configure({ timeout: 60_000 });

test('版 2：追加・変更・削除の印（削除したカード・線は、図に残る）。印のないものは、印なし。切り替えは「通常｜変更を重ねる」だけ', async ({
  app,
  page,
}) => {
  await make(app);
  await revise(app, V2);
  await openFlow(page);
  await expect(page.locator('.flowchg')).toBeVisible();
  // カード
  expect(await markOf(cardOf(page, 'audit'))).toBe('add');
  expect(await markOf(cardOf(page, 'boss'))).toBe('chg');
  expect(await markOf(cardOf(page, 'reject'))).toBe('del');
  for (const id of ['apply', 'check', 'pay']) expect(await markOf(cardOf(page, id)), id).toBeNull();
  // 削除したカードは、見えるまま（文字も）
  await expect(cardOf(page, 'reject')).toBeVisible();
  await expect(cardOf(page, 'reject')).toContainText('差し戻す');
  // 線：つなぎ替え（`id` つき＝変更）・追加・削除（導いた ID の線：端点が変わると、削除＋追加）
  expect(await markOf(edgeOf(page, 'skip'))).toBe('chg');
  expect(await markOf(edgeOf(page, 'boss>audit'))).toBe('add');
  expect(await markOf(edgeOf(page, 'audit>pay'))).toBe('add');
  expect(await markOf(edgeOf(page, 'boss>pay'))).toBe('del');
  expect(await markOf(edgeOf(page, 'boss>reject'))).toBe('del');
  expect(await markOf(edgeOf(page, 'retry'))).toBe('del');
  expect(await markOf(edgeOf(page, 'apply>check'))).toBeNull();
  expect(await markOf(edgeOf(page, 'check>boss'))).toBeNull();
  // 数：追加（カード 1・線 2）・変更（カード 1・線 1）・削除（カード 1・線 3）
  const head = page.locator('.flowchg .fch-head');
  await expect(head).toContainText('追加 3');
  await expect(head).toContainText('変更 2');
  await expect(head).toContainText('削除 4');
  // 一覧：題（文字）・印の名前（色だけにしない）・変えた項目（既定はたたんである：見出しを押して、広げる）
  await expect(page.locator('.flowchg .fch-list')).toBeHidden();
  await openChanges(page);
  await expect(item(page, 'card', 'audit')).toContainText('追加');
  await expect(item(page, 'card', 'audit')).toContainText('監査する');
  await expect(item(page, 'card', 'boss')).toContainText('変更');
  await expect(item(page, 'card', 'boss')).toContainText('部長が承認する');
  await expect(item(page, 'card', 'boss')).toContainText('題');
  await expect(item(page, 'card', 'reject')).toContainText('削除');
  await expect(item(page, 'edge', 'skip')).toContainText('金額は 5 万円以上？ → 監査する（いいえ）');
  await expect(item(page, 'edge', 'skip')).toContainText('先');
  await expect(item(page, 'edge', 'boss>reject')).toContainText('部長が承認する → 差し戻す（却下）');
  // 切り替え：「通常｜変更を重ねる」だけ
  const modes = await page
    .locator('#docbar .modeseg button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-mode')));
  expect(modes).toEqual(['normal', 'overlay']);
  await expect(page.locator('#btn-changes')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#btn-compare')).toHaveCount(0);
  // 左のカード一覧は、今の版のカードだけ（削除したカードに、コメントは付けられない）
  await expect(page.locator('nav.fl-list [data-card="reject"]')).toHaveCount(0);
  await expect(page.locator('nav.fl-list [data-card="audit"]')).toHaveCount(1);
  expect(app.external).toEqual([]);
});

test('v1 には、前の版がない：一覧も、印も、切り替えも出ない', async ({ app, page }) => {
  await make(app);
  await revise(app, V2);
  await openFlow(page, `#/${SLUG}/root/v1`);
  await expect(page.locator('#docbar .pastver')).toBeVisible();
  await expect(page.locator('.flowchg')).toHaveCount(0);
  await expect(page.locator('#article [class*="flow-mark-"]')).toHaveCount(0);
  await expect(page.locator('#docbar .modeseg')).toHaveCount(0);
  await expect(cardOf(page, 'reject')).toBeVisible(); // v1 の本文
  await expect(cardOf(page, 'audit')).toHaveCount(0);
});

test('同じカード・線は、重ねる前後で、`id` が同じ。重ねると、削除したカード・線だけが増える', async ({ app, page }) => {
  await make(app);
  await revise(app, V2);
  await openFlow(page);
  await expect(cardOf(page, 'reject')).toBeVisible();
  const over = await idsOf(page);
  expect(over.cards).toEqual(['apply', 'audit', 'boss', 'check', 'pay', 'reject']);
  expect(over.edges).toEqual([
    'apply>check',
    'audit>pay',
    'boss>audit',
    'boss>pay',
    'boss>reject',
    'check>boss',
    'retry',
    'skip',
  ]);
  await page.locator('#docbar [data-mode="normal"]').click();
  await expect(cardOf(page, 'reject')).toHaveCount(0);
  const normal = await idsOf(page);
  expect(normal.cards).toEqual(['apply', 'audit', 'boss', 'check', 'pay']);
  expect(normal.edges).toEqual(['apply>check', 'audit>pay', 'boss>audit', 'check>boss', 'skip']);
  for (const id of normal.cards) expect(over.cards).toContain(id);
  for (const id of normal.edges) expect(over.edges).toContain(id);
  // 「通常」：印も、一覧も、ない
  await expect(page.locator('.flowchg')).toHaveCount(0);
  await expect(page.locator('#article [class*="flow-mark-"]')).toHaveCount(0);
  await expect(page.locator('#btn-changes')).toHaveAttribute('aria-pressed', 'false');
  // もう一度、重ねる：削除したカードが戻る（印も）
  await page.locator('#btn-changes').click();
  await expect(cardOf(page, 'reject')).toBeVisible();
  expect(await markOf(cardOf(page, 'reject'))).toBe('del');
  await expect(page.locator('.flowchg')).toBeVisible();
});

test('一覧の項目を押すと、そのカードへ移る（選ぶ・拡大していても、図の窓の中へ寄る）。線は、線を選んで、元のカードへ寄せる', async ({
  app,
  page,
}) => {
  await make(app);
  await revise(app, V2);
  await openFlow(page);
  await expect(cardOf(page, 'reject')).toBeVisible();
  // 拡大して、窓の外にカードが出る状態にする
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: '拡大', exact: true }).click();
  const inView = async (loc: Locator): Promise<boolean> => {
    const vp = await box(page.locator('.flowvp'));
    const b = await box(loc);
    return (
      b.x >= vp.x - 1 &&
      b.y >= vp.y - 1 &&
      b.x + b.width <= vp.x + vp.width + 1 &&
      b.y + b.height <= vp.y + vp.height + 1
    );
  };
  await openChanges(page);
  await item(page, 'card', 'audit').click();
  await expect(cardOf(page, 'audit')).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false'); // 選んだら、たたむ（図を覆わない）。焦点は、見出しへ戻る
  await expect(toggle(page)).toBeFocused();
  await expect.poll(() => inView(cardOf(page, 'audit'))).toBe(true);
  await openChanges(page);
  await item(page, 'card', 'reject').click(); // 削除したカード
  await expect(cardOf(page, 'reject')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => inView(cardOf(page, 'reject'))).toBe(true);
  await expect(page.locator('.flowdetail')).toContainText('差し戻す');
  // 線：線を選ぶ・元のカード（`boss`）が窓の中へ
  await openChanges(page);
  await item(page, 'edge', 'boss>reject').click();
  await expect(page.locator('#article g.fe-sel[data-edge="boss>reject"]')).toHaveCount(1);
  await expect.poll(() => inView(cardOf(page, 'boss'))).toBe(true);
});

test('3 版目は、2 版目との差（`reject` は、版 2 で消えている：版 3 では、削除として出ない）。過去の版（v2）は、v1 との差', async ({
  app,
  page,
}) => {
  await make(app);
  await revise(app, V2);
  await revise(app, V3);
  await openFlow(page);
  await expect(page.locator('.flowchg .fch-head')).toContainText('変更 1');
  await expect(page.locator('.flowchg .fch-head')).toContainText('追加 0');
  await expect(page.locator('.flowchg .fch-head')).toContainText('削除 0');
  expect(await markOf(cardOf(page, 'audit'))).toBe('chg');
  await expect(cardOf(page, 'reject')).toHaveCount(0);
  await expect(page.locator('#article [class*="flow-mark-"]')).not.toHaveCount(0);
  // 過去の版 v2：v1 との差（`reject` は削除）
  await openFlow(page, `#/${SLUG}/root/v2`);
  await expect(page.locator('#docbar .pastver')).toBeVisible();
  await expect(cardOf(page, 'reject')).toBeVisible();
  expect(await markOf(cardOf(page, 'reject'))).toBe('del');
  expect(await markOf(cardOf(page, 'audit'))).toBe('add');
  await expect(page.locator('.flowchg .fch-head')).toContainText('削除 4');
});

test('変わりがない版：一覧に「変わった所はありません」。向きが変わったときは、その旨', async ({ app, page }) => {
  await make(app);
  await revise(app, V1);
  await openFlow(page);
  await expect(page.locator('.flowchg')).toContainText('変わった所はありません');
  await expect(page.locator('.flowchg .fch-list')).toHaveCount(0);
  await expect(page.locator('#article [class*="flow-mark-"]')).toHaveCount(0);
  await revise(app, { ...V1, direction: 'TB' });
  await expect(page.locator('.flowchg')).toContainText('向きが変わりました');
  await expect(page.locator('.fb-info').first()).toHaveText('向き：上から下');
});

test('ダーク：一覧の印の文字・枠が読める（コントラスト）。ライトとダークで、一覧の地が変わる。見出しの数も読める', async ({
  app,
  page,
}) => {
  await make(app);
  await revise(app, V2);
  await openFlow(page);
  await expect(page.locator('.flowchg')).toBeVisible();
  await openChanges(page);
  const read = async () =>
    page.locator('.flowchg').evaluate((root) => {
      const bg = getComputedStyle(root.querySelector('.fch-item') as Element).backgroundColor;
      const out: Record<string, string> = {
        bg,
        band: getComputedStyle(root.querySelector('.fch-panel') as Element).backgroundColor,
      };
      for (const m of ['add', 'chg', 'del']) {
        const el = root.querySelector(`.fch-item.fch-${m} .fch-mark`) as Element;
        out[m] = getComputedStyle(el).color;
      }
      out.text = getComputedStyle(root.querySelector('.fch-text') as Element).color;
      return out;
    });
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await read();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(async () => (await read()).band).not.toBe(light.band);
  const dark = await read();
  for (const [name, v] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    for (const k of ['add', 'chg', 'del', 'text'])
      expect(contrast(v[k] as string, v.bg as string), `${name}:${k}`).toBeGreaterThan(4.5);
  }
  // 図の印（カード・線）も、ダークで、残っている（クラスは、テーマで変わらない）
  expect(await markOf(cardOf(page, 'audit'))).toBe('add');
});

test('狭い窓（520px）：一覧は、窓からはみ出さず、図を潰さない（広げても、図の領域は縮まない）。見出し・項目は 24px 以上・押せる', async ({
  app,
  page,
}) => {
  await make(app);
  await revise(app, V2);
  await page.setViewportSize({ width: 520, height: 800 });
  await openFlow(page);
  await expect(page.locator('.flowchg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const vp0 = await box(page.locator('.flowvp'));
  expect(vp0.height).toBeGreaterThan(250);
  const head = await box(toggle(page));
  expect(Math.min(head.width, head.height)).toBeGreaterThanOrEqual(24);
  await openChanges(page);
  const panel = await box(page.locator('.fch-panel'));
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(520 + 1);
  expect(panel.height).toBeLessThanOrEqual(800 * 0.4 + 1);
  expect(Math.abs((await box(page.locator('.flowvp'))).height - vp0.height)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const b = await box(item(page, 'card', 'audit'));
  expect(b.height).toBeGreaterThanOrEqual(24);
  await item(page, 'card', 'audit').click();
  await expect(cardOf(page, 'audit')).toHaveAttribute('aria-pressed', 'true');
});

/** 変更の多い版：v1 は n 枚の鎖・v2 は、題を全部変え、各カードの先に、新しいカードと線を足す（変更 n・追加 2n：カード n・線 n） */
const chainOf = (n: number, prefix: string, extra: boolean) => {
  const ids = Array.from({ length: n }, (_, i) => `c${String(i).padStart(2, '0')}`);
  const cards = ids.map((id, i) => card(id, `${prefix}${i} 手順`, i === 0 ? { kind: 'start' } : {}));
  const edges: Array<Record<string, unknown>> = ids.slice(1).map((id, i) => ({ from: ids[i], to: id }));
  if (extra)
    for (const [i, id] of ids.entries()) {
      cards.push(card(`x${String(i).padStart(2, '0')}`, `追加 ${i} の手順`));
      edges.push({ from: id, to: `x${String(i).padStart(2, '0')}`, label: `分岐 ${i}` });
    }
  return { direction: 'LR', cards, edges };
};

test('変更の一覧：既定はたたむ（常時表示の帯は、図を押さえない）。見出し（追加・変更・削除）を押すと、広げる／たたむ（aria-expanded・24px 以上）。広げても、図に重なる（図の領域は縮まない）・最大で画面の 40%・中でスクロール', async ({
  app,
  page,
}) => {
  await make(app, chainOf(30, 'A', false));
  await revise(app, chainOf(30, 'B', true));
  await openFlow(page);
  await expect(page.locator('.flowchg .fch-head')).toContainText('追加 60');
  await expect(page.locator('.flowchg .fch-head')).toContainText('変更 30');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.flowchg .fch-list')).toBeHidden();
  const head = await box(toggle(page));
  expect(Math.min(head.width, head.height)).toBeGreaterThanOrEqual(24);

  // 図の領域：「通常」（印も、一覧もない）と、同じ高さ・同じ位置（帯が、上から、圧迫していない）
  const vp = page.locator('.flowvp');
  const overlay = await box(vp);
  await page.locator('#docbar [data-mode="normal"]').click();
  await expect(page.locator('.flowchg')).toHaveCount(0);
  const normal = await box(vp);
  expect(Math.abs(normal.height - overlay.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(normal.y - overlay.y)).toBeLessThanOrEqual(1);
  await page.locator('#btn-changes').click();
  await expect(toggle(page)).toBeVisible();

  // 広げる：図に重なる・図の領域は縮まない・最大 40%・中でスクロール
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  const panel = page.locator('.fch-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('.fch-item')).toHaveCount(90);
  const win = page.viewportSize() ?? { width: 1360, height: 900 };
  const p = await box(panel);
  expect(p.height).toBeLessThanOrEqual(win.height * 0.4 + 1);
  expect(p.y).toBeGreaterThanOrEqual(overlay.y - 1); // 図の上端より下から、重ねて出る
  expect(p.y).toBeLessThan(overlay.y + overlay.height);
  const grown = await box(vp);
  expect(Math.abs(grown.height - overlay.height)).toBeLessThanOrEqual(1);
  const scroll = await page
    .locator('.fch-list')
    .evaluate((e) => ({ over: getComputedStyle(e).overflowY, scrollable: e.scrollHeight > e.clientHeight }));
  expect(scroll.over).toBe('auto');
  expect(scroll.scrollable).toBe(true);
  // 項目は 24px 以上。最後の項目へ、中でスクロールして届く
  const last = page.locator('.fch-item').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  expect((await box(last)).height).toBeGreaterThanOrEqual(24);
  // 図の窓が、一覧の上から見えて、押せる（一覧の外は、図）
  const out = await box(page.locator('.flowtop'));
  expect(out.y + out.height).toBeLessThanOrEqual(p.y + 1);

  // たたむ：見出し・Esc
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toBeHidden();
  await toggle(page).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(toggle(page)).toBeFocused();
  // 図の背景を押しても、たたむ（外を押す）
  await toggle(page).click();
  await expect(panel).toBeVisible();
  const v = await box(vp);
  await page.mouse.click(v.x + v.width - 6, v.y + v.height - 6);
  await expect(panel).toBeHidden();
});

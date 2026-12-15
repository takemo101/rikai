// フローの見やすさと、選んでいるカードの分かりやすさ（F77・FlowUx）。実際の Chrome・本物のマウスで、**見えている大きさ・色・濃さを測る**。資料は、作り物。
// 確かめること：開いたとき、題が 13px 以上・あらすじが 11px 以上で読める（ライト・ダーク・狭い窓）／選ぶと、選んだカードが一目で分かる（太い枠・光・浮き・「✓」・aria-pressed）・
// つながるカードに弱い枠・ほかは薄まる（選んでいないときは薄まらない）・縮小しても枠が残る／線を選んだときも同じ／詳細の帯に「✓ 選択中」と「外す」・一覧の行にも「✓」・
// 薄めた文字も 4.5:1 以上／戻り線は破線／線の札は、`label` だけ（`condition` は、詳細）／動きを減らす設定では、浮かない／図で選ぶと、一覧が、その行へ動く。
import type { Locator, Page } from '@playwright/test';
import { contrast, rgbOf } from './color';
import { expect, type RikaiApp, test } from './fixtures';

const SLUG = 'fx';
const TITLE = '経費の申請';

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
/** 経費の申請：開始・判断・手順・終了。戻り線（reject → apply）つき。`boss` に、題・あらすじ・札 */
const EXPENSE = () => ({
  direction: 'LR',
  cards: [
    card('apply', '申請する', {
      kind: 'start',
      summary: '申請者が、金額と理由を入力する',
      tag: '申請者',
      tone: 'info',
    }),
    card('check', '金額は 5 万円以上？', { kind: 'decision' }),
    card('boss', '上長が承認する', { summary: '3 営業日以内に判断する', tag: '上長' }),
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

/** 横に長い鎖（17 枚）：全体に合わせると小さい・開いたときは、読める倍率 */
const WIDE_IDS = Array.from({ length: 17 }, (_, i) => `w${String(i).padStart(2, '0')}`);
const WIDE = () => ({
  direction: 'LR',
  cards: WIDE_IDS.map((id, i) =>
    card(id, i === 0 ? '始まりの手順' : `手順 ${i} を行う`, {
      kind: i === 0 ? 'start' : i === 16 ? 'end' : i % 5 === 0 ? 'decision' : 'step',
      summary: `手順 ${i} の説明です`,
    }),
  ),
  edges: WIDE_IDS.slice(1).map((id, i) => ({ from: WIDE_IDS[i], to: id })),
});

async function make(app: RikaiApp, flow: unknown): Promise<void> {
  const made = await app.cli(['new', SLUG, '--flow', '--title', TITLE], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}
async function openFlow(page: Page): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#top-title')).toHaveText(TITLE);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}
const cardOf = (page: Page, id: string) => page.locator(`#article [data-card="${id}"]`);
const listOf = (page: Page, id: string) => page.locator(`nav.fl-list [data-card="${id}"]`);
const labelOf = (page: Page, id: string) => page.locator(`#article [data-edge-label="${id}"]`);
const box = async (loc: Locator) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return b;
};
/** 世界の拡大率（`transform: matrix(...)` の a） */
const scaleOf = (page: Page): Promise<number> =>
  page.locator('.flowworld').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
/** 画面の上の大きさ（px）：CSS の大きさ × 拡大率 */
async function shown(page: Page, loc: Locator, prop: 'fontSize' | 'outlineWidth'): Promise<number> {
  const css = await loc.evaluate((e, p) => Number.parseFloat(getComputedStyle(e)[p as 'fontSize']), prop);
  return css * (await scaleOf(page));
}
const opacityOf = (loc: Locator): Promise<number> => loc.evaluate((e) => Number(getComputedStyle(e).opacity));
const css = (loc: Locator, prop: string): Promise<string> =>
  loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);

test.describe.configure({ timeout: 60_000 });

test('開いたとき：題が 13px 以上・あらすじが 11px 以上で読める（開いた倍率 90%）。ライト・ダーク・狭い窓でも同じ', async ({
  app,
  page,
}) => {
  await make(app, WIDE());
  await openFlow(page);
  const start = cardOf(page, 'w00');
  for (const [w, scheme] of [
    [1360, 'light'],
    [1360, 'dark'],
    [520, 'light'],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: w, height: 860 });
    await page.reload(); // 窓の大きさを決めてから、開き直す（開いた倍率・開始カードの位置を見る）
    await expect(start).toBeVisible();
    await expect.poll(() => scaleOf(page), `${w} ${scheme}`).toBeCloseTo(0.9, 2);
    expect(await shown(page, start.locator('.fc-title'), 'fontSize'), `${w} ${scheme} 題`).toBeGreaterThanOrEqual(13);
    expect(await shown(page, start.locator('.fc-sum'), 'fontSize'), `${w} ${scheme} あらすじ`).toBeGreaterThanOrEqual(
      11,
    );
    // 読める：開始カードの題・あらすじが、窓の中・切れていない（2 行まで）
    const v = await box(page.locator('.flowvp'));
    const t = await box(start.locator('.fc-title'));
    expect(t.x).toBeGreaterThanOrEqual(v.x);
    expect(t.x + t.width).toBeLessThanOrEqual(v.x + v.width);
    const clipped = await start.evaluate((e) =>
      [...e.querySelectorAll('.fc-title, .fc-sum')].some((s) => s.scrollHeight > s.clientHeight + 1),
    );
    expect(clipped, '題・あらすじが、2 行に収まる').toBe(false);
  }
});

test('選んでいないとき：どのカード・線も薄めない・枠・「✓」・光もない（全体が薄まらない）', async ({ app, page }) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await expect(page.locator('.flowvp')).not.toHaveAttribute('data-sel', /.*/);
  for (const id of ['apply', 'check', 'boss', 'pay', 'reject']) {
    expect(await opacityOf(cardOf(page, id)), id).toBe(1);
    await expect(cardOf(page, id)).toHaveAttribute('aria-pressed', 'false');
  }
  await expect(page.locator('.fc-check, .fl-check, .fs-sel')).toHaveCount(0);
  expect(await opacityOf(page.locator('g.fe').first())).toBe(1);
});

test('カードを選ぶ：太い枠（画面の上で 2.5px 以上）・光・浮き・「✓」・aria-pressed。つながるカードは弱い枠・ほかは薄い。外すと、すべて戻る', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await cardOf(page, 'boss').click();
  const sel = cardOf(page, 'boss');
  await expect(sel).toHaveAttribute('aria-pressed', 'true');
  // 色だけにしない：太さ（画面の上で 2.5px 以上。Chrome は、枠の太さを、整数の px に切り捨てる）・光（外側の影）・浮き（上へ 2px）・「✓」の札
  expect(await shown(page, sel, 'outlineWidth')).toBeGreaterThanOrEqual(2.5);
  expect(await css(sel, 'box-shadow')).toMatch(/\d+(\.\d+)?px/);
  await expect.poll(() => sel.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).f)).toBeLessThan(0);
  const check = sel.locator('.fc-check');
  await expect(check).toBeVisible();
  const cb = await box(check);
  expect(cb.width).toBeGreaterThanOrEqual(14);
  expect(contrast(await css(check, 'color'), await css(check, 'background-color'))).toBeGreaterThanOrEqual(4.5);
  // つながる（check・pay・reject）：弱い枠・薄めない。つながらない（apply）：薄める（読める濃さ）
  for (const id of ['check', 'pay', 'reject']) {
    await expect(cardOf(page, id)).toHaveClass(/\brel\b/);
    expect(await opacityOf(cardOf(page, id)), id).toBe(1);
  }
  for (const id of ['pay', 'reject']) {
    expect(await shown(page, cardOf(page, id), 'outlineWidth'), id).toBeGreaterThanOrEqual(1.4);
    expect(await shown(page, cardOf(page, id), 'outlineWidth'), id).toBeLessThan(
      await shown(page, sel, 'outlineWidth'),
    );
  }
  // 判断（切り欠きの形）は、枠線（polygon）を、accent の太い線に
  expect(
    Number.parseFloat(await css(cardOf(page, 'check').locator('.fc-shape polygon'), 'stroke-width')),
  ).toBeGreaterThanOrEqual(2.5);
  await expect.poll(() => opacityOf(cardOf(page, 'apply'))).toBeLessThan(1);
  const dim = await opacityOf(cardOf(page, 'apply'));
  expect(dim).toBeGreaterThanOrEqual(0.55);
  // つながる線は、強調・ほかの線は、薄い
  expect(await opacityOf(page.locator('g.fe[data-edge="boss>pay"]'))).toBe(1);
  await expect.poll(() => opacityOf(page.locator('g.fe[data-edge="apply>check"]'))).toBeLessThan(0.4);
  expect(await css(page.locator('g.fe[data-edge="boss>pay"] .fe-line'), 'stroke-width')).toBe('2.5px');
  // 操作帯・一覧の行：同じ印（「✓」）
  await expect(page.locator('.flowstrip .fs-sel')).toHaveText('選択中');
  await expect(listOf(page, 'boss').locator('.fl-check')).toBeVisible();
  await expect(page.locator('nav.fl-list .fl-check')).toHaveCount(1);
  expect(await css(listOf(page, 'boss').locator('xpath=..'), 'box-shadow')).toMatch(/inset/);
  // 「外す」（24px 以上）：選びを外す。すべて戻る
  const off = page.locator('.flowstrip button.fs-off');
  await expect(off).toHaveAccessibleName('選択を外す');
  expect((await box(off)).height).toBeGreaterThanOrEqual(24);
  await off.click();
  await expect(page.locator('.flowvp')).not.toHaveAttribute('data-sel', /.*/);
  await expect(page.locator('.fc-check, .fl-check, .flowstrip[data-sel-bar]')).toHaveCount(0);
  for (const id of ['apply', 'check', 'boss']) await expect.poll(() => opacityOf(cardOf(page, id)), id).toBe(1);
  await expect.poll(() => opacityOf(page.locator('g.fe[data-edge="apply>check"]'))).toBe(1);
});

test('線を選ぶ：札は塗りつぶし（白い文字 4.5:1 以上）・太い線＋光・両端のカードに弱い枠・「✓ 選択中の線」・外す', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await labelOf(page, 'check>boss').click();
  const pill = labelOf(page, 'check>boss');
  await expect(pill).toHaveAttribute('aria-pressed', 'true');
  expect(contrast(await css(pill, 'color'), await css(pill, 'background-color'))).toBeGreaterThanOrEqual(4.5);
  expect(await css(pill, 'box-shadow')).toMatch(/\d+px/);
  const line = page.locator('g.fe[data-edge="check>boss"] .fe-line');
  expect(Number.parseFloat(await css(line, 'stroke-width'))).toBeGreaterThanOrEqual(3.5);
  await expect(page.locator('g.fe[data-edge="check>boss"] .fe-halo')).toHaveCount(1);
  for (const id of ['check', 'boss']) await expect(cardOf(page, id)).toHaveClass(/\brel\b/);
  await expect.poll(() => opacityOf(cardOf(page, 'pay'))).toBeLessThan(1);
  await expect(page.locator('.flowstrip .fs-sel')).toHaveText('選択中');
  await expect(page.locator('.flowstrip .fs-kind')).toHaveText('線');
  await page.getByRole('button', { name: '詳細を見る' }).click();
  await expect(page.getByRole('dialog')).toContainText('amount >= 50000'); // `condition` は、詳細（モーダル）に
  await page.keyboard.press('Escape');
  // 背景を押しても外れる（これまでどおり）
  const vp = await box(page.locator('.flowvp'));
  await page.mouse.click(vp.x + 30, vp.y + 30);
  await expect(page.locator('.flowvp')).not.toHaveAttribute('data-sel', /.*/);
});

test('線の札は、`label` だけ（`condition` は、`label` があれば、札には出さない：詳細・title に）。戻り線は破線', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  const pill = labelOf(page, 'check>boss');
  await expect(pill.locator('.fe-lt')).toHaveText('はい');
  await expect(pill.locator('.fe-ct')).toBeHidden();
  await expect(pill).toHaveAttribute('title', /amount >= 50000/);
  // 札の字は、12px 以上
  expect(Number.parseFloat(await css(pill, 'font-size'))).toBeGreaterThanOrEqual(12);
  // 戻り線（reject → apply）：破線。順方向の線は、実線
  const back = page.locator('g.fe[data-edge="retry"]');
  await expect(back).toHaveClass(/\bfe-back\b/);
  expect(await css(back.locator('.fe-line'), 'stroke-dasharray')).not.toBe('none');
  await expect(page.locator('g.fe[data-edge="apply>check"]')).not.toHaveClass(/\bfe-back\b/);
  expect(await css(page.locator('g.fe[data-edge="apply>check"] .fe-line'), 'stroke-dasharray')).toBe('none');
  // 線の太さは、2px 以上
  expect(
    Number.parseFloat(await css(page.locator('g.fe[data-edge="apply>check"] .fe-line'), 'stroke-width')),
  ).toBeGreaterThanOrEqual(2);
});

test('縮小（全体に合わせる）しても、選んだカードの枠が残る（画面の上で 2.5px 以上）', async ({ app, page }) => {
  await make(app, WIDE());
  await openFlow(page);
  await listOf(page, 'w08').click();
  await expect(cardOf(page, 'w08')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  await expect.poll(() => scaleOf(page)).toBeLessThan(0.3);
  expect(await shown(page, cardOf(page, 'w08'), 'outlineWidth')).toBeGreaterThanOrEqual(2.5);
  await expect.poll(() => opacityOf(cardOf(page, 'w02'))).toBeLessThan(1); // 薄める
});

test('薄めたカードの題も、背景と 4.5:1 以上（ライト・ダーク）。薄めたカードにマウスを乗せると、濃くなる', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await cardOf(page, 'boss').click();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const dimmed = cardOf(page, 'apply');
    const o = await opacityOf(dimmed);
    const paper = await css(page.locator('.flowvp'), 'background-color');
    const mix = (fg: string, bg: string): string => {
      const [a, b] = [rgbOf(fg), rgbOf(bg)];
      return `rgb(${a.map((v, i) => v * o + (b[i] ?? 0) * (1 - o)).join(',')})`;
    };
    // 薄めたカードの題と地：それぞれを、地の色（paper）に、薄さの分だけ重ねた色
    const text = mix(await css(dimmed.locator('.fc-title'), 'color'), paper);
    const back = mix(await css(dimmed, 'background-color'), paper);
    expect(contrast(text, back), scheme).toBeGreaterThanOrEqual(4.5);
  }
  // カードの、実際に当たる点にマウスを置く（帯は、図の外：カードを覆わない）
  const pt = await cardOf(page, 'apply').evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let fy = 0.5; fy > 0; fy -= 0.1)
      for (const fx of [0.5, 0.25, 0.75]) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (el.contains(document.elementFromPoint(x, y))) return { x, y };
      }
    return null;
  });
  expect(pt, '薄めたカードに、マウスを置ける点がある').not.toBeNull();
  await page.mouse.move(pt?.x ?? 0, pt?.y ?? 0);
  await expect.poll(() => opacityOf(cardOf(page, 'apply'))).toBe(1);
});

test('狭い窓（520px）・ダーク：選んだカードの枠・「✓」が見える。操作帯は、1 行（細い）で、窓の幅に収まる・「外す」を押せる', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await page.setViewportSize({ width: 520, height: 860 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openFlow(page);
  await cardOf(page, 'apply').click();
  await expect(cardOf(page, 'apply').locator('.fc-check')).toBeVisible();
  expect(await shown(page, cardOf(page, 'apply'), 'outlineWidth')).toBeGreaterThanOrEqual(2.5);
  const strip = await box(page.locator('.flowstrip'));
  expect(strip.height).toBeLessThanOrEqual(56); // 1 行
  expect(strip.x + strip.width).toBeLessThanOrEqual(520);
  const off = page.locator('.flowstrip button.fs-off');
  const ob = await box(off);
  expect(ob.width).toBeGreaterThanOrEqual(24);
  expect(ob.height).toBeGreaterThanOrEqual(24);
  expect(ob.x + ob.width).toBeLessThanOrEqual(520);
  await off.click();
  await expect(page.locator('.flowstrip[data-sel-bar]')).toHaveCount(0);
});

test('動きを減らす設定：選んだカードは浮かない（移動なし）・動きの時間も 0', async ({ app, page }) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await cardOf(page, 'boss').click();
  expect(await css(cardOf(page, 'boss'), 'transform')).toBe('none');
  expect(await css(cardOf(page, 'boss'), 'transition-duration')).toBe('0s');
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true'); // 印は、動きに頼らない
});

test('図で選ぶと、左の一覧が、その行へ動く（一覧の外にあるとき）', async ({ app, page }) => {
  await make(app, WIDE());
  await page.setViewportSize({ width: 1360, height: 560 });
  await openFlow(page);
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  await expect(listOf(page, 'w16')).not.toBeInViewport(); // 一覧は、下に長い
  await cardOf(page, 'w16').click();
  await expect(cardOf(page, 'w16')).toHaveAttribute('aria-pressed', 'true');
  await expect(listOf(page, 'w16')).toBeInViewport({ ratio: 0.99 });
});

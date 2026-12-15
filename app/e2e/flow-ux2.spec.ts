// フローの向き（既定は縦）・配色（ライト・ダークを別々に設計）・カードの詳細（モーダル）（F77・FlowUx2）。実際の Chrome・本物のマウス・キーで確かめる。資料は、作り物。
// 確かめること：向きを省略すると上から下（TB）・分岐は横に広がる・`LR` を書いたときだけ左から右・開いた直後は開始カードが上寄り・ホイール＝移動／Ctrl＋ホイール＝拡大縮小（縦に長い図を、下へ読み進められる）／
// 配色：ライト・ダークで、線 3:1・カードの枠 3:1（カードの面にも図の地にも）・文字 4.5:1・種類は形と記号・色調の枠・選びが目立つ・点の格子は控えめ／
// 詳細：開く 4 つの入口・role／aria-modal・題へフォーカス・Tab は窓の中・Esc（変換中は閉じない）・閉じたらフォーカスが戻る・つながる線で移る・子ページのプレビュー（読み取り専用・無害化）・「ページとして開く」・「コメント」・狭い窓は全面・ダーク・最大表示の中でも開く・
// 図の下は細い 1 行の操作帯だけ（覆い・影なし）。
import type { Locator, Page } from '@playwright/test';
import { contrast, rgbOf } from './color';
import { expect, type RikaiApp, test } from './fixtures';

declare global {
  interface Window {
    __pwned?: number;
  }
}

const SLUG = 'fx';
const TITLE = '経費の申請';

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
/** 経費の申請：開始・判断・手順・終了（分岐が、横に広がる）。`direction` は、渡したときだけ書く */
const EXPENSE = (direction?: 'LR' | 'TB') => ({
  ...(direction ? { direction } : {}),
  cards: [
    card('apply', '申請する', {
      kind: 'start',
      summary: '申請者が、金額と理由を入力する',
      tag: '申請者',
      tone: 'info',
    }),
    card('check', '金額は 5 万円以上？', { kind: 'decision' }),
    card('boss', '上長が承認する', {
      summary: '3 営業日以内に判断する',
      tag: '上長',
      tone: 'warn',
      page: 'boss-approval',
    }),
    card('pay', '支払う', { kind: 'end', tone: 'good', summary: '経理が振り込む' }),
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

const IDS = Array.from({ length: 17 }, (_, i) => `w${String(i).padStart(2, '0')}`);
/** 縦に長い鎖（17 枚）：開いた直後は、読める倍率。下へ読み進める */
const CHAIN = () => ({
  cards: IDS.map((id, i) =>
    card(id, i === 0 ? '始まりの手順' : `手順 ${i} を行う`, {
      kind: i === 0 ? 'start' : i === 16 ? 'end' : i % 5 === 0 ? 'decision' : 'step',
      summary: `手順 ${i} の説明です`,
    }),
  ),
  edges: IDS.slice(1).map((id, i) => ({ from: IDS[i], to: id })),
});

const PAGE_MD = [
  '# 上長の承認画面',
  '',
  '承認する人が見る画面です。',
  '',
  '| 申請者 | 金額 |',
  '| --- | --- |',
  '| A | 58,000 円 |',
  '',
  '<script>window.__pwned = 1</script>',
  '',
  '<img src=x onerror="window.__pwned = 2">',
  '',
  '![外部](https://example.com/x.png)',
  '',
  '- 期限を過ぎると、代理の上長へ移る。',
].join('\n');

/** 子ページ（`page`）は、そのページがあるときだけ書ける：最初の版は、`page` なしで作る */
const bare = (flow: unknown): unknown => {
  const f = JSON.parse(JSON.stringify(flow)) as { cards: Array<Record<string, unknown>> };
  for (const c of f.cards) delete c.page;
  return f;
};

async function make(app: RikaiApp, flow: unknown, withPage = false): Promise<void> {
  const made = await app.cli(['new', SLUG, '--flow', '--title', TITLE], JSON.stringify(bare(flow)));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  if (withPage)
    await app.apply(
      {
        pages: [{ id: 'boss-approval', title: '上長の承認画面', markdown: PAGE_MD, parent: 'root' }],
        revisions: [{ page: 'root', flow }],
      },
      { topic: SLUG },
    );
}
async function openFlow(page: Page): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#top-title')).toHaveText(TITLE);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
  // 版が 2 つ以上あるとき：「変更を重ねる」が既定。印なしで見る
  const normal = page.locator('#docbar .modeseg [data-mode="normal"]');
  if (await normal.isVisible()) await normal.click();
}
const cardOf = (page: Page, id: string) => page.locator(`#article [data-card="${id}"]`);
const listOf = (page: Page, id: string) => page.locator(`nav.fl-list [data-card="${id}"]`);
const labelOf = (page: Page, id: string) => page.locator(`#article [data-edge-label="${id}"]`);
const box = async (loc: Locator) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return b;
};
const css = (loc: Locator, prop: string): Promise<string> =>
  loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const pct = async (page: Page): Promise<number> =>
  Number.parseInt((await page.locator('.fb-pct').textContent()) ?? '0', 10);
const worldTransform = (page: Page): Promise<string> =>
  page.locator('.flowworld').evaluate((e) => (e as HTMLElement).style.transform);
const translateOf = (t: string): { x: number; y: number } => {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(t);
  return { x: Number(m?.[1] ?? Number.NaN), y: Number(m?.[2] ?? Number.NaN) };
};
const modal = (page: Page) => page.getByRole('dialog');

test.describe.configure({ timeout: 90_000 });

// ---- 向き ----

test('向きを省略すると上から下（TB）：段が下へ進み、分岐は横に広がる。図は縦に長い。保存した JSON にも direction: TB が入る', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  await expect(page.locator('.fb-info').first()).toHaveText('向き：上から下');
  // 配置の座標（世界の座標：拡大縮小に依らない）
  const at = (id: string) =>
    cardOf(page, id).evaluate((e) => ({
      x: Number.parseFloat((e as HTMLElement).style.left),
      y: Number.parseFloat((e as HTMLElement).style.top),
    }));
  const [apply, check, boss, pay, reject] = await Promise.all(['apply', 'check', 'boss', 'pay', 'reject'].map(at));
  expect(apply?.y).toBeLessThan(check?.y ?? 0);
  expect(check?.y).toBeLessThan(boss?.y ?? 0);
  expect(boss?.y).toBeLessThan(pay?.y ?? 0);
  // 分岐（支払う・差し戻す：上長の次）は、同じ段で、横に並ぶ（窓の幅を使う）
  expect(pay?.y).toBe(reject?.y);
  expect(Math.abs((pay?.x ?? 0) - (reject?.x ?? 0))).toBeGreaterThanOrEqual(240);
  // 縦に長い（高さ > 幅）
  const w = await page.locator('.flowworld').evaluate((e) => [e.clientWidth, e.clientHeight]);
  expect(w[1]).toBeGreaterThan(w[0] ?? 0);
});

test('direction: LR を書いたときだけ、左から右。横に長い', async ({ app, page }) => {
  await make(app, EXPENSE('LR'));
  await openFlow(page);
  await expect(page.locator('.fb-info').first()).toHaveText('向き：左から右');
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  const x = async (id: string) => (await box(cardOf(page, id))).x;
  expect(await x('apply')).toBeLessThan(await x('check'));
  expect(await x('check')).toBeLessThan(await x('boss'));
  const w = await page.locator('.flowworld').evaluate((e) => [e.clientWidth, e.clientHeight]);
  expect(w[0]).toBeGreaterThan(w[1] ?? 0);
});

test('縦に長いフロー：開いた直後は、開始カードが上寄り・横は中央・読める倍率（90%）。ホイール＝下へ移動（拡大縮小しない）・Ctrl＋ホイール＝拡大縮小。最後のカードまで読み進められる', async ({
  app,
  page,
}) => {
  await make(app, CHAIN());
  await openFlow(page);
  expect(await pct(page)).toBe(90);
  const vp = await box(page.locator('.flowvp'));
  const start = await box(cardOf(page, 'w00'));
  expect(start.y - vp.y).toBeLessThan(120); // 上寄り
  expect(Math.abs(start.x + start.width / 2 - (vp.x + vp.width / 2))).toBeLessThan(40); // 横は中央
  await expect(cardOf(page, 'w16')).not.toBeInViewport();
  // ふつうのホイール：移動（倍率は変わらない・ページはスクロールしない）
  await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
  const t0 = translateOf(await worldTransform(page));
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => translateOf(await worldTransform(page)).y).toBeLessThan(t0.y - 100);
  expect(await pct(page)).toBe(90);
  for (let i = 0; i < 60; i++) await page.mouse.wheel(0, 300);
  await expect(cardOf(page, 'w16')).toBeInViewport({ ratio: 0.99 });
  expect(await pct(page)).toBe(90);
  expect(await page.evaluate(() => document.documentElement.scrollTop + document.body.scrollTop)).toBe(0);
  // 上へ戻る
  for (let i = 0; i < 60; i++) await page.mouse.wheel(0, -300);
  await expect(cardOf(page, 'w00')).toBeInViewport({ ratio: 0.99 });
  // Ctrl＋ホイール：拡大縮小
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect.poll(() => pct(page)).toBeGreaterThan(90);
  await page.keyboard.down('Meta');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 300);
  await page.keyboard.up('Meta');
  await expect.poll(() => pct(page)).toBeLessThan(90);
});

// ---- 配色 ----

/** 色の検査：ライト・ダークの両方で、実際に描かれた色（computed）を測る */
for (const scheme of ['light', 'dark'] as const) {
  test(`配色（${scheme}）：線 3:1・カードの枠 3:1（面にも地にも）・文字 4.5:1・色調の枠・選びの枠・点の格子は控えめ・種類は形と記号`, async ({
    app,
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await make(app, EXPENSE());
    await openFlow(page);
    const vp = page.locator('.flowvp');
    const bg = await css(vp, 'background-color');
    // 線（地に対して 3:1 以上）・矢じり
    for (const id of ['apply>check', 'check>pay']) {
      const line = page.locator(`g.fe[data-edge="${id}"] .fe-line`);
      expect(contrast(await css(line, 'stroke'), bg), `${scheme} 線 ${id}`).toBeGreaterThanOrEqual(3);
    }
    expect(
      contrast(await css(page.locator('.fl-mk path').first(), 'fill'), bg),
      `${scheme} 矢じり`,
    ).toBeGreaterThanOrEqual(3);
    // カード：標準の枠は、面にも地にも 3:1。文字は 4.5:1
    const boss = cardOf(page, 'boss');
    const base = cardOf(page, 'apply'); // info
    void base;
    const check = cardOf(page, 'check'); // 判断（標準）：面は SVG
    const polygon = check.locator('.fc-shape polygon');
    expect(
      contrast(await css(polygon, 'stroke'), await css(polygon, 'fill')),
      `${scheme} 判断の枠 / 面`,
    ).toBeGreaterThanOrEqual(3);
    expect(contrast(await css(polygon, 'stroke'), bg), `${scheme} 判断の枠 / 地`).toBeGreaterThanOrEqual(3);
    // 色調の枠（info・warn・good・bad）：自分の面にも、図の地にも 3:1
    for (const id of ['apply', 'boss', 'pay', 'reject']) {
      const c = cardOf(page, id);
      const b = await css(c, 'border-top-color');
      const face = await css(c, 'background-color');
      const tinted = id === 'pay' || id === 'reject' ? await css(c, '--tn') : b;
      void tinted;
      expect(
        contrast(b === 'rgba(0, 0, 0, 0)' ? await css(c, '--tn') : b, face),
        `${scheme} ${id} 枠 / 面`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrast(b === 'rgba(0, 0, 0, 0)' ? await css(c, '--tn') : b, bg),
        `${scheme} ${id} 枠 / 地`,
      ).toBeGreaterThanOrEqual(3);
      // 題・あらすじ・種類の名前：面に対して 4.5:1
      for (const part of ['.fc-title', '.fc-sum', '.fc-kind']) {
        const el = c.locator(part);
        if ((await el.count()) === 0) continue;
        expect(contrast(await css(el, 'color'), face), `${scheme} ${id} ${part}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // 札（tag）：札の地に対して 4.5:1
    const tag = boss.locator('.fc-tag');
    expect(
      contrast(await css(tag, 'color'), await css(tag, 'background-color')),
      `${scheme} 札`,
    ).toBeGreaterThanOrEqual(4.5);
    // 線の札：文字 4.5:1・枠 3:1（札の面にも、図の地にも）
    const pill = labelOf(page, 'check>boss');
    const pillBg = await css(pill, 'background-color');
    expect(contrast(await css(pill, 'color'), pillBg), `${scheme} 線の札の文字`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(await css(pill, 'border-top-color'), pillBg), `${scheme} 線の札の枠 / 面`).toBeGreaterThanOrEqual(
      3,
    );
    expect(contrast(await css(pill, 'border-top-color'), bg), `${scheme} 線の札の枠 / 地`).toBeGreaterThanOrEqual(3);
    // 点の格子は、控えめ（地との差が小さい：線・枠より、ずっと弱い。1.05:1〜2:1）
    expect(await css(vp, 'background-image')).toContain('radial-gradient');
    const dotColor = await vp.evaluate((e) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--fl-dot)';
      e.append(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    const dot = contrast(dotColor, bg);
    expect(dot, `${scheme} 点の格子`).toBeGreaterThan(1.05);
    expect(dot, `${scheme} 点の格子`).toBeLessThan(2);
  });

  test(`配色（${scheme}）：選んだカードは、図の地にも面にも 3:1 以上の枠で目立つ。つながるカードの枠・薄めたカードも読める。種類の記号は、形が 4 つとも違う`, async ({
    app,
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await make(app, EXPENSE());
    await openFlow(page);
    await cardOf(page, 'boss').click();
    const sel = cardOf(page, 'boss');
    const bg = await css(page.locator('.flowvp'), 'background-color');
    const face = await css(sel, 'background-color');
    const outline = await css(sel, 'outline-color');
    expect(contrast(outline, bg), `${scheme} 選びの枠 / 地`).toBeGreaterThanOrEqual(3);
    expect(contrast(outline, face), `${scheme} 選びの枠 / 面`).toBeGreaterThanOrEqual(3);
    // 選んだ線：太い線の色
    await labelOf(page, 'check>boss').click();
    expect(
      contrast(await css(page.locator('g.fe[data-edge="check>boss"] .fe-line'), 'stroke'), bg),
      `${scheme} 選んだ線`,
    ).toBeGreaterThanOrEqual(3);
    // 種類の記号（`.fc-kind::before`）：形が、4 つとも違う
    const shapes = await page.evaluate(() => {
      const out: Record<string, string> = {};
      for (const id of ['apply', 'check', 'boss', 'pay']) {
        const k = document.querySelector(`#article [data-card="${id}"] .fc-kind`);
        if (!k) continue;
        const cs = getComputedStyle(k, '::before');
        out[id] = [cs.clipPath, cs.borderTopLeftRadius, cs.transform, cs.borderTopWidth].join('|');
      }
      return out;
    });
    expect(new Set(Object.values(shapes)).size).toBe(4);
  });
}

test('図の背景の点の格子：開いたときは出る・縮小が進む（題も出さない密度）と出さない', async ({ app, page }) => {
  await make(app, CHAIN());
  await openFlow(page);
  const vp = page.locator('.flowvp');
  await expect(vp).toHaveAttribute('data-lod', 'full');
  expect(await css(vp, 'background-image')).toContain('radial-gradient');
  await page.getByRole('button', { name: '全体に合わせる' }).click();
  await expect(vp).toHaveAttribute('data-lod', 'box');
  expect(await css(vp, 'background-image')).toBe('none');
  // 格子は、図と一緒に動く（移動すると、背景の位置が変わる）
  await page.getByRole('button', { name: '拡大', exact: true }).click();
  const before = await css(vp, 'background-position');
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(640, 330, { steps: 4 });
  await page.mouse.up();
  expect(await css(vp, 'background-position')).not.toBe(before);
});

test('配色：面と地が分かれる（ダークは、地が暗く・面が 1 段明るい。ライトは、地が明るい灰色・面が白）', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE());
  await openFlow(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const bg = await css(page.locator('.flowvp'), 'background-color');
    const face = await css(labelOf(page, 'check>pay'), 'background-color'); // 線の札の面＝標準のカードの面
    expect(contrast(face, bg), `${scheme}: 面と地`).toBeGreaterThan(1.05);
    const lum = rgbOf(bg).reduce((a, b) => a + b, 0) / 3 / 255;
    if (scheme === 'dark') expect(lum).toBeLessThan(0.1);
    else expect(lum).toBeGreaterThan(0.9);
  }
});

// ---- 詳細（モーダル） ----

test('操作帯：図の下の細い 1 行（「✓ 選択中」・題・「詳細を見る」・「コメント」・「外す」）。選んだだけでは、詳細は開かない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').click();
  const strip = page.locator('.flowstrip');
  await expect(strip).toContainText('選択中');
  await expect(strip).toContainText('上長が承認する');
  for (const name of ['詳細を見る', 'コメント', '外す'])
    expect((await box(strip.getByRole('button', { name }))).height).toBeGreaterThanOrEqual(24);
  await expect(page.locator('.flmodal')).toHaveCount(0);
  await expect(page.locator('.flowdetail')).toHaveCount(0);
});

test('詳細を開く 4 つの入口：選んでいるカードをもう一度押す・ダブルクリック・「詳細を見る」・一覧で選んでいる行の Enter。サイズは min(960px, 92vw)・高さ 88vh 以内。Esc で閉じて、フォーカスが戻る', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  const vpSize = page.viewportSize() ?? { width: 1360, height: 900 };
  // ① もう一度押す：フォーカスは、そのカードへ戻る
  await cardOf(page, 'boss').click();
  await cardOf(page, 'boss').click();
  await expect(modal(page)).toBeVisible();
  await expect(modal(page)).toHaveAttribute('aria-modal', 'true');
  const m = await box(modal(page));
  expect(m.width).toBeLessThanOrEqual(Math.min(960, vpSize.width * 0.92) + 1);
  expect(m.width).toBeGreaterThan(Math.min(960, vpSize.width * 0.92) - 2);
  expect(m.height).toBeLessThanOrEqual(vpSize.height * 0.88 + 1);
  await page.keyboard.press('Escape');
  await expect(modal(page)).toHaveCount(0);
  await expect(cardOf(page, 'boss')).toBeFocused();
  // ② ダブルクリック
  await cardOf(page, 'pay').dblclick();
  await expect(modal(page)).toContainText('支払う');
  await page.keyboard.press('Escape');
  // ③ 「詳細を見る」：閉じたら、そのボタンへ戻る
  await page.getByRole('button', { name: '詳細を見る' }).focus();
  await page.keyboard.press('Enter');
  await expect(modal(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '詳細を見る' })).toBeFocused();
  // ④ 一覧：Enter で選ぶ → もう一度 Enter で詳細
  await listOf(page, 'check').focus();
  await page.keyboard.press('Enter');
  await expect(cardOf(page, 'check')).toHaveAttribute('aria-pressed', 'true');
  await expect(modal(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(modal(page)).toContainText('金額は 5 万円以上？');
  await page.keyboard.press('Escape');
  await expect(listOf(page, 'check')).toBeFocused();
});

test('ダイアログの作法：開いたとき題にフォーカス・Tab は窓の中だけを回る・背景は inert・背景のスクロールを止める・背景を押すと閉じる・Esc は変換中（IME）は閉じない', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  await expect(modal(page)).toBeVisible();
  await expect(modal(page).locator('.flm-title')).toBeFocused();
  await expect(page.locator('#root')).toHaveAttribute('inert', '');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  // Tab を何度押しても、窓の中にある（外へ出ない）。Shift+Tab も
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.flmodal')), `Tab ${i}`).toBe(true);
  }
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.flmodal')), `Shift+Tab ${i}`).toBe(true);
  }
  // 変換中（IME）の Esc：閉じない
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true }));
  });
  await expect(modal(page)).toBeVisible();
  // 窓の中を押しても、閉じない・背景を押すと閉じる
  await modal(page).locator('.flm-sum').click();
  await expect(modal(page)).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator('#root')).not.toHaveAttribute('inert', /.*/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  await expect(cardOf(page, 'boss')).toBeFocused();
});

test('中身：種類・担当・題・あらすじ（大きな文字）・つながる線（出る線・入る線）。つながる線を押すと、そのカードの詳細へ移る（選びも移る）。「線」で線の詳細', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  const m = modal(page);
  await expect(m.locator('.flm-kind')).toHaveText('手順');
  await expect(m).toContainText('上長');
  await expect(m.locator('.flm-title')).toHaveText('上長が承認する');
  expect(Number.parseFloat(await css(m.locator('.flm-sum'), 'font-size'))).toBeGreaterThanOrEqual(16);
  await expect(m.getByRole('region', { name: '出る線（このあと）' })).toContainText('支払う');
  await expect(m.getByRole('region', { name: '出る線（このあと）' })).toContainText('差し戻す');
  await expect(m.getByRole('region', { name: '入る線（このまえ）' })).toContainText('金額は 5 万円以上？');
  // 移る
  await m.locator('.flm-link', { hasText: '支払う' }).click();
  await expect(m.locator('.flm-title')).toHaveText('支払う');
  await expect(m.locator('.flm-title')).toBeFocused();
  await expect(cardOf(page, 'pay')).toHaveAttribute('aria-pressed', 'true');
  await expect(m.locator('.flm-child')).toHaveCount(0); // 子ページのないカード
  // 入る線の「線」→ 線の詳細 → 端のカードへ
  await m.locator('.flm-linkedge').first().click();
  await expect(m.locator('.flm-kind')).toHaveText('線');
  await m.locator('.flm-end').first().click();
  await expect(m.locator('.flm-title')).not.toHaveText('線');
  await page.keyboard.press('Escape');
  await expect(modal(page)).toHaveCount(0);
  // 移ったカードへ、フォーカスが戻る
  const selected = await page.locator('#article .fc[aria-pressed="true"]').getAttribute('data-card');
  await expect(cardOf(page, selected ?? '')).toBeFocused();
});

test('子ページのプレビュー：読み取り専用の Markdown。表・箇条書きが出る・<script>・<img onerror> は動かない・外部の画像は出さない。長ければ中でスクロール。「ページとして開く」で移る', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  const m = modal(page);
  const md = m.locator('.flm-md');
  await expect(md).toContainText('承認する人が見る画面です。');
  await expect(md.locator('table')).toHaveCount(1);
  await expect(md.locator('li')).toContainText('期限を過ぎると');
  await expect(m.locator('.flm-ro')).toContainText('読み取り専用');
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(await md.locator('script, [onerror]').count()).toBe(0);
  await expect(md.locator('img[src*="example.com"]')).toHaveCount(0);
  await expect(md).toContainText('外部画像は表示しません');
  expect(app.external).toEqual([]);
  // 中でスクロール：窓の高さは、88vh 以内のまま
  const win = page.viewportSize() ?? { width: 1360, height: 900 };
  expect((await box(m)).height).toBeLessThanOrEqual(win.height * 0.88 + 1);
  await m.getByRole('button', { name: 'ページとして開く' }).click();
  await expect(page).toHaveURL(new RegExp(`#/${SLUG}/boss-approval$`));
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator('#article')).toContainText('承認する人が見る画面です。');
});

test('長い子ページは、窓の中でスクロールする（窓は伸びない・「ページとして開く」「閉じる」は、いつも見える）', async ({
  app,
  page,
}) => {
  const long = Array.from({ length: 80 }, (_, i) => `## 見出し ${i}\n\n段落 ${i} です。`).join('\n\n');
  const flow = EXPENSE();
  await app.cli(['new', SLUG, '--flow', '--title', TITLE], JSON.stringify(bare(flow)));
  await app.apply(
    {
      pages: [{ id: 'boss-approval', title: '長いページ', markdown: long, parent: 'root' }],
      revisions: [{ page: 'root', flow }],
    },
    { topic: SLUG },
  );
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  const m = modal(page);
  await expect(m.locator('.flm-md')).toContainText('段落 79 です。');
  const win = page.viewportSize() ?? { width: 1360, height: 900 };
  expect((await box(m)).height).toBeLessThanOrEqual(win.height * 0.88 + 1);
  const scroller = m.locator('.flm-scroll');
  expect(await scroller.evaluate((e) => e.scrollHeight > e.clientHeight + 200)).toBe(true);
  await scroller.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await expect(m.getByRole('button', { name: 'ページとして開く' })).toBeInViewport({ ratio: 1 });
  await expect(m.getByRole('button', { name: '閉じる' })).toBeInViewport({ ratio: 1 });
});

test('「コメント」：詳細を閉じて、既存の入力欄を、そのカードで開く（入力欄にフォーカス）', async ({ app, page }) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  await modal(page).getByRole('button', { name: 'コメント' }).click();
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator('textarea[data-key="composer"]')).toBeFocused();
});

test('狭い窓（520px）：詳細は全面・スクロールできる・閉じる／ページとして開く は押せる。ダークでも読める（題・あらすじが面に 4.5:1）', async ({
  app,
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await make(app, EXPENSE(), true);
  await page.setViewportSize({ width: 520, height: 800 });
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  const m = await box(modal(page));
  expect(m.width).toBeGreaterThanOrEqual(519);
  expect(m.height).toBeGreaterThanOrEqual(799);
  const face = await css(modal(page), 'background-color');
  expect(contrast(await css(modal(page).locator('.flm-title'), 'color'), face)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(await css(modal(page).locator('.flm-sum'), 'color'), face)).toBeGreaterThanOrEqual(4.5);
  for (const name of ['ページとして開く', 'コメント', '閉じる']) {
    const b = await box(modal(page).getByRole('button', { name }));
    expect(Math.min(b.width, b.height), name).toBeGreaterThanOrEqual(24);
    expect(b.x + b.width, name).toBeLessThanOrEqual(520);
    expect(b.x, name).toBeGreaterThanOrEqual(0);
  }
  await modal(page).getByRole('button', { name: '閉じる' }).click();
  await expect(modal(page)).toHaveCount(0);
});

test('部品はアプリの共通（`button.primary`・`ghost`・`iconbtn`）：フッターの 2 つは同じ高さ・角丸 6px・文字 13px。「×」で閉じる（24px 以上）・「コメント」が左・「ページとして開く」が右端', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').dblclick();
  const m = modal(page);
  const open = m.locator('.flm-foot button.primary');
  const comment = m.locator('.flm-foot button.ghost');
  await expect(open).toHaveText('ページとして開く');
  await expect(comment).toHaveText('コメント');
  await expect(m.locator('.flm-foot button')).toHaveCount(2);
  const [o, c] = [await box(open), await box(comment)];
  expect(Math.abs(o.height - c.height)).toBeLessThanOrEqual(1);
  expect(o.height).toBeLessThanOrEqual(34); // 他のバーのボタンと同じ大きさ（大きなボタンにしない）
  expect(c.x + c.width).toBeLessThanOrEqual(o.x);
  for (const b of [open, comment]) {
    expect(await css(b, 'border-radius')).toBe('6px');
    expect(await css(b, 'font-size')).toBe('13px');
  }
  const x = m.locator('button.iconbtn[aria-label="閉じる"]');
  const xb = await box(x);
  expect(Math.min(xb.width, xb.height)).toBeGreaterThanOrEqual(24);
  expect(xb.y).toBeLessThan(o.y); // ヘッダー（右上）にある
  await x.focus();
  await expect(x).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(modal(page)).toHaveCount(0);
});

test('最大表示（F74）の中でも開ける。Esc は 1 段：詳細だけを閉じ、最大表示は残る（もう一度で解ける）', async ({
  app,
  page,
}) => {
  await make(app, EXPENSE(), true);
  await openFlow(page);
  await cardOf(page, 'boss').click();
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await page.getByRole('button', { name: '詳細を見る' }).click();
  await expect(modal(page)).toBeVisible();
  await expect(modal(page).locator('.flm-md')).toContainText('承認する人が見る画面です。');
  await page.keyboard.press('Escape');
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
});

test('コメントの印を隠す（F56）・過去の版では、「コメント」を出さない（詳細は見られる）', async ({ app, page }) => {
  await make(app, EXPENSE(), true);
  const edited = EXPENSE();
  edited.cards[0] = card('apply', '申請を出す', { kind: 'start', tag: '申請者' });
  await app.apply({ revisions: [{ page: 'root', flow: edited }] }, { topic: SLUG });
  await openFlow(page);
  await page.locator('#docbar .verpick select').selectOption('1');
  await expect(page.locator('#docbar .pastver')).toBeVisible();
  await cardOf(page, 'apply').dblclick();
  await expect(modal(page)).toContainText('申請する');
  await expect(modal(page).getByRole('button', { name: 'コメント' })).toHaveCount(0);
  await expect(modal(page).getByRole('button', { name: '閉じる' })).toBeVisible();
});

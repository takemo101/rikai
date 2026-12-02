// 拡大表示の上の帯（F37・F43）：操作部品（範囲を選ぶ・ズーム・閉じる）は、ステージの外（上の帯）に置く。図・画像は、帯の下から始まり、部品の下に潜らない。
// 実際の Chrome・本物のマウス。見るのは、部品の矩形と、図・画像の見える矩形（ステージの領域との交わり）が、どの倍率・どの移動の端・どの窓でも、重ならないこと。
import type { Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { makeSquarePng } from './samples';
import { box, dragBox } from './ui';

const BT = '```';
const SQ = { x: 1200, y: 300, w: 40, h: 30 };
const DOC = `# 拡大の確認

前の段落です。

![横長の画像](assets/wide.png)

${BT}mermaid
sequenceDiagram
  participant C as クライアント
  participant M as 認証ミドルウェア
  participant H as ハンドラー
  C->>M: リクエスト
  alt トークンが不正
    M-->>C: 401
  else トークンが正しい
    M->>H: 渡す
    H-->>C: 200
  end
${BT}

<svg id="tall" viewBox="0 0 200 800" width="200" height="800"><rect width="200" height="800" fill="#e6e6e6"/><rect x="2" y="2" width="196" height="796" fill="none" stroke="#c00" stroke-width="4"/></svg>

$$x = \\frac{-b \\pm \\sqrt{b^2 + 4ac}}{2a}$$

後の段落です。
`;
const ASSETS = { 'wide.png': makeSquarePng(1600, 600, SQ) };

const TARGETS: { name: string; sel: string }[] = [
  { name: '横長の画像', sel: '#article img' },
  { name: 'Mermaid の図', sel: '#article .mermaid-block svg' },
  { name: '縦長の SVG', sel: '#article svg#tall' },
  { name: '数式', sel: '#article .math-block .katex' },
];

async function open(page: Page, app: RikaiApp, w = 1360, h = 900) {
  await page.setViewportSize({ width: w, height: h });
  await app.switchTopic(page, 'zb', '拡大の確認', DOC, ASSETS);
  await expect.poll(() => page.locator('#article img').evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
  await expect(page.locator('#article .mermaid-block svg')).toHaveCount(1);
}

const lbx = (page: Page) => page.locator('#lightbox');
const pct = async (page: Page) => Number.parseInt((await page.locator('#lightbox .lb-pct').textContent()) ?? '0', 10);

async function openTarget(page: Page, sel: string) {
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  await el.click();
  await expect(lbx(page)).toBeVisible();
  await expect.poll(async () => (await box(page.locator('#lightbox .lb-stage'))).width).toBeGreaterThan(50);
  await page.waitForTimeout(150); // 全体表示の姿勢が落ち着く
}

interface R {
  l: number;
  t: number;
  r: number;
  b: number;
}
interface Geo {
  tools: R[];
  view: R;
  /** ステージの、見える部分（ステージの領域との交わり。なければ null） */
  vis: R | null;
  stage: R;
  dock: R | null;
  /** 見える範囲の上端の 3 点（幅の 1/4・1/2・3/4。角の丸みは、倍率で大きくなるので、避ける）の下にあるものが、図・画像（ステージ）か */
  topHit: boolean[];
}
const geo = (page: Page): Promise<Geo> =>
  page.evaluate(() => {
    const rect = (e: Element | null): R | null => {
      if (!e) return null;
      const q = e.getBoundingClientRect();
      return { l: q.left, t: q.top, r: q.right, b: q.bottom };
    };
    const lb = document.querySelector('#lightbox') as HTMLElement;
    const view = rect(lb.querySelector('.lb-view')) as R;
    const stage = rect(lb.querySelector('.lb-stage')) as R;
    const l = Math.max(view.l, stage.l);
    const t = Math.max(view.t, stage.t);
    const r = Math.min(view.r, stage.r);
    const b = Math.min(view.b, stage.b);
    const vis = r > l && b > t ? { l, t, r, b } : null;
    const topHit = vis
      ? [0.25, 0.5, 0.75].map((f) => {
          const x = vis.l + (vis.r - vis.l) * f;
          const e = document.elementFromPoint(x, vis.t + 2);
          return !!e?.closest('.lb-stage, .fv-regions');
        })
      : [];
    return {
      tools: [...lb.querySelectorAll('.lb-bar .fv-tools, .lb-bar .lb-tools')].map((e) => rect(e) as R),
      view,
      vis,
      stage,
      dock: rect(lb.querySelector('.fv-dock')),
      topHit,
    };
  });

const overlap = (a: R, b: R | null): boolean =>
  !!b && Math.min(a.r, b.r) > Math.max(a.l, b.l) && Math.min(a.b, b.b) > Math.max(a.t, b.t);

/** 部品が、ステージの領域（`.lb-view`）・図・画像の見える部分・ドックの、どれにも重ならない。見える範囲の上端の下は、図・画像 */
async function expectClear(page: Page, label: string) {
  const g = await geo(page);
  expect(g.tools.length, `${label}：部品がある`).toBeGreaterThanOrEqual(1);
  for (const t of g.tools) {
    expect(overlap(t, g.view), `${label}：部品が、ステージの領域に重なる`).toBe(false);
    expect(overlap(t, g.vis), `${label}：部品が、図・画像に重なる`).toBe(false);
    expect(overlap(t, g.dock), `${label}：部品が、ドックに重なる`).toBe(false);
  }
  if (g.vis) expect(g.topHit, `${label}：図・画像の最上端が、見える`).toEqual([true, true, true]);
  return g;
}

/** 領域の 8 割ほどのドラッグを重ねて、(sx, sy)（±1）の向きの端まで動かす（窓の外へは、ドラッグしない） */
async function pan(page: Page, sx: number, sy: number) {
  const v = await box(page.locator('#lightbox .lb-view'));
  const [dx, dy] = [v.width * 0.4, v.height * 0.4];
  const cx = v.x + v.width / 2;
  const cy = v.y + v.height / 2;
  for (let i = 0; i < 9; i++) {
    await page.mouse.move(cx - sx * dx, cy - sy * dy);
    await page.mouse.down();
    await page.mouse.move(cx + sx * dx, cy + sy * dy, { steps: 2 });
    await page.mouse.up();
  }
  await page.waitForTimeout(100);
}

async function zoomTo(page: Page, target: number) {
  const zin = lbx(page).getByRole('button', { name: 'ズームイン', exact: true });
  for (let i = 0; i < 20 && (await pct(page)) < target && (await zin.isEnabled()); i++) {
    await zin.click();
    await page.waitForTimeout(30);
  }
}

test.describe('拡大表示の上の帯：部品は、図・画像に重ならない', () => {
  for (const [w, h] of [
    [1360, 900],
    [760, 800],
  ] as const) {
    for (const t of TARGETS) {
      test(`${t.name}：全体表示・等倍・300%・移動の端で、部品が重ならず、最上端が見える（${w}×${h}）`, async ({
        page,
        app,
      }) => {
        await open(page, app, w, h);
        await openTarget(page, t.sel);
        const fit = await expectClear(page, '全体表示');
        // 帯は、ステージの上：ステージの領域は、帯の分だけ、窓より低い
        expect(fit.view.t, 'ステージの領域が、帯の下から始まる').toBeGreaterThanOrEqual(40);
        await page.locator('#lightbox .lb-stage').dblclick(); // 等倍（全体表示が等倍以上なら、2 倍）
        await page.waitForTimeout(150);
        await expectClear(page, 'ダブルクリック');
        await zoomTo(page, 300);
        await expectClear(page, '300%');
        await pan(page, 1, 1); // 内容の左上を、見える範囲の左上へ
        const tl = await expectClear(page, '左上の端');
        // 領域より高い図・画像は、上端が、領域の上端（帯の下）まで来る（領域に収まるものは、動かない）
        if (tl.stage.b - tl.stage.t > tl.view.b - tl.view.t + 1)
          expect(tl.stage.t, '図・画像の上端まで動かせる').toBeCloseTo(tl.view.t, 0);
        await pan(page, -1, -1);
        await expectClear(page, '右下の端');
      });
    }
  }

  test('ズームの基準は、帯を除いた領域：全体表示は、その中央・収まる／ホイールのズームは、カーソルの下の点が動かない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await openTarget(page, '#article svg#tall'); // 縦長：高さで、全体表示が決まる
    const g = await geo(page);
    const cx = (g.view.l + g.view.r) / 2;
    const cy = (g.view.t + g.view.b) / 2;
    expect((g.stage.l + g.stage.r) / 2).toBeCloseTo(cx, 0);
    expect((g.stage.t + g.stage.b) / 2).toBeCloseTo(cy, 0);
    expect(g.stage.t).toBeGreaterThanOrEqual(g.view.t);
    expect(g.stage.b).toBeLessThanOrEqual(g.view.b);
    // 図の上の、ある点（図の座標 0.5・0.2）をカーソルにして、ホイールで拡大：その点が動かない
    const before = await box(page.locator('#lightbox .lb-stage'));
    const px = before.x + before.width * 0.5;
    const py = before.y + before.height * 0.2;
    await page.mouse.move(px, py);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -300);
    await page.waitForTimeout(150);
    const after = await box(page.locator('#lightbox .lb-stage'));
    expect(after.height).toBeGreaterThan(before.height * 1.5);
    expect((px - after.x) / after.width).toBeCloseTo(0.5, 2);
    expect((py - after.y) / after.height).toBeCloseTo(0.2, 2);
    const z = await expectClear(page, 'ホイールのあと');
    expect(z.stage.t).toBeLessThanOrEqual(z.view.t + 1); // 範囲を超えて、帯の下に潜っていない：上端は、領域の上端より、下に出ない
  });

  test('範囲を選ぶ：図・画像の左上の隅（以前は、部品の下）から、ドラッグを始められる。ヒントは、帯の中に出て、図・画像を覆わない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await openTarget(page, '#article img');
    await zoomTo(page, 300);
    await pan(page, 1, 1); // 内容の左上の隅が、見える範囲の左上の隅に来る（以前は、ここに「範囲を選ぶ」が載っていた）
    const g = await geo(page);
    await lbx(page).locator('.fv-tools [data-tool="region"]').click();
    const hint = await box(lbx(page).locator('.fv-hint'));
    expect(hint.y + hint.height, 'ヒントは、帯の中').toBeLessThanOrEqual(g.view.t + 0.5);
    const a = { x: g.view.l + 6, y: g.view.t + 6 };
    await dragBox(page, a, { x: a.x + 80, y: a.y + 60 });
    await expect(lbx(page).locator('.fv-dock .thread.composer')).toBeVisible();
    await expect(lbx(page).locator('.fv-dock .thread.composer textarea')).toBeVisible();
  });

  test('狭い窓（760）：ヒントが出ても、帯の中に収まる（ボタンの文字は、折り返さない。部品どうしも重ならない）', async ({
    page,
    app,
  }) => {
    await open(page, app, 760, 800);
    await openTarget(page, '#article img');
    await lbx(page).locator('.fv-tools [data-tool="region"]').click();
    const bar = await box(lbx(page).locator('.lb-bar'));
    const rb = await box(lbx(page).locator('.fv-tools [data-tool="region"]'));
    const hint = await box(lbx(page).locator('.fv-hint'));
    const left = await box(lbx(page).locator('.fv-tools'));
    const right = await box(lbx(page).locator('.lb-tools'));
    const wrapped = await lbx(page)
      .locator('.fv-tools [data-tool="region"]')
      .evaluate((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
    expect(wrapped, 'ボタンの文字が、折り返して、はみ出していない').toBe(false);
    for (const [name, b] of [
      ['ボタン', rb],
      ['ヒント', hint],
      ['左の部品', left],
      ['右の部品', right],
    ] as const) {
      expect(b.y, `${name}：帯の中`).toBeGreaterThanOrEqual(bar.y - 0.5);
      expect(b.y + b.height, `${name}：帯の中`).toBeLessThanOrEqual(bar.y + bar.height + 0.5);
    }
    expect(left.x + left.width, '左の部品が、右の部品に重ならない').toBeLessThanOrEqual(right.x + 0.5);
  });

  test('帯の空いた所を押すと、閉じる（背景と同じ）。部品の上・範囲を選んでいる間は、閉じない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await openTarget(page, '#article img');
    const g = await geo(page);
    const y = g.view.t / 2;
    const left = g.tools[0] as R;
    const right = g.tools[g.tools.length - 1] as R;
    const gapX = (left.r + right.l) / 2;
    // 範囲を選んでいる間：空いた所を押しても、閉じない
    await lbx(page).locator('.fv-tools [data-tool="region"]').click();
    await page.mouse.click(gapX, y);
    await expect(lbx(page)).toBeVisible();
    await page.keyboard.press('Escape'); // 道具をやめる
    await expect(lbx(page)).toBeVisible();
    // 部品の中の余白を押しても、閉じない
    await page.mouse.click(right.l + 2, y);
    await expect(lbx(page)).toBeVisible();
    // 空いた所：閉じる
    await page.mouse.click(gapX, y);
    await expect(lbx(page)).toBeHidden();
  });

  test('キーボード：Tab で、部品（範囲を選ぶ → ズームアウト…閉じる）の順に届く', async ({ page, app }) => {
    await open(page, app);
    await openTarget(page, '#article img');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveAttribute('data-tool', 'region');
    await page.keyboard.press('Tab'); // ズームアウトは、全体表示で、無効：飛ばして、ズームイン
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'ズームイン');
  });

  test('ライト・ダーク：帯の部品（地・文字・ヒント）の文字が読める（AA）', async ({ page, app }) => {
    await open(page, app);
    const lum = (c: string) => {
      const n = (c.match(/[\d.]+(?:e-?\d+)?/g) ?? []).slice(0, 3).map(Number);
      const unit = c.startsWith('color(') ? 1 : 255;
      const f = (v: number) => (v / unit <= 0.03928 ? v / unit / 12.92 : ((v / unit + 0.055) / 1.055) ** 2.4);
      const [r, g, b] = n as [number, number, number];
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
      return (x + 0.05) / (y + 0.05);
    };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await openTarget(page, '#article img');
      await lbx(page).locator('.fv-tools [data-tool="region"]').click(); // ヒントを出す
      for (const sel of ['.lb-bar .fv-tools', '.lb-bar .lb-tools', '.lb-bar .fv-hint']) {
        const c = await lbx(page)
          .locator(sel)
          .evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, ink: getComputedStyle(e).color }));
        expect(ratio(c.bg, c.ink), `${scheme}：${sel}`).toBeGreaterThanOrEqual(4.5);
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(lbx(page)).toBeHidden();
    }
  });
});

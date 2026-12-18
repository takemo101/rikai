// ボードの書き込みの筆圧（F81）。実際の Chrome で、CDP の `Input.dispatchMouseEvent`（`pointerType: 'pen'`・`force`）がペンの `pointerType`・`pressure` として届くことを使って確かめる。画像・コメントは、作り物。
// 確かめること：筆圧つきの線が、保存され（`pressures`）・描き中・確定後・送る画像で、太さに映る〔細い側と太い側の、線の色の量の比〕・筆圧が一定のペン（0.5 固定）とマウスの線は `pressures` を持たない・
// ペンの線の間の指（パーム）は無視され、指の線の間にペンが来ると、ペンの線になる・筆圧が大きく変わる 400 点の線は、64 点以下に間引かれ、`points` と `pressures` が同じ長さ。
// 実機（Wacom・Apple Pencil）・ペンの消しゴム端（CDP は `buttons: 32` を作れない：jsdom の単体で確かめる）は、ここでは確かめない。
import fs from 'node:fs';
import type { Browser, CDPSession, Page } from '@playwright/test';
import { makeBoard, openBoard, openDraw, type Pt, popup, SLUG, threadsOf, tool, world } from './board-ui';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { ui } from './ui';

const drawing = (page: Page) => page.locator('#article .bd-draw[data-drawing]');

/** 触れる窓（指も使える）で、ボードの書き込みを開く。ペン・指の入力は、CDP から送る */
async function openPenBoard(app: RikaiApp, browser: Browser) {
  const ctx = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1360, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await makeBoard(app);
  await page.goto(`${app.origin}/`).catch(() => undefined);
  await app.open(page);
  await openBoard(page);
  await openDraw(page, 'task');
  await tool(page, 'pen').click();
  return { ctx, page, cdp };
}

type MouseType = 'mousePressed' | 'mouseMoved' | 'mouseReleased';

/** ペンの 1 イベント（離すときの `force` は 0：実際の Chrome も、離した瞬間の `pressure` は 0） */
const penEvent = (cdp: CDPSession, type: MouseType, p: Pt, force: number) =>
  cdp.send('Input.dispatchMouseEvent', {
    type,
    x: p.x,
    y: p.y,
    pointerType: 'pen',
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: type === 'mouseMoved' ? 0 : 1,
    force,
  });

/** ペンを離す：最後の点から少し先で（実際のペンも、離すとき動く）。`pointerup` の `pressure` は 0 だが、その点には、直前の筆圧が付く */
const penUp = (cdp: CDPSession, last: Pt) => penEvent(cdp, 'mouseReleased', { x: last.x + 4, y: last.y }, 0);

/** ペンで、点 `pts` を順になぞる（`forces` は、点ごとの筆圧）。`release` が偽なら、離さない（描いている途中で止める） */
async function penStroke(cdp: CDPSession, pts: Pt[], forces: number[], release = true): Promise<void> {
  const [first, ...rest] = pts;
  if (!first) return;
  await penEvent(cdp, 'mousePressed', first, forces[0] ?? 0);
  for (const [i, p] of rest.entries()) await penEvent(cdp, 'mouseMoved', p, forces[i + 1] ?? 0);
  if (release) await penUp(cdp, pts[pts.length - 1] ?? first);
}

type TouchType = 'touchStart' | 'touchMove' | 'touchEnd';

/** 指（`Input.dispatchTouchEvent`）。`id` で、指を区別する */
const finger = (cdp: CDPSession, type: TouchType, ...pts: Pt[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });

/** 入力カードに本文を書いて「コメントする」 */
async function submitComment(page: Page, text: string): Promise<void> {
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('textarea').fill(text);
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
}

/** 画像（世界）の、高さ `y`（比率）の横線を、`from`〜`to`（幅に対する比率）で `n` 等分した、画面の座標（`n + 1` 点） */
async function line(page: Page, y: number, from: number, to: number, n: number): Promise<Pt[]> {
  const r = await world(page).boundingBox();
  if (!r) throw new Error('no world box');
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: r.x + (from + ((to - from) * i) / n) * r.width,
    y: r.y + y * r.height,
  }));
}

/**
 * PNG（バイト列）の、列 `fx`（幅に対する比率）の、行 `fy` の上下（高さは、幅の `span` 倍まで）にある、線の色（赤）の量。
 * 画素ごとに「赤さ」（r − g が地より大きい分の割合）を足す：縁のにじみも、量に入る。線の太さ（画素）に比例する
 */
async function inkAt(page: Page, png: Buffer, fx: number, fy: number, span = 0.05): Promise<number> {
  return page.evaluate(
    async ({ b64, fx, fy, span }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bmp, 0, 0);
      const x = Math.round(fx * (bmp.width - 1));
      const half = Math.round(span * bmp.width);
      const y0 = Math.max(0, Math.round(fy * (bmp.height - 1)) - half);
      const h = Math.min(bmp.height - y0, half * 2 + 1);
      const px = ctx.getImageData(x, y0, 1, h).data;
      let sum = 0;
      for (let i = 0; i < h; i++) {
        const red = ((px[i * 4] as number) - (px[i * 4 + 1] as number) - 30) / 152;
        sum += Math.min(1, Math.max(0, red));
      }
      return sum;
    },
    { b64: png.toString('base64'), fx, fy, span },
  );
}

/** 世界（画像）の箱の、いまの画面の撮影（PNG） */
async function worldShot(page: Page): Promise<Buffer> {
  const clip = await world(page).boundingBox();
  if (!clip) throw new Error('no world box');
  return page.screenshot({ clip });
}

/** 細い側・太い側の、線の色の量の比（太い側 ÷ 細い側） */
async function thickRatio(page: Page, png: Buffer, y: number, thin: number, thick: number): Promise<number> {
  const a = await inkAt(page, png, thin, y);
  const b = await inkAt(page, png, thick, y);
  expect(a).toBeGreaterThan(0.5); // 細い側にも、線は見える
  return b / a;
}

/** 保存されたコメント（ユーザーの）の、先頭の印 */
async function savedMarks(page: Page, app: RikaiApp): Promise<Json[]> {
  return (await threadsOf(page, app))
    .filter((t) => t.origin === 'user')
    .map((t) => t.anchor?.board?.marks?.[0] as Json);
}

test('筆圧つきの線：保存に pressures（points と同じ長さ・最後は 0 でない）が付き、印 1 つは path 2 本のまま。描き中・確定後が、太さに映る', async ({
  app,
  browser,
}) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const pts = await line(page, 0.5, 0.12, 0.85, 14);
    const forces = pts.map((_, i) => 0.1 + (0.9 * i) / (pts.length - 1));
    await penStroke(cdp, pts, forces, false);
    await expect(drawing(page)).toHaveCount(1);
    // 描いている最中：細い側（0.28）より太い側（0.8）が、はっきり太い
    await expect.poll(async () => thickRatio(page, await worldShot(page), 0.5, 0.28, 0.8)).toBeGreaterThanOrEqual(1.8);
    await penUp(cdp, pts[pts.length - 1] as Pt);
    await submitComment(page, '筆圧');

    const marks = await savedMarks(page, app);
    expect(marks).toHaveLength(1);
    const m = marks[0] as { kind: string; points: number[][]; pressures: number[] };
    expect(m.kind).toBe('pen');
    expect(m.pressures).toHaveLength(m.points.length);
    const last = m.pressures[m.pressures.length - 1] as number;
    expect(last).toBeGreaterThan(0.8); // 離した瞬間の 0 を、最後の筆圧にしない
    expect(m.pressures[0] as number).toBeLessThan(0.3);
    for (const p of m.pressures) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
    // 確定後（画面）：印 1 つ＝path 2 本（白い縁取り・色）。太さは、描き中と同じ傾向
    await expect(page.locator('#article .bd-world svg g path')).toHaveCount(2);
    expect(await thickRatio(page, await worldShot(page), 0.5, 0.28, 0.8)).toBeGreaterThanOrEqual(1.8);
  } finally {
    await ctx.close();
  }
  expect(app.external).toEqual([]);
});

test('送る画像（合成の PNG）の太さが、筆圧に合う：細い側と太い側の比が、画面と同じ傾向', async ({ app, browser }) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const pts = await line(page, 0.5, 0.12, 0.85, 14);
    await penStroke(
      cdp,
      pts,
      pts.map((_, i) => 0.1 + (0.9 * i) / (pts.length - 1)),
    );
    await submitComment(page, '筆圧');
    const screen = await thickRatio(page, await worldShot(page), 0.5, 0.28, 0.8);
    await ui(page).submit.click();
    await expect(ui(page).submitdlg).toBeVisible();
    await ui(page).submitdlg.getByRole('button', { name: 'AI に送る' }).click();
    await expect(ui(page).submitdlg).toBeHidden();

    const r = await app.poll(SLUG, 15);
    expect(r.status).toBe('feedback');
    const comp: string = r.items[0].anchor.board.composite;
    const sent = await thickRatio(page, fs.readFileSync(comp), 0.5, 0.28, 0.8);
    expect(sent).toBeGreaterThanOrEqual(1.8);
    expect(Math.abs(sent - screen) / screen).toBeLessThan(0.5); // 画面と合成は、アンチエイリアスで画素は一致しないが、同じ傾向
    expect(JSON.stringify(r)).not.toContain('pressures'); // AI には、筆圧を出さない
  } finally {
    await ctx.close();
  }
  expect(app.external).toEqual([]);
});

test('筆圧が一定（0.5 固定のペン）・マウスの線は、pressures を持たない（今と同じ保存）', async ({ app, browser }) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const pts = await line(page, 0.4, 0.2, 0.7, 12);
    await penStroke(cdp, pts, Array(pts.length).fill(0.5));
    await submitComment(page, '固定');
    // マウスの線（`pointerType: 'mouse'`）
    const mouse = await line(page, 0.7, 0.2, 0.7, 12);
    await page.mouse.move((mouse[0] as Pt).x, (mouse[0] as Pt).y);
    await page.mouse.down();
    for (const p of mouse.slice(1)) await page.mouse.move(p.x, p.y);
    await page.mouse.up();
    await submitComment(page, 'マウス');

    const marks = await savedMarks(page, app);
    expect(marks).toHaveLength(2);
    for (const m of marks) {
      expect(m.kind).toBe('pen');
      expect(Object.keys(m)).not.toContain('pressures');
    }
  } finally {
    await ctx.close();
  }
});

test('パーム：ペンで描いている間の指は無視され（線は続く）、指で描いている間にペンが来ると、指の線を捨てて、ペンの線になる', async ({
  app,
  browser,
}) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const pts = await line(page, 0.3, 0.2, 0.8, 10);
    const palm = (await line(page, 0.8, 0.4, 0.6, 4)) as Pt[];
    const forces = pts.map((_, i) => 0.2 + (0.6 * i) / (pts.length - 1));
    // ペンの線の途中に、手のひら（指）が触れる
    await penStroke(cdp, pts.slice(0, 5), forces.slice(0, 5), false);
    await expect(drawing(page)).toHaveCount(1);
    await finger(cdp, 'touchStart', palm[0] as Pt);
    await finger(cdp, 'touchMove', palm[2] as Pt);
    await finger(cdp, 'touchEnd');
    await expect(drawing(page)).toHaveCount(1); // ペンの線は、続いている
    await expect(popup(page)).toHaveCount(0);
    for (const [i, p] of pts.slice(5).entries()) await penEvent(cdp, 'mouseMoved', p, forces[i + 5] ?? 0.5);
    await penUp(cdp, pts[pts.length - 1] as Pt);
    await submitComment(page, 'パーム');
    const first = ((await savedMarks(page, app))[0] as { points: number[][] }).points;
    expect(first.length).toBeGreaterThanOrEqual(2);
    for (const [, y] of first) expect(Math.abs((y as number) - 0.3)).toBeLessThan(0.03); // ペンの点だけ（指は、y = 0.8）

    // 指で描き始めて、ペンが来る：指の線は捨てる
    const f = await line(page, 0.7, 0.2, 0.5, 6);
    await finger(cdp, 'touchStart', f[0] as Pt);
    await finger(cdp, 'touchMove', f[3] as Pt);
    await expect(drawing(page)).toHaveCount(1);
    const pen2 = await line(page, 0.55, 0.3, 0.8, 10);
    await penStroke(
      cdp,
      pen2,
      pen2.map((_, i) => 0.2 + (0.6 * i) / (pen2.length - 1)),
    );
    await finger(cdp, 'touchMove', f[5] as Pt); // 指は、まだ動いている：もう線ではない
    await finger(cdp, 'touchEnd');
    await submitComment(page, 'ペンが優先');
    const second = ((await savedMarks(page, app))[1] as { points: number[][] }).points;
    for (const [, y] of second) expect(Math.abs((y as number) - 0.55)).toBeLessThan(0.03); // ペンの点だけ（指は、y = 0.7）
  } finally {
    await ctx.close();
  }
});

test('間引き：筆圧が大きく変わる 400 点の線は、64 点以下になり、points と pressures が同じ長さのまま', async ({
  app,
  browser,
}) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const r = await world(page).boundingBox();
    if (!r) throw new Error('no world box');
    const n = 400;
    const pts: Pt[] = [];
    const forces: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push({ x: r.x + (0.1 + 0.8 * t) * r.width, y: r.y + (0.5 + 0.25 * Math.sin(t * Math.PI * 6)) * r.height });
      forces.push(0.5 + 0.45 * Math.sin(t * Math.PI * 10));
    }
    await penStroke(cdp, pts, forces);
    await submitComment(page, '長い線');
    const m = (await savedMarks(page, app))[0] as { points: number[][]; pressures: number[] };
    expect(m.points.length).toBeGreaterThan(8);
    expect(m.points.length).toBeLessThanOrEqual(64);
    expect(m.pressures).toHaveLength(m.points.length);
    expect(Math.max(...m.pressures) - Math.min(...m.pressures)).toBeGreaterThan(0.5); // 筆圧の山と谷が残る
  } finally {
    await ctx.close();
  }
});

test('間引き：まっすぐな線でも、途中の筆圧の山（位置は直線のまま）は、間引きで消えない', async ({ app, browser }) => {
  const { ctx, page, cdp } = await openPenBoard(app, browser);
  try {
    const pts = await line(page, 0.5, 0.1, 0.9, 200);
    const forces = pts.map((_, i) => 0.1 + 0.9 * (1 - Math.abs((i / (pts.length - 1)) * 2 - 1))); // 0.1 → 1 → 0.1
    await penStroke(cdp, pts, forces);
    await submitComment(page, '山');
    const m = (await savedMarks(page, app))[0] as { points: number[][]; pressures: number[] };
    expect(m.points.length).toBeGreaterThan(2);
    expect(m.points.length).toBeLessThanOrEqual(64);
    expect(m.pressures).toHaveLength(m.points.length);
    expect(Math.max(...m.pressures)).toBeGreaterThan(0.8); // 山の頂上が残る（始点・終点だけでは、0.1 のまま）
  } finally {
    await ctx.close();
  }
});

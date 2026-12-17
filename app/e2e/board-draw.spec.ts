// ボードの書き込み（F79。BD3）。実際の Chrome・本物のマウス・タッチ・キーで確かめる。画像・コメントは、作り物。
// 確かめること：各道具（ペン・矢印・四角・丸・付箋ピン）が描ける〔保存した `marks` の `kind`・`points`〕・窓の大きさ・拡大・移動を変えても同じ操作は同じ正規化の座標・ペンの間引き（64 点以下）・
// 元に戻す／やり直す（コメントにする前）・印のコメント（コメントする／印だけ／前の印にまとめる）・消しゴム（未送信だけ。送信済みは通知）・上限・Esc の段・2 つ目のポインターで線を捨てる・タッチ（既定は選択）・
// 送信（`boards[]`・合成の PNG が `assets/c-….png`・`poll` に `composite`・印の位置の画素・元の画像は不変・プレビューと送った画像が同じ）・画像を作れないとき（理由・「この画像なしで送る」）・
// 送信済みは消せない・過去の画像・狭い窓・ライト／ダーク・最大表示の入力カード・外への通信 0 件。
// 目で見る撮影は、`RIKAI_SHOTS=<dir>`。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { cardOf, FRAMES, makeBoard, openBoard, reviseImage, SLUG, screenPng, stable, viewBtn, world } from './board-ui';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { shot, submitAll, ui } from './ui';

test.describe.configure({ timeout: 90_000 });
test.use({ reducedMotion: 'reduce' });

const tool = (page: Page, t: string): Locator => page.locator(`[data-bd-tools] [data-tool="${t}"]`);
const act = (page: Page, a: 'undo' | 'redo' | 'clear'): Locator => page.locator(`[data-bd-tools] [data-act="${a}"]`);
const color = (page: Page, c: string): Locator => page.locator(`[data-bd-tools] [data-color="${c}"]`);
const popup = (page: Page): Locator => page.locator('.max-pop-composer [data-bd-mcomp]');
const hintOf = (page: Page): Locator => page.locator('[data-bd-hint]');
const mno = (page: Page): Locator => page.locator('#article .bd-world .bd-mno[data-tid]');
const toastText = (page: Page): Locator => page.locator('#toast');

interface Pt {
  x: number;
  y: number;
}

/** 画像（世界）の箱の、比率 `(fx, fy)` の、画面の座標 */
async function at(page: Page, fx: number, fy: number): Promise<Pt> {
  const b = await stable(async () => JSON.stringify(await world(page).boundingBox()));
  const r = JSON.parse(b) as { x: number; y: number; width: number; height: number };
  return { x: r.x + fx * r.width, y: r.y + fy * r.height };
}

/** 本物のマウスで、始点から終点へドラッグ */
async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const a = await at(page, ...from);
  const b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** 書き込みを開く：フレーム `id` を選んで、書き込みの view へ（カードのダブルクリック） */
async function openDraw(page: Page, id: string): Promise<void> {
  await cardOf(page, id).locator('.bd-card-main').dblclick();
  await expect(viewBtn(page, 'draw')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bd-tools]')).toBeVisible();
  await expect(page.locator('#article .bd-vp')).toBeVisible();
}

interface ThreadJson {
  id: string;
  origin: string;
  messages: { text: string; sent?: boolean }[];
  anchor?: { board?: { frame: { id: string; image: string }; marks?: Json[] } };
}

/** サーバーに保存してあるスレッド（画面の操作が、実際に保存した結果） */
async function threadsOf(page: Page, app: RikaiApp): Promise<ThreadJson[]> {
  const r = await page.request.get(`${app.origin}/api/topic/${SLUG}`);
  expect(r.status()).toBe(200);
  return ((await r.json()) as { threads: ThreadJson[] }).threads;
}

/** 道具で描いて、入力カードに本文を書いて「コメントする」 */
async function drawAndComment(
  page: Page,
  t: string,
  from: [number, number],
  to: [number, number],
  text: string,
): Promise<void> {
  await tool(page, t).click();
  await drag(page, from, to);
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('textarea').fill(text);
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
}

const near = (a: number, b: number, tol = 0.003): void => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

test('各道具で描く：四角・丸・矢印・ペン・付箋ピン。入力カードが印のそばに出て、保存した marks が、描いた位置の正規化の座標になる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  const u = ui(page);
  await expect(u.composer).toHaveCount(0);

  // 四角：赤・中。入力カードは、印の近く（窓の中）
  await tool(page, 'rect').click();
  await expect(tool(page, 'rect')).toHaveAttribute('aria-pressed', 'true');
  await drag(page, [0.3, 0.3], [0.6, 0.5]);
  await expect(popup(page)).toBeVisible();
  const card = await page.locator('.max-pop-composer').boundingBox();
  const vw = page.viewportSize()?.width ?? 0;
  expect(card && card.x >= 0 && card.x + card.width <= vw).toBe(true);
  await expect(popup(page).locator('.bd-mhead')).toContainText('フレーム 5');
  await expect(popup(page).locator('.bd-mhead')).toContainText('四角');
  await expect(u.composer).toHaveCount(0); // 右のパネルには、入力欄を出さない（入力欄は 1 つだけ）
  await popup(page).locator('textarea').fill('日付は、必ず選ばせたい');
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(mno(page)).toHaveCount(1);
  await expect(mno(page).first()).toHaveText('1');
  await expect(mno(page).first()).toHaveClass(/\bunsent\b/);

  await drawAndComment(page, 'ellipse', [0.1, 0.6], [0.3, 0.8], '丸で囲んだ');
  await drawAndComment(page, 'arrow', [0.7, 0.2], [0.9, 0.4], '矢印');
  // ペン：円を描く（生の点が多い）
  await tool(page, 'pen').click();
  const c0 = await at(page, 0.5, 0.75);
  const rpx = (await world(page).boundingBox())?.width ?? 0;
  await page.mouse.move(c0.x + rpx * 0.08, c0.y);
  await page.mouse.down();
  for (let i = 1; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    await page.mouse.move(c0.x + Math.cos(a) * rpx * 0.08, c0.y + Math.sin(a) * rpx * 0.08);
  }
  await page.mouse.up();
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('textarea').fill('ペンで丸');
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);

  // 付箋ピン：押した所に置く。文は必須（空のままは送れない）
  await tool(page, 'pin').click();
  const p = await at(page, 0.8, 0.8);
  await page.mouse.click(p.x, p.y);
  await expect(popup(page)).toBeVisible();
  await expect(popup(page).locator('[data-act="submit"]')).toBeDisabled();
  await popup(page).locator('[data-key="pin"]').fill('「保存」より「作る」？');
  await expect(popup(page).locator('[data-act="submit"]')).toBeEnabled();
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(mno(page)).toHaveCount(5);
  await expect(page.locator('#article .bd-world .bd-pin')).toHaveText('「保存」より「作る」？');
  await shot(page, 'd01-tools');

  const th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(5);
  const marksOf = (i: number): Json[] => th[i]?.anchor?.board?.marks ?? [];
  expect(marksOf(0)).toHaveLength(1);
  expect(marksOf(0)[0]).toMatchObject({ kind: 'rect', color: 'red', width: 2 });
  near(marksOf(0)[0].points[0][0], 0.3);
  near(marksOf(0)[0].points[0][1], 0.3);
  near(marksOf(0)[0].points[1][0], 0.6);
  near(marksOf(0)[0].points[1][1], 0.5);
  expect(marksOf(1)[0]).toMatchObject({ kind: 'ellipse' });
  expect(marksOf(2)[0]).toMatchObject({ kind: 'arrow' });
  near(marksOf(2)[0].points[1][0], 0.9);
  expect(marksOf(3)[0].kind).toBe('pen');
  expect(marksOf(3)[0].points.length).toBeGreaterThanOrEqual(8); // 円の形を保つ
  expect(marksOf(3)[0].points.length).toBeLessThanOrEqual(64); // 間引いたあと
  expect(marksOf(4)[0]).toMatchObject({ kind: 'pin', text: '「保存」より「作る」？' });
  near(marksOf(4)[0].points[0][0], 0.8);
  near(marksOf(4)[0].points[0][1], 0.8);
  expect(th[0]?.anchor?.board?.frame).toMatchObject({ id: 'task', image: 'onb-task.png' });
  expect(th[0]?.messages[0]?.text).toBe('日付は、必ず選ばせたい');

  // 再読み込みで、残る（保存してある）：番号の丸と印
  await page.reload();
  await openBoard(page);
  await openDraw(page, 'task');
  await expect(mno(page)).toHaveCount(5);
  await expect(mno(page).nth(2)).toHaveText('3');
  expect(app.external).toEqual([]);
});

test('座標は画像の 0〜1：窓の大きさ・拡大・移動を変えても、同じ操作は、同じ座標になる。拡大しても、印は画像に付いてくる。画像の外へはみ出す点は丸める', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'home');
  const next = page.locator('#article .bd-controls [aria-label="次のフレーム"]');
  await drawAndComment(page, 'rect', [0.25, 0.3], [0.65, 0.6], 'A');
  // 窓の大きさを変える（別のフレームで、同じ操作）
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(page.locator('#article .bd-vp')).toBeVisible();
  await next.click();
  await drawAndComment(page, 'rect', [0.25, 0.3], [0.65, 0.6], 'B');
  // 拡大（Ctrl＋ホイール）・移動（選択のドラッグ）してから、同じ操作
  await next.click();
  await tool(page, 'select').click();
  const c = await at(page, 0.5, 0.5);
  await page.mouse.move(c.x, c.y);
  const before = Number.parseInt((await page.locator('#article .bd-pct').textContent()) ?? '0', 10);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect
    .poll(async () => Number.parseInt((await page.locator('#article .bd-pct').textContent()) ?? '0', 10))
    .toBeGreaterThan(before);
  const m0 = await at(page, 0.5, 0.5);
  await page.mouse.move(m0.x, m0.y);
  await page.mouse.down();
  await page.mouse.move(m0.x - 60, m0.y - 30, { steps: 5 });
  await page.mouse.up();
  // 拡大・移動したあとも、印の層は、画像と同じ箱（印が画像に付いてくる）：先に、1 つ描いて、層を出す
  await drawAndComment(page, 'rect', [0.45, 0.45], [0.55, 0.55], 'C');
  const wb = (await world(page).boundingBox()) as { x: number; y: number; width: number; height: number };
  const mb = (await page.locator('#article .bd-world .bd-marks svg').first().boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  expect(Math.abs(mb.x - wb.x)).toBeLessThan(1);
  expect(Math.abs(mb.width - wb.width)).toBeLessThan(1);
  // 画像の外へはみ出す：端に丸める
  await next.click();
  await drawAndComment(page, 'rect', [0.7, 0.7], [1.0, 1.0], 'D');
  const th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(4);
  const byText = (t: string): Json[] => th.find((x) => x.messages[0]?.text === t)?.anchor?.board?.marks ?? [];
  for (const t of ['A', 'B']) {
    const pts = byText(t)[0].points;
    near(pts[0][0], 0.25);
    near(pts[0][1], 0.3);
    near(pts[1][0], 0.65);
    near(pts[1][1], 0.6);
  }
  const zoomedPts = byText('C')[0].points; // 拡大・移動したあとでも、画像の比率で保存する
  near(zoomedPts[0][0], 0.45);
  near(zoomedPts[1][1], 0.55);
  const edge = byText('D')[0].points;
  expect(edge[1]).toEqual([1, 1]);
  expect(app.external).toEqual([]);
});

test('元に戻す／やり直す（コメントにする前の印）：組の印を 1 つずつ戻す・全部戻すと入力カードが閉じる・やり直すと開き直す。同じ入力欄の間に描いた印は、1 つのコメントになる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await expect(act(page, 'undo')).toBeDisabled();
  await tool(page, 'rect').click();
  await drag(page, [0.2, 0.2], [0.4, 0.4]);
  await expect(popup(page)).toBeVisible();
  await drag(page, [0.5, 0.03], [0.8, 0.12]); // 入力カードを開いたまま、続けて描く（カードに隠れない所）：同じコメントの組
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(4); // 縁取りと色が、2 つの印に 1 組ずつ
  await expect(act(page, 'undo')).toBeEnabled();
  await act(page, 'undo').click();
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(2);
  await expect(act(page, 'redo')).toBeEnabled();
  await act(page, 'redo').click();
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(4);
  await act(page, 'undo').click();
  await act(page, 'undo').click(); // 空に戻る：入力カードが閉じる
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(0);
  await expect(act(page, 'undo')).toBeDisabled();
  await act(page, 'redo').click(); // 開き直す
  await expect(popup(page)).toBeVisible();
  await act(page, 'redo').click();
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(4);
  await popup(page).locator('textarea').fill('2 つの四角');
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
  const th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(1);
  expect(th[0]?.anchor?.board?.marks).toHaveLength(2); // 1 つのコメントに、印 2 つ
  await expect(mno(page)).toHaveCount(1);
  await expect(act(page, 'undo')).toBeDisabled(); // コメントにしたあとは、戻せない
});

test('印だけ（本文なし）・前の印にまとめる・やめる。まとめると、前のコメントの印が増え、新しいコメントは作らない', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await drawAndComment(page, 'rect', [0.1, 0.1], [0.3, 0.3], '最初');
  await tool(page, 'arrow').click();
  await drag(page, [0.5, 0.5], [0.7, 0.7]);
  await expect(popup(page)).toBeVisible();
  await expect(popup(page).locator('[data-act="merge"]')).toHaveText('前の 1 にまとめる');
  await popup(page).locator('textarea').fill('矢印も同じ件');
  await expect(popup(page).locator('[data-act="markonly"]')).toBeDisabled(); // 本文があるときは、「コメントする」
  await popup(page).locator('[data-act="merge"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(mno(page)).toHaveCount(1);
  let th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(1);
  expect(th[0]?.anchor?.board?.marks?.map((m) => m.kind)).toEqual(['rect', 'arrow']);
  expect(th[0]?.messages[0]?.text).toBe('最初\n矢印も同じ件');
  // 印だけ：本文なしのコメント
  await tool(page, 'ellipse').click();
  await drag(page, [0.6, 0.1], [0.9, 0.3]);
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('[data-act="markonly"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(mno(page)).toHaveCount(2);
  th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(2);
  expect(th[1]?.messages[0]?.text).toBe('');
  expect(th[1]?.anchor?.board?.marks?.[0]?.kind).toBe('ellipse');
  // やめる：印も捨てる
  await drag(page, [0.1, 0.6], [0.3, 0.9]);
  await expect(popup(page)).toBeVisible();
  await popup(page).locator('[data-act="cancel"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(0);
  expect((await threadsOf(page, app)).filter((t) => t.origin === 'user')).toHaveLength(2);
});

test('Esc の段：描いている線 → 入力カード（空なら印も捨てる）→ 選び → 道具 → ひとつ前の view。書きかけがあるときは、カードだけを閉じる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await cardOf(page, 'task').locator('.bd-card-main').click(); // 選ぶだけ（グリッド）
  await viewBtn(page, 'strip').click();
  await openDrawFromStrip(page);
  await tool(page, 'rect').click();
  // 描いている最中の Esc：その線を捨てる（入力カードは出ない）
  const a = await at(page, 0.3, 0.3);
  const b = await at(page, 0.6, 0.6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await expect(page.locator('#article .bd-draw[data-drawing]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#article .bd-draw[data-drawing]')).toHaveCount(0);
  await page.mouse.up();
  await expect(popup(page)).toHaveCount(0);
  await expect(tool(page, 'rect')).toHaveAttribute('aria-pressed', 'true'); // 道具は、そのまま
  // 描き終えて、入力カード（空）→ Esc：カードを閉じ、印も捨てる
  await drag(page, [0.3, 0.3], [0.6, 0.6]);
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(0);
  await expect(ui(page).composer).toHaveCount(0);
  // 書きかけがあるとき：カードだけを閉じる（印・書きかけは残る：右のパネルの入力欄）
  await drag(page, [0.3, 0.3], [0.6, 0.6]);
  await popup(page).locator('textarea').fill('書きかけ');
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(2);
  await expect(ui(page).composer.locator('textarea')).toHaveValue('書きかけ');
  await ui(page).composer.getByRole('button', { name: 'やめる' }).click();
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(0);
  // 選び → 道具 → ひとつ前の view
  await tool(page, 'select').click();
  await drawAndComment(page, 'rect', [0.1, 0.1], [0.3, 0.3], '1 件');
  await page.locator('#article .bd-world .bd-mno[data-tid]').first().click();
  await expect(page.locator('#threads .thread.active')).toHaveCount(1);
  await tool(page, 'pen').click();
  await page.keyboard.press('Escape'); // 選びを外す
  await expect(page.locator('#threads .thread.active')).toHaveCount(0);
  await expect(tool(page, 'pen')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); // 道具を選択へ
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); // ひとつ前の view（ストリップ）
  await expect(viewBtn(page, 'strip')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); // グリッド
  await expect(viewBtn(page, 'grid')).toHaveAttribute('aria-pressed', 'true');
});

/** ストリップから書き込みへ（view のボタン） */
async function openDrawFromStrip(page: Page): Promise<void> {
  await viewBtn(page, 'draw').click();
  await expect(viewBtn(page, 'draw')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bd-tools]')).toBeVisible();
}

test('消しゴム：未送信の印を消す（印だけのコメントは、コメントごと削除→元に戻す）。送信済みの印は消せない（通知）。全部消す', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await drawAndComment(page, 'rect', [0.1, 0.1], [0.4, 0.4], '残す本文');
  await tool(page, 'arrow').click();
  await drag(page, [0.5, 0.5], [0.8, 0.8]);
  await popup(page).locator('[data-act="markonly"]').click();
  await expect(popup(page)).toHaveCount(0);
  await expect(mno(page)).toHaveCount(2);
  await tool(page, 'eraser').click();
  // 矢印（印だけのコメント）をなぞる：コメントごと消える
  await drag(page, [0.45, 0.45], [0.85, 0.85]);
  await expect(mno(page)).toHaveCount(1);
  expect((await threadsOf(page, app)).filter((t) => t.origin === 'user')).toHaveLength(1);
  await expect(page.locator('#threads .undo-strip')).toBeVisible(); // 削除の「元に戻す」
  await page.locator('#threads .undo-strip').getByRole('button').click();
  await expect(mno(page)).toHaveCount(2);
  // 四角（本文のあるコメント）をなぞる：印だけ消え、コメントは残る
  await drag(page, [0.05, 0.1], [0.15, 0.1]);
  await expect(page.locator('#article .bd-marks svg path')).toHaveCount(2); // 残るのは、矢印の縁取り・色だけ
  const th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
  expect(th).toHaveLength(2);
  expect(th.find((t) => t.messages[0]?.text === '残す本文')?.anchor?.board?.marks ?? []).toHaveLength(0);
  // 全部消す
  await tool(page, 'select').click();
  await act(page, 'clear').click();
  await expect(page.locator('#article .bd-marks svg path')).toHaveCount(0);
  // 送信済みは消せない
  await drawAndComment(page, 'ellipse', [0.2, 0.5], [0.5, 0.8], '送る');
  await submitAll(page);
  await tool(page, 'eraser').click();
  await drag(page, [0.2, 0.65], [0.5, 0.65]);
  await expect(toastText(page)).toContainText('送信済みの印は、消せません');
  await expect(mno(page)).toHaveCount(1);
  const sent = (await threadsOf(page, app)).find((t) => t.messages[0]?.text === '送る');
  expect(sent?.anchor?.board?.marks).toHaveLength(1); // 残っている
});

test('上限：1 コメントに印 12 個まで（13 個目は描けない・トースト）。同じ画像に 60 個まで', async ({ app, page }) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await tool(page, 'rect').click();
  for (let i = 0; i < 12; i++) await drag(page, [0.05 + i * 0.01, 0.1], [0.08 + i * 0.01, 0.2]);
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(24);
  await drag(page, [0.6, 0.02], [0.8, 0.07]); // 13 個目（入力カードに隠れない所）
  await expect(toastText(page)).toContainText('12 個まで');
  await expect(page.locator('#article .bd-draw svg g path')).toHaveCount(24);
  await popup(page).locator('textarea').fill('12 個');
  await popup(page).locator('[data-act="submit"]').click();
  await expect(popup(page)).toHaveCount(0);
  // 同じ画像に、すでに 60 個ある（4 つのコメント × 12 個 を、HTTP で足す：画面の入力と同じ経路）
  const base = (await threadsOf(page, app)).find((t) => t.origin === 'user');
  expect(base?.anchor?.board?.marks).toHaveLength(12);
  const mark = {
    kind: 'rect',
    color: 'blue',
    width: 1,
    points: [
      [0.1, 0.8],
      [0.2, 0.9],
    ],
  };
  for (let k = 0; k < 4; k++) {
    const r = await page.request.post(`${app.origin}/api/comment`, {
      headers: { Origin: app.origin },
      data: {
        topic: SLUG,
        page: 'root',
        version: 2,
        anchor: {
          blockId: '',
          blockHash: '',
          blockTag: 'figure',
          blockText: '最初のタスク',
          quote: '',
          prefix: '',
          suffix: '',
          label: 'フレーム 5：最初のタスク',
          board: {
            frame: { id: 'task', image: 'onb-task.png', n: 5, title: '最初のタスク' },
            marks: Array.from({ length: 12 }, () => mark),
          },
        },
        text: `n${k}`,
        images: [],
      },
    });
    expect(r.status()).toBe(200);
  }
  await page.reload();
  await openBoard(page);
  await openDraw(page, 'task');
  await tool(page, 'ellipse').click();
  await drag(page, [0.3, 0.3], [0.5, 0.5]);
  await expect(toastText(page)).toContainText('60 個まで');
  await expect(popup(page)).toHaveCount(0);
});

test('2 つ目のポインターが来たら、いまの線を捨てる。タッチは、既定が選択（描かない）で、ペンを選ぶと指で描ける。タップで付箋ピン', async ({
  app,
  browser,
}) => {
  const ctx = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1360, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  try {
    await makeBoard(app);
    await page.goto(`${app.origin}/`).catch(() => undefined);
    await app.open(page);
    await openBoard(page);
    await openDraw(page, 'task');
    await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true'); // タッチでも、既定は選択
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]): Promise<void> => {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })),
      });
    };
    // 選択のまま、指で触っても、印は作らない
    const s0 = await at(page, 0.3, 0.3);
    const e0 = await at(page, 0.6, 0.6);
    await touch('touchStart', [s0]);
    await touch('touchMove', [e0]);
    await touch('touchEnd', []);
    await expect(popup(page)).toHaveCount(0);
    // ペンを選ぶと、指で描ける
    await tool(page, 'rect').tap();
    await touch('touchStart', [s0]);
    await touch('touchMove', [{ x: (s0.x + e0.x) / 2, y: (s0.y + e0.y) / 2 }]);
    await touch('touchMove', [e0]);
    await touch('touchEnd', []);
    await expect(popup(page)).toBeVisible();
    await popup(page).locator('[data-act="cancel"]').tap();
    await expect(popup(page)).toHaveCount(0);
    // 描いている最中に、2 本目の指：いまの線を捨てる
    await touch('touchStart', [s0]);
    await touch('touchMove', [e0]);
    await expect(page.locator('#article .bd-draw[data-drawing]')).toHaveCount(1);
    await touch('touchStart', [e0, { x: e0.x + 40, y: e0.y + 40 }]);
    await expect(page.locator('#article .bd-draw[data-drawing]')).toHaveCount(0);
    await touch('touchEnd', []);
    await expect(popup(page)).toHaveCount(0);
    // タップで付箋ピン
    await tool(page, 'pin').tap();
    const t = await at(page, 0.5, 0.5);
    await page.touchscreen.tap(t.x, t.y);
    await expect(popup(page)).toBeVisible();
    await popup(page).locator('[data-key="pin"]').fill('指で置いた');
    await popup(page).locator('[data-act="submit"]').tap();
    await expect(popup(page)).toHaveCount(0);
    const th = (await threadsOf(page, app)).filter((x) => x.origin === 'user');
    expect(th).toHaveLength(1);
    expect(th[0]?.anchor?.board?.marks?.[0]).toMatchObject({ kind: 'pin', text: '指で置いた' });
    near(th[0]?.anchor?.board?.marks?.[0].points[0][0], 0.5);
  } finally {
    await ctx.close();
  }
});

test('過去の画像・最新版でない・終了したトピックでは、書けない（道具が無効で、理由が出る）', async ({ app, page }) => {
  await makeBoard(app);
  await reviseImage(app, FRAMES, 'task', {
    image: 'onb-task-v2.png',
    data: screenPng(5, { variant: 2 }),
    change: '直した',
  });
  await openBoard(page);
  await openDraw(page, 'task');
  await expect(tool(page, 'rect')).toBeEnabled();
  // 画像の版：v1（前の画像）を選ぶ
  await page.locator('.bd-vseg button', { hasText: 'v1' }).click();
  await expect(tool(page, 'rect')).toBeDisabled();
  await expect(hintOf(page)).toContainText('過去の画像');
  await expect(page.locator('#article .bd-draw')).toHaveCount(0);
  await page.locator('.bd-vseg button', { hasText: 'v2' }).click();
  await expect(tool(page, 'rect')).toBeEnabled();
  // 過去の版のページ（最新版でない）
  await page.evaluate(() => {
    location.hash = '#/bd/root/v1';
  });
  await expect(page.locator('#top-title')).toBeVisible();
  await expect(tool(page, 'rect')).toBeDisabled();
  await expect(hintOf(page)).toContainText('最新の版でない');
  await page.evaluate(() => {
    location.hash = '#/bd/root';
  });
  await expect(tool(page, 'rect')).toBeEnabled();
  // 終了したトピック
  await ui(page).end.click();
  await page.locator('#enddlg').getByRole('button', { name: '終了する' }).click();
  await expect(tool(page, 'rect')).toBeDisabled();
  await expect(hintOf(page)).toContainText('終了');
});

/** 画像要素の、画素の SHA-256（ページの中で動く：画像要素を、canvas に描いて読む。`evaluate` に渡す） */
async function hashOfImg(el: SVGElement | HTMLElement): Promise<string> {
  const img = el as HTMLImageElement;
  await img.decode();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(img, 0, 0);
  const d = await crypto.subtle.digest('SHA-256', ctx.getImageData(0, 0, w, h).data);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** 送った画像（`assets/` の PNG）の、画素のハッシュ（プレビューの `pixelHash` と同じ方法） */
async function hashOfAsset(page: Page, app: RikaiApp, name: string): Promise<string> {
  return page.evaluate(
    async ({ url }) => {
      const res = await fetch(url);
      const bmp = await createImageBitmap(await res.blob());
      const w = bmp.width;
      const h = bmp.height;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bmp, 0, 0);
      const d = await crypto.subtle.digest('SHA-256', ctx.getImageData(0, 0, w, h).data);
      return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
    },
    { url: `${app.origin}/asset/${SLUG}/${name}` },
  );
}

/** 送る画像（PNG）の、画素を測る：画面の中で、アセットを読み込んで、比率の位置の色を返す */
async function pixelsOf(page: Page, app: RikaiApp, name: string, pts: [number, number][]): Promise<number[][]> {
  return page.evaluate(
    async ({ url, pts }) => {
      const res = await fetch(url);
      const bmp = await createImageBitmap(await res.blob());
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bmp, 0, 0);
      return pts.map(([fx, fy]) => [
        ...ctx.getImageData(Math.round(fx * (bmp.width - 1)), Math.round(fy * (bmp.height - 1)), 1, 1).data,
      ]);
    },
    { url: `${app.origin}/asset/${SLUG}/${name}`, pts },
  );
}

const sha16 = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);

test('送る：boards[] で、合成した PNG（assets/c-….png）が届き、poll に composite・marks・no。印の位置の画素・番号の丸・元の画像は不変・プレビューと送った画像は同じ', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  const assets = path.join(app.root, '.rikai', SLUG, 'assets');
  const origBefore = sha16(fs.readFileSync(path.join(assets, 'onb-task.png')));
  await openBoard(page);
  await openDraw(page, 'task');
  await drawAndComment(page, 'rect', [0.3, 0.55], [0.7, 0.7], '四角');
  await drawAndComment(page, 'arrow', [0.1, 0.1], [0.3, 0.2], '矢印');
  // 右のパネルのプレビュー：印と番号を重ねた画像・「元の画像は、変わりません」
  const prev = page.locator('#threads [data-bd-prev]');
  await expect(prev.locator('[data-bd-prev-img]')).toBeVisible();
  await expect(prev).toContainText('元の画像は、変わりません');
  await expect(prev).toContainText('未送信');
  const prevHash = await prev.locator('[data-bd-prev-img]').evaluate(hashOfImg);
  await shot(page, 'd02-preview');
  // 別のフレームでは、「未送信の印は、ありません」
  await page.locator('#article [data-act="next"], #article .bd-controls [aria-label="次のフレーム"]').first().click();
  await expect(prev.locator('[data-bd-prev-none]')).toBeVisible();
  await page.locator('#article .bd-controls [aria-label="前のフレーム"]').click();
  await expect(prev.locator('[data-bd-prev-img]')).toBeVisible();

  // 送るダイアログ：フレームごとの内容・送る画像（押すと大きくなる）
  await ui(page).submit.click();
  const dlg = ui(page).submitdlg;
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-bd-sendframe="task"] img')).toBeVisible();
  await expect(dlg.locator('[data-bd-sendframe="task"]')).toContainText(
    '印を重ねた画像（PNG）を 1 枚、いっしょに送ります',
  );
  await expect(dlg.locator('[data-bd-sendframe="task"]')).toContainText('印 1 つ ＋ 四角');
  await shot(page, 'd03-send-dialog');
  await dlg.getByRole('button', { name: 'AI に送る' }).click();
  await expect(dlg).toBeHidden();

  const r = await app.poll(SLUG, 15); // 実際の `rikai poll` の出力
  expect(r.status).toBe('feedback');
  expect(r.items).toHaveLength(2);
  const [a, b] = r.items;
  expect(a.anchor.board.no).toBe(1);
  expect(b.anchor.board.no).toBe(2);
  expect(a.anchor.board.marks[0]).toMatchObject({ kind: 'rect', bbox: expect.any(Array), at: expect.any(String) });
  const comp: string = a.anchor.board.composite;
  expect(comp).toBe(b.anchor.board.composite); // 同じフレーム・同じ画像：同じ 1 枚
  expect(path.isAbsolute(comp)).toBe(true);
  expect(path.dirname(comp)).toBe(assets);
  expect(path.basename(comp)).toMatch(/^c-[0-9a-f]{16}\.png$/);
  const bytes = fs.readFileSync(comp);
  expect(sha16(bytes)).toBe(path.basename(comp).slice(2, 18)); // 名前は、中身から
  expect(await hashOfAsset(page, app, path.basename(comp))).toBe(prevHash); // プレビューと、送った画像は、同じ（画素が同じ）
  expect(sha16(fs.readFileSync(path.join(assets, 'onb-task.png')))).toBe(origBefore); // 元の画像は、不変
  // 画素：四角の縁（赤）・矢印の始点の番号の丸（琥珀）・元の画像の地は、そのまま
  const px = await pixelsOf(page, app, path.basename(comp), [
    [0.3, 0.62], // 四角の左辺（赤）
    [0.5, 0.55], // 四角の上辺（赤）
    [0.5, 0.62], // 四角の内側（元の画像）
  ]);
  const [left, top, inner] = px as [number[], number[], number[]];
  for (const p of [left, top]) {
    expect(p[0]).toBeGreaterThan(180);
    expect(p[1]).toBeLessThan(90);
    expect(p[2]).toBeLessThan(90);
  }
  expect(inner[0] === 220 && inner[1] === 38).toBe(false); // 赤でない
  // 番号の丸（琥珀 #b45309 = 180,83,9）：矢印の始点（0.1, 0.1）
  const badge = (await pixelsOf(page, app, path.basename(comp), [[0.1 + 0.0116, 0.1]]))[0] as number[]; // 丸の右寄り（中央は、番号の文字）
  expect(Math.abs(badge[0] - 180)).toBeLessThan(40);
  expect(Math.abs(badge[1] - 83)).toBeLessThan(40);
  expect(badge[2]).toBeLessThan(60);
  expect(app.external).toEqual([]);
});

test('画像を作れないとき：理由を出し、「この画像なしで送る」を選ぶまで送れない。選ぶと、印のデータだけで送る（composite なし）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await drawAndComment(page, 'rect', [0.3, 0.3], [0.6, 0.6], '作れない');
  // 元の画像を、消す（読み込めない）
  fs.rmSync(path.join(app.root, '.rikai', SLUG, 'assets', 'onb-task.png'));
  await ui(page).submit.click();
  const dlg = ui(page).submitdlg;
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-bd-sendframe="task"] [role="alert"]')).toContainText('送る画像を作れませんでした');
  await expect(dlg.locator('[data-bd-sendframe="task"] [role="alert"]')).toContainText('onb-task.png');
  await expect(dlg.getByRole('button', { name: 'AI に送る' })).toBeDisabled();
  await dlg.locator('[data-act="skip-image"]').click();
  await expect(dlg.getByRole('button', { name: 'AI に送る' })).toBeEnabled();
  await dlg.getByRole('button', { name: 'AI に送る' }).click();
  await expect(dlg).toBeHidden();
  const r = await app.nextRound(SLUG);
  expect(r.items[0].anchor.board.composite).toBeUndefined();
  expect(r.items[0].anchor.board.marks).toHaveLength(1);
  expect(r.items[0].anchor.board.no).toBe(1);
});

/** 1 色の PNG（`zlib` で圧縮：大きな画像でも、小さい）。`noise` が真なら、ノイズ（圧縮できない：大きなファイル） */
function flatPng(w: number, h: number, noise = false): Buffer {
  const stride = w * 3 + 1;
  const raw = Buffer.alloc(stride * h, 0xe0);
  for (let y = 0; y < h; y++) raw[y * stride] = 0;
  if (noise) crypto.randomFillSync(raw);
  if (noise) for (let y = 0; y < h; y++) raw[y * stride] = 0;
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: noise ? 0 : 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const pngSize = (b: Buffer): { w: number; h: number } => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test('大きな画像：6000×4000 でも、長い辺 1600 に縮めて合成する。合成した PNG が 5MB を超えるときは、1200 に縮めて作り直す（成功に見せかけない）', async ({
  app,
  page,
}) => {
  const frames = FRAMES.slice(0, 2);
  const big = flatPng(6000, 4000); // 画素数の上限（2400 万・長い辺 6000）ちょうど
  const noisy = flatPng(1600, 1100, true); // 圧縮できない：1600 のままだと 5MB を超える
  expect(noisy.length).toBeGreaterThan(5 * 1024 * 1024);
  expect(noisy.length).toBeLessThan(10 * 1024 * 1024);
  await makeBoard(app, { frames, images: { 'onb-splash.png': big, 'onb-account.png': noisy } });
  await openBoard(page);
  await openDraw(page, 'splash');
  await drawAndComment(page, 'rect', [0.3, 0.3], [0.6, 0.6], '大きな画像');
  const t0 = Date.now();
  await expect(page.locator('#threads [data-bd-prev-img]')).toBeVisible({ timeout: 30_000 });
  const took = Date.now() - t0;
  await page.locator('#article .bd-controls [aria-label="次のフレーム"]').click();
  await drawAndComment(page, 'ellipse', [0.3, 0.3], [0.6, 0.6], 'ノイズ');
  await submitAll(page);
  const r = await app.poll(SLUG, 15);
  const files = r.items.map((i: Json) => i.anchor.board.composite as string);
  const sizes = files.map((f: string) => ({ bytes: fs.statSync(f).size, ...pngSize(fs.readFileSync(f)) }));
  expect(sizes[0]).toMatchObject({ w: 1600, h: 1067 }); // 6000×4000 → 長い辺 1600
  expect(sizes[1]?.w).toBe(1200); // 1600×1100 → 5MB を超えたので、1200
  expect(sizes[1]?.bytes).toBeLessThanOrEqual(5 * 1024 * 1024);
  expect(took).toBeLessThan(20_000); // 巨大な画像でも、数秒（測った値は、報告）
  test.info().annotations.push({ type: 'preview-ms-6000x4000', description: String(took) });
});

test('送るダイアログ：印のないフレームは「画像は送りません（印がないため）」。送る画像が 2 枚（別のフレーム）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await drawAndComment(page, 'rect', [0.3, 0.3], [0.6, 0.6], '印あり');
  await page.locator('#article .bd-controls [aria-label="次のフレーム"]').click();
  await drawAndComment(page, 'ellipse', [0.3, 0.3], [0.6, 0.6], 'もう 1 枚');
  await page.locator('#article .bd-controls [aria-label="前のフレーム"]').click();
  await page.locator('#article .bd-controls [aria-label="前のフレーム"]').click();
  // 全体へのコメント（印なし）：「このフレーム全体にコメント」
  await page.locator('#threads [data-act="frame-comment"]').click();
  await ui(page).composer.locator('textarea').fill('全体');
  await ui(page).composer.getByRole('button', { name: 'コメントを追加' }).click();
  await ui(page).submit.click();
  const dlg = ui(page).submitdlg;
  await expect(dlg.locator('[data-bd-sendframe]')).toHaveCount(3);
  await expect(dlg.locator('[data-bd-sendframe="home"]')).toContainText('画像は送りません（印がないため）'.slice(0, 5));
  await expect(dlg.locator('[data-bd-send-img]')).toHaveCount(2);
  await dlg.getByRole('button', { name: 'キャンセル' }).click();
  await expect(dlg).toBeHidden();
  await expect(ui(page).submit).toBeEnabled();
});

test('最大表示：印を描くと、入力カードが印の近くに浮かぶ。Esc で、空なら印も捨てる', async ({ app, page }) => {
  await makeBoard(app);
  await openBoard(page);
  await openDraw(page, 'task');
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await drawAndComment(page, 'rect', [0.3, 0.3], [0.5, 0.5], '最大表示で');
  await expect(mno(page)).toHaveCount(1);
  await tool(page, 'ellipse').click();
  await drag(page, [0.6, 0.6], [0.8, 0.8]);
  await expect(popup(page)).toBeVisible();
  const pb = await page.locator('.max-pop-composer').boundingBox();
  const mb = await at(page, 0.8, 0.8);
  expect(pb).not.toBeNull();
  if (pb) expect(Math.abs(pb.x - mb.x) < 400 || Math.abs(pb.x + pb.width - mb.x) < 400).toBe(true); // 印の近く
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/); // 最大表示は、解かない
  await page.keyboard.press('Escape'); // 選んでいるコメントを外す（描き終えたコメントが選ばれている）
  await page.keyboard.press('Escape'); // 道具を選択へ
  await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); // ひとつ前の view（グリッド）
  await expect(viewBtn(page, 'grid')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await page.keyboard.press('Escape'); // 最大表示を解く
  await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`見た目（${scheme}）：道具の帯・色・太さ・押している状態が見える。狭い窓（390px）では、道具の帯が横にスクロール・入力カードが窓に収まる`, async ({
    app,
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await makeBoard(app);
    await openBoard(page);
    await openDraw(page, 'task');
    await shot(page, `d10-${scheme}-tools`);
    await expect(tool(page, 'select')).toHaveAttribute('aria-pressed', 'true');
    await color(page, 'blue').click();
    await expect(color(page, 'blue')).toHaveAttribute('aria-pressed', 'true');
    await tool(page, 'rect').click();
    await drag(page, [0.3, 0.3], [0.6, 0.5]);
    await expect(popup(page)).toBeVisible();
    await shot(page, `d11-${scheme}-composer`);
    await popup(page).locator('textarea').fill('青');
    await popup(page).locator('[data-act="submit"]').click();
    const th = (await threadsOf(page, app)).filter((t) => t.origin === 'user');
    expect(th[0]?.anchor?.board?.marks?.[0]?.color).toBe('blue');
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(page.locator('[data-bd-tools]')).toBeVisible();
    const sw = await page
      .locator('[data-bd-tools]')
      .evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX }));
    expect(sw.ox).toBe('auto');
    expect(sw.sw).toBeGreaterThan(sw.cw); // 折り返さず、横にスクロール
    await tool(page, 'ellipse').click();
    await drag(page, [0.2, 0.6], [0.5, 0.8]);
    await expect(popup(page)).toBeVisible();
    const card = (await page.locator('.max-pop-composer').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(390 + 1);
    await shot(page, `d12-${scheme}-narrow`);
    expect(app.external).toEqual([]);
  });
}

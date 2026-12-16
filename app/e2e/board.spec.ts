// ボードのページ（F78。BD1：表示）。実際の Chrome・本物のマウス・キーで確かめる。画像・文は、作り物（Node で書き出した PNG）。
// 確かめること：グリッド（列数〔窓 1760→390〕・ホバーで「フォーカスで開く」・1 回押す／ダブルクリック／Enter・Esc）・ストリップ（← →・フィルムの帯・進み具合の線・画像の版）・
// 拡大縮小・移動（ふつうのホイールは拡大しない／拡大していなければ何もしない・Ctrl＋ホイールだけが拡大・ドラッグ・ダブルクリック・フレームを移ると全体に戻る・ストリップ ↔ フォーカスで姿勢を保つ）・
// 比較（重ねる〔仕切りのドラッグ・スライダーのキー〕・並べる〔狭い窓は上下〕・画像の版が 1 つのフレーム）・最大表示・狭い窓（1100・760・560・390）・ライト／ダークのコントラスト・
// 画像の読み込みの失敗・記録と違う大きさ・画像がまだない・SVG の画像は受け付けない（BD0 の検査）・AI の文字が文字として出る・100 フレームの遅延読み込み・Markdown のページへ移って戻る・ボードで他の保存ボタンを出さない・外への通信 0 件。
// 目で見る撮影は、`RIKAI_SHOTS=<dir>`（グリッド・ストリップ・フォーカス・比較 × ライト／ダーク × 窓 1360／1000／540）。
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  boardJson,
  cardOf,
  css,
  FRAMES,
  type FrameSpec,
  filmOf,
  imageOf,
  listOf,
  makeBoard,
  openBoard,
  pctOf,
  posText,
  reviseImage,
  SLUG,
  screenPng,
  stable,
  viewBtn,
  vp,
  world,
  worldTransform,
} from './board-ui';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { box, SHOTS, shot } from './ui';

declare global {
  interface Window {
    /** AI の文字が、実行されたら、立つ印（立ってはならない） */
    __xss?: number;
  }
}

const NOTIFY_V2 = {
  image: 'onb-notify-v2.png',
  data: screenPng(3, { variant: 2 }),
  change: 'OS の許可を出す前に、理由を見せる画面を 1 枚はさみました。',
};
/** 8 フレーム・画像の版が 2 つのフレーム（`notify`）つきのボード（最新版は v3） */
async function makeWithV2(app: RikaiApp): Promise<FrameSpec[]> {
  await makeBoard(app);
  return reviseImage(app, FRAMES, 'notify', NOTIFY_V2);
}
/** 窓の大きさを替えて、ボードが落ち着くまで待つ */
async function resize(page: Page, width: number, height = 860): Promise<void> {
  await page.setViewportSize({ width, height });
  await expect(page.locator('#article.board .bd-top')).toBeVisible();
}
/** 最初の行のカードの数（＝列数） */
async function columns(page: Page): Promise<number> {
  const ys = await page
    .locator('#article li.bd-card')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  return ys.filter((y) => y === ys[0]).length;
}
const cur = (page: Page): Promise<string | null> =>
  page
    .locator('#article li.bd-card.cur')
    .getAttribute('data-frame')
    .catch(() => null);
const pose = async (page: Page): Promise<{ s: number; x: number; y: number }> => {
  const t = await worldTransform(page);
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(t);
  if (!m) throw new Error(`transform が読めません：${t}`);
  return { x: Number(m[1]), y: Number(m[2]), s: Number(m[3]) };
};
const settledPose = (page: Page): Promise<string> => stable(() => worldTransform(page));
const strip = async (page: Page, id = 'splash'): Promise<void> => {
  await cardOf(page, id).locator('.bd-card-main').click();
  await viewBtn(page, 'strip').click();
  await expect(page.locator('#article .bd-stage')).toBeVisible();
  await settledPose(page);
};

test('グリッド：8 枚のカード（番号・題・説明・メモ・画像の版）・列数は窓の幅で変わる（≥3 → 2 → 1）・外への通信 0 件', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  await expect(page.locator('#article li.bd-card')).toHaveCount(8);
  await expect(cardOf(page, 'splash')).toContainText('スプラッシュ');
  await expect(cardOf(page, 'splash')).toContainText('アプリを初めて開く');
  await expect(cardOf(page, 'splash')).toContainText('音：なし／起動の「ポン」を検討');
  await expect(cardOf(page, 'account')).toContainText('（メモなし）');
  await expect(cardOf(page, 'notify').locator('.bd-chip')).toHaveText('v2'); // 画像が新しくなったフレーム
  await expect(cardOf(page, 'splash').locator('.bd-chip')).toHaveCount(0);
  await expect(cardOf(page, 'splash').locator('.bd-no')).toHaveText('1');
  // 画像が、実際に出ている（読み込めている）
  await expect
    .poll(() =>
      cardOf(page, 'splash')
        .locator('img')
        .evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth),
    )
    .toBe(800);
  // 左の一覧：同じフレーム・題
  await expect(page.locator('nav.bd-list .bd-item')).toHaveCount(8);
  await expect(listOf(page, 'notify')).toContainText('通知の許可');
  // 列数：窓が狭いほど、減る。≤560px は 2 列・≤420px は 1 列
  await resize(page, 1760);
  const wide = await columns(page);
  await resize(page, 1360);
  const mid = await columns(page);
  expect(wide).toBeGreaterThan(mid);
  expect(mid).toBeGreaterThanOrEqual(2);
  await resize(page, 560);
  expect(await columns(page)).toBe(2);
  await resize(page, 390);
  expect(await columns(page)).toBe(1);
  // 説明は 3 行で打ち切る・本文の列は、スクロールしない（グリッドだけが、縦にスクロールする）
  await resize(page, 1360);
  expect(await css(page.locator('#docscroll'), 'overflow-y')).toBe('hidden');
  expect(await css(page.locator('#article .bd-scroll'), 'overflow-y')).toBe('auto');
});

test('グリッド：1 回押すと選ぶ・ダブルクリック／Enter／「フォーカスで開く」で、フォーカスを開く・Esc で戻る。マウスを置くと、「フォーカスで開く」が出る', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  expect(await cur(page)).toBe('splash');
  const quick = cardOf(page, 'notify').locator('.bd-quick button');
  await expect(quick).toBeHidden(); // マウスを置くまで、出ていない
  await cardOf(page, 'notify').hover();
  await expect(quick).toBeVisible();
  await expect(quick).toHaveText('フォーカスで開く');
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  expect(await cur(page)).toBe('notify');
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'grid'); // 1 回押しただけでは、開かない
  await expect(listOf(page, 'notify')).toHaveAttribute('aria-current', 'true'); // 左の一覧と、同じ選び
  await cardOf(page, 'home').locator('.bd-card-main').dblclick();
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'draw');
  await expect(page.locator('#article .bd-pos')).toHaveText('4 / 8');
  await page.keyboard.press('Escape');
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'grid');
  expect(await cur(page)).toBe('home');
  // Enter（キーボード）：フォーカスのあるカードで
  await cardOf(page, 'task').locator('.bd-card-main').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'draw');
  await expect(page.locator('#article .bd-pos')).toHaveText('5 / 8');
  await page.keyboard.press('Escape');
  // 「フォーカスで開く」（キーボードで届く：カードの本体の次）
  await cardOf(page, 'done').locator('.bd-card-main').focus();
  await page.keyboard.press('Tab');
  await expect(cardOf(page, 'done').locator('.bd-quick button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#article .bd-pos')).toHaveText('6 / 8');
});

test('ストリップ：大きな 1 枚・操作帯・解説欄・フィルムの帯。← → で前後へ（端は動かない）・フィルム・進み具合の線・◀▶ で移る', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  await viewBtn(page, 'strip').click();
  await expect(page.locator('#article .bd-pos')).toHaveText('1 / 8');
  await expect(page.locator('#article .bd-cap')).toContainText('スプラッシュ');
  await expect(page.locator('#article nav.bd-film [data-frame]')).toHaveCount(8);
  await expect(filmOf(page, 'splash')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#article [aria-label="前のフレーム"]')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#article .bd-pos')).toHaveText('2 / 8');
  await expect(page.locator('#article .bd-cap')).toContainText('アカウント作成');
  await expect(filmOf(page, 'account')).toHaveAttribute('aria-current', 'true');
  await expect(listOf(page, 'account')).toHaveAttribute('aria-current', 'true'); // 左の一覧も、同じ
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft'); // 端
  await expect(page.locator('#article .bd-pos')).toHaveText('1 / 8');
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#article .bd-pos')).toHaveText('8 / 8');
  await expect(page.locator('#article [aria-label="次のフレーム"]')).toBeDisabled();
  // フィルムの帯：押すと移る・選んでいる縮小図が、帯の見える所にある
  await filmOf(page, 'notify').click();
  await expect(page.locator('#article .bd-pos')).toHaveText('3 / 8');
  const film = await box(page.locator('#article nav.bd-film'));
  const sel = await box(filmOf(page, 'lock'));
  await filmOf(page, 'lock').click();
  await expect
    .poll(async () => (await box(filmOf(page, 'lock'))).x + (await box(filmOf(page, 'lock'))).width)
    .toBeLessThanOrEqual(film.x + film.width + 1);
  expect(sel.width).toBeGreaterThan(0);
  // 進み具合の線：真ん中あたりを押すと、真ん中のフレームへ
  const bar = await box(page.locator('#article .bd-bar'));
  await page.mouse.click(bar.x + bar.width * 0.5, bar.y + bar.height / 2);
  await expect(page.locator('#article .bd-pos')).toHaveText('5 / 8');
  await page.locator('#article [aria-label="次のフレーム"]').click();
  await expect(page.locator('#article .bd-pos')).toHaveText('6 / 8');
  // 左の一覧から選ぶ
  await listOf(page, 'splash').click();
  await expect(page.locator('#article .bd-pos')).toHaveText('1 / 8');
});

test('画像の版（v1・v2）：ストリップで、前の画像も見られる。フレームを移すと、いまの画像へ。変更の説明は、解説欄に出る', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  await strip(page, 'notify');
  await expect(page.locator('#article .bd-vseg button')).toHaveText(['v1', 'v2']);
  await expect(page.locator('#article .bd-cap')).toContainText('AI の変更の説明');
  await expect(page.locator('#article .bd-cap')).toContainText('理由を見せる画面を 1 枚はさみました');
  const src = () => world(page).locator('img').getAttribute('src');
  expect(await src()).toContain('onb-notify-v2.png');
  await page.locator('#article .bd-vseg button', { hasText: 'v1' }).click();
  expect(await src()).toContain('onb-notify.png');
  await expect(page.locator('#article .bd-vseg button', { hasText: 'v1' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#article .bd-vseg')).toHaveCount(0); // 画像の版が 1 つ
  expect(await src()).toContain('onb-home.png');
  await page.keyboard.press('ArrowLeft');
  expect(await src()).toContain('onb-notify.png'); // フレームごとに、選びを覚える（v1 のまま）
  await page.locator('#article .bd-vseg button', { hasText: 'v2' }).click();
  expect(await src()).toContain('onb-notify-v2.png');
});

test('拡大縮小・移動：ふつうのホイールは拡大しない（拡大していなければ何もしない）・Ctrl＋ホイールだけが拡大・拡大すればホイールは移動・ドラッグで移動・ダブルクリックで全体 ↔ 等倍・ボタン・全体に合わせる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await strip(page);
  const fit = await settledPose(page);
  const fitPct = await pctOf(page);
  const b = await box(vp(page));
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  // ふつうのホイール：全体表示のままなら、何も動かない
  await page.mouse.wheel(0, 400);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(200, 0);
  expect(await worldTransform(page)).toBe(fit);
  expect(await pctOf(page)).toBe(fitPct);
  // Ctrl ＋ ホイール：拡大
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect.poll(() => pctOf(page)).toBeGreaterThan(fitPct * 1.5);
  await expect(vp(page)).toHaveAttribute('data-zoomed', 'true');
  // ⌘ ＋ ホイールも、拡大縮小（Mac）：縮小して、全体に戻る
  await page.keyboard.down('Meta');
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 300);
  await page.keyboard.up('Meta');
  await expect.poll(() => pctOf(page)).toBe(fitPct);
  expect(await worldTransform(page)).toBe(fit); // 下限は、全体に合わせる
  await expect(vp(page)).toHaveAttribute('data-zoomed', 'false');
  // ＋ で拡大 → ふつうのホイールは、移動
  const zin = page.locator('#article [aria-label="拡大"]');
  for (let i = 0; i < 5; i++) await zin.click();
  const zoomed = await pose(page);
  expect(zoomed.s).toBeGreaterThan(1);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); // ホイールは、マウスのある所へ届く（ボタンを押したあとは、窓の外）
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await pose(page)).y).toBeLessThan(zoomed.y); // 下へ回すと、図は上へ
  await page.mouse.wheel(150, 0);
  await expect.poll(async () => (await pose(page)).x).toBeLessThan(zoomed.x);
  expect((await pose(page)).s).toBe(zoomed.s); // 拡大は、変わらない
  // ドラッグ（4px 超）で移動
  const before = await pose(page);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await pose(page)).x).toBeGreaterThan(before.x);
  await expect.poll(async () => (await pose(page)).y).toBeGreaterThan(before.y);
  // ダブルクリック：全体 ↔ 等倍（全体表示 → 等倍 → 全体）
  await page.locator('#article [aria-label="全体に合わせる"]').click();
  expect(await settledPose(page)).toBe(fit);
  await vp(page).dblclick({ position: { x: b.width / 2, y: b.height / 2 } });
  await expect.poll(() => pctOf(page)).toBe(100);
  await vp(page).dblclick({ position: { x: b.width / 2, y: b.height / 2 } });
  await expect.poll(() => pctOf(page)).toBe(fitPct);
  // 縮小ボタンも、全体より小さくしない
  await page.locator('#article [aria-label="縮小"]').click();
  expect(await settledPose(page)).toBe(fit);
});

test('フレームを移すと、拡大は全体に戻る。ストリップ ↔ フォーカスでは、姿勢を保つ（同じフレーム）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await strip(page);
  const fit = await settledPose(page);
  const zin = page.locator('#article [aria-label="拡大"]');
  for (let i = 0; i < 4; i++) await zin.click();
  const zoomed = await settledPose(page);
  expect(zoomed).not.toBe(fit);
  const scale = (await pose(page)).s;
  await viewBtn(page, 'draw').click();
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'draw');
  await settledPose(page);
  expect((await pose(page)).s).toBe(scale); // 保つ（舞台の高さが変わるので、位置は、窓の中心からの差を保つ）
  await expect(vp(page)).toHaveAttribute('data-zoomed', 'true');
  await viewBtn(page, 'strip').click();
  await settledPose(page);
  expect((await pose(page)).s).toBe(scale);
  await page.keyboard.press('ArrowRight'); // 次のフレーム
  expect(await settledPose(page)).toBe(fit); // 全体に戻る
});

test('比較：重ねる（仕切りをドラッグ・スライダーの矢印キーで動かす。← → は、フレームを移さない）・並べる・左右の版・画像の版が 1 つのフレームの案内', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  await viewBtn(page, 'compare').click();
  // splash：前の画像がない
  await expect(page.locator('#article .bd-emptymsg')).toContainText('このフレームには、前の画像がありません');
  await page.keyboard.press('ArrowRight'); // ← → は、効く
  await expect(posText(page)).toHaveText('2 / 8');
  await page.locator('#article .bd-emptymsg button').click(); // 前の画像のあるフレームへ
  await expect(posText(page)).toHaveText('3 / 8');
  await expect(page.locator('#article .bd-cmp[data-cmp="slider"]')).toBeVisible();
  await expect(page.locator('#article .bd-vtag.l')).toContainText('v1');
  await expect(page.locator('#article .bd-vtag.r')).toContainText('v2');
  await expect(page.locator('#article .bd-cap')).toContainText('AI の変更の説明');
  const left = page.locator('#article [data-layer="left"]');
  const clip = () => left.evaluate((e) => (e as HTMLElement).style.clipPath);
  const clipPct = async () => Number(/inset\(0(?:px)? ([\d.]+)%/.exec(await clip())?.[1]);
  expect(await clipPct()).toBe(50);
  // 仕切りのドラッグ：画像の幅の 25% の所へ
  const w = await box(world(page));
  const div = await box(page.locator('#article [data-divider]'));
  await page.mouse.move(div.x + div.width / 2, div.y + div.height / 2);
  await page.mouse.down();
  await page.mouse.move(w.x + w.width * 0.25, div.y + div.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(clipPct).toBe(75);
  await expect(page.locator('#article input[type="range"]')).toHaveValue('25');
  // スライダー（キーボード）：矢印で仕切りが動く。フレームは移らない
  const range = page.locator('#article input[type="range"]');
  await range.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(range).toHaveValue('27');
  await expect.poll(clipPct).toBe(73);
  await expect(posText(page)).toHaveText('3 / 8');
  // フレームを移って戻ると、仕切りの位置を覚えている（フレームごと）
  await page.locator('#article [aria-label="次のフレーム"]').click();
  await page.locator('#article [aria-label="前のフレーム"]').click();
  await expect(page.locator('#article input[type="range"]')).toHaveValue('27');
  // 並べる：2 枚が左右に
  await page.getByRole('button', { name: '並べる', exact: true }).click();
  const panes = page.locator('#article .bd-pane');
  await expect(panes).toHaveCount(2);
  const [p1, p2] = [await box(panes.nth(0)), await box(panes.nth(1))];
  expect(p2.x).toBeGreaterThan(p1.x + p1.width - 1);
  expect(Math.abs(p1.y - p2.y)).toBeLessThan(2);
  await expect(page.locator('#article input[type="range"]')).toHaveCount(0);
  // 狭い窓（≤760px）：上下
  await resize(page, 700);
  await expect.poll(async () => (await box(panes.nth(1))).y - (await box(panes.nth(0))).y).toBeGreaterThan(40);
  expect(Math.abs((await box(panes.nth(1))).x - (await box(panes.nth(0))).x)).toBeLessThan(2); // 同じ左端（上下に並ぶ）
  await resize(page, 1360);
  // 拡大縮小は、2 枚が連動する（同じ世界）：拡大すると、2 枚とも大きくなる
  const w1 = (await box(panes.nth(0))).width;
  await page.locator('#article [aria-label="拡大"]').click();
  await expect.poll(async () => (await box(panes.nth(0))).width).toBeGreaterThan(w1 * 1.1);
  expect((await box(panes.nth(1))).width).toBeCloseTo((await box(panes.nth(0))).width, 0);
});

test('最大表示（F74）：ボードがそのまま効く（左右の欄が畳まれ、view の切り替え・← →・Esc が使える）。Esc は、view を戻してから、最大表示を解く', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  const before = await box(page.locator('#article'));
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/max/);
  const after = await box(page.locator('#article'));
  expect(after.width).toBeGreaterThan(before.width + 200);
  await expect(page.locator('#article .bd-seg')).toBeVisible(); // アプリの上のバーが畳まれても、view の切り替えは、本文の中
  await viewBtn(page, 'strip').click();
  await page.keyboard.press('ArrowRight');
  await expect(posText(page)).toHaveText('2 / 8');
  await expect(page.locator('#article .bd-vp')).toBeVisible();
  const stage = await box(vp(page));
  expect(stage.width).toBeGreaterThan(after.width - 4); // 窓いっぱい
  await viewBtn(page, 'draw').click();
  await page.keyboard.press('Escape'); // フォーカス → ストリップ
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'strip');
  await expect(page.locator('#app')).toHaveClass(/max/);
  await page.keyboard.press('Escape'); // ストリップ → グリッド
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'grid');
  await expect(page.locator('#app')).toHaveClass(/max/);
  await page.keyboard.press('Escape'); // 最大表示を解く
  await expect(page.locator('#app')).not.toHaveClass(/max/);
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'grid');
});

test('狭い窓：≤1100px は左の一覧がドロワー（☰）・フレームを選べる。≤760px は一覧の案内を 1 行。≤560px・390px でも、はみ出さない（グリッド 2 列／1 列・操作帯が折り返す）', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  const overflow = async () => page.locator('#doc').evaluate((e) => e.scrollWidth - e.clientWidth);
  await resize(page, 1000);
  await expect(page.locator('nav.bd-list')).toBeHidden(); // ドロワー（隠れている）
  await expect(page.locator('#article .bd-hint')).toBeHidden();
  await page.locator('#btn-side').click();
  await expect(listOf(page, 'notify')).toBeVisible();
  await listOf(page, 'notify').click();
  expect(await cur(page)).toBe('notify');
  await expect(page.locator('nav.bd-list')).toBeHidden(); // 選ぶと、ドロワーをしまう
  await resize(page, 700);
  await expect(page.locator('#article .bd-hint')).toBeVisible();
  await expect(page.locator('#article .bd-hint')).toContainText('一覧（☰）から');
  for (const w of [560, 390]) {
    await resize(page, w);
    expect(await overflow(), `グリッド ${w}`).toBeLessThanOrEqual(0);
    await viewBtn(page, 'strip').click();
    await expect(page.locator('#article .bd-controls')).toBeVisible();
    expect(await overflow(), `ストリップ ${w}`).toBeLessThanOrEqual(0);
    const c = await box(page.locator('#article .bd-controls'));
    const d = await box(page.locator('#doc'));
    expect(c.x + c.width).toBeLessThanOrEqual(d.x + d.width + 1); // 操作帯が、窓の外へ出ない
    for (const b of await page.locator('#article .bd-controls button:visible').all()) {
      const r = await box(b);
      expect(r.width, '押せる場所').toBeGreaterThanOrEqual(24);
      expect(r.height).toBeGreaterThanOrEqual(24);
    }
    await viewBtn(page, 'compare').click();
    await viewBtn(page, 'grid').click();
  }
});

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}：文字・札・番号の丸のコントラスト（本文 4.5 以上）。切り替えボタンでも、同じ`, async ({
    app,
    page,
  }) => {
    await makeWithV2(app);
    await page.emulateMedia({ colorScheme: scheme });
    await openBoard(page);
    const color = (sel: string) => css(page.locator(sel).first(), 'color');
    const bg = (sel: string) => css(page.locator(sel).first(), 'background-color');
    const card = await bg('#article li.bd-card');
    expect(contrast(await color('#article .bd-tt'), card), '題').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-cp'), card), '説明').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-nt'), card), 'メモ').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-chip'), card), '札').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-no'), await bg('#article .bd-no')), '番号の丸').toBeGreaterThanOrEqual(
      4.5,
    );
    // 選んでいるカードの枠：カードの面・地に対して、見える（3:1）
    const surface = await bg('#article .bd-scroll');
    expect(
      contrast(await css(cardOf(page, 'splash'), 'border-top-color'), surface),
      '選んでいる枠',
    ).toBeGreaterThanOrEqual(3);
    await cardOf(page, 'notify').locator('.bd-card-main').click();
    await viewBtn(page, 'strip').click();
    const cap = await bg('#article .bd-cap');
    expect(contrast(await color('#article .bd-cap p'), cap), '説明（解説欄）').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-memo'), cap), 'メモ（解説欄）').toBeGreaterThanOrEqual(4.5);
    expect(contrast(await color('#article .bd-change b'), cap), '変更の説明の見出し').toBeGreaterThanOrEqual(4.5);
    const bar = await bg('#article .bd-controls');
    expect(contrast(await color('#article .bd-pos'), bar), '位置').toBeGreaterThanOrEqual(4.5);
    // 選んでいる版：文字は、操作帯の面（薄い青を重ねた面）に対して読める（重ねた面は、ほぼ操作帯の色）
    expect(
      contrast(await color('#article .bd-vseg button[aria-pressed="true"]'), bar),
      '選んでいる版',
    ).toBeGreaterThanOrEqual(4.5);
    // 左の一覧の題
    expect(contrast(await color('nav.bd-list .bd-item .t'), await bg('#side')), '左の一覧').toBeGreaterThanOrEqual(4.5);
    // 比較の札
    await viewBtn(page, 'compare').click();
    const vtag = page.locator('#article .bd-vtag.l');
    expect(
      contrast(await css(vtag, 'color'), await css(vtag, 'background-color')),
      '版の札（左）',
    ).toBeGreaterThanOrEqual(4.5);
    const vtagR = page.locator('#article .bd-vtag.r');
    expect(
      contrast(await css(vtagR, 'color'), await css(vtagR, 'background-color')),
      '版の札（右）',
    ).toBeGreaterThanOrEqual(4.5);
  });
}

test('外観の切り替えボタン（アイコン 1 つ）：ダークにすると、ボードの面・文字が、ダークの色になる', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  const lightBg = await css(page.locator('#article .bd-scroll'), 'background-color');
  const lightCard = await css(cardOf(page, 'splash'), 'background-color');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); // アプリの外観（`applyTheme` と同じ）
  await expect.poll(() => css(page.locator('#article .bd-scroll'), 'background-color')).not.toBe(lightBg);
  expect(await css(cardOf(page, 'splash'), 'background-color')).not.toBe(lightCard);
  // 画像の地は、外観で変えない（画像の外の余白は、画像の色）
  expect(await css(page.locator('#article .bd-im').first(), 'background-color')).toBe('rgb(251, 251, 249)');
});

test('画像の読み込みの失敗：消えた画像は「画像がありません（assets/名前）」の札（他のカードは、そのまま）。記録と違う大きさは「記録と違います」。asset のない画像（new --board）も、札', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  // 画像を消す（apply のあとに、ファイルがなくなった）／別の大きさの画像に替える（名前は、同じ）
  fs.rmSync(path.join(app.root, '.rikai', SLUG, 'assets', imageOf(FRAMES[1] as FrameSpec)));
  fs.writeFileSync(
    path.join(app.root, '.rikai', SLUG, 'assets', imageOf(FRAMES[2] as FrameSpec)),
    screenPng(3, { w: 400, h: 400 }),
  );
  await openBoard(page);
  await expect(cardOf(page, 'account')).toContainText('画像がありません（assets/onb-account.png）');
  await expect(cardOf(page, 'account').locator('img')).toHaveCount(0);
  await expect(cardOf(page, 'splash').locator('img')).toHaveCount(1);
  await expect(cardOf(page, 'splash')).not.toContainText('画像がありません');
  await strip(page, 'account');
  await expect(world(page)).toContainText('画像がありません（assets/onb-account.png）');
  await page.keyboard.press('ArrowRight'); // notify：別の大きさ
  await expect(world(page)).toContainText('画像が、記録と違います');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft'); // splash：記録どおり
  await expect(world(page).locator('img')).toBeVisible();
  await expect(world(page)).not.toContainText('記録と違います');
});

test('画像がまだないボード（new --board のまま・asset なし）：仮の大きさの舞台に、札が出る。直ったら、そのまま画像が出る', async ({
  app,
  page,
}) => {
  await makeBoard(app, { skipApply: true });
  await openBoard(page);
  await expect(page.locator('#article li.bd-card')).toHaveCount(8);
  await expect(cardOf(page, 'splash')).toContainText('画像がありません（assets/onb-splash.png）');
  await strip(page, 'splash');
  const w = await box(world(page));
  expect(Math.abs(w.width / w.height - 4 / 3)).toBeLessThan(0.02); // 枠の縦横比（4:3）の仮の大きさ
  await expect(world(page)).toContainText('画像がありません');
});

test('SVG の画像は、受け付けない（BD0 の検査）：拡張子を .png にしても、中身が SVG なら apply は失敗し、版は増えない。画面は、前の版のまま', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><script>window.__xss=1</script></svg>',
  );
  app.writeAsset('evil.png', svg);
  const frames = FRAMES.map((f) => (f.id === 'splash' ? { ...f, image: 'evil.png' } : f));
  const r = await app.apply(
    { revisions: [{ page: 'root', board: boardJson(frames) }] },
    { topic: SLUG, expectFail: true },
  );
  expect(JSON.stringify(r)).toContain('evil.png');
  const st = await app.status(SLUG);
  expect(st.pages.root.versions).toBe(2); // v1（new）・v2（apply）：増えない
  const svgNamed = await app.apply(
    {
      revisions: [
        { page: 'root', board: boardJson(FRAMES.map((f) => (f.id === 'splash' ? { ...f, image: 'a.svg' } : f))) },
      ],
    },
    { topic: SLUG, expectFail: true },
  );
  expect(JSON.stringify(svgNamed)).toContain('a.svg');
  await openBoard(page);
  await expect(cardOf(page, 'splash').locator('img')).toHaveAttribute('src', /onb-splash\.png$/);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('AI の文字は、文字として出る：題・説明・メモ・変更の説明の <img onerror>・<script>・</style>・javascript: は、要素・属性にならない（グリッド・一覧・ストリップ・比較）', async ({
  app,
  page,
}) => {
  const frames: FrameSpec[] = [
    {
      id: 'a',
      title: '題<img src=x onerror=window.__xss=1>',
      caption: '説明<script>window.__xss=2</script></style>',
      note: 'メモ javascript:window.__xss=3',
    },
    { id: 'b', title: 'B', caption: 'b' },
  ];
  await makeBoard(app, { frames });
  await reviseImage(app, frames, 'a', {
    image: 'a2.png',
    data: screenPng(1, { variant: 2 }),
    change: '変更<img src=y onerror=window.__xss=4></style>',
  });
  await openBoard(page);
  const leaks =
    '#article img[src="x"], #article img[src="y"], #article script, nav.bd-list img[src="x"], #article [onerror], #article style, nav.bd-list [onerror]';
  await expect(cardOf(page, 'a')).toContainText('題<img src=x onerror=window.__xss=1>');
  await expect(cardOf(page, 'a')).toContainText('<script>window.__xss=2</script></style>');
  await expect(cardOf(page, 'a')).toContainText('javascript:window.__xss=3');
  await expect(listOf(page, 'a')).toContainText('<img src=x onerror=window.__xss=1>');
  expect(await page.locator(leaks).count()).toBe(0);
  await viewBtn(page, 'strip').click();
  await expect(page.locator('#article .bd-cap')).toContainText('</style>');
  await expect(page.locator('#article .bd-cap')).toContainText('変更<img src=y onerror=window.__xss=4>');
  await viewBtn(page, 'compare').click();
  await expect(page.locator('#article .bd-cap')).toContainText('変更<img src=y onerror=window.__xss=4>');
  expect(await page.locator(leaks).count()).toBe(0);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('100 フレーム：読み込む画像は、見える範囲＋余白だけ（遅延読み込み）。スクロールすると、増える。一覧・フィルムも同じ', async ({
  app,
  page,
}) => {
  const frames: FrameSpec[] = Array.from({ length: 100 }, (_, i) => ({
    id: `f${String(i).padStart(3, '0')}`,
    title: `フレーム ${i + 1}`,
    caption: `説明 ${i + 1}`,
  }));
  const images: Record<string, Buffer> = {};
  frames.forEach((f, i) => {
    images[imageOf(f)] = screenPng(i + 1, { w: 320, h: 240 });
  });
  const urls = new Set<string>();
  page.on('request', (r) => {
    if (r.url().includes('/asset/')) urls.add(new URL(r.url()).pathname);
  });
  await makeBoard(app, { frames, images });
  await openBoard(page);
  await expect(page.locator('#article li.bd-card')).toHaveCount(100);
  await expect.poll(() => urls.size).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  const first = urls.size;
  expect(first, '最初に読んだ画像（グリッド＋左の一覧）').toBeLessThan(60);
  // 最後までスクロール：画像が増える
  await page.locator('#article .bd-scroll').evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });
  await expect.poll(() => urls.size).toBeGreaterThan(first);
  // 画面の外の、先頭の方は、まだ読んでいない（左の一覧を、先頭のまま：右下のカードだけ）
  expect(urls.size).toBeLessThan(100);
});

test('Markdown のページへ移って戻る：ボードの一覧は外れ、Markdown のページには保存のボタンが出る。ボードでは、ボード専用の 2 つだけ。戻ると、view・フレームが戻る', async ({
  app,
  page,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  await expect(page.locator('#btn-save-md, #btn-save-pdf, #btn-save-pptx, #btn-save-flow')).toHaveCount(0);
  await expect(page.locator('#btn-save-board, #btn-save-html')).toHaveCount(2); // ボードの保存は、ボード専用の 2 つ（F80）
  await expect(page.locator('#docbar .modeseg')).toHaveCount(0); // 版が複数でも、変更の見せ方の切り替えは出さない
  await viewBtn(page, 'strip').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(posText(page)).toHaveText('3 / 8');
  await page.evaluate(() => {
    location.hash = '#/demo/root';
  });
  await expect(page.locator('#article .blk').first()).toBeVisible();
  await expect(page.locator('nav.bd-list')).toHaveCount(0);
  await expect(page.locator('#btn-save-md')).toBeVisible();
  await page.keyboard.press('ArrowRight'); // ボードの ← → は、Markdown のページでは効かない（何も起きない）
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#article.board')).toBeVisible();
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'strip');
  await expect(posText(page)).toHaveText('3 / 8');
});

test('新しい版が届く：見ている view・フレームを保つ。フレームが消えれば、先頭へ', async ({ app, page }) => {
  const frames = await makeWithV2(app);
  await openBoard(page);
  await strip(page, 'task');
  await expect(posText(page)).toHaveText('5 / 8');
  await reviseImage(app, frames, 'lock', {
    image: 'onb-lock-v2.png',
    data: screenPng(7, { variant: 2 }),
    change: '色を直しました',
  });
  await expect(page.locator('#docbar .verpick select'))
    .toHaveValue(/4/, { timeout: 10_000 })
    .catch(() => undefined);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(posText(page)).toHaveText('5 / 8'); // 同じフレーム・同じ view
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'strip');
  // 次の版：5 番目のフレームを消す
  const rest = frames.filter((f) => f.id !== 'task');
  await app.apply({ revisions: [{ page: 'root', board: boardJson(rest) }] }, { topic: SLUG });
  await expect(page.locator('#article nav.bd-film [data-frame]')).toHaveCount(7, { timeout: 10_000 });
  await expect(posText(page)).toHaveText('1 / 7'); // いまのフレームがなくなった：先頭へ
});

test('目で見る撮影（RIKAI_SHOTS）：グリッド・ストリップ・フォーカス・比較 × ライト／ダーク × 窓 1360／1000／540', async ({
  app,
  page,
}) => {
  test.skip(!SHOTS, 'RIKAI_SHOTS がない');
  test.setTimeout(240_000);
  await makeWithV2(app);
  await openBoard(page);
  for (const w of [1360, 1000, 540]) {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await resize(page, w);
      await viewBtn(page, 'grid').click();
      await cardOf(page, 'splash').locator('.bd-card-main').click();
      await shot(page, `${w}-${scheme}-grid`);
      await cardOf(page, 'notify').locator('.bd-card-main').click();
      await cardOf(page, 'notify').hover();
      await shot(page, `${w}-${scheme}-grid-hover`);
      await viewBtn(page, 'strip').click();
      await settledPose(page);
      await shot(page, `${w}-${scheme}-strip`);
      await viewBtn(page, 'draw').click();
      await settledPose(page);
      await shot(page, `${w}-${scheme}-focus`);
      await viewBtn(page, 'compare').click();
      await settledPose(page);
      await shot(page, `${w}-${scheme}-compare`);
      await page.getByRole('button', { name: '並べる', exact: true }).click();
      await settledPose(page);
      await shot(page, `${w}-${scheme}-compare-side`);
      await page.getByRole('button', { name: /^重ねる/ }).click();
    }
  }
});

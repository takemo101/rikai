// 完全な HTML のページ（`rikai new --html`）の、**範囲のコメント**（S4）。実際の Chrome・本物の隔離した枠で、「範囲を選ぶ」→ **本物のマウスのドラッグ**で矩形を選ぶ。資料は、作り物。
// 確かめること：基準のブロック（`anchor.sel`・`rect`＝基準の箱に対する比率）・範囲の画像（その範囲だけ：画素・大きさ・`frameMeta.imageFromFrame`・`state`）・範囲の枠・番号の丸の位置（2px 以内）・
// 版を進めても、枠が基準に付いてくる・巨大なページ（要素 3000 超でも、範囲と重なる所だけ画像にする）・画像にできないとき（位置だけでコメント）・枠のハンドルの調整・1360／760・ライト／ダーク・
// 範囲を選ぶ間の Esc・最新版でない版・F56（印を隠す）・**敵意のある枠**（偽の `probed`・`snapshot`・`located`）・Markdown の範囲コメントは変わらない（`region*` の spec）。
import fs from 'node:fs';
import type { Frame, Locator, Page } from '@playwright/test';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { EXPLAINER, SLIDES } from './page-samples';
import { near, readPng } from './png';
import { box, dragBox, fillAndAdd, settled, submitAll, ui } from './ui';

const SHOTS = '/tmp/HtmlPageS4-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const innerFrame = (page: Page): Frame => {
  const f = page.frames().find((x) => /\/appframe\//.test(x.url()));
  if (!f) throw new Error('枠がありません');
  return f;
};

interface Rc {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---- 資料（作り物。AI が書くのと同じ作り方：安定した id・100vh を使わない） ----

/** 色の帯（赤 300×120・青 300×120）・canvas（緑）・段落。画像の画素で、範囲の内容を確かめる。`rikai.state` で、枠の状態を知らせる */
const COLORS = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>色の見本</title>
<style>
  body { margin: 0; padding: 16px; background: #fff; color: #111; font: 16px/1.6 sans-serif; }
  #band { display: flex; margin: 0 0 24px; }
  #red { width: 300px; height: 120px; background: #e11d48; color: #fff; }
  #blue { width: 300px; height: 120px; background: #2563eb; color: #fff; }
  #cv { display: block; width: 300px; height: 100px; }
</style></head>
<body>
<h1 id="top">色の見本</h1>
<div id="band"><div id="red">赤</div><div id="blue">青</div></div>
<canvas id="cv" width="300" height="100"></canvas>
<p id="after">キャンバスの下の段落です。</p>
<script>
  var c = document.getElementById('cv').getContext('2d'); c.fillStyle = '#16a34a'; c.fillRect(0, 0, 300, 100);
  rikai.state({ view: 'band' });
</script>
</body></html>
`;

/** 巨大なページ：要素 6000 個の段落の列（先頭と末尾に目印のブロック）。範囲と重なる所だけを複製しないと、「要素 3000 超」で画像にできない */
const BIG = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>長いページ</title>
<style>
  body { margin: 0; padding: 16px; background: #fff; color: #111; font: 14px/20px sans-serif; }
  p { margin: 0; height: 20px; }
  #target { width: 320px; height: 60px; background: #7c3aed; color: #fff; margin: 12px 0; }
</style></head>
<body>
<h1 id="top">長いページ</h1>
<div id="target">目印のブロック</div>
${Array.from({ length: 6000 }, (_, i) => `<p>${i + 1} 行目</p>`).join('')}
<div id="tail">末尾のブロック</div>
</body></html>
`;

/** 密なページ：小さな箱 4000 個（`#grid`）。この箱に重なる範囲は、複製する要素が 3000 を超える（画像にできない） */
const DENSE = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>密</title>
<style>
  body { margin: 0; padding: 16px; background: #fff; color: #111; font: 16px/1.6 sans-serif; }
  #grid { width: 400px; line-height: 0; font-size: 0; }
  #grid i { display: inline-block; width: 6px; height: 6px; background: #0ea5e9; }
</style></head>
<body>
<h1 id="top">密なページ</h1>
<div id="grid" data-rikai-block>${'<i></i>'.repeat(4000)}</div>
<p id="after">箱の下の段落です。</p>
</body></html>
`;

/** 敵意のある資料：読み込み後、橋を使わずに、偽の probed・snapshot・located を親へ送り続ける（親が、出していない要求への応答は捨てる）。`probe` を受けたら、偽の probed を、先に返す */
const HOSTILE = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>敵意</title>
<style>body{margin:0;padding:16px;font:16px/1.6 sans-serif}#red{width:300px;height:120px;background:#e11d48;color:#fff}</style></head>
<body><h1 id="top">敵意のある資料</h1><div id="red">赤</div><p id="p1">段落です。</p>
<script>
  var fake = { id: 'f0', hash: 'zzzz', tag: 'h1', label: 'x', sel: 'h1', rect: { x: 0, y: 0, w: 99999, h: 99999 } };
  function spam() {
    parent.postMessage({ __rikai: 1, type: 'probed', id: 'p1', base: fake }, '*');
    parent.postMessage({ __rikai: 1, type: 'probed', id: 'p1', base: null }, '*');
    parent.postMessage({ __rikai: 1, type: 'snapshot', id: 's1', png: 'data:image/png;base64,AAAA' }, '*');
    parent.postMessage({ __rikai: 1, type: 'located', id: 'l1', rev: 1, items: [] }, '*');
  }
  setInterval(spam, 50);
  addEventListener('message', function (e) {
    var d = e.data;
    if (d && d.type === 'probe') parent.postMessage({ __rikai: 1, type: 'probed', id: d.id, base: fake }, '*');
    if (d && d.type === 'snapshot-req') parent.postMessage({ __rikai: 1, type: 'snapshot', id: d.id, png: 'data:image/png;base64,AAAA' }, '*');
  }, true);
</script></body></html>
`;

// ---- 道具 ----

/** HTML のトピックを作り、画面で開く。枠の橋が動く（高さの知らせが届く）まで待つ */
async function openHtml(page: Page, app: RikaiApp, html: string, slug = 'pg', title = '図解'): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', title], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText(title);
  await articleFrame(page).waitFor();
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/);
  await page.waitForTimeout(700); // 文字の索引（page-doc）が届くまで
}

/** 枠の中の要素の矩形（枠の座標）。`root` は、`#id` などの selector */
async function frameRect(page: Page, sel: string): Promise<Rc> {
  const r = await innerFrame(page).evaluate((s) => {
    const e = document.querySelector(s)?.getBoundingClientRect();
    return e ? { x: e.left, y: e.top, w: e.width, h: e.height } : null;
  }, sel);
  if (!r) throw new Error(`枠の中に ${sel} がありません`);
  return r;
}

/** 枠の座標 → 画面の座標の変換（枠の左上 ＋ 座標 × 縮小率） */
async function toScreen(page: Page, r: Rc): Promise<Rc> {
  const fb = await articleFrame(page).boundingBox();
  if (!fb) throw new Error('枠が見えません');
  const w = await articleFrame(page).evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  const k = w ? fb.width / w : 1;
  return { x: fb.x + r.x * k, y: fb.y + r.y * k, w: r.w * k, h: r.h * k };
}

/** 枠の座標の矩形が、本文の見える範囲の中ほどに来るよう、本文をスクロールする。画面の座標の矩形を返す */
async function reveal(page: Page, r: Rc): Promise<Rc> {
  const s = await toScreen(page, r);
  const ds = await box(ui(page).docscroll);
  await ui(page).docscroll.evaluate(
    (e, dy) => {
      e.scrollTop += dy;
    },
    s.y + Math.min(s.h, 200) / 2 - (ds.y + ds.height / 2),
  );
  await page.waitForTimeout(300);
  return toScreen(page, r);
}

/** 「範囲を選ぶ」→ 枠の座標の矩形（`r`。左上から `inset` 内側）を、本物のマウスでドラッグする。画面の座標の矩形（ドラッグした範囲）を返す */
async function dragRegion(page: Page, r: Rc, inset = 0): Promise<Rc> {
  const s = await reveal(page, r);
  await ui(page).regbtn.click();
  const a = { x: s.x + inset, y: s.y + inset };
  const b = { x: s.x + s.w - inset, y: s.y + s.h - inset };
  await dragBox(page, a, b);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

/** AI に送り、round の最初の項目（コメント）を返す。`images` は、保存した PNG のパス */
async function sendAndPull(page: Page, app: RikaiApp, slug = 'pg'): Promise<{ item: Json; msg: Json }> {
  await submitAll(page);
  const r = await app.nextRound(slug);
  return { item: r.items[0], msg: r.items[0].new[0] };
}

const within = (got: number, want: number, tol: number, what: string): void => {
  expect(Math.abs(got - want), `${what}：${got} と ${want}`).toBeLessThanOrEqual(tol);
};

test.describe('完全な HTML のページ：範囲のコメント', () => {
  test('色の帯をドラッグ → 入力欄・範囲の画像（画素が、赤と青）・範囲の枠・丸「新」→ 追加 → 範囲の枠と丸が同じ位置 → AI に送ると、基準のブロックに対する比率・sel・画像・frameMeta が届く', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    await expect(u.regbtn).toBeVisible();
    const band = await frameRect(page, '#band');
    const red = await frameRect(page, '#red');
    // 範囲：帯の左上から 20px 内側、400×80（赤の途中から、青の途中まで）
    const region: Rc = { x: band.x + 20, y: band.y + 20, w: 400, h: 80 };
    const drag = await dragRegion(page, region);

    await expect(u.composer).toBeVisible();
    await expect(u.regsel).toBeHidden();
    await expect(u.regbtn).toContainText('範囲を選ぶ');
    await settled(page);
    await expect(u.composer).toContainText('範囲：赤'); // 基準のブロックの名前（赤の箱の文字）
    await expect(u.composer).toContainText('枠の画像は、枠自身が作ったもの');
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    await expect(u.bno).toHaveText(['新']);

    // 入力中の範囲の枠：ドラッグした範囲（2px 以内）
    const pending = u.badges.locator('.regionbox.pending');
    await expect(pending).toBeVisible();
    const pb = await box(pending);
    within(pb.x, drag.x, 2, '枠の左');
    within(pb.y, drag.y, 2, '枠の上');
    within(pb.width, drag.w, 2, '枠の幅');
    within(pb.height, drag.h, 2, '枠の高さ');
    await page.screenshot({ path: `${SHOTS}/colors-pending.png` });

    await fillAndAdd(page, 'この色の境目は何ですか');
    await expect(u.bno).toHaveText(['1']);
    const placed = u.badges.locator('.regionbox:not(.pending)');
    await expect(placed).toHaveCount(1);
    const rb = await box(placed);
    within(rb.x, pb.x, 2, '置いた枠の左');
    within(rb.y, pb.y, 2, '置いた枠の上');
    within(rb.width, pb.width, 2, '置いた枠の幅');
    within(rb.height, pb.height, 2, '置いた枠の高さ');
    // 番号の丸は、範囲の上端の高さ（丸の中心が、枠の上端から 18px 以内）
    const nb = await box(u.bno.first());
    within(nb.y + nb.height / 2, rb.y, 18, '丸の高さ');
    await expect(u.threads.first().locator('.msg.user img')).toHaveCount(1); // カードにも、範囲の画像
    await page.screenshot({ path: `${SHOTS}/colors-placed.png` });

    const { item, msg } = await sendAndPull(page, app);
    const a = item.anchor;
    // 比率は、基準のブロック（赤の箱：#red）に対する割合
    expect(a.sel).toBe('div#red');
    within(a.region.x, (region.x - red.x) / red.w, 0.02, '比率 x');
    within(a.region.y, (region.y - red.y) / red.h, 0.02, '比率 y');
    within(a.region.w, region.w / red.w, 0.02, '比率 w');
    within(a.region.h, region.h / red.h, 0.02, '比率 h');
    expect(a.quote).toBe('');
    expect(a.label).toContain('範囲：赤');
    // 範囲の画像：その範囲だけ（PNG。大きさは、範囲の 2 倍）・左が赤・右が青
    expect(msg.images).toHaveLength(1);
    const png = readPng(fs.readFileSync(msg.images[0]));
    within(png.width, region.w * 2, 4, '画像の幅');
    within(png.height, region.h * 2, 4, '画像の高さ');
    const at = (fx: number, fy: number) => png.pixel(Math.floor(png.width * fx), Math.floor(png.height * fy));
    expect(near(at(0.1, 0.5), [225, 29, 72]), `左は赤：${at(0.1, 0.5)}`).toBe(true); // #e11d48（赤の箱：幅 300 のうち、範囲の 20〜300）
    expect(near(at(0.9, 0.5), [37, 99, 235]), `右は青：${at(0.9, 0.5)}`).toBe(true); // #2563eb（青の箱：300〜420）
    // 枠から取った情報：枠の画像・枠の状態（自己申告）
    expect(msg.frameMeta.imageFromFrame).toBe(true);
    expect(JSON.parse(msg.frameMeta.state)).toEqual({ view: 'band' });
  });

  test('canvas の上の範囲：画像になる（画素が、canvas の色）。画像・canvas があれば、基準は、その最初のもの', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    const cv = await frameRect(page, '#cv');
    const drag = await dragRegion(page, { x: cv.x + 40, y: cv.y + 10, w: 200, h: 60 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    expect(drag.w).toBeGreaterThan(0);
    await fillAndAdd(page, 'この緑は何ですか');
    const { item, msg } = await sendAndPull(page, app);
    expect(item.anchor.sel).toBe('canvas#cv');
    within(item.anchor.region.x, 40 / 300, 0.02, '比率 x');
    within(item.anchor.region.w, 200 / 300, 0.02, '比率 w');
    const png = readPng(fs.readFileSync(msg.images[0]));
    expect(near(png.pixel(Math.floor(png.width / 2), Math.floor(png.height / 2)), [22, 163, 74])).toBe(true); // #16a34a
  });

  test('説明ページの SVG の図：基準は svg（<title> が名前）。範囲の画像に、図の文字が写る（画像が、真っ白でない）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    const box1 = await frameRect(page, '#flow-diagram svg');
    await dragRegion(page, { x: box1.x + 20, y: box1.y + 10, w: 320, h: 120 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    await expect(u.composer).toContainText('範囲：クライアントから認証ミドルウェア');
    await fillAndAdd(page, 'この図は');
    const { item, msg } = await sendAndPull(page, app);
    expect(item.anchor.sel).toBe('svg');
    const png = readPng(fs.readFileSync(msg.images[0]));
    // 地の色以外の画素（図の線・文字）がある
    const bg = png.pixel(2, 2);
    let diff = 0;
    for (let y = 0; y < png.height; y += 4)
      for (let x = 0; x < png.width; x += 4) if (!near(png.pixel(x, y), bg, 30)) diff++;
    expect(diff).toBeGreaterThan(200);
  });

  test('スライド（ダーク）：節の上の範囲 → 画像の地の色が、スライドの色。760px の窓でも、範囲の枠が、ドラッグした範囲に重なる', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 760, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await openHtml(page, app, SLIDES, 'sl', 'スライド');
    const u = ui(page);
    const s2 = await frameRect(page, '#slide-steps');
    const drag = await dragRegion(page, { x: s2.x, y: s2.y, w: s2.w, h: Math.min(s2.h, 260) }, 6);
    await expect(u.composer).toBeVisible();
    await settled(page);
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    const pb = await box(u.badges.locator('.regionbox.pending'));
    within(pb.x, drag.x, 2, '枠の左');
    within(pb.y, drag.y, 2, '枠の上');
    within(pb.width, drag.w, 2, '枠の幅');
    within(pb.height, drag.h, 2, '枠の高さ');
    await fillAndAdd(page, 'この節は');
    const { msg } = await sendAndPull(page, app, 'sl');
    const png = readPng(fs.readFileSync(msg.images[0]));
    expect(near(png.pixel(png.width - 3, png.height - 3), [30, 41, 59], 12), '地は #1e293b').toBe(true);
    await page.screenshot({ path: `${SHOTS}/slides-760-dark.png` });
  });

  test('縮小した枠（幅 1920 を、本文の幅に収める）：枠の座標への変換（縮小率）が効く。範囲の枠・比率・画像が、縮小しない枠と同じ', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    await page.locator('button[data-width="1920"]').click();
    await expect(articleFrame(page)).toHaveCSS('width', '1920px');
    await page.waitForTimeout(600);
    const fb = await box(articleFrame(page));
    expect(fb.width).toBeLessThan(1920 * 0.6); // 縮小している
    const band = await frameRect(page, '#band');
    const region: Rc = { x: band.x + 20, y: band.y + 20, w: 400, h: 80 };
    const drag = await dragRegion(page, region);
    await expect(u.composer).toBeVisible();
    await settled(page);
    const pb = await box(u.badges.locator('.regionbox.pending'));
    within(pb.x, drag.x, 2, '枠の左');
    within(pb.width, drag.w, 2, '枠の幅');
    await fillAndAdd(page, '縮小した枠の範囲');
    const { item, msg } = await sendAndPull(page, app);
    const red = await frameRect(page, '#red');
    within(item.anchor.region.w, region.w / red.w, 0.02, '比率 w（枠の座標で、基準の箱に対する割合）');
    within(item.anchor.region.x, (region.x - red.x) / red.w, 0.02, '比率 x');
    const png = readPng(fs.readFileSync(msg.images[0]));
    within(png.width, region.w * 2, 4, '画像の幅は、枠の座標の範囲の 2 倍（縮小に関わらない）');
    expect(near(png.pixel(Math.floor(png.width * 0.1), Math.floor(png.height / 2)), [225, 29, 72])).toBe(true);
  });

  test('版を進めると、範囲の枠が、基準のブロックに付いてくる（上に段落が増えて、帯が下がっても）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    const band = await frameRect(page, '#band');
    await dragRegion(page, { x: band.x + 20, y: band.y + 20, w: 400, h: 80 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    await fillAndAdd(page, '帯の範囲');
    await submitAll(page);
    await app.nextRound('pg');
    // 範囲の枠の位置は、基準（赤の箱）の画面の位置からの相対で比べる（版を進めると、本文のスクロールが戻ることがある）
    const redBefore = await frameRect(page, '#red');
    const rel = async (): Promise<Rc> => {
      const b = await box(u.badges.locator('.regionbox'));
      const r = await toScreen(page, await frameRect(page, '#red'));
      return { x: b.x - r.x, y: b.y - r.y, w: b.width, h: b.height };
    };
    const before = await rel();
    // 版 2：帯の上に、段落を 1 つ足す（帯は、下へ動く）
    const v2 = COLORS.replace('<div id="band">', '<p id="note">帯の前に足した段落です。</p><div id="band">');
    await app.apply({ revisions: [{ page: 'root', html: v2 }], replies: [] }, { topic: 'pg' });
    await expect(page.locator('#top-title')).toBeVisible();
    await expect(u.bno).toHaveText(['1']);
    await expect
      .poll(async () => (await frameRect(page, '#red')).y, { timeout: 15_000 })
      .toBeGreaterThan(redBefore.y + 20);
    await page.waitForTimeout(800);
    const after = await rel();
    within(after.y, before.y, 3, '枠の上（基準の箱からの位置）');
    within(after.x, before.x, 2, '枠の左（基準の箱からの位置）');
    within(after.w, before.w, 2, '枠の幅');
    within(after.h, before.h, 2, '枠の高さ');
  });

  test('巨大なページ（要素 6000 個）：範囲と重なる所だけを複製するので、画像になる（3000 超でも失敗しない）。画素が、目印の色', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, BIG, 'big', '長い');
    const u = ui(page);
    const t = await frameRect(page, '#target');
    const t0 = Date.now();
    await dragRegion(page, { x: t.x + 10, y: t.y + 10, w: 240, h: 40 });
    await expect(u.composer).toBeVisible();
    await expect(u.composer.locator('.thumb img')).toHaveCount(1, { timeout: 10_000 });
    console.log(`巨大なページの範囲の画像：${Date.now() - t0}ms`);
    await fillAndAdd(page, '目印の範囲');
    const { item, msg } = await sendAndPull(page, app, 'big');
    expect(item.anchor.sel).toBe('div#target');
    const png = readPng(fs.readFileSync(msg.images[0]));
    expect(near(png.pixel(4, 4), [124, 58, 237]), `地は目印の色 #7c3aed：${png.pixel(4, 4)}`).toBe(true);
  });

  test('画像にできない範囲（範囲に重なる要素が 3000 を超える）：トーストで知らせ、位置だけでコメントできる（画像なし・imageFromFrame なし）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, DENSE, 'dn', '密');
    const u = ui(page);
    const grid = await frameRect(page, '#grid');
    await dragRegion(page, {
      x: grid.x + 4,
      y: grid.y + 4,
      w: Math.min(grid.w, 300) - 8,
      h: Math.min(grid.h, 120) - 8,
    });
    await expect(u.composer).toBeVisible();
    await expect(u.toast).toContainText('画像を作れませんでした', { timeout: 10_000 });
    await expect(u.composer.locator('.thumb img')).toHaveCount(0);
    await expect(u.composer).not.toContainText('枠の画像は、枠自身が作ったもの');
    await fillAndAdd(page, '位置だけのコメント');
    const { item, msg } = await sendAndPull(page, app, 'dn');
    expect(item.anchor.region).toBeTruthy();
    expect(item.anchor.sel).toBe('div#grid');
    expect(msg.images ?? []).toHaveLength(0);
    expect(msg.frameMeta?.imageFromFrame).toBeUndefined();
  });

  test('入力中の範囲の枠を、ハンドルでドラッグして調整：基準を問い直し、比率・画像が、新しい範囲になる', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    const band = await frameRect(page, '#band');
    await dragRegion(page, { x: band.x + 20, y: band.y + 20, w: 200, h: 60 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    const pending = u.badges.locator('.regionbox.pending');
    const pb = await box(pending);
    // 右下の角（.rh-se）を、右へ 150px・下へ 20px
    const handle = pending.locator('.rh-se');
    const hb = await box(handle);
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 80, hb.y + hb.height / 2 + 10, { steps: 4 });
    await page.mouse.move(hb.x + hb.width / 2 + 150, hb.y + hb.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    await settled(page);
    await expect(u.composer.locator('.thumb img')).toHaveCount(1);
    const nb = await box(u.badges.locator('.regionbox.pending'));
    within(nb.width, pb.width + 150, 3, '広げた枠の幅');
    within(nb.height, pb.height + 20, 3, '広げた枠の高さ');
    await fillAndAdd(page, '広げた範囲');
    const { item, msg } = await sendAndPull(page, app);
    within(item.anchor.region.w, (200 + 150) / 300, 0.03, '比率 w');
    const png = readPng(fs.readFileSync(msg.images[0]));
    within(png.width, (200 + 150) * 2, 6, '画像の幅（広げた範囲）');
    expect(msg.images).toHaveLength(1); // 古い範囲の画像は、外れている
  });

  test('範囲を選ぶ間：枠の中を押したあとでも、Esc で、やめる（枠の中の選択・クリックは、範囲の重ねが受ける）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    // 枠の中を押す（フォーカスが、枠に移る）
    const red = await toScreen(page, await frameRect(page, '#red'));
    await page.mouse.click(red.x + 20, red.y + 20);
    await u.regbtn.click();
    await expect(u.regsel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(u.regsel).toBeHidden();
    await expect(u.composer).toHaveCount(0);
    // 範囲を選んでいる間のドラッグは、枠の中の文字を選ばない
    await u.regbtn.click();
    await dragBox(page, { x: red.x + 5, y: red.y + 5 }, { x: red.x + 120, y: red.y + 60 });
    await expect(u.composer).toBeVisible();
    expect(await innerFrame(page).evaluate(() => getSelection()?.toString() ?? '')).toBe('');
  });

  test('最新版でない版：「範囲を選ぶ」は出さない（コメントは最新版にだけ付けられる）', async ({ page, app }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    await expect(u.regbtn).toBeVisible();
    await app.apply(
      { revisions: [{ page: 'root', html: COLORS.replace('色の見本', '色の見本 2') }], replies: [] },
      { topic: 'pg' },
    );
    await expect(page.locator('#docbar select'))
      .toHaveValue('2', { timeout: 15_000 })
      .catch(() => {});
    await page.locator('#docbar select').selectOption('1');
    await articleFrame(page).waitFor();
    await expect(u.regbtn).toBeHidden();
    await page.locator('#docbar select').selectOption('2');
    await expect(u.regbtn).toBeVisible();
  });

  test('印を隠す（F56）：保存済みの範囲の枠・番号の丸が消え、戻すと、元に戻る', async ({ page, app }) => {
    await openHtml(page, app, COLORS);
    const u = ui(page);
    const band = await frameRect(page, '#band');
    await dragRegion(page, { x: band.x + 20, y: band.y + 20, w: 200, h: 60 });
    await expect(u.composer).toBeVisible();
    await settled(page);
    await fillAndAdd(page, '帯');
    await expect(u.badges.locator('.regionbox:not(.pending)')).toHaveCount(1);
    await page.locator('#marks-toggle').click();
    await expect(u.badges.locator('.regionbox')).toHaveCount(0);
    await expect(u.bno).toHaveCount(0);
    await page.locator('#marks-toggle').click();
    await expect(u.badges.locator('.regionbox:not(.pending)')).toHaveCount(1);
    await expect(u.bno).toHaveText(['1']);
  });

  test('敵意のある枠：偽の probed・snapshot・located を送り続けても、画面は壊れず、偽の入力欄ができない。範囲を選ぶと、偽の probed（目印が合わないブロック）は捨てられ、本物の橋の答えで基準が決まる。偽の画像（読めない PNG）は、位置だけのコメントになる', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, HOSTILE, 'ho', '敵意');
    const u = ui(page);
    await page.waitForTimeout(600); // 偽のメッセージが、何度も届く
    await expect(u.composer).toHaveCount(0);
    await expect(u.toast).toBeHidden();
    const red = await frameRect(page, '#red');
    await dragRegion(page, { x: red.x + 5, y: red.y + 5, w: 100, h: 60 });
    await expect(u.composer).toBeVisible();
    await expect(u.toast).toContainText('画像を作れませんでした'); // 偽の画像は、画像として読めない
    await expect(u.composer.locator('.thumb img')).toHaveCount(0);
    await expect(u.composer).not.toContainText('枠の画像は、枠自身が作ったもの');
    await fillAndAdd(page, '偽の応答があっても、基準は赤の箱');
    const { item, msg } = await sendAndPull(page, app, 'ho');
    expect(item.anchor.sel).toBe('div#red'); // 偽の基準（見出し f0・巨大な矩形）ではない
    expect(item.anchor.region.w).toBeLessThan(1);
    expect(msg.images ?? []).toHaveLength(0);
    expect(app.external).toEqual([]);
  });
});

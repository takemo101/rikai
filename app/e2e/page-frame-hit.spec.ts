// 完全な HTML のページの、枠の中の操作（B4）：①枠の中の、範囲・要素の枠の上のホバー・クリック（橋が、親の教えた矩形とポインターを照らす）②固定した枠（`100vh`・`pin`）の中の「範囲を選ぶ」
// ③固定した枠での「本文で見る」（`scrollToCand`）④上のバー（固定）のボタンへ Tab で移っても、本文が跳ねない・枠の中の要素へ Tab で移っても、バーの下に隠れない⑤狭い窓で、バッジの「+N」のポップアップが、固定のバーの下に潜らない。
// 実際の Chrome・本物の隔離した枠・本物のマウス・キー。資料・コメントは、作り物。
import fs from 'node:fs';
import type { Frame, Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { readPng } from './png';
import { box, clickAtUntilPicked, dragBox, fillAndAdd, settled, submitAll, ui } from './ui';

const SHOTS = process.env.RIKAI_SHOTS ?? '/tmp/PageFrameHit-shots';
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

const within = (got: number, want: number, tol: number, what: string): void => {
  expect(Math.abs(got - want), `${what}：${got} と ${want}`).toBeLessThanOrEqual(tol);
};

/** 4 つの節（それぞれ `height: 100vh`）。各節：見出し `#h<n>`・文 `#p<n>`（`texts[n-1]`） */
const slidesVh = (texts: readonly string[]): string =>
  [
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>全画面のスライド</title>',
    '<style>*{box-sizing:border-box}body{margin:0;font:16px/1.7 sans-serif;background:var(--color-bg);color:var(--color-ink)}',
    '.slide{height:100vh;min-height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;padding:0 8vw;text-align:center}',
    '.slide:nth-child(even){background:var(--color-surface)}h1{font-size:40px;margin:0}</style></head><body>',
    ...texts.map(
      (t, i) =>
        `<section class="slide" id="s${i + 1}"><h1 id="h${i + 1}">全画面 ${i + 1}</h1><p id="p${i + 1}">${t}</p></section>`,
    ),
    '</body></html>',
  ].join('\n');
const PLAIN = [1, 2, 3, 4].map((n) => `第 ${n} 節の本文です。`);

async function openHtml(page: Page, app: RikaiApp, html: string, slug = 'pg', title = '図解'): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', title], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText(title);
  await articleFrame(page).waitFor();
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/);
  await page.waitForTimeout(900);
}

/** 枠の座標 → 画面の座標（枠の左上 ＋ 座標 × 縮小率） */
async function toScreen(page: Page, r: Rc): Promise<Rc> {
  const fb = await articleFrame(page).boundingBox();
  if (!fb) throw new Error('枠が見えません');
  const w = await articleFrame(page).evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  const k = w ? fb.width / w : 1;
  return { x: fb.x + r.x * k, y: fb.y + r.y * k, w: r.w * k, h: r.h * k };
}

async function frameRect(page: Page, sel: string): Promise<Rc> {
  const r = await innerFrame(page).evaluate((s) => {
    const e = document.querySelector(s)?.getBoundingClientRect();
    return e ? { x: e.left, y: e.top, w: e.width, h: e.height } : null;
  }, sel);
  if (!r) throw new Error(`枠の中に ${sel} がありません`);
  return r;
}

/** 固定した枠（`data-fit`）になるまで待つ */
async function fitted(page: Page): Promise<void> {
  await expect(articleFrame(page)).toHaveAttribute('data-fit', 'window', { timeout: 8000 });
  await page.waitForTimeout(500);
}

/** 枠の中を、本物のホイールで、窓の高さの `screens` 倍だけスクロールする */
async function wheelFrame(page: Page, screens: number): Promise<void> {
  const b = await articleFrame(page).boundingBox();
  if (!b) throw new Error('枠が見えません');
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, screens * b.height);
  await page.waitForTimeout(700);
}

const frameScrollY = (page: Page): Promise<number> => innerFrame(page).evaluate(() => Math.round(scrollY));

/** 本物のマウスで、枠の中の文字をドラッグして選ぶ */
async function dragText(page: Page, needle: string): Promise<void> {
  await innerFrame(page).evaluate(() => getSelection()?.removeAllRanges());
  await page.waitForTimeout(350);
  const rs = await innerFrame(page).evaluate((n) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = w.nextNode(); node; node = w.nextNode()) {
      const at = (node.nodeValue ?? '').indexOf(n);
      if (at < 0) continue;
      const r = document.createRange();
      r.setStart(node, at);
      r.setEnd(node, at + n.length);
      return [...r.getClientRects()].map((q) => ({ x: q.left, y: q.top, w: q.width, h: q.height }));
    }
    return null;
  }, needle);
  if (!rs?.length) throw new Error('枠の中に、その文字がありません');
  const f = rs[0] as Rc;
  const l = rs[rs.length - 1] as Rc;
  const a = await toScreen(page, f);
  const z = await toScreen(page, l);
  const y = a.y + a.h / 2;
  await page.mouse.move(a.x + 1, y);
  await page.mouse.down();
  await page.mouse.move((a.x + z.x + z.w) / 2, y, { steps: 4 });
  await page.mouse.move(z.x + z.w - 1, y, { steps: 4 });
  await page.mouse.up();
}

// ---- ②③ 固定した枠（100vh の循環）で、範囲を選ぶ・本文で見る ----

test.describe('固定した枠（100vh）の中の範囲・候補', () => {
  test.use({ viewport: { width: 1360, height: 900 } });

  test('枠の中をスクロールしてから「範囲を選ぶ」：入力欄・送信 → anchor.rect・画像・範囲の枠・番号の丸の位置（2px 以内）。枠の中を動かすと、枠と丸は追従する', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, slidesVh(PLAIN), 'vh', '全画面');
    await fitted(page);
    await wheelFrame(page, 2); // スライド 3
    expect(await frameScrollY(page)).toBeGreaterThan(500);
    const u = ui(page);
    const h3 = await frameRect(page, '#h3');
    const s = await toScreen(page, h3);
    // 見出し「全画面 3」を含む範囲（左上から 8px 外側・見出しの 3 倍の幅）
    const a = { x: s.x - 8, y: s.y - 8 };
    const b = { x: s.x + s.w + 8, y: s.y + s.h + 8 };
    await u.regbtn.click();
    await dragBox(page, a, b);
    await expect(u.composer).toBeVisible();
    await settled(page);
    await expect(u.composer.locator('.thumb img')).toHaveCount(1); // 範囲の画像（枠が撮った）
    await expect(u.bno).toHaveText(['新']);
    const pending = u.badges.locator('.regionbox.pending');
    const pb = await box(pending);
    within(pb.x, a.x, 2, '入力中の枠の左');
    within(pb.y, a.y, 2, '入力中の枠の上');
    within(pb.width, b.x - a.x, 2, '入力中の枠の幅');
    within(pb.height, b.y - a.y, 2, '入力中の枠の高さ');
    await fillAndAdd(page, 'この見出しの範囲');
    await expect(u.bno).toHaveText(['1']);
    const placed = u.badges.locator('.regionbox:not(.pending)');
    await expect(placed).toHaveCount(1);
    const rb = await box(placed);
    within(rb.x, a.x, 2, '置いた枠の左');
    within(rb.y, a.y, 2, '置いた枠の上');
    within(rb.width, b.x - a.x, 2, '置いた枠の幅');
    within(rb.height, b.y - a.y, 2, '置いた枠の高さ');
    const nb = await box(u.bno.first());
    within(nb.y + nb.height / 2, rb.y, 18, '丸の高さ');
    await page.screenshot({ path: `${SHOTS}/vh-region-placed.png` });
    await submitAll(page);
    const r = await app.nextRound('vh');
    const msg = r.items[0].new[0];
    const anchor = r.items[0].anchor;
    expect(anchor.rect ?? anchor.region, 'rect が、poll に届く').toBeTruthy();
    expect(msg.images, '範囲の画像').toHaveLength(1);
    const png = readPng(fs.readFileSync(msg.images[0]));
    within(png.width, (b.x - a.x) * 2, 6, '画像の幅');
    // 枠の中を、スライド 1 へ戻す：範囲の枠・丸は、出さない（見えない所を指さない）。スライド 3 へ戻すと、追従して戻る
    await innerFrame(page).evaluate(() => document.getElementById('s1')?.scrollIntoView());
    await expect(placed).toHaveCount(0, { timeout: 5000 });
    await expect(u.bno).toHaveCount(0, { timeout: 5000 });
    await innerFrame(page).evaluate(() => document.getElementById('s3')?.scrollIntoView());
    await expect(placed).toHaveCount(1, { timeout: 5000 });
    await page.waitForTimeout(400);
    const rb2 = await box(placed);
    const h3b = await toScreen(page, await frameRect(page, '#h3'));
    within(rb2.x, h3b.x - 8, 2, '戻ったあとの枠の左');
    within(rb2.y, h3b.y - 8, 2, '戻ったあとの枠の上');
  });

  test('要確認の「本文で見る」：枠の中がスクロールして、候補の強調が見える（固定した枠）', async ({ page, app }) => {
    const FULL = '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。';
    const REVIEW = '認証ミドルウェアは、リクエストのトークンを確認してから、ハンドラーへ渡す。';
    await app.open(page);
    await openHtml(
      page,
      app,
      slidesVh(['一つ目の節です。', '二つ目の節です。', FULL, '四つ目の節です。']),
      'vh',
      '全画面',
    );
    await fitted(page);
    await wheelFrame(page, 2);
    const u = ui(page);
    await dragText(page, FULL);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await fillAndAdd(page, 'この文について');
    await submitAll(page);
    await expect(u.bno).toHaveCount(1);
    // 新しい版：文を、確信が足りない形に直す（要確認）。候補は、4 枚目の節に移す
    const v2 = slidesVh(['一つ目の節です。', '二つ目の節です。', '三つ目は、別の内容です。', REVIEW]);
    await app.apply({ revisions: [{ page: 'root', html: v2 }] }, { topic: 'vh' });
    await expect(page.locator('#docbar')).toContainText('v2');
    await expect(page.locator('.follow-note.review')).toBeVisible({ timeout: 15_000 });
    await fitted(page);
    await innerFrame(page).evaluate(() => scrollTo(0, 0)); // 候補（スライド 4）が、見えない所にいる
    await page.waitForTimeout(500);
    expect(await frameScrollY(page)).toBe(0);
    await page.locator('.follow-note.review button', { hasText: '本文で見る' }).first().click();
    await expect
      .poll(() => innerFrame(page).evaluate(() => CSS.highlights.get('rk-cand')?.size ?? 0), { timeout: 5000 })
      .toBe(1);
    // 枠の中が、候補の節までスクロールして、候補の文が、枠の見える範囲に入る（4 秒で消えるまでの間）
    await expect
      .poll(() => frameScrollY(page), { timeout: 3000, message: '枠の中がスクロールした' })
      .toBeGreaterThan(1000);
    await page.waitForTimeout(800); // なめらかなスクロールの終わり
    const p4 = await frameRect(page, '#p4');
    const h = await innerFrame(page).evaluate(() => innerHeight);
    expect(p4.y, '候補の文が、枠の見える範囲の中').toBeGreaterThan(0);
    expect(p4.y + p4.h).toBeLessThan(h);
    await page.screenshot({ path: `${SHOTS}/vh-cand.png` });
    expect(await page.locator('#docscroll').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1); // 本文の容器は、動かない
  });
});

// ---- ④ 上の固定のバーへ Tab で移る・枠の中の要素へ Tab で移る ----

/** 長いページ：リンクが、100px おきに 30 個（`#l0`〜`#l29`）。先頭に見出し */
const LINKS = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>リンクの列</title>',
  '<style>body{margin:0;padding:16px;font:16px/1.6 sans-serif;background:var(--color-bg);color:var(--color-ink)}a{display:block;height:100px;line-height:100px}</style></head><body>',
  '<h1 id="top">リンクの列</h1>',
  ...Array.from({ length: 30 }, (_, i) => `<a id="l${i}" href="#l${i}">リンク ${i}</a>`),
  '</body></html>',
].join('\n');

test.describe('Tab で移ったとき、固定のバー・枠の中の要素の位置', () => {
  test.use({ viewport: { width: 1360, height: 900 } });

  test('上のバーのボタンへ、Tab・Shift+Tab で移っても、本文は跳ねない（スクロールの量が変わらない）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, LINKS, 'lk', 'リンク');
    const sc = page.locator('#docscroll');
    await sc.evaluate((e) => {
      e.scrollTop = 800;
    });
    await page.waitForTimeout(300);
    const buttons = page.locator('#article .pagebar button');
    const n = await buttons.count();
    expect(n).toBeGreaterThan(5);
    await buttons.first().focus();
    await page.keyboard.press('Shift+Tab'); // バーの手前
    const names: string[] = [];
    // 前へ：バーの手前 → ボタン 1 つめ … 最後（要素を選ぶ）。1 回ごとに、スクロールの量を測る
    for (let i = 0; i < n; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(120);
      expect(await sc.evaluate((e) => Math.round(e.scrollTop)), `Tab ${i + 1} 回目`).toBe(800);
      names.push(await page.evaluate(() => (document.activeElement as HTMLElement).getAttribute('aria-label') ?? ''));
    }
    expect(names.at(-1)).toContain('要素を選ぶ');
    // 後ろへ：枠の中の要素から、バーへ戻る
    await page.keyboard.press('Tab'); // 枠の中の最初のリンクへ（バーの下）
    await page.waitForTimeout(200);
    const top = await sc.evaluate((e) => Math.round(e.scrollTop));
    await page.keyboard.press('Shift+Tab'); // 要素を選ぶへ戻る
    await page.waitForTimeout(200);
    expect(await sc.evaluate((e) => Math.round(e.scrollTop)), '枠の中からバーへ戻っても、跳ねない').toBe(top);
  });

  test('枠の中の要素へ Tab・Shift+Tab で移ったとき、固定のバーの下に隠れない（要素の上端が、バーの下端より下）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, LINKS, 'lk', 'リンク');
    const sc = page.locator('#docscroll');
    await innerFrame(page).evaluate(() => (document.getElementById('l10') as HTMLElement).focus());
    await sc.evaluate((e) => {
      e.scrollTop = 1500;
    });
    await page.waitForTimeout(300);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab'); // 上へ（要素が、見える範囲の上へ出る）
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const bar = document.querySelector('#article .pagebar') as HTMLElement;
        return {
          bar: bar.getBoundingClientRect().bottom,
          fr: (document.querySelector('#article iframe') as HTMLElement).getBoundingClientRect().top,
        };
      });
      const inner = await innerFrame(page).evaluate(() => {
        const a = document.activeElement as HTMLElement;
        return { id: a.id, top: a.getBoundingClientRect().top };
      });
      expect(m.fr + inner.top, `${inner.id} の上端が、バーの下端（${Math.round(m.bar)}）より下`).toBeGreaterThanOrEqual(
        m.bar - 1,
      );
    }
    await page.screenshot({ path: `${SHOTS}/tab-backward.png` });
    // 下へ（Tab）：見える範囲の下の端へ
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const sc = document.getElementById('docscroll') as HTMLElement;
        const bar = document.querySelector('#article .pagebar') as HTMLElement;
        return {
          bar: bar.getBoundingClientRect().bottom,
          bottom: sc.getBoundingClientRect().top + sc.clientHeight,
          fr: (document.querySelector('#article iframe') as HTMLElement).getBoundingClientRect().top,
        };
      });
      const inner = await innerFrame(page).evaluate(() => {
        const a = document.activeElement as HTMLElement;
        const r = a.getBoundingClientRect();
        return { id: a.id, top: r.top, bottom: r.bottom };
      });
      expect(m.fr + inner.top, `${inner.id}（前へ）の上端が、バーの下`).toBeGreaterThanOrEqual(m.bar - 1);
      expect(m.fr + inner.bottom, `${inner.id}（前へ）の下端が、容器の中`).toBeLessThanOrEqual(m.bottom + 1);
    }
  });
});

// ---- ⑤ 狭い窓：バッジの「+N」のポップアップが、固定のバーの下に潜らない ----

/** 長い余白の中に、1 行の文（`#row`）。同じ行に、コメントを何件も付けて、番号の丸を「+N」にまとめる */
const ROW = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>行</title>',
  '<style>body{margin:0;padding:16px;font:16px/1.7 sans-serif;background:var(--color-bg);color:var(--color-ink)}.gap{height:900px}</style></head><body>',
  '<h1 id="top">行の見本</h1><div class="gap"></div>',
  '<p id="row">甲乙丙丁戊己庚辛壬癸子丑</p>',
  '<div class="gap"></div><p id="end">終わり</p></body></html>',
].join('\n');
/** 同じ語に、6 件付ける（同じ行の番号の丸が、「+N」にまとまる）。375px の窓は、右のパネルが幅を取り、本文の列が狭くて折り返すので、同じ行にするには、同じ語に重ねる */
const WORDS = Array.from({ length: 6 }, () => '甲乙');

/** 行（`#row`）を、容器の見える範囲（バーの下〜下端）の、上の端・中ほど・下の端へ動かす */
async function placeRow(page: Page, at: 'top' | 'mid' | 'bottom'): Promise<void> {
  const row = await frameRect(page, '#row');
  await page.locator('#docscroll').evaluate(
    (e, args) => {
      const fr = (document.querySelector('#article iframe') as HTMLElement).getBoundingClientRect();
      const bar = (document.querySelector('#article .pagebar') as HTMLElement).getBoundingClientRect();
      const sr = e.getBoundingClientRect();
      const want =
        args.at === 'top' ? bar.bottom + 6 : args.at === 'mid' ? (bar.bottom + sr.bottom) / 2 : sr.bottom - 30;
      e.scrollTop += fr.top + args.row - want;
    },
    { at, row: row.y },
  );
  await page.waitForTimeout(500);
}

for (const [w, h] of [
  [760, 700],
  [375, 700],
  [375, 480],
] as const) {
  test(`${w}x${h}：「+N」のポップアップは、固定のバーの下に潜らない（どの位置の行でも）`, async ({ page, app }) => {
    await page.setViewportSize({ width: w, height: h });
    await app.open(page);
    await openHtml(page, app, ROW, 'row', '行');
    const u = ui(page);
    for (const [i, word] of WORDS.entries()) {
      await placeRow(page, 'mid');
      await dragText(page, word);
      await expect(u.actbar).toBeVisible();
      await u.actComment.click();
      await fillAndAdd(page, `指摘 ${i + 1}`);
    }
    await expect(page.locator('#badges .bno-more')).toHaveCount(1, { timeout: 8000 });
    // 行を、容器の見える範囲の、上の端・中ほど・下の端に置いて、「+N」に触れる
    const checked: string[] = [];
    for (const at of ['top', 'mid', 'bottom'] as const) {
      await placeRow(page, at);
      const more = page.locator('#badges .bno-more');
      if (!(await more.isVisible())) continue;
      await more.hover();
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const bar = (document.querySelector('#article .pagebar') as HTMLElement).getBoundingClientRect();
        const pop = document.querySelector('#badges .bno-pop') as HTMLElement;
        const r = pop.getBoundingClientRect();
        const sc = document.getElementById('docscroll') as HTMLElement;
        const sr = sc.getBoundingClientRect();
        return {
          barTop: bar.top,
          barBottom: bar.bottom,
          top: r.top,
          bottom: r.bottom,
          scBottom: sr.top + sc.clientHeight,
          shown: getComputedStyle(pop).display !== 'none' && r.height > 0,
        };
      });
      if (!m.shown) continue;
      checked.push(at);
      await page.screenshot({ path: `${SHOTS}/pop-${w}x${h}-${at}.png` });
      expect(
        m.top,
        `${at}：ポップアップの上端が、バーの下端（${Math.round(m.barBottom)}）より下`,
      ).toBeGreaterThanOrEqual(m.barBottom - 1);
      expect(m.bottom, `${at}：ポップアップの下端が、容器の中`).toBeLessThanOrEqual(m.scBottom + 1);
    }
    expect(checked.length, '少なくとも 1 か所で測れた').toBeGreaterThan(0);
  });
}

// ---- ① 枠の中の、要素の外枠・範囲の枠の上のホバー・クリック ----

/** 要素のコメントの対象（`#box`：ボタンと文を含む箱）・文のコメント（`#txt`・箱の中の `#inner`）・範囲のコメント（`#red`）。ボタンは、押すと数が増える（枠の中の操作を、止めない確認） */
const HIT = [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>ホバー</title>',
  '<style>body{margin:0;padding:16px;font:16px/1.7 sans-serif;background:var(--color-bg);color:var(--color-ink)}',
  '#box{width:420px;height:150px;border:1px solid #888;padding:12px;margin:0 0 24px}#inner{margin:8px 0 0}#txt{margin:0 0 24px}',
  '#red{width:300px;height:120px;background:#e11d48;color:#fff}</style></head><body>',
  '<h1 id="top">枠の中のホバー</h1>',
  '<div id="box">要素の対象です。<button id="go" type="button">試す</button> <span id="count">0</span><p id="inner">箱の中の文です。</p></div>',
  '<p id="txt">文のコメントの対象です。</p>',
  '<div id="red">赤</div>',
  '<script>var n=0;document.getElementById("go").addEventListener("click",function(){n++;document.getElementById("count").textContent=String(n);});</script>',
  '</body></html>',
].join('\n');

/** 枠の中の要素の矩形（画面の座標） */
const screenRect = async (page: Page, sel: string): Promise<Rc> => toScreen(page, await frameRect(page, sel));

interface HitCards {
  elem: Locator;
  text: Locator;
  inner: Locator;
  region: Locator;
}

/** 4 つのコメントを付ける：要素（`#box`）・文 2 つ・範囲（`#red`）。カードは、本文で見分ける */
async function commentAll(page: Page): Promise<HitCards> {
  const u = ui(page);
  await page.locator('#article .pagebar button[data-pick]').click();
  await expect(page.locator('#article .pagebar button[data-pick]')).toHaveAttribute('aria-pressed', 'true');
  await clickAtUntilPicked(
    page,
    async () => {
      const b = await screenRect(page, '#box');
      return { x: b.x + b.w - 10, y: b.y + b.h - 10 }; // 箱の右下の余白（箱だけに当たる：文・ボタンの外）
    },
    u.composer,
  );
  await fillAndAdd(page, '要素のコメント');
  for (const [needle, text] of [
    ['文のコメントの対象です。', '文のコメント'],
    ['箱の中の文です。', '箱の中の文のコメント'],
  ] as const) {
    await dragText(page, needle);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await fillAndAdd(page, text);
  }
  const red = await screenRect(page, '#red');
  await u.regbtn.click();
  await dragBox(page, { x: red.x + 20, y: red.y + 20 }, { x: red.x + 200, y: red.y + 90 });
  await expect(u.composer).toBeVisible();
  await settled(page);
  await fillAndAdd(page, '範囲のコメント');
  await expect(u.bno).toHaveCount(4);
  await page.waitForTimeout(600);
  const card = (t: string): Locator => u.threads.filter({ has: page.locator('.msg.user', { hasText: t }) });
  return {
    elem: card('要素のコメント'),
    text: card('文のコメント').filter({ hasNotText: '箱の中の' }),
    inner: card('箱の中の文のコメント'),
    region: card('範囲のコメント'),
  };
}

test.describe('枠の中の、範囲・要素の外枠の上のホバー・クリック', () => {
  test.use({ viewport: { width: 1360, height: 900 } });

  test('外枠・範囲の枠の上にマウスを置くとカードが光り、押すとカードが選ばれる。文の強調が優先。枠の外へ出ると消える。ボタンの操作は止めない。F56（印を隠す）の間は、働かない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtml(page, app, HIT, 'ht', 'ホバー');
    const cards = await commentAll(page);
    const linked = (c: Locator): Promise<boolean> => c.evaluate((e) => e.classList.contains('linked'));
    const onlyLinked = async (want: Locator | null): Promise<void> => {
      for (const [name, c] of Object.entries(cards))
        await expect.poll(() => linked(c), { message: name, timeout: 4000 }).toBe(c === want);
    };
    const move = async (x: number, y: number): Promise<void> => {
      await page.mouse.move(x - 40, y - 40);
      await page.mouse.move(x, y, { steps: 3 });
    };
    const box1 = await screenRect(page, '#box');
    const red = await screenRect(page, '#red');
    const inner = await screenRect(page, '#inner');
    const txt = await screenRect(page, '#txt');
    const empty = { x: box1.x + box1.w - 10, y: box1.y + box1.h - 10 }; // 箱の右下の余白
    // ホバー：要素の外枠（箱の余白）→ 要素のカード
    await move(empty.x, empty.y);
    await onlyLinked(cards.elem);
    // 範囲の枠（赤の箱の中・範囲の内側）→ 範囲のカード
    await move(red.x + 100, red.y + 50);
    await onlyLinked(cards.region);
    await page.screenshot({ path: `${SHOTS}/hit-region-hover.png` });
    // 範囲の外（赤の箱の、範囲に入らない右端）→ 光らない
    await move(red.x + 280, red.y + 105);
    await onlyLinked(null);
    // 箱の中の文（文の強調）→ 文のカード（要素の外枠より、文が優先）
    await move(inner.x + 20, inner.y + inner.h / 2);
    await onlyLinked(cards.inner);
    // 文（箱の外）
    await move(txt.x + 20, txt.y + txt.h / 2);
    await onlyLinked(cards.text);
    // 何もない所（枠の中の余白）→ 光らない
    const fb = await box(articleFrame(page));
    await move(fb.x + fb.width - 30, box1.y + 20); // 枠の右端の余白（右のパネルの上ではない）
    await onlyLinked(null);
    await page.screenshot({ path: `${SHOTS}/hit-hover.png` });

    // クリック：選ぶ（カードが active）。選んだ強調・外枠が出る
    const active = async (c: Locator): Promise<void> => {
      await expect(c).toHaveClass(/\bactive\b/, { timeout: 4000 });
      await page.waitForTimeout(200); // 続けて押す間隔（橋は、130ms に 1 回まで）
    };
    await move(empty.x, empty.y);
    await page.mouse.down();
    await page.mouse.up();
    await active(cards.elem);
    await move(red.x + 100, red.y + 50);
    await page.mouse.down();
    await page.mouse.up();
    await active(cards.region);
    await expect(cards.elem).not.toHaveClass(/\bactive\b/);
    await move(inner.x + 20, inner.y + inner.h / 2);
    await page.mouse.down();
    await page.mouse.up();
    await active(cards.inner);
    await page.screenshot({ path: `${SHOTS}/hit-click.png` });

    // 枠の中のボタン（要素の外枠の中）は、押せる：枠の中の操作を、止めない。カードも選ばれる（要素）
    const go = await screenRect(page, '#go');
    await move(go.x + go.w / 2, go.y + go.h / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(innerFrame(page).locator('#count')).toHaveText('1');
    await active(cards.elem);

    // F56：印を隠している間は、ホバーもクリックも、働かない（押して選んだカードは、そのまま）
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body')).toHaveClass(/hide-marks/);
    await page.waitForTimeout(400);
    await move(red.x + 100, red.y + 50);
    await page.waitForTimeout(400);
    await onlyLinked(null);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
    await active(cards.elem); // 範囲のカードへは、移らない
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body')).not.toHaveClass(/hide-marks/);
    await page.waitForTimeout(600);
    await move(red.x + 100, red.y + 50);
    await onlyLinked(cards.region); // 戻すと、また働く
  });
});

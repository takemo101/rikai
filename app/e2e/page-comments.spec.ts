// 完全な HTML のページ（`rikai new --html`）の、**文字列のコメント**（S3）。実際の Chrome・本物の隔離した枠で、**本物のマウス（ドラッグ）**で文を選ぶ。資料は、作り物（`page-samples.ts`：説明ページ・スライド・タブ）。
// 確かめること：文を選ぶと「コメント」が選択の近く（±数 px）に出る→書いて送る→`poll` に `quote`・`prefix`・`suffix`・`where`・強調（枠の中：`CSS.highlights`・画素・AA）・番号の丸（強調の矩形に重なる：2px 以内）・
// 右のカード（押す→枠の中の文へスクロール・触れる→文が光る・強調を押す→カードが選ばれる）・密度ストリップ・関連の線・F56（印を隠す）・ライト／ダーク・1360／760・縮小した枠・
// `CSS.highlights` がない枠（矩形の重ね）・隠れた文字（タブ）・`apply` の新しい版・**偽の選択を、利用者の操作なしに枠が送っても、バーが出ない**。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Frame, Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { EXPLAINER, SLIDES, TABS } from './page-samples';
import { fillAndAdd, selectCard, submitAll, ui } from './ui';

const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const innerFrame = (page: Page): Frame => {
  const f = page.frames().find((x) => /\/appframe\//.test(x.url()));
  if (!f) throw new Error('枠がありません');
  return f;
};

/** 枠の座標 → 画面（viewport）の座標を変える道具：枠の左上 ＋ 座標 × 縮小率（幅の切り替え・ズーム） */
async function frameBox(page: Page): Promise<{ x: number; y: number; k: number }> {
  const loc = articleFrame(page);
  const b = await loc.boundingBox();
  if (!b) throw new Error('枠が見えません');
  const w = await loc.evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  return { x: b.x, y: b.y, k: w ? b.width / w : 1 };
}

interface PageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 枠の中の文字（1 つのテキストノードの中）の、行ごとの矩形（画面の座標）。`scroll`：先に、見える所へ動かす */
async function textRects(page: Page, needle: string, scroll = true): Promise<PageRect[]> {
  const f = innerFrame(page);
  if (scroll) {
    await f.evaluate((n) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = w.nextNode(); node; node = w.nextNode()) {
        if ((node.nodeValue ?? '').includes(n)) {
          node.parentElement?.scrollIntoView({ block: 'center' });
          return;
        }
      }
    }, needle);
    await page.waitForTimeout(250);
  }
  const rs = await f.evaluate((n) => {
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
  if (!rs) throw new Error('枠の中に、その文字がありません（またはテキストノードをまたいでいます）');
  const o = await frameBox(page);
  return rs.map((r) => ({
    left: o.x + r.x * o.k,
    top: o.y + r.y * o.k,
    right: o.x + (r.x + r.w) * o.k,
    bottom: o.y + (r.y + r.h) * o.k,
  }));
}

/** 枠の中の選択を外す（選択の上でドラッグを始めると、文字の移動になる：新しく選ぶ前に外す。利用者が、文字のない所を押したのと同じ：橋は、選びが外れた〔none〕を親へ送る） */
async function clearFrameSelection(page: Page): Promise<void> {
  await innerFrame(page).evaluate(() => getSelection()?.removeAllRanges());
  await page.waitForTimeout(350);
}

/** 本物のマウスで、枠の中の文字をドラッグして選ぶ（最初の文字の左端 → 最後の文字の右端） */
async function dragInFrame(page: Page, needle: string): Promise<PageRect[]> {
  await clearFrameSelection(page);
  const rs = await textRects(page, needle);
  const first = rs[0] as PageRect;
  const last = rs[rs.length - 1] as PageRect;
  const y1 = (first.top + first.bottom) / 2;
  const y2 = (last.top + last.bottom) / 2;
  await page.mouse.move(first.left + 1, y1);
  await page.mouse.down();
  await page.mouse.move((first.left + last.right) / 2, y2, { steps: 4 });
  await page.mouse.move(last.right - 1, y2, { steps: 4 });
  await page.mouse.up();
  return rs;
}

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
  await page.waitForTimeout(700); // 文字の索引（page-doc）が届き、位置づけが済むまで
}

/** 文を選んで「コメント」→ 書いて追加（本物の画面の操作） */
async function addComment(page: Page, needle: string, text: string): Promise<PageRect[]> {
  const u = ui(page);
  const rs = await dragInFrame(page, needle);
  await expect(u.actbar).toBeVisible();
  await u.actComment.click();
  await expect(u.composer).toBeVisible();
  await fillAndAdd(page, text);
  return rs;
}

/** 枠の中の、`name` の強調の数（範囲の数）。強調がなければ 0。枠を作り直している間（新しい版へ移る）は、-1（待つ側が、読み直す） */
const highlightCount = async (page: Page, name: string): Promise<number> => {
  try {
    return await innerFrame(page).evaluate((n) => CSS.highlights.get(n)?.size ?? 0, name);
  } catch {
    return -1;
  }
};
/** 未解決の強調（追加したばかりのコメントは、選ばれている：`rk-active`） */
const liveCount = async (page: Page): Promise<number> => {
  const [a, b] = [await highlightCount(page, 'rk-live'), await highlightCount(page, 'rk-active')];
  return a < 0 || b < 0 ? -1 : a + b;
};
/** 枠の中の、`name` の強調の文字 */
const highlightTexts = (page: Page, name: string): Promise<string[]> =>
  innerFrame(page).evaluate(
    (n) => [...(CSS.highlights.get(n) ?? [])].map((r) => String((r as Range).toString())),
    name,
  );

/** PNG（8 ビット・RGB／RGBA・インターレースなし）の 1 画素 */
function pixelOf(png: Buffer, px: number, py: number): [number, number, number] {
  let off = 8;
  let w = 0;
  let h = 0;
  let bpp = 0;
  const idat: Buffer[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || (data[9] !== 6 && data[9] !== 2) || data[12] !== 0) throw new Error('PNG の形が想定外');
      bpp = data[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? (out[y * stride + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (out[(y - 1) * stride + x - bpp] ?? 0) : 0;
      let v = raw[y * (stride + 1) + 1 + x] ?? 0;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  const i = py * stride + px * bpp;
  return [out[i] ?? 0, out[i + 1] ?? 0, out[i + 2] ?? 0];
}
const rgb = (p: [number, number, number]): string => `rgb(${p[0]}, ${p[1]}, ${p[2]})`;

const SENTENCE = 'ヘッダーのトークンを検証して';
const FULL = '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。';
const LOWER = '切れたトークンは、不正なトークンと同じ扱いで、401 になる。';

test.describe('完全な HTML のページ：文字列のコメント', () => {
  test('文をドラッグで選ぶ → 「コメント」が選択の近くに出る → 書いて追加 → 強調・番号の丸・カード。強調と番号の丸が重なる。AI に送ると poll に届く', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await expect(u.actbar).toBeHidden();
    const rs = await dragInFrame(page, SENTENCE);
    await expect(u.actbar).toBeVisible();
    // 位置：本文の選択と同じ決め方（選択の右端 +24・上端 −38）。バーの右端・上端が、±数 px
    const bar = await u.actbar.boundingBox();
    const sel = { right: Math.max(...rs.map((r) => r.right)), top: Math.min(...rs.map((r) => r.top)) };
    expect(bar).not.toBeNull();
    expect(Math.abs((bar?.x ?? 0) + (bar?.width ?? 0) - (sel.right + 24))).toBeLessThanOrEqual(4);
    expect(Math.abs((bar?.y ?? 0) - (sel.top - 38))).toBeLessThanOrEqual(4);

    await u.actComment.click();
    await expect(u.composer).toBeVisible();
    await expect(u.composer).toContainText(SENTENCE); // 入力欄の引用
    await expect.poll(() => highlightCount(page, 'rk-pending')).toBe(1); // 入力中の対象は、枠の中で強調される
    await fillAndAdd(page, 'ここは、検証の順序が分かりません');
    await expect(u.threads).toHaveCount(1);

    // 強調（枠の中の CSS.highlights。枠の DOM は、書き換わらない）・番号の丸
    await expect.poll(() => liveCount(page)).toBe(1);
    await expect.poll(() => highlightCount(page, 'rk-pending')).toBe(0);
    expect(await innerFrame(page).evaluate(() => document.querySelectorAll('mark, [data-tid]').length)).toBe(0);
    await expect(u.bno).toHaveCount(1);
    // 番号の丸は、強調の行に重なる（縦の隙間が 2px 以内）
    const after = await textRects(page, SENTENCE, false);
    const badge = await u.bno.first().boundingBox();
    const r0 = after[0] as PageRect;
    expect((badge?.y ?? 0) <= r0.bottom + 2).toBe(true);
    expect((badge?.y ?? 0) + (badge?.height ?? 0) >= r0.top - 2).toBe(true);
    // 丸は、記事の左の余白（枠の左）にある
    expect((badge?.x ?? 0) + (badge?.width ?? 0)).toBeLessThanOrEqual(r0.left);

    await submitAll(page);
    const r = await app.poll('pg');
    const a = r.items[0].anchor;
    expect(a.quote).toBe(SENTENCE);
    expect(a.prefix.length).toBeGreaterThan(0);
    expect(a.suffix.length).toBeGreaterThan(0);
    expect(FULL).toContain(a.quote);
    expect(a.where?.lines?.[0]).toBeGreaterThan(0);
    // 保存したアンカー：始まりのブロック（枠の橋が計算した目印）。見える形の引用・前後の文脈
    const saved = JSON.parse(fs.readFileSync(path.join(app.root, '.rikai', 'pg', 'threads.json'), 'utf8'));
    expect(saved.threads[0].anchor).toMatchObject({ quote: SENTENCE, blockTag: '', blockText: '', label: '' });
    expect(saved.threads[0].anchor.blockId).toMatch(/^f\d+$/);
    expect(saved.threads[0].anchor.blockHash).toMatch(/^[0-9a-z]+$/);
  });

  test('偽の選択：資料の JS が作った選択も、橋を使わずに送った偽の selection も、利用者の操作なしには、バーを出さない', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    const f = innerFrame(page);
    // ① 資料の JS が、選択を作る（利用者の操作なし）：橋は、親へ送らない
    await f.evaluate((n) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = w.nextNode(); node; node = w.nextNode()) {
        const at = (node.nodeValue ?? '').indexOf(n);
        if (at < 0) continue;
        getSelection()?.setBaseAndExtent(node, at, node, at + n.length);
        return;
      }
    }, SENTENCE);
    await page.waitForTimeout(700);
    await expect(u.actbar).toBeHidden();
    // ② 検査に通る形の selection（先頭の文字。rev は、いまの文字の索引のものを、順に試す）を、橋を使わず、親へ送る：枠にフォーカスがない（利用者が、枠の中を操作していない）ので、バーは出ない
    const forge = (): Promise<void> =>
      f.evaluate(() => {
        for (let rev = 1; rev <= 6; rev++)
          parent.postMessage(
            {
              __rikai: 1,
              type: 'selection',
              rev,
              s: 0,
              e: 2,
              quote: '注文',
              prefix: '',
              suffix: '',
              blockId: '',
              blockHash: '',
              rect: { x: 0, y: 0, w: 10, h: 10 },
            },
            '*',
          );
      });
    await forge();
    await page.waitForTimeout(500);
    await expect(u.actbar).toBeHidden();
    await expect(u.composer).toHaveCount(0);
    // 対照：利用者が、枠の中を押した（フォーカスが枠に移る）あとは、同じ偽造が通る。**これが、既知の制約**（資料の JS が、利用者の操作のあとに、偽の選択を送る）：
    // 入力欄に、引用が見える。コメントになるのは、利用者が「コメント」を押し、文を書いて送ったときだけ
    const o = await frameBox(page);
    await page.mouse.click(o.x + 20, o.y + 20);
    await page.waitForTimeout(300);
    await forge();
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await expect(u.composer).toContainText('注文'); // 利用者に、引用が見える
  });

  test('カード：押すと枠の中の文へスクロール・触れると文が光る・枠の中の強調を押すとカードが選ばれる。密度ストリップ・関連の線・F56（印を隠す）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await addComment(page, SENTENCE, '最初の質問');
    await addComment(page, LOWER, '下の質問');
    await expect(u.bno).toHaveCount(2);
    await expect.poll(() => liveCount(page)).toBe(2);
    await expect(page.locator('#density .ds-tick')).toHaveCount(2); // 密度ストリップ：コメントの位置の目盛り
    await expect.poll(() => page.locator('#links .cn-g').count()).toBeGreaterThan(0); // 関連の線

    // カードを押す → 本文が、その文の位置へスクロール（枠の中の文が、見える範囲に入る）
    const scroller = page.locator('#docscroll');
    await scroller.evaluate((e) => {
      e.scrollTop = 0;
    });
    await page.waitForTimeout(200);
    const lowerCard = u.threads.filter({ hasText: LOWER });
    await selectCard(lowerCard);
    await expect.poll(() => scroller.evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
    await expect
      .poll(async () => {
        const [r] = await textRects(page, LOWER, false);
        const s = await scroller.boundingBox();
        return !!r && !!s && r.top >= s.y && r.bottom <= s.y + s.height;
      })
      .toBe(true);

    // カードに触れる → その文が光る（rk-active に、その文が入る。離すと外れる：もう 1 つは、選んでいるので、そのまま）
    await scroller.evaluate((e) => {
      e.scrollTop = 0;
    });
    const firstCard = u.threads.filter({ hasText: SENTENCE });
    await firstCard.hover();
    await expect.poll(() => highlightTexts(page, 'rk-active')).toContain(SENTENCE);
    await page.mouse.move(700, 450);
    await expect.poll(() => highlightTexts(page, 'rk-active')).not.toContain(SENTENCE);

    // 枠の中の強調を押す → そのカードが選ばれる（hit）。いまは下の質問を選んでいる
    await expect(lowerCard).toHaveClass(/active/);
    const [r1] = await textRects(page, SENTENCE);
    await page.mouse.click(
      ((r1 as PageRect).left + (r1 as PageRect).right) / 2,
      ((r1 as PageRect).top + (r1 as PageRect).bottom) / 2,
    );
    await expect(firstCard).toHaveClass(/active/);
    await expect(lowerCard).not.toHaveClass(/active/);

    // F56：印を隠すと、枠の中の強調・番号の丸が消える。出すと戻る
    await page.locator('#marks-toggle').click();
    await expect.poll(() => liveCount(page)).toBe(0);
    await expect(u.bno).toHaveCount(0);
    await page.locator('#marks-toggle').click();
    await expect.poll(() => liveCount(page)).toBe(2);
    await expect(u.bno).toHaveCount(2);
  });

  test('ライト・ダーク：強調の色（未解決・選んだ）が、文字に対して AA（4.5）を満たす。強調は、画素にも出る', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    await addComment(page, SENTENCE, '質問');
    await addComment(page, LOWER, '下の質問'); // 最後に追加したものが、選ばれている（active）：もう 1 つは、未解決（live）
    await expect.poll(() => liveCount(page)).toBe(2);
    const cases = [
      { needle: SENTENCE, name: 'rk-live', label: '未解決' },
      { needle: LOWER, name: 'rk-active', label: '選んだ' },
    ];
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect.poll(() => innerFrame(page).evaluate(() => document.documentElement.dataset.theme)).toBe(scheme);
      await page.waitForTimeout(300);
      for (const c of cases) {
        const [r] = await textRects(page, c.needle);
        const rect = r as PageRect;
        await expect.poll(() => highlightTexts(page, c.name)).toContain(c.needle);
        const png = await page.screenshot();
        const inside = pixelOf(png, Math.round(rect.left + 1), Math.round(rect.top + 1));
        const outside = pixelOf(png, Math.round(rect.left - 8), Math.round(rect.top + 1)); // 記事の余白（同じ地）
        expect(rgb(inside), `${scheme}/${c.label}：強調が、画素に出る`).not.toBe(rgb(outside));
        const ink = await innerFrame(page).evaluate((n) => {
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = w.nextNode(); node; node = w.nextNode())
            if ((node.nodeValue ?? '').includes(n)) return getComputedStyle(node.parentElement as Element).color;
          return '';
        }, c.needle);
        expect(contrast(rgb(inside), ink), `${scheme}/${c.label}：文字と強調のコントラスト`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  test('1360 と 760：バー・番号の丸・強調が崩れない（760 で、本文が横にあふれず、バーが窓の中）', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    for (const width of [1360, 760]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(500);
      const rs = await dragInFrame(page, SENTENCE);
      await expect(u.actbar).toBeVisible();
      const bar = await u.actbar.boundingBox();
      expect((bar?.x ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual(width + 1);
      expect(bar?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect(Math.abs((bar?.y ?? 0) - (Math.min(...rs.map((r) => r.top)) - 38))).toBeLessThanOrEqual(4);
      expect(await page.locator('#docscroll').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    }
    await dragInFrame(page, SENTENCE);
    await u.actComment.click();
    await fillAndAdd(page, '幅 760 でも付く');
    await expect(u.bno).toHaveCount(1);
    await expect.poll(() => liveCount(page)).toBe(1);
  });
});

test.describe('完全な HTML のページ：スライド・タブ・非対応の枠・新しい版', () => {
  test('スライド：文を選んで追加 → 強調・番号の丸', async ({ page, app }) => {
    await openHtml(page, app, SLIDES, 'sl', 'スライド');
    const u = ui(page);
    await addComment(page, '同じキーのキャッシュを消す', '消す前に、書き込みの完了を待つ？');
    await expect(u.bno).toHaveCount(1);
    await expect.poll(() => liveCount(page)).toBe(1);
    await submitAll(page);
    const r = await app.poll('sl');
    expect(r.items[0].anchor.quote).toBe('同じキーのキャッシュを消す');
  });

  test('タブ：隠れている文字（別のタブ）のコメントは、丸も強調も出ない（「見つからない」とは別）。タブを切り替えると出る。見えている文のコメントは、隠すと丸が消える', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, TABS, 'tb', 'タブ');
    const u = ui(page);
    // 隠れているタブ B の文に、コメントを付ける（HTTP：本物の画面の入力と同じ経路。枠の中の文字は、見えていないと選べない）
    const hidden = '方式 B は、読み取りが速い。';
    const r = await page.request.post(`${app.origin}/api/comment`, {
      headers: { Origin: app.origin },
      data: {
        topic: 'tb',
        page: 'root',
        version: 1,
        anchor: {
          blockId: '',
          blockHash: '',
          blockTag: '',
          blockText: '',
          quote: hidden,
          prefix: '',
          suffix: '',
          label: '',
        },
        text: 'こちらは、どれくらい？',
        images: [],
      },
    });
    expect(r.status()).toBe(200);
    await expect(u.threads).toHaveCount(1);
    await page.waitForTimeout(800);
    await expect(u.bno).toHaveCount(0); // 隠れている：丸は出ない
    expect(await liveCount(page)).toBe(1); // 位置は、ある（強調の範囲を、枠へ送っている）
    await expect(u.threads.first()).not.toContainText('見つかりません');
    await innerFrame(page).evaluate(() => document.getElementById('tab-b')?.click());
    await expect(u.bno).toHaveCount(1, { timeout: 5000 }); // タブを切り替えると、丸が出る
    await innerFrame(page).evaluate(() => document.getElementById('tab-a')?.click());
    await expect(u.bno).toHaveCount(0, { timeout: 5000 });
    // 見えている文のコメント
    await addComment(page, '方式 A は、書き込みが速い。', '速いとは、どれくらい？');
    await expect(u.bno).toHaveCount(1);
    await innerFrame(page).evaluate(() => document.getElementById('tab-b')?.click());
    await expect(u.bno).toHaveCount(1, { timeout: 5000 }); // A の文が隠れ、B の文が見える：丸は、B の分
    await expect(u.threads).toHaveCount(2);
  });

  test('CSS.highlights がない枠：矩形を、枠の上に半透明で重ねる（強調の文字に、2px 以内で重なる）。押せない層・印を隠すと消える', async ({
    page,
    app,
  }) => {
    // 枠の文書の最初のスクリプトより前に、Highlight API を、取り除く（非対応のブラウザと同じ）
    await page.addInitScript(() => {
      if (location.pathname.startsWith('/appframe/'))
        Object.defineProperty(CSS, 'highlights', { value: undefined, configurable: true });
    });
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    expect(await innerFrame(page).evaluate(() => typeof CSS.highlights)).toBe('undefined');
    const rs = await addComment(page, SENTENCE, '質問');
    await expect(u.bno).toHaveCount(1);
    const mk = page.locator('#article .pgmarks .pgmk');
    await expect(mk).toHaveCount(Math.max(rs.length, 1));
    const b = await mk.first().boundingBox();
    const r0 = rs[0] as PageRect;
    expect(Math.abs((b?.x ?? 0) - r0.left)).toBeLessThanOrEqual(2);
    expect(Math.abs((b?.y ?? 0) - r0.top)).toBeLessThanOrEqual(2);
    expect(Math.abs((b?.width ?? 0) - (r0.right - r0.left))).toBeLessThanOrEqual(2);
    // 押せない：枠の中の操作を妨げない
    expect(await page.locator('#article .pgmarks').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    await page.locator('#marks-toggle').click();
    await expect(mk.first()).toBeHidden();
    await page.locator('#marks-toggle').click();
    await expect(mk.first()).toBeVisible();
  });

  test('apply の新しい版：文を残した版では、強調が残る。文を変えた版でも、画面は壊れず、位置のないコメントになる', async ({
    page,
    app,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await addComment(page, SENTENCE, '質問');
    await submitAll(page);
    await expect.poll(() => liveCount(page)).toBe(1);
    // v2：文はそのまま・別の段落を足す
    await app.apply(
      {
        revisions: [
          {
            page: 'root',
            html: EXPLAINER.replace(
              '<section id="expiry">',
              '<section id="added"><h2>足した節</h2><p>足した段落です。</p></section><section id="expiry">',
            ),
          },
        ],
      },
      { topic: 'pg' },
    );
    await expect(page.locator('#docbar')).toContainText('v2');
    await expect.poll(() => liveCount(page), { timeout: 15_000 }).toBe(1);
    await expect(u.bno).toHaveCount(1);
    // v3：その文を、別の文に変える
    await app.apply(
      { revisions: [{ page: 'root', html: EXPLAINER.replaceAll(FULL, '認証ミドルウェアは、何もしない。') }] },
      { topic: 'pg' },
    );
    await expect(page.locator('#docbar')).toContainText('v3');
    await expect(articleFrame(page)).toHaveAttribute('src', /\/pg\/root\/3\/page/);
    await expect.poll(() => liveCount(page), { timeout: 15_000 }).toBe(0);
    await expect(u.bno).toHaveCount(0);
    await expect(u.threads).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

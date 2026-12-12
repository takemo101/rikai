// 完全な HTML のページ（`rikai new --html`）の e2e が、共通で使う補助：トピックを作って開く・枠（`#article iframe.appframe`）の取得・枠の中の座標 → 画面の座標・枠の中の文字のドラッグ・強調の数。
// `page-*`・`htmlpage*`・`html-page-*` の spec が、同じ関数を持っていた（複製）のを、ここに集めた。**枠の外の補助**（コメントを付ける・送る・測る：`ui.ts`）・**画素**（`png.ts`）は、そちらを使う。
// 待ちは、**観測**で行う（枠の橋が動いた・`page-doc` が届いた・枠の位置と大きさが落ち着いた・スクロールが止まった）：固定の時間は、待たない（`docs/coding-guidelines.md` の e2e）。
import fs from 'node:fs';
import path from 'node:path';
import type { Frame, Locator, Page } from '@playwright/test';
import { expect, type RikaiApp } from './fixtures';
import { appFramesReady, stableBox, ui } from './ui';

/** 矩形（x・y・幅・高さ）。枠の座標か、画面の座標か、は、関数の説明で示す */
export interface Rc {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 矩形（左・上・右・下。画面の座標） */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// ---- 枠・要素の取得 ----

export const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');

/** 枠の中の文書（`i` 番目の枠。版を並べて比べる画面は 2 つ）。まだなければ、投げる */
export const innerFrame = (page: Page, i = 0): Frame => {
  const f = page.frames().filter((x) => x !== page.mainFrame() && /\/appframe\//.test(x.url()))[i];
  if (!f) throw new Error('枠がありません');
  return f;
};

/** 枠の中の要素を、Locator で取る（`innerLocator(page).locator('#top')`。枠が作り直されても、現れるまで待つ） */
export const innerLocator = (page: Page) => page.frameLocator('#article iframe.appframe');

/** 上のバーの「要素を選ぶ」 */
export const pickBtn = (page: Page): Locator => page.locator('#article .pagebar button[data-pick]');

/** 左の目次 */
export const toc = (page: Page): Locator => page.getByRole('navigation', { name: 'この資料の見出し' });

/** 枠の高さの属性 */
export const heightOf = async (f: Locator): Promise<number> => Number(await f.getAttribute('height'));

/** `RIKAI_SHOTS`（出力先のディレクトリ）を指定したときだけ、画面を撮る（目で見る用。通常の実行では、何も書かない） */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.RIKAI_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

/** 測った値が、続けて 2 回（`interval` ms おき）同じになるまで、測り直す。その値を返す（スクロール・追従の「落ち着くまで」を、固定の秒数でなく、値で見る。測れなかったときも、やり直す） */
export async function calm<T>(read: () => Promise<T>, interval = 250): Promise<T> {
  let prev = '';
  let cur: T | undefined;
  await expect(async () => {
    cur = await read();
    const s = JSON.stringify(cur);
    const same = s === prev;
    prev = s;
    expect(same, `落ち着かない：${s}`).toBe(true);
  }).toPass({ intervals: [interval], timeout: 15_000 });
  return cur as T;
}

/** 本文の上に重ねた、ブロック（要素）の外枠（`.pgmk.pgblk`） */
export const blkMarks = (page: Page, cls = ''): Locator => page.locator(`#article .pgmarks .pgmk.pgblk${cls}`);

// ---- 開く ----

interface PageMsgs {
  /** 届いた `page-doc` の数 */
  docs: number;
  /** 最後の `page-doc` が、位置を測る目標（文字のある見出し）を持つ。持てば、親は `locate` を送り、枠は `located` を返す */
  wantLocated: boolean;
  /** 最後の `page-doc`・枠の高さ（`height`・`data-fit`）の変更のあとに届いた `located` の数（位置は、枠の大きさが変わるたびに、測り直される） */
  located: number;
}

/** 枠から親へ届いた `page-doc`（文字の索引）・`located`（測れた矩形）を、親の側で数える。数え始める（1 度だけ）・いまの数を返す */
const pageMsgs = (page: Page): Promise<PageMsgs> =>
  page.evaluate(() => {
    const w = window as unknown as { __pageMsgs?: PageMsgs };
    if (!w.__pageMsgs) {
      const m: PageMsgs = { docs: 0, wantLocated: false, located: 0 };
      w.__pageMsgs = m;
      window.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || typeof d !== 'object' || d.__rikai !== 1) return;
        if (d.type === 'page-doc') {
          m.docs++;
          m.located = 0;
          m.wantLocated = Array.isArray(d.headings) && d.headings.some((h: { text?: string }) => !!h.text);
        } else if (d.type === 'located') m.located++;
      });
      new MutationObserver((list) => {
        if (list.some((r) => r.target instanceof HTMLIFrameElement && r.target.classList.contains('appframe')))
          m.located = 0;
      }).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['height', 'data-fit'],
        subtree: true,
      });
    }
    return { ...w.__pageMsgs };
  });

/** 位置が測れるまで待つ：文字のある見出しがあれば、最後の `page-doc`・枠の大きさの変更のあとに、枠が `located` を返す（目次・要素の外枠の位置が、いまの枠の大きさのものになる） */
export async function locateSettled(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const m = await pageMsgs(page);
      return !m.wantLocated || m.located > 0;
    })
    .toBe(true);
}

/**
 * HTML のトピックを、`rikai new --html` で作り、画面で開く（本文の枠が出るまで）。枠の橋が動くところまでは待たない（読み込みの失敗・枠の中の安全など、橋に頼らない試験用）。
 * 文字の索引・位置づけまで要る試験は、`openHtml`。
 * **スライドのあるページ（規約の `section.slide` が 2 枚以上：`data-no-deck` なし）は、いつもスライドで開く**（F73：「通常」への切り替えはない）。F72 の通常の表示の試験は、規約のないページか、`<body data-no-deck>` のページ（`page-samples.ts` の `noDeck`）で行う。
 */
export async function openHtmlTopic(
  page: Page,
  app: RikaiApp,
  html: string,
  slug = 'pg',
  title = '図解',
): Promise<void> {
  const made = await app.cli(['new', slug, '--html', '--title', title], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${slug}/root`);
  await expect(page.locator('#top-title')).toHaveText(title);
  await articleFrame(page).waitFor();
}

/**
 * `openHtmlTopic` に加えて、枠の橋が使える状態まで待つ：高さの知らせが届く（200 のままでない）・文字の索引（`page-doc`）が親に届く（届く前の選択は、親が捨てる）・上のバーが見える・
 * 枠が読み込まれ、位置と大きさが落ち着く・位置が測れる（`locateSettled`）。固定の時間は、待たない
 */
export async function openHtml(page: Page, app: RikaiApp, html: string, slug = 'pg', title = '図解'): Promise<void> {
  const { docs } = await pageMsgs(page);
  await openHtmlTopic(page, app, html, slug, title);
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/);
  await expect.poll(async () => (await pageMsgs(page)).docs).toBeGreaterThan(docs);
  await expect(page.locator('#article .pagebar')).toBeVisible();
  await appFramesReady(page);
  await locateSettled(page);
}

// ---- 座標 ----

/** 枠の座標 → 画面（viewport）の座標を変える道具：枠の左上 ＋ 座標 × 縮小率（幅の切り替え・ズーム） */
export async function frameBox(page: Page): Promise<{ x: number; y: number; k: number }> {
  const loc = articleFrame(page);
  const b = await loc.boundingBox();
  if (!b) throw new Error('枠が見えません');
  const w = await loc.evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  return { x: b.x, y: b.y, k: w ? b.width / w : 1 };
}

/** 枠の座標の矩形 → 画面の座標の矩形 */
export async function toScreen(page: Page, r: Rc): Promise<Rc> {
  const o = await frameBox(page);
  return { x: o.x + r.x * o.k, y: o.y + r.y * o.k, w: r.w * o.k, h: r.h * o.k };
}

/** 枠の中の要素（`sel`。最初の 1 つ）の、枠の座標の矩形。`firstLine`：文字の、最初の行の矩形 */
export async function frameRect(page: Page, sel: string, firstLine = false): Promise<Rc> {
  return innerLocator(page)
    .locator(sel)
    .first()
    .evaluate(
      (e, line) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const q = line ? (range.getClientRects()[0] ?? e.getBoundingClientRect()) : e.getBoundingClientRect();
        return { x: q.left, y: q.top, w: q.width, h: q.height };
      },
      firstLine,
      { timeout: 10_000 },
    );
}

/** 枠の中の要素の、画面の座標の矩形（`frameRect` → `toScreen`） */
export async function screenRect(page: Page, sel: string, firstLine = false): Promise<Rc> {
  return toScreen(page, await frameRect(page, sel, firstLine));
}

/** 枠の中の文字（1 つのテキストノードの中）の、行ごとの矩形（画面の座標）。`scroll`：先に、見える所へ動かす（動かさないときは、見える所に、すでにあること） */
export async function textRects(page: Page, needle: string, scroll = true): Promise<Box[]> {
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
    await stableBox(articleFrame(page)); // 動かした先で、枠の位置が落ち着くまで（本文も、動くことがある）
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

// ---- 操作 ----

/** 枠の中の選択を外す（選択の上でドラッグを始めると、文字の移動になる：新しく選ぶ前に外す。利用者が、文字のない所を押したのと同じ：橋は、選びが外れた〔none〕を親へ送る）。入口のバーが消えるまで待つ */
export async function clearFrameSelection(page: Page): Promise<void> {
  await innerFrame(page).evaluate(() => getSelection()?.removeAllRanges());
  await expect(ui(page).actbar).toBeHidden();
}

/** 本物のマウスで、枠の中の文字をドラッグして選ぶ（最初の文字の左端 → 最後の文字の右端）。文字の矩形（画面の座標）を返す。`scroll`：先に、見える所へ動かす（`textRects`） */
export async function dragInFrame(page: Page, needle: string, scroll = true): Promise<Box[]> {
  await clearFrameSelection(page);
  const rs = await textRects(page, needle, scroll);
  const first = rs[0];
  const last = rs[rs.length - 1];
  if (!first || !last) throw new Error('矩形がありません');
  const y1 = (first.top + first.bottom) / 2;
  const y2 = (last.top + last.bottom) / 2;
  await page.mouse.move(first.left + 1, y1);
  await page.mouse.down();
  await page.mouse.move((first.left + last.right) / 2, y2, { steps: 4 });
  await page.mouse.move(last.right - 1, y2, { steps: 4 });
  await page.mouse.up();
  return rs;
}

/** 枠の中の文書の、スクロールの量（px） */
export const frameScrollY = (page: Page): Promise<number> => innerFrame(page).evaluate(() => Math.round(scrollY));

/**
 * 枠の中を、本物のホイールで、枠の（画面の）高さの `screens` 倍だけスクロールする（枠の上にマウスを置く）。枠の中の文書の `scrollend`（スナップ・滑らかなスクロールの終わり）まで待つ。
 * 負荷が高いと、ホイールが、枠に届かないことがある：`scrollend` が来なければ、押し直す（届かなかったホイールは、スクロールを起こさないので、重ならない）
 */
export async function wheelFrame(page: Page, screens: number): Promise<void> {
  await expect(async () => {
    const b = await articleFrame(page).boundingBox();
    if (!b) throw new Error('枠が見えません');
    await innerFrame(page).evaluate(() => {
      document.documentElement.dataset.rkScrollEnd = '0';
      document.addEventListener(
        'scrollend',
        () => {
          document.documentElement.dataset.rkScrollEnd = '1';
        },
        { once: true },
      );
    });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(0, screens * b.height);
    await expect
      .poll(() => innerFrame(page).evaluate(() => document.documentElement.dataset.rkScrollEnd), { timeout: 3000 })
      .toBe('1');
  }).toPass({ timeout: 20_000 });
}

/** 枠が、本文の見える高さに固定された（`data-fit="window"`）：位置と大きさが落ち着き、枠の中の窓の高さが、枠の高さになるまで待つ */
export async function fitted(page: Page): Promise<void> {
  const f = articleFrame(page);
  await expect(f).toHaveAttribute('data-fit', 'window', { timeout: 8000 });
  await stableBox(f);
  await expect
    .poll(async () => (await innerFrame(page).evaluate(() => innerHeight)) === (await heightOf(f)))
    .toBe(true);
  await locateSettled(page);
}

// ---- 強調（`CSS.highlights`：枠の中） ----

/** 枠の中の、`name` の強調の数（範囲の数）。強調がなければ 0。枠を作り直している間（新しい版へ移る）は、-1（待つ側が、読み直す） */
export const highlightCount = async (page: Page, name: string): Promise<number> => {
  try {
    return await innerFrame(page).evaluate((n) => CSS.highlights.get(n)?.size ?? 0, name);
  } catch {
    return -1;
  }
};

/** 未解決の強調（追加したばかりのコメントは、選ばれている：`rk-active`）の数。枠を作り直している間は、-1 */
export const liveCount = async (page: Page): Promise<number> => {
  const [a, b] = [await highlightCount(page, 'rk-live'), await highlightCount(page, 'rk-active')];
  return a < 0 || b < 0 ? -1 : a + b;
};

/** 枠の中の、`name` の強調の文字 */
export const highlightTexts = (page: Page, name: string): Promise<string[]> =>
  innerFrame(page).evaluate(
    (n) => [...(CSS.highlights.get(n) ?? [])].map((r) => String((r as Range).toString())),
    name,
  );

/** `got` が `want` に、`tol` 以内（px） */
export const within = (got: number, want: number, tol: number, what: string): void => {
  expect(Math.abs(got - want), `${what}：${got} と ${want}`).toBeLessThanOrEqual(tol);
};

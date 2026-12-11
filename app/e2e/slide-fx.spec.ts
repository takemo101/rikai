// スライド表示の動き（F73・SL4）の e2e：実際の Chrome・本物の隔離した枠・本物のマウスで確かめる。資料は、作り物（`slide-fx-samples.ts`：段階・入場・流れのある 4 枚）。
// 確かめること：段階を進める（▶：段階を先に・出し終えたら次のスライド）→ 新しい部品が現れる・隠した部品は矩形が空（`locate`）で文字は索引にある・**`page-doc` の `rev` が不変**／入場（`data-anim`：既定・`zoom`・`blur-in`・`count-up`・`draw`・`stagger`）／
// 切り替えの向き（next・prev・jump）と種類／動きの量（`none`・`calm`・OS の「視差効果を減らす」の既定と追従）／`count-up` の文字が最初から最終値／`pulse`（カードを押す）／`animationend` のあと位置が 2px 以内／
// `data-no-anim`／外へ読みに行かない（CSP の違反・外への要求 0）／ダーク・窓 1360・760／規約のないページ・Markdown が変わらない。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { articleFrame, innerFrame, openHtmlTopic } from './page-ui';
import { FX_DECK } from './slide-fx-samples';

const SHOTS = process.env.SL4_SHOTS ?? '';

const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const stepText = (page: Page): Locator => page.locator('.deckbar .dk-step');
const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
const prevBtn = (page: Page): Locator => page.getByRole('button', { name: '前へ戻る' });
const cards = (page: Page): Locator => page.locator('.slide-list .sl-card');
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** 枠から親へ届いたメッセージを、親の側で記録する（開く前に呼ぶ） */
async function record(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __rec?: Record<string, unknown[]> };
    if (w.__rec) return;
    const rec: Record<string, unknown[]> = {};
    w.__rec = rec;
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || typeof d !== 'object' || d.__rikai !== 1 || typeof d.type !== 'string') return;
      const list = rec[d.type] ?? [];
      rec[d.type] = list;
      list.push(d);
    });
  });
}
const recorded = (page: Page, type: string): Promise<Array<Record<string, unknown>>> =>
  page.evaluate((t) => ((window as unknown as { __rec: Record<string, unknown[]> }).__rec[t] ?? []) as never, type);

async function settle(page: Page): Promise<void> {
  const f = articleFrame(page);
  await expect(async () => {
    const a = await f.boundingBox();
    await page.waitForTimeout(150);
    const b = await f.boundingBox();
    expect(a && b && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5).toBe(true);
  }).toPass();
}

async function openDeck(page: Page, app: Parameters<typeof openHtmlTopic>[1], html = FX_DECK): Promise<void> {
  await record(page);
  await openHtmlTopic(page, app, html, 'fx', '動きの試験', 'slide');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
  await expect(page.locator('#article iframe.appframe')).toBeVisible();
  await expect.poll(async () => (await recorded(page, 'slide-state')).length).toBeGreaterThan(0);
  await settle(page);
}

/**
 * 枠の中に観察を仕掛ける：動きの印（`data-rk-in`・`data-rk-tr`・`data-rk-pulse`）が付いた瞬間の、要素の計算済みの値（`animationName`・文字の塗り・疑似要素の `content`・`stroke-dasharray`）を、順に記録する。
 * 動きは数百ミリ秒で終わる：あとから読むのではなく、付いた瞬間に写す（固定の時間を待たない）。`count-up` は、動いている間、疑似要素の数を毎フレーム記録する
 */
async function observe(page: Page): Promise<void> {
  await innerFrame(page).evaluate(() => {
    type Rec = Record<string, string | number>;
    const w = window as unknown as { __fx?: Rec[]; __count?: string[]; __ends?: string[] };
    w.__fx = [];
    w.__count = [];
    w.__ends = [];
    const names = ['data-rk-in', 'data-rk-tr', 'data-rk-pulse'];
    const snap = (el: Element, attr: string): void => {
      const cs = getComputedStyle(el);
      (w.__fx as Rec[]).push({
        attr,
        val: el.getAttribute(attr) ?? '',
        id: el.id,
        anim: cs.animationName,
        text: el.textContent ?? '',
        fill: (cs as unknown as { webkitTextFillColor: string }).webkitTextFillColor,
        after: getComputedStyle(el, '::after').content,
        dash: cs.strokeDasharray,
        outline: cs.outlineStyle,
      });
      if (attr === 'data-rk-in' && el.getAttribute(attr) === 'count-up') {
        const tick = (): void => {
          if (!el.hasAttribute('data-rk-in')) return;
          (w.__count as string[]).push(getComputedStyle(el).getPropertyValue('--rk-n'));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    };
    new MutationObserver((list) => {
      for (const r of list) {
        const a = r.attributeName ?? '';
        if (r.type === 'attributes' && r.target instanceof Element && r.target.hasAttribute(a)) snap(r.target, a);
      }
    }).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: names });
    window.addEventListener(
      'animationend',
      (e) => (w.__ends as string[]).push(`${(e.target as Element).id}:${e.animationName}`),
      true,
    );
  });
}
interface FxRec {
  attr: string;
  val: string;
  id: string;
  anim: string;
  text: string;
  fill: string;
  after: string;
  dash: string;
  outline: string;
}
const fxLog = (page: Page): Promise<FxRec[]> =>
  innerFrame(page).evaluate(() => (window as unknown as { __fx: FxRec[] }).__fx);
const countLog = (page: Page): Promise<string[]> =>
  innerFrame(page).evaluate(() => (window as unknown as { __count: string[] }).__count);

/** 枠の中の要素の、動きの印・計算済みの値 */
const probe = (page: Page, sel: string) =>
  innerFrame(page).evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return {
      hide: el.hasAttribute('data-rk-hide'),
      inn: el.getAttribute('data-rk-in'),
      tr: el.getAttribute('data-rk-tr'),
      pulse: el.hasAttribute('data-rk-pulse'),
      opacity: cs.opacity,
      visibility: cs.visibility,
      anim: cs.animationName,
      rect: { x: b.x, y: b.y, w: b.width, h: b.height },
      text: el.textContent,
    };
  }, sel);
const rootAttr = (page: Page, name: string): Promise<string | null> =>
  innerFrame(page).evaluate((n) => document.documentElement.getAttribute(n), name);
const curId = (page: Page): Promise<string | undefined> =>
  innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id);

const close2 = (a: { x: number; y: number; w: number; h: number }, b: typeof a): void => {
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(a[k] - b[k]), k).toBeLessThanOrEqual(2);
};

/** 「表示」の設定で、動き・切り替えを選ぶ */
async function pick(page: Page, kind: 'motion' | 'transition', value: string): Promise<void> {
  const pop = page.locator('.viewpop');
  if ((await pop.count()) === 0) await page.locator('#btn-view').click();
  await pop.locator(`select[name$="-${kind}"]`).selectOption(value);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
}

test.describe('スライドの動き', () => {
  test('段階を進める：▶ は段階を先に・新しい部品が現れる・`page-doc` の `rev`・`text` は不変・隠した部品の文字は索引にある', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    const docs0 = await recorded(page, 'page-doc');
    const rev0 = docs0.at(-1)?.rev;
    const text0 = docs0.at(-1)?.text as string;
    expect(text0).toContain('三つ目の文です。'); // まだ出ていない段階の文字も、索引に入っている
    await expect(stepText(page)).toHaveText('段階 1/3');
    // 1 段階目だけが出ている：2・3 段目は、隠れている（レイアウトは保つ）
    const a1 = await probe(page, '#a1');
    const a2h = await probe(page, '#a2');
    expect(a1?.hide).toBe(false);
    expect(a1?.visibility).toBe('visible');
    expect(a2h).toMatchObject({ hide: true, opacity: '0', visibility: 'hidden' });
    expect((a2h?.rect.h ?? 0) > 20).toBe(true); // `display: none` ではない：場所は、空いている
    await shot(page, 'fx-01-step1');
    // ▶：2 段階目（同じスライドのまま）
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 2/3');
    await expect(count(page)).toHaveText('1 / 4');
    await expect.poll(() => probe(page, '#a2').then((p) => p?.hide)).toBe(false);
    await expect.poll(() => probe(page, '#a2').then((p) => p?.inn)).toBeNull(); // `animationend` で、印が外れる
    const log = await fxLog(page);
    expect(log.find((r) => r.id === 'a2')).toMatchObject({ attr: 'data-rk-in', val: 'zoom', anim: 'rk-zoom' });
    // 動きのあと、隠れていたときに空いていた場所に、ちゃんと収まる（2px 以内）
    const a2 = await probe(page, '#a2');
    expect(a2?.opacity).toBe('1');
    close2(a2?.rect ?? { x: 0, y: 0, w: 0, h: 0 }, a2h?.rect ?? { x: 1, y: 1, w: 1, h: 1 });
    // 3 段階目：`blur-in`・`stagger`・`draw` が、動いて、終わる
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 3/3');
    await expect
      .poll(async () => await innerFrame(page).evaluate(() => document.querySelectorAll('[data-rk-in]').length))
      .toBe(0);
    const log2 = await fxLog(page);
    expect(log2.find((r) => r.id === 'a3')).toMatchObject({ val: 'blur-in', anim: 'rk-blur-in' });
    expect(log2.find((r) => r.id === 'stag')).toMatchObject({ val: 'stagger' });
    expect(log2.find((r) => r.id === 'draw')).toMatchObject({ val: 'draw', anim: 'rk-draw', dash: '1px' });
    await shot(page, 'fx-02-step3');
    // 全段階を進めても、文字の索引は、そのまま（新しい `page-doc` も、来ない）
    const docs1 = await recorded(page, 'page-doc');
    expect(docs1.at(-1)?.rev).toBe(rev0);
    expect(docs1.at(-1)?.text).toBe(text0);
    expect(docs1).toHaveLength(docs0.length);
    expect(app.external).toEqual([]);
  });

  test('▶ は、出し終えたら次のスライドへ・◀ は、前のスライドの出し終えた状態へ。入るときは、段階の動きを連発しない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    await nextBtn(page).click();
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 3/3');
    await nextBtn(page).click(); // 出し終えた：次のスライド
    await expect(count(page)).toHaveText('2 / 4');
    await expect(stepText(page)).toHaveCount(0);
    expect(await curId(page)).toBe('s2');
    await prevBtn(page).click(); // 前のスライド：出し終えた状態（動かさない）
    await expect(count(page)).toHaveText('1 / 4');
    await expect(stepText(page)).toHaveText('段階 3/3');
    expect(await innerFrame(page).evaluate(() => document.querySelectorAll('#s1 [data-rk-hide]').length)).toBe(0);
    const log = await fxLog(page);
    // 戻って入り直したとき、`a2`〜`draw` の入場の印は、新しく付かない（最初の 2 回の段階だけ）
    expect(log.filter((r) => r.attr === 'data-rk-in').map((r) => r.id)).toEqual(['a2', 'num', 'a3', 'stag', 'draw']);
    // ◀：2 段階目以降は、同じスライドの前の段階（隠すだけ・動かさない）
    await prevBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 2/3');
    expect((await probe(page, '#a3'))?.hide).toBe(true);
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-in')).toHaveLength(5);
  });

  test('隠した部品は、矩形が空（`locate` が `ok: false`）・出すと矩形が取れる。段階を進めても `rev` は、同じ', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const doc = (await recorded(page, 'page-doc')).at(-1) as {
      rev: number;
      text: string;
      blocks: { id: string; s: number; e: number }[];
    };
    const id = doc.blocks.find((b) => doc.text.slice(b.s, b.e) === '二つ目の文です。')?.id ?? '';
    expect(id).toMatch(/^f\d+$/);
    let n = 0;
    const locate = async (): Promise<{ ok: boolean; rects: unknown[] }> => {
      const lid = `l${1000 + ++n}`; // 親のコメントの土台の `locate`（`l1`〜）と、`id` が重ならないように
      await page.evaluate(
        ([i, rev, block]) => {
          const f = document.querySelector('#article iframe.appframe') as HTMLIFrameElement;
          f.contentWindow?.postMessage(
            { __rikai: 1, type: 'locate', id: i, rev, targets: [{ tid: 'probe', k: 'blk', id: block }] },
            '*',
          );
        },
        [lid, doc.rev, id] as const,
      );
      await expect.poll(async () => (await recorded(page, 'located')).some((m) => m.id === lid)).toBe(true);
      const m = (await recorded(page, 'located')).find((x) => x.id === lid) as {
        items: { ok: boolean; rects: unknown[] }[];
      };
      return m.items[0] as { ok: boolean; rects: unknown[] };
    };
    expect(await locate()).toMatchObject({ ok: false, rects: [] }); // 隠れている：印を出さない
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 2/3');
    await expect.poll(async () => (await probe(page, '#a2'))?.inn).toBeNull();
    const shown = await locate();
    expect(shown.ok).toBe(true);
    expect(shown.rects.length).toBeGreaterThan(0);
    expect((await recorded(page, 'page-doc')).at(-1)?.rev).toBe(doc.rev);
    // 動いている最中に取った矩形ではなく、動きが終わったあとの位置（隠れていたときの場所）と同じ
    const a2 = await probe(page, '#a2');
    const r = shown.rects[0] as { x: number; y: number; w: number; h: number };
    expect(Math.abs(r.y - (a2?.rect.y ?? 0))).toBeLessThanOrEqual(2);
  });

  test('`count-up`：本物の文字は、最初から最終値（索引にも）・動いている間は疑似要素が数える・終われば疑似要素は消える', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    const doc = (await recorded(page, 'page-doc')).at(-1) as { text: string };
    expect(doc.text).toContain('128');
    expect((await probe(page, '#num'))?.text).toBe('128'); // 隠れている間も
    await nextBtn(page).click();
    await expect.poll(async () => (await probe(page, '#num'))?.inn).toBeNull();
    const rec = (await fxLog(page)).find((r) => r.id === 'num');
    expect(rec).toMatchObject({ val: 'count-up', text: '128' }); // 動き始めの瞬間も、本物の文字は 128
    expect(rec?.fill).toBe('rgba(0, 0, 0, 0)'); // 本物の文字は、透明にして、疑似要素が数を見せる
    expect(rec?.after).toBe('counter(rk-n)'); // 疑似要素が、数（`--rk-n`）を見せる
    const seen = (await countLog(page)).map((c) => Number(c)).filter((n) => !Number.isNaN(n));
    expect(seen.length).toBeGreaterThan(2);
    expect(Math.max(...seen)).toBeLessThanOrEqual(128);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
    expect(new Set(seen).size).toBeGreaterThan(2); // 数が、変わっていった
    for (let i = 1; i < seen.length; i++) expect(seen[i] as number).toBeGreaterThanOrEqual(seen[i - 1] as number);
    // 終わり：疑似要素なし・文字は、見える色
    const after = await innerFrame(page).evaluate(() => {
      const el = document.getElementById('num') as HTMLElement;
      return {
        content: getComputedStyle(el, '::after').content,
        fill: (getComputedStyle(el) as unknown as { webkitTextFillColor: string }).webkitTextFillColor,
        style: el.getAttribute('style'),
        text: el.textContent,
      };
    });
    expect(after.content).toBe('none');
    expect(after.fill).not.toBe('rgba(0, 0, 0, 0)');
    expect(after.text).toBe('128');
    expect(after.style ?? '').not.toContain('--rk-n'); // 足したインラインの数は、外れる
    expect((await recorded(page, 'page-doc')).at(-1)?.text).toBe(doc.text);
  });
});

test.describe('動きの量', () => {
  test('`none`：動かない（印が付かない・`animationName` が `none`・すぐ出る）。`calm`：フェードだけ（`rk-calm`）。「標準」に戻せば、また動く。設定は保存される', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    await pick(page, 'motion', 'none');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('none');
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 2/3');
    const a2 = await probe(page, '#a2');
    expect(a2).toMatchObject({ hide: false, inn: null, anim: 'none', opacity: '1' }); // すぐ出る
    await nextBtn(page).click();
    await nextBtn(page).click(); // 次のスライドへ：切り替えの動きもない
    await expect(count(page)).toHaveText('2 / 4');
    expect(await probe(page, '#s2').then((p) => p?.tr)).toBeNull();
    expect(await fxLog(page)).toEqual([]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rikai-ui') ?? '{}').motion)).toBe('none');
    // 控えめ：フェードだけ
    await pick(page, 'motion', 'calm');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('calm');
    await prevBtn(page).click(); // 1 枚目（出し終えた状態）
    await prevBtn(page).click();
    await prevBtn(page).click(); // 段階 1 へ
    await expect(stepText(page)).toHaveText('段階 1/3');
    await nextBtn(page).click();
    await expect.poll(async () => (await fxLog(page)).some((r) => r.id === 'a2')).toBe(true);
    expect((await fxLog(page)).find((r) => r.id === 'a2')).toMatchObject({ val: 'calm', anim: 'rk-calm' });
    // 標準
    await pick(page, 'motion', 'full');
    await nextBtn(page).click();
    await expect.poll(async () => (await fxLog(page)).some((r) => r.id === 'a3')).toBe(true);
    expect((await fxLog(page)).find((r) => r.id === 'a3')).toMatchObject({ val: 'blur-in', anim: 'rk-blur-in' });
    // 再読み込みしても、選んだ動きの量が残る
    await page.reload();
    await expect(page.locator('#btn-view')).toBeVisible();
    await page.locator('#btn-view').click();
    await expect(page.locator('.viewpop select[name$="-motion"]')).toHaveValue('full');
  });

  test('OS の「視差効果を減らす」：`auto`（既定）は `none`・変えると追従する・選んだ値は、OS に勝つ', async ({
    page,
    app,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await app.open(page);
    await openDeck(page, app);
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('none');
    await page.locator('#btn-view').click();
    await expect(page.locator('.viewpop select[name$="-motion"]')).toHaveValue('auto');
    await page.keyboard.press('Escape');
    // 実行中に OS の設定が変わる
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('full');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('none');
    // 利用者が「標準」を選べば、OS に勝つ
    await pick(page, 'motion', 'full');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('full');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await rootAttr(page, 'data-rk-motion')).toBe('full');
  });

  test('動きの設定は、スライド表示のあいだだけ「表示」に出る。規約のないページの「表示」・保存は、これまでどおり', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtmlTopic(page, app, EXPLAINER, 'ex', '説明');
    await page.locator('#btn-view').click();
    await expect(page.locator('.viewpop')).toBeVisible();
    await expect(page.locator('.viewpop select')).toHaveCount(0);
    await expect(page.locator('.viewpop input:checked')).toHaveCount(3);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rikai-ui') ?? '{}').motion)).toBeUndefined(); // 選ぶまで、保存しない
    await expect(page.locator('#docbar .viewseg')).toHaveCount(0);
    await expect(articleFrame(page)).not.toHaveAttribute('src', /deck/);
    await expect(page.locator('.deckbar')).toHaveCount(0);
    // スライドのあるページでは、出る
    await openDeck(page, app);
    await page.locator('#btn-view').click();
    await expect(page.locator('.viewpop select')).toHaveCount(2);
  });
});

test.describe('切り替え', () => {
  test('向き：▶ は `next`（右から）・◀ は `prev`（左から）・一覧のカードは `jump`（フェード）。切り替えの種類：スライド・フェード・ズーム・なし', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    for (let i = 0; i < 3; i++) await nextBtn(page).click();
    await expect(count(page)).toHaveText('2 / 4');
    await expect.poll(async () => (await fxLog(page)).some((r) => r.attr === 'data-rk-tr')).toBe(true);
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-tr').at(-1)).toMatchObject({
      id: 's2',
      val: 'next',
      anim: 'rk-tr-next',
    });
    await expect.poll(async () => (await probe(page, '#s2'))?.tr).toBeNull(); // `animationend` で外れる
    await prevBtn(page).click();
    await expect(count(page)).toHaveText('1 / 4');
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-tr').at(-1)).toMatchObject({
      id: 's1',
      val: 'prev',
      anim: 'rk-tr-prev',
    });
    await expect.poll(async () => (await probe(page, '#s1'))?.tr).toBeNull();
    await cards(page).nth(3).click(); // 一覧から：跳ぶ
    await expect(count(page)).toHaveText('4 / 4');
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-tr').at(-1)).toMatchObject({
      id: 's4',
      val: 'jump',
      anim: 'rk-tr-fade',
    });
    // 切り替えの種類
    const trs = async (): Promise<string> => {
      await expect.poll(async () => (await probe(page, '#s2'))?.tr).toBeNull();
      return '';
    };
    for (const [kind, anim] of [
      ['fade', 'rk-tr-fade'],
      ['zoom', 'rk-tr-zoom'],
      ['slide', 'rk-tr-next'],
    ] as const) {
      await pick(page, 'transition', kind);
      await expect.poll(() => rootAttr(page, 'data-rk-tr-kind')).toBe(kind);
      await cards(page).nth(0).click();
      await expect(count(page)).toHaveText('1 / 4');
      await nextBtn(page).click(); // 一覧から入った 1 枚目は、出し終えた状態：2 枚目へ（隣：next）
      await expect(count(page)).toHaveText('2 / 4');
      await expect.poll(async () => (await fxLog(page)).filter((r) => r.id === 's2').length).toBeGreaterThan(0);
      expect((await fxLog(page)).filter((r) => r.id === 's2').at(-1)).toMatchObject({ val: 'next', anim });
      await trs();
    }
    await pick(page, 'transition', 'none');
    await expect.poll(() => rootAttr(page, 'data-rk-tr-kind')).toBe('none');
    const before = (await fxLog(page)).length;
    await nextBtn(page).click();
    await expect(count(page)).toHaveText('3 / 4');
    expect(await fxLog(page)).toHaveLength(before); // 切り替えの印が付かない（すぐ切り替わる）
    await shot(page, 'fx-03-transition');
  });

  test('`data-no-anim`：スライド全体が付いた 3 枚目は、切り替えも入場も付かない（出し入れは、する）。部品の `data-anim="fade-right"`・`fade-left` は、向きどおり', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    await cards(page).nth(2).click();
    await expect(count(page)).toHaveText('3 / 4');
    await expect(stepText(page)).toHaveText('段階 2/2'); // 一覧から：出し終えた状態
    await prevBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 1/2');
    expect((await probe(page, '#c2'))?.hide).toBe(true);
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 2/2');
    expect(await probe(page, '#c2')).toMatchObject({ hide: false, inn: null });
    expect(await fxLog(page)).toEqual([]);
    // 4 枚目：▶ で入る（最初の段階だけ）→ 2 段階目が `fade-left`
    await nextBtn(page).click();
    await expect(count(page)).toHaveText('4 / 4');
    await expect(stepText(page)).toHaveText('段階 1/2');
    await nextBtn(page).click();
    await expect.poll(async () => (await fxLog(page)).some((r) => r.id === 'd2')).toBe(true);
    expect((await fxLog(page)).find((r) => r.id === 'd2')).toMatchObject({ val: 'fade-left', anim: 'rk-fade-left' });
  });
});

test.describe('強調（`pulse`）と流れ', () => {
  const THREADS = [
    { page: 'root', body: '一つ目の文について', anchor: { quote: '一つ目の文です。' } },
    { page: 'root', body: '三つ目の文について', anchor: { quote: '三つ目の文です。' } },
  ];

  test('カードを押す → 対象の部品が光る（輪が広がる・2 回）。まだ出ていない段階の部品は、光らせない。`none` では、枠線だけ', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await app.apply({ threads: THREADS }, { topic: 'fx' });
    await expect(page.locator('#threads .thread')).toHaveCount(2);
    await observe(page);
    const card = (text: string): Locator => page.locator('#threads .thread', { hasText: text }).locator('.th-head');
    await card('一つ目の文について').click();
    await expect.poll(async () => (await fxLog(page)).some((r) => r.attr === 'data-rk-pulse')).toBe(true);
    const p1 = (await fxLog(page)).find((r) => r.attr === 'data-rk-pulse');
    expect(p1).toMatchObject({ id: 'a1', anim: 'rk-pulse' });
    await expect.poll(async () => (await probe(page, '#a1'))?.pulse).toBe(false); // 時間で外れる
    // 3 段目（まだ出ていない）：光らせない
    const n = (await fxLog(page)).length;
    await card('三つ目の文について').click();
    await page.waitForTimeout(700);
    expect(await fxLog(page)).toHaveLength(n);
    expect((await probe(page, '#a3'))?.pulse).toBe(false);
    // 段階を進めて、もう一度：光る
    await nextBtn(page).click();
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 3/3');
    await expect
      .poll(async () => await innerFrame(page).evaluate(() => document.querySelectorAll('[data-rk-in]').length))
      .toBe(0);
    await card('三つ目の文について').click();
    await expect.poll(async () => (await fxLog(page)).filter((r) => r.attr === 'data-rk-pulse').length).toBe(2);
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-pulse').at(-1)).toMatchObject({
      id: 'a3',
      anim: 'rk-pulse',
    });
    await shot(page, 'fx-04-pulse');
    // `none`：動かさず、枠線を 1 回だけ点ける
    await pick(page, 'motion', 'none');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('none');
    await card('一つ目の文について').click();
    await expect.poll(async () => (await fxLog(page)).filter((r) => r.attr === 'data-rk-pulse').length).toBe(3);
    expect((await fxLog(page)).filter((r) => r.attr === 'data-rk-pulse').at(-1)).toMatchObject({
      id: 'a1',
      anim: 'none',
      outline: 'solid',
    });
    await expect.poll(async () => (await probe(page, '#a1'))?.pulse, { timeout: 5000 }).toBe(false);
  });

  test('`flow`：点が経路を進む（標準のときだけ）。控えめ・なしでは出ない', async ({ page, app }) => {
    await app.open(page);
    await openDeck(page, app);
    const flow = (): Promise<{ name: string; display: string }> =>
      innerFrame(page).evaluate(() => {
        const cs = getComputedStyle(document.getElementById('flow') as Element, '::after');
        return { name: cs.animationName, display: cs.display };
      });
    expect(await flow()).toEqual({ name: 'rk-flow', display: 'block' });
    await pick(page, 'motion', 'calm');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('calm');
    expect((await flow()).display).toBe('none');
    await pick(page, 'motion', 'none');
    await expect.poll(() => rootAttr(page, 'data-rk-motion')).toBe('none');
    expect((await flow()).display).toBe('none');
  });
});

test.describe('安全・見た目・既存', () => {
  test('動きの CSS は、外へ読みに行かない：CSP の違反 0・外への要求 0。枠は、`allow-same-origin` なし。deck でない応答に、動きの CSS はない', async ({
    page,
    app,
  }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/.test(m.text())) violations.push(m.text());
    });
    await app.open(page);
    await openDeck(page, app);
    await nextBtn(page).click();
    await nextBtn(page).click();
    await expect(stepText(page)).toHaveText('段階 3/3');
    expect(violations).toEqual([]);
    expect(app.external).toEqual([]);
    expect(await articleFrame(page).getAttribute('sandbox')).toBe('allow-scripts');
    const deck = await app.http(`/appframe/fx/root/1/page?mode=light&deck=1`, { auth: true });
    const plain = await app.http(`/appframe/fx/root/1/page?mode=light`, { auth: true });
    const styles = [...deck.body.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? '').join('\n');
    expect(styles).toContain('@keyframes rk-fade-up');
    expect(styles).not.toMatch(/@import|url\(|expression|javascript:/);
    expect(plain.body).not.toContain('rk-fade-up');
    expect(plain.body).not.toContain('data-rk-hide');
    expect(deck.headers['content-security-policy']).toBe(plain.headers['content-security-policy']);
  });

  test('ダーク・窓 1360／760：段階・入場が動く。舞台は 16:9 のまま・操作帯は押せる', async ({ page, app }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openDeck(page, app);
    await observe(page);
    for (const [w, h] of [
      [1360, 900],
      [760, 700],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await settle(page);
      const f = await articleFrame(page).boundingBox();
      expect(Math.abs((f?.width ?? 1) / (f?.height ?? 1) - 16 / 9)).toBeLessThan(0.02);
      await expect(nextBtn(page)).toBeVisible();
      const box = await nextBtn(page).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
      await shot(page, `fx-05-dark-${w}`);
    }
    await nextBtn(page).click();
    await expect.poll(async () => (await fxLog(page)).some((r) => r.id === 'a2')).toBe(true);
    const bg = await innerFrame(page).evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).not.toBe('rgb(255, 255, 255)');
    await shot(page, 'fx-06-dark-step');
  });

  test('Markdown のページ・規約のないページは変わらない：操作帯・動きの CSS・`data-rk-*` が出ない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtmlTopic(page, app, EXPLAINER, 'ex', '説明');
    await expect(articleFrame(page)).not.toHaveAttribute('src', /deck/);
    expect(
      await innerFrame(page).evaluate(
        () => document.querySelectorAll('[data-rk-hide],[data-rk-in],[data-rk-tr]').length,
      ),
    ).toBe(0);
    expect(await innerFrame(page).evaluate(() => document.documentElement.hasAttribute('data-rk-motion'))).toBe(false);
    await expect(page.locator('.deckbar')).toHaveCount(0);
  });
});

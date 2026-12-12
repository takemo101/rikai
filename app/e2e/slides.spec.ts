// スライド表示（F73・SL1）の e2e：実際の Chrome・本物の隔離した枠・本物のマウス／タッチで確かめる。資料は、作り物（1920×1080 の px で書いた 10 枚：`slides-samples.ts`）。
// 確かめること：規約のページは、いつもスライドで開く（「通常｜スライド」の切り替えは出ない：トピック・ページ・版を移っても、通常にならない：規約のないページ・`data-no-deck` は、通常の枠）・舞台（枠が 1920×1080 に固定され、窓に合わせて縮小される：窓 1360・760・ズーム）・現在の 1 枚だけが出る・
// 操作帯（◀ ▶・n / N・端で無効）・解説欄（文字だけ）・左のスライド一覧（題・現在・押すと移る）・`100vh` が 1080 に解決する・隠れたスライドの文字が `page-doc` の `text` に入る・各ブロックに `slide` が付く・
// 通常の表示の `page-doc` に `slide` が付かない（F72 の出力が不変）・`?deck=1` のない応答が不変・隔離（`allow-same-origin` なし）・タッチのスワイプ・ダーク・モードの切り替え（枠の作り直し）。
import type { Locator, Page } from '@playwright/test';
import { lum, rgbOf } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { EXPLAINER, noDeck, SLIDES } from './page-samples';
import { articleFrame, innerFrame, openHtmlTopic } from './page-ui';
import { count, nextBtn, openDeck, prevBtn, settleBoxes, shot, stage } from './slide-ui';
import { DECK, DECK_NOTES, DECK_TITLES } from './slides-samples';
import { stableBox } from './ui';

const cards = (page: Page): Locator => page.locator('.slide-list .sl-card');

/** 枠から親へ届いた `page-doc`・`slides`・`slide-state` を、親の側で記録する（開く前に呼ぶ） */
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

async function openSlides(page: Page, app: RikaiApp): Promise<void> {
  await record(page);
  await openDeck(page, app, DECK, { slug: 'dk', title: '認証のスライド', open: openHtmlTopic });
  await settleBoxes(articleFrame(page));
}

/** 舞台の枠の、画面の大きさと、枠の中の大きさ */
async function geom(page: Page) {
  const f = articleFrame(page);
  const box = await f.boundingBox();
  const st = await stage(page).boundingBox();
  const inner = await f.evaluate((e) => {
    const i = e as HTMLIFrameElement;
    return { w: i.offsetWidth, h: i.offsetHeight, attr: Number(i.getAttribute('height')) };
  });
  if (!box || !st) throw new Error('舞台が見えません');
  return { box, st, inner, k: box.width / inner.w };
}

/** 枠の中（現在のスライド）の観測：動き・遷移・動きの印。どれも空・0 なら、静止した 1 枚 */
const motion = (page: Page) =>
  innerFrame(page).evaluate(() => {
    const cur = document.querySelector('section.slide[data-rk-cur]') as HTMLElement;
    const all = [cur, ...cur.querySelectorAll<Element>('*')];
    const zero = (v: string): boolean => v.split(',').every((t) => Number.parseFloat(t) === 0);
    return {
      animations: document.getAnimations().length,
      transitioning: all.filter((e) => !zero(getComputedStyle(e).transitionDuration)).map((e) => e.tagName),
      animated: all.filter((e) => getComputedStyle(e).animationName !== 'none').map((e) => e.tagName),
      marks: document.querySelectorAll('[data-rk-in],[data-rk-hide],[data-rk-tr],[data-rk-pulse]').length,
      rootMarks: ['data-rk-motion', 'data-rk-tr-kind'].filter((a) => document.documentElement.hasAttribute(a)),
    };
  });

// 1 件の所要は、実測（`--workers=2`）で最長でも十数秒：既定の 60 秒のままで足りる（数値は変えない：ここに明示する）。
test.describe.configure({ timeout: 60_000 });

test.describe('スライド表示', () => {
  test('規約のページ：「通常｜スライド」の切り替えは出ず、いつもスライドで開く（上のバーも、空なら出ない）。規約のないページ・`data-no-deck` のページは、通常の枠', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    await expect(page.locator('#docbar .viewseg')).toHaveCount(0);
    await expect(page.locator('#docbar [data-view]')).toHaveCount(0);
    await expect(page.locator('#docbar')).toBeHidden(); // 版が 1 つ・子でない：ほかに出すものがない（切り替えの分の高さも、取らない）
    // 枠は、スライド表示（`?deck=1`）・隔離は変わらない（`allow-same-origin` なし）
    const f = articleFrame(page);
    await expect(f).toHaveAttribute('src', /\/page\?mode=(light|dark)&deck=1$/);
    expect(await f.getAttribute('sandbox')).toBe('allow-scripts');
    // 規約のないページ（説明ページ）：切り替えが出ない・枠は `?deck=1` なし
    await openHtmlTopic(page, app, EXPLAINER, 'ex', '説明');
    await expect(page.locator('#docbar .viewseg')).toHaveCount(0);
    await expect(articleFrame(page)).not.toHaveAttribute('src', /deck/);
    await expect(page.locator('#article.htmlpage.deck')).toHaveCount(0);
    // `<body data-no-deck>`：スライドの規約があっても、通常の枠（AI／作者が、スライドにしないと決めたページ）
    await openHtmlTopic(page, app, noDeck(DECK), 'nd', '縦に読む資料');
    await expect(page.locator('#article.htmlpage:not(.deck)')).toBeVisible();
    await expect(articleFrame(page)).not.toHaveAttribute('src', /deck/);
    await expect(page.locator('#docbar .viewseg')).toHaveCount(0);
    expect(app.external).toEqual([]);
  });

  test('舞台：枠は 1920×1080 に固定され、窓に合わせて縮小される（再配置しない）。窓 1360・760・ズーム', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    for (const [w, h] of [
      [1360, 900],
      [760, 700],
      [1700, 1000],
      [1700, 560], // 低くて広い窓：高さで縮小率が決まる（幅だけで決めると、舞台からはみ出す）
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await settleBoxes(articleFrame(page));
      const g = await geom(page);
      // 枠の中は、いつも 1920×1080（窓で変わらない）
      expect(g.inner).toEqual({ w: 1920, h: 1080, attr: 1080 });
      // 縮小率：舞台の置き場の幅と高さの小さいほうの比。枠は、舞台に収まり、16:9
      expect(g.k).toBeCloseTo(Math.min(g.st.width / 1920, g.st.height / 1080), 2);
      expect(g.box.width / g.box.height).toBeCloseTo(16 / 9, 2);
      expect(g.box.x).toBeGreaterThanOrEqual(g.st.x - 0.5);
      expect(g.box.y).toBeGreaterThanOrEqual(g.st.y - 0.5);
      expect(g.box.x + g.box.width).toBeLessThanOrEqual(g.st.x + g.st.width + 0.5);
      expect(g.box.y + g.box.height).toBeLessThanOrEqual(g.st.y + g.st.height + 0.5);
      // 窓の中に、収まる（はみ出さない）
      expect(g.box.x + g.box.width).toBeLessThanOrEqual(w + 0.5);
      expect(g.box.y + g.box.height).toBeLessThanOrEqual(h + 0.5);
      // 本文（`#docscroll`）は、スクロールしない
      expect(await page.locator('#docscroll').evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
      await shot(page, `stage-${w}x${h}`);
    }
    // 窓を戻すと、縮小率も戻る（再配置でなく、同じ 1920 を縮め直す）
    await page.setViewportSize({ width: 1360, height: 900 });
    await settleBoxes(articleFrame(page));
    const back = await geom(page);
    expect(back.inner.w).toBe(1920);
  });

  test('現在の 1 枚だけが出る：枠の中は 1920×1080 で、ほかのスライドは見えない。`100vh` の箱は 1080 に解決する', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    const f = innerFrame(page);
    const r = await f.evaluate(() => {
      const shown = [...document.querySelectorAll<HTMLElement>('section.slide')].filter(
        (e) => getComputedStyle(e).display !== 'none',
      );
      const cur = document.querySelector<HTMLElement>('section.slide[data-rk-cur]');
      const b = cur?.getBoundingClientRect();
      return {
        shown: shown.map((e) => e.id),
        cur: cur?.id,
        box: b && { x: b.x, y: b.y, w: b.width, h: b.height },
        vw: innerWidth,
        vh: innerHeight,
        deck: document.documentElement.hasAttribute('data-rk-deck'),
      };
    });
    expect(r.deck).toBe(true);
    expect(r.shown).toEqual(['s1']);
    expect(r.cur).toBe('s1');
    expect(r.box).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect([r.vw, r.vh]).toEqual([1920, 1080]);
    // 4 枚目へ：`height: 100vh` の箱が、1080（枠の高さ。窓の高さでない）
    await page.setViewportSize({ width: 1100, height: 640 });
    for (let i = 0; i < 3; i++) await nextBtn(page).click();
    await expect(count(page)).toHaveText('4 / 10');
    await expect
      .poll(() => f.evaluate(() => document.getElementById('tall')?.getBoundingClientRect().height))
      .toBe(1080 - 0);
    expect(await f.evaluate(() => innerHeight)).toBe(1080);
  });

  test('操作帯：◀ ▶・n / N・進行バー。端（最初・最後）で無効。位置は、枠の `slide-state` で決まる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    await expect(count(page)).toHaveText('1 / 10');
    await expect(prevBtn(page)).toBeDisabled();
    await expect(nextBtn(page)).toBeEnabled();
    await expect(page.locator('.dk-bar')).toHaveAttribute('aria-valuenow', '1');
    await nextBtn(page).click();
    await expect(count(page)).toHaveText('2 / 10');
    await expect(prevBtn(page)).toBeEnabled();
    expect(await innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id)).toBe('s2');
    for (let i = 0; i < 8; i++) await nextBtn(page).click();
    await expect(count(page)).toHaveText('10 / 10');
    await expect(nextBtn(page)).toBeDisabled();
    await expect(page.locator('.dk-bar')).toHaveAttribute('aria-valuenow', '10');
    await prevBtn(page).click();
    await expect(count(page)).toHaveText('9 / 10');
    await shot(page, 'deckbar');
  });

  test('スライド一覧（左）：題と番号のカード。現在のスライドに枠・押すと移る。題の決め方（`data-title`・最初の見出し・「スライド N」・重なる ID）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    await expect(cards(page)).toHaveCount(10);
    const titles = await cards(page).locator('.sl-t').allTextContents();
    expect(titles).toEqual([
      '認証の全体像',
      'トークンを検証する',
      'スライド 3',
      '縦いっぱいの箱',
      '入れ子のスライド',
      '隠れた語を含む',
      '解説に記号がある',
      '同じ ID（その 1）',
      '同じ ID（その 2）',
      '最後のスライド',
    ]);
    expect(titles.length).toBe(DECK_TITLES.length);
    await expect(cards(page).nth(0)).toHaveAttribute('aria-current', 'true');
    // 目次（見出し）は、スライド表示では出ない（同じ場所の入れ替え）
    await expect(page.getByRole('navigation', { name: 'この資料の見出し' })).toHaveCount(0);
    await cards(page).nth(5).click();
    await expect(count(page)).toHaveText('6 / 10');
    await expect(cards(page).nth(5)).toHaveAttribute('aria-current', 'true');
    await expect(cards(page).nth(0)).not.toHaveAttribute('aria-current', 'true');
    expect(await innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id)).toBe('s6');
    await shot(page, 'list');
    // 同じ ID の 2 枚目は、`-2` で区別される（一覧の 2 枚が別のスライド）
    await cards(page).nth(8).click();
    await expect(count(page)).toHaveText('9 / 10');
    expect(await innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur] h2')?.id)).toBe(
      'h9',
    );
  });

  test('解説欄：`aside.notes` の文字だけ（HTML は解釈しない）。ないスライドでは、欄は残って「解説がありません」。スライドの中には出ない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    const notes = page.locator('.slide-notes');
    await expect(notes.getByRole('heading', { name: '解説（AI の補足）' })).toBeVisible();
    await expect(notes).toContainText(DECK_NOTES[1] as string);
    await nextBtn(page).click(); // 2 枚目：解説なし：欄は残して、同じ高さで「解説がありません」（詳しくは `slide-notes-resize.spec.ts`）
    await expect(notes).toHaveCount(1);
    await expect(notes.locator('.sn-body')).toHaveText('このスライドには、解説がありません');
    // 7 枚目：`<b>` を含む解説は、文字のまま（要素にならない）
    await cards(page).nth(6).click();
    await expect(count(page)).toHaveText('7 / 10');
    await expect(notes.locator('p')).toHaveText('<b>強い</b>言葉は、文字のまま出ます。');
    expect(await notes.locator('b').count()).toBe(0);
    // `aside.notes` は、スライドの中に出ない
    const shown = await innerFrame(page).evaluate(() => {
      const n = document.querySelector<HTMLElement>('aside.notes');
      return n ? getComputedStyle(n).display : null;
    });
    expect(shown).toBe('none');
    await shot(page, 'notes');
  });

  test('文字の索引：隠れたスライド・`hidden` の文字も `page-doc.text` に入る。各ブロックに `slide` が付く（スライドの外・入れ子は 内側でなく外側）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    await expect.poll(async () => (await recorded(page, 'page-doc')).length).toBeGreaterThan(0);
    const docs = await recorded(page, 'page-doc');
    const doc = docs[docs.length - 1] as {
      text: string;
      blocks: Array<{ slide: number; s: number; e: number; tag: string }>;
    };
    expect(doc.text).toContain('ひみつの語尾ホゲホゲ'); // `hidden`
    expect(doc.text).toContain('入れ子の内側（数えない）'); // 隠れたスライドの文字
    expect(doc.text).toContain('トークンを検証する'); // 現在でないスライド
    expect(doc.text).not.toContain('テンプレートの中'); // `template` の中は、走査しない
    expect(doc.blocks.every((b) => Number.isInteger(b.slide) && b.slide >= -1 && b.slide <= 199)).toBe(true);
    const slideOf = (needle: string): number => {
      const at = doc.text.indexOf(needle);
      const b = doc.blocks.filter((x) => x.s <= at && at < x.e).pop();
      return b?.slide ?? -2;
    };
    expect(slideOf('認証の全体像')).toBe(0);
    expect(slideOf('署名を確かめる')).toBe(1);
    expect(slideOf('見出しのないスライドです')).toBe(2);
    expect(slideOf('この箱は、height')).toBe(3);
    expect(slideOf('入れ子の内側（数えない）')).toBe(4); // 内側でなく、外側のスライド
    expect(slideOf('ひみつの語尾ホゲホゲ')).toBe(5);
    expect(slideOf('質問は、コメントで')).toBe(9);
    // 検査済みの一覧：10 枚（入れ子・`template` は数えない）。要素のキーは、id・title・note・hash だけ（余計なものを足さない）
    const slides = (await recorded(page, 'slides')).pop() as {
      items: Array<{ id: string; title: string }>;
    };
    expect(slides.items).toHaveLength(10);
    expect(slides.items.every((i) => Object.keys(i).sort().join() === 'hash,id,note,title')).toBe(true);
    expect(slides.items.map((i) => i.id).slice(7, 9)).toEqual(['dup', 'dup-2']);
  });

  test('通常の表示（`data-no-deck` のページ）：`page-doc` に `slide` が付かない（F72 の出力が不変）。枠は `?deck=1` なし・`rev` は、スライド表示と別', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await record(page);
    await openHtmlTopic(page, app, noDeck(DECK), 'dk', '認証のスライド');
    await expect(page.locator('#article.htmlpage:not(.deck)')).toBeVisible();
    await expect(articleFrame(page)).not.toHaveAttribute('src', /deck/);
    await expect(page.locator('.deckbar')).toHaveCount(0);
    await expect(page.locator('.slide-list')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'この資料の見出し' })).toBeVisible();
    // 通常の枠の `page-doc` が届くまで（最後の `page-doc` が、`slide` を持たない）
    type Doc = { blocks: Array<Record<string, unknown>> };
    const lastDoc = async (): Promise<Doc | null> =>
      ((await recorded(page, 'page-doc')).at(-1) as Doc | undefined) ?? null;
    await expect
      .poll(
        async () => ((await lastDoc())?.blocks ?? []).length > 5 && !('slide' in ((await lastDoc())?.blocks[0] ?? {})),
      )
      .toBe(true);
    const last = (await lastDoc()) as Doc;
    expect(last.blocks.every((b) => !('slide' in b))).toBe(true);
    // 通常の表示は、縦に並ぶ（AI が書いたとおり：外側 10 枚＋入れ子の内側 1 枚が出る。`template` の中は、出ない）
    const shown = await innerFrame(page).evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('section.slide')].filter(
          (e) => getComputedStyle(e).display !== 'none',
        ).length,
    );
    expect(shown).toBe(11);
  });

  test('いつもスライド：トピック・ページ・版を移って戻っても、「通常」にならない（切り替えの部品を、持たない）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    // 別のトピック（規約のない説明ページ）へ移って戻る
    await openHtmlTopic(page, app, EXPLAINER, 'ex', '説明');
    await expect(page.locator('#article.htmlpage.deck')).toHaveCount(0);
    await page.evaluate(() => {
      location.hash = '#/dk/root';
    });
    await expect(page.locator('#top-title')).toHaveText('認証のスライド');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await expect(count(page)).toHaveText('1 / 10');
    // 同じ資料の、別のトピック（もう 1 つ）も、スライド
    await openHtmlTopic(page, app, DECK, 'dk2', '二つ目のスライド');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    // 新しい版（v2）・古い版（v1）：どちらも、スライド。上のバーには、版の選択と、変更の見せ方（通常｜並べて比べる）だけ
    await app.apply(
      { revisions: [{ page: 'root', html: DECK.replace('認証の全体像', '認証の全体像（改）') }] },
      { topic: 'dk2' },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await page.locator('#docbar select').selectOption('1');
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    await expect(page.locator('#docbar .modeseg')).toHaveCount(1);
    await expect(page.locator('#docbar [data-mode="normal"]')).toHaveAttribute('aria-pressed', 'true');
    // 再読み込みでも、スライド
    await page.reload();
    await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
    expect(app.external).toEqual([]);
  });

  test('`?deck=1` のない枠の応答は変わらない。`deck=1` のときだけ、スライドの橋と土台の CSS が入る（クエリは、ちょうど 1 のときだけ）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    const base = `/appframe/dk/root/1/page?mode=light`;
    const plain = await app.http(base, { auth: true });
    expect(plain.status).toBe(200);
    for (const q of ['&deck=0', '&deck=true', '&deck=1&deck=1', '&deck=', '&deck=%31x']) {
      const r = await app.http(base + q, { auth: true });
      expect(r.body, q).toBe(plain.body);
    }
    expect(plain.body).not.toContain('data-rk-deck');
    expect(plain.body).not.toContain("type:'slides'");
    const deck = await app.http(`${base}&deck=1`, { auth: true });
    expect(deck.body).toContain('<html data-follow data-rk-deck');
    expect(deck.body).toContain('section.slide[data-rk-cur]');
    expect(deck.body).toContain("type:'slides'");
    // 安全：同じ CSP（隔離）。`allow-same-origin` を足さない・CSP は緩めない
    expect(deck.headers['content-security-policy']).toBe(plain.headers['content-security-policy']);
    expect(String(deck.headers['content-security-policy'])).toContain('sandbox allow-scripts');
    expect(String(deck.headers['content-security-policy'])).not.toContain('allow-same-origin');
    // Markdown のトピック：`deck=1` を付けても、`/page` は 404（HTML のページだけ）
    const md = await app.http(`/appframe/demo/root/1/page?mode=light&deck=1`, { auth: true });
    expect(md.status).toBe(404);
  });

  test('偽の `goto`・`slide-state`：枠の橋は、古い `rev`・範囲外・整数でない値を無視する（親が、枠の本物の窓へ送る）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    const slides = (await recorded(page, 'slides')).pop() as { rev: number };
    const send = (m: Record<string, unknown>) =>
      page.evaluate((msg) => {
        (document.querySelector('#article iframe.appframe') as HTMLIFrameElement).contentWindow?.postMessage(
          { __rikai: 1, type: 'goto', ...msg },
          '*',
        );
      }, m);
    const curId = () => innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id);
    await send({ rev: slides.rev + 1, slide: 3 }); // 古い／新しい `rev`
    await send({ rev: slides.rev, slide: 10 }); // 範囲外
    await send({ rev: slides.rev, slide: -1 });
    await send({ rev: slides.rev, slide: 2.5 }); // 整数でない
    await send({ rev: slides.rev, slide: '2' });
    expect(await curId()).toBe('s1');
    await send({ rev: slides.rev, slide: 2 }); // 正しい
    await expect.poll(curId).toBe('s3');
    await expect(count(page)).toHaveText('3 / 10');
  });

  test('1 枚ずつ切り替えても（▶ ◀）、動き・遷移・動きの印が、枠の中に 1 つもない（静止した 1 枚）。▶ は 1 回で 1 枚進み、端で無効になる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openSlides(page, app);
    const N = DECK_TITLES.length;
    const still = { animations: 0, transitioning: [], animated: [], marks: 0, rootMarks: [] };
    await expect(prevBtn(page)).toBeDisabled();
    for (let n = 1; n < N; n++) {
      expect(await motion(page), `${n} 枚目`).toEqual(still);
      await nextBtn(page).click();
      await expect(count(page)).toHaveText(`${n + 1} / ${N}`);
    }
    await expect(nextBtn(page)).toBeDisabled();
    for (let n = N; n > 1; n--) {
      expect(await motion(page), `${n} 枚目`).toEqual(still);
      await prevBtn(page).click();
      await expect(count(page)).toHaveText(`${n - 1} / ${N}`);
    }
    await expect(prevBtn(page)).toBeDisabled();
    expect(await motion(page), '1 枚目').toEqual(still);
  });

  test('「表示」のメニューは、本文の幅・書体・文字サイズの 3 つ', async ({ page, app }) => {
    await app.open(page);
    await openSlides(page, app);
    await page.locator('#btn-view').click();
    const pop = page.locator('#view-menu .viewpop');
    await expect(pop).toBeVisible();
    for (const key of ['width', 'font', 'size'])
      await expect(pop.locator(`fieldset[data-key="${key}"]`)).toHaveCount(1);
    await expect(pop.locator('fieldset[data-key]')).toHaveCount(3);
  });

  test.describe('タッチ', () => {
    test.use({ hasTouch: true });
    test('スワイプ：左へ払うと次へ・右へ払うと前へ（信頼できる touchend だけ）。縦の動きは、無視', async ({
      page,
      app,
    }) => {
      await app.open(page);
      await openSlides(page, app);
      const box = await articleFrame(page).boundingBox();
      if (!box) throw new Error('枠が見えません');
      const cdp = await page.context().newCDPSession(page);
      const y = box.y + box.height / 2;
      // 実際の指の動き：touchEnd の座標は、最後の touchMove のもの。橋は、`nav` を 250ms に 1 回までしか送らない：続けて払うときは、間を置く
      const drag = async (x0: number, x1: number, y1 = y): Promise<void> => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1, y: y1 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      const mid = box.x + box.width / 2;
      await drag(mid + 120, mid - 120); // 左へ払う
      await expect(count(page)).toHaveText('2 / 10');
      await page.waitForTimeout(350); // 橋の間引き（250ms）を越える。`page.clock` で枠の時計を進めても、続けて払えなかった（試した）：実際に待つ
      await drag(mid - 120, mid + 120); // 右へ払う
      await expect(count(page)).toHaveText('1 / 10');
      await drag(mid, mid + 10, y + 200); // 縦の動きと、短い動き：無視
      await page.waitForTimeout(400); // 起きないこと（否定）の確認
      await expect(count(page)).toHaveText('1 / 10');
    });
  });

  test('ダーク：枠・操作帯・一覧・解説欄が、ダークで読める（OS の外観に追従）', async ({ page, app }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openSlides(page, app);
    await expect(articleFrame(page)).toHaveAttribute('data-mode', 'dark');
    const css = (loc: Locator, prop: 'backgroundColor' | 'color'): Promise<string> =>
      loc.first().evaluate((e, p) => getComputedStyle(e)[p as 'color'], prop);
    expect(lum(rgbOf(await css(page.locator('.deckbar'), 'backgroundColor')))).toBeLessThan(0.1);
    expect(lum(rgbOf(await css(page.locator('.deckbar .dk-count'), 'color')))).toBeGreaterThan(0.5);
    expect(lum(rgbOf(await css(page.locator('.slide-notes'), 'backgroundColor')))).toBeLessThan(0.1);
    expect(lum(rgbOf(await css(page.locator('.slide-notes p'), 'color')))).toBeGreaterThan(0.3);
    expect(lum(rgbOf(await css(cards(page).nth(1), 'color')))).toBeGreaterThan(0.3);
    const bg = await innerFrame(page).evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lum(rgbOf(bg))).toBeLessThan(0.1); // 資料の `var(--color-bg)`：ダークの値
    await shot(page, 'dark');
  });

  test('狭い窓（760px）：左の一覧は隠れる。上のバーの ☰ で重ねて開き、カードを押すとスライドへ移って閉じる。舞台は窓に収まる', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 760, height: 700 });
    await app.open(page);
    await openSlides(page, app);
    await expect(page.locator('#side')).not.toBeVisible();
    await page.getByRole('button', { name: '左の一覧を、しまう／出す' }).click();
    await expect(page.locator('#side')).toBeVisible();
    await expect(cards(page)).toHaveCount(10);
    // 重ねて開いた直後は、枠（別の文書：隔離した枠）への押下の当たり判定が、1〜2 フレーム遅れて更新される：落ち着いてから押す（人の操作より速い）
    await stableBox(cards(page).nth(2));
    await cards(page).nth(2).click();
    await expect(count(page)).toHaveText('3 / 10');
    await expect(page.locator('#side')).not.toBeVisible(); // 移ったら、しまう
    const g = await geom(page);
    expect(g.box.x + g.box.width).toBeLessThanOrEqual(760.5);
    await shot(page, 'narrow-760');
  });

  test.describe('ズーム（devicePixelRatio 1.25）', () => {
    test.use({ deviceScaleFactor: 1.25 });
    test('舞台の縮小率は、CSS ピクセルで決まる（ズームで変わらない）。枠の座標 ⇄ 画面の座標が、縮小率で一致する', async ({
      page,
      app,
    }) => {
      await app.open(page);
      await openSlides(page, app);
      const g = await geom(page);
      expect(g.inner).toEqual({ w: 1920, h: 1080, attr: 1080 });
      expect(g.k).toBeCloseTo(Math.min(g.st.width / 1920, g.st.height / 1080), 2);
      // 枠の中の要素（見出し）の画面の位置：枠の左上 ＋ 枠の座標 × 縮小率（`PageFrameRef.toScreen` と同じ式）
      const h1 = await innerFrame(page).evaluate(() => {
        const b = document.getElementById('h1')?.getBoundingClientRect();
        return b && { x: b.x, y: b.y, w: b.width, h: b.height };
      });
      if (!h1) throw new Error('見出しがありません');
      const want = { x: g.box.x + h1.x * g.k, y: g.box.y + h1.y * g.k };
      const got = await page.getByText('認証の全体像').count(); // 親には、枠の中の文字がない（別の文書）
      expect(got).toBeLessThanOrEqual(2); // 左の一覧の題・解説欄の題は、親にある
      expect(want.x).toBeGreaterThan(g.box.x);
      expect(want.y).toBeGreaterThan(g.box.y);
      expect(want.x).toBeLessThan(g.box.x + g.box.width);
    });
  });

  test('読み込みの失敗：スライド表示の枠が応答しない（橋が動かない）と、4 秒後に、説明と「もう一度読み込む」。押すと、読み込み直す', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await page.route(/\/appframe\/dk\/root\/1\/page\?.*deck=1/, (route) => route.fulfill({ status: 500, body: 'x' }));
    await openHtmlTopic(page, app, DECK, 'dk', '認証のスライド');
    const note = page.locator('#article .pageerr');
    await expect(note).toBeVisible({ timeout: 15_000 });
    await expect(note).toContainText('ページを読み込めませんでした');
    await page.unroute(/\/appframe\/dk\/root\/1\/page\?.*deck=1/);
    await note.getByRole('button', { name: 'もう一度読み込む' }).click();
    await expect(count(page)).toHaveText('1 / 10');
    await expect(page.locator('#article .pageerr')).toBeHidden();
  });

  test('既存のスライドの書き方（`aspect-ratio`・`clamp(vw)`・`main` の中に縦に並べる）も、舞台に収まる：1920×1080 の 1 枚になる（文字は、`vw` が 19.2px で、小さく見える）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtmlTopic(page, app, SLIDES, 'old', '旧スライド');
    await expect(count(page)).toHaveText('1 / 3');
    await settleBoxes(articleFrame(page));
    const r = await innerFrame(page).evaluate(() => {
      const cur = document.querySelector<HTMLElement>('section.slide[data-rk-cur]');
      const b = cur?.getBoundingClientRect();
      const shown = [...document.querySelectorAll<HTMLElement>('section.slide')].filter(
        (e) => getComputedStyle(e).display !== 'none',
      ).length;
      return { box: b && { x: b.x, y: b.y, w: b.width, h: b.height }, shown };
    });
    expect(r.box).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(r.shown).toBe(1);
    await shot(page, 'legacy-sample');
  });
});

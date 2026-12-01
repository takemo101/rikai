// 書き出した HTML の、左サイドバーの目次（見出しメニュー。F71）の e2e：実際の Chrome で、書き出したファイルを `file://` で開く。
// サイドバーの有無（見出し 2 つ未満では出さない）・項目で移動（履歴を積まない）・ハッシュで開く・スクロール連動の強調・開閉と保存・狭い窓のドロワー（Esc・外・項目・焦点・スクロールは止めない）・
// スクリプトなし・キーボード・ライト／ダーク（AA）・印刷・長い見出し・見出しが多い資料・本文の幅と枠の高さ・通信 0／スクリプトは定数の 1 つだけ。資料は作り物。
import type { Browser, Locator, Page } from '@playwright/test';
import { HOST_SCRIPT } from '../src/web/doc/export/exportScript';
import { download, openFile, removeSaved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';

test.afterAll(removeSaved);

const BT = '```';
const TITLE = '見出しの多い資料';
const LONG = 'とても長い見出しの文字です、'.repeat(8);

/** 段落（高さの稼ぎ） */
const filler = (k: string): string =>
  Array.from({ length: 5 }, (_, i) => `段落 ${k}-${i + 1}。${'あいうえお、かきくけこ。'.repeat(18)}`).join('\n\n');

/** 見出しの多い資料：題の H1・導入・状態で高さが変わる枠（目次の位置合わせの確認）・章 `sections` × （H2 ＋ H3 2 つ）。1 章に、長い見出し・広い表・長いコード */
function bigDoc(sections: number): string {
  const frame = `${BT}html-app
<meta name="color-scheme" content="light dark">
<style>body{margin:0;padding:4px;background:var(--color-bg);color:var(--color-ink);font-family:var(--font-sans)}.row{height:70px;border-bottom:1px solid var(--color-line)}</style>
<button id="grow" type="button">増やす</button>
<div id="rows"></div>
<script>
  var n = 4;
  function draw() { var r = document.getElementById('rows'); r.textContent = ''; for (var i = 0; i < n; i++) { var d = document.createElement('div'); d.className = 'row'; d.textContent = '行 ' + (i + 1); r.appendChild(d); } }
  document.getElementById('grow').onclick = function () { n += 3; draw(); };
  draw();
</script>
${BT}`;
  let md = `# ${TITLE}\n\n導入の段落です。\n\n${frame}\n\n`;
  for (let s = 1; s <= sections; s++) {
    const title = s === 2 ? LONG : `第 ${s} 章`;
    md += `## ${title}\n\n${filler(`${s}`)}\n\n`;
    if (s === 1)
      md += `| 列 A | 列 B | 列 C | 列 D | 列 E | 列 F |\n| --- | --- | --- | --- | --- | --- |\n| ${'とても長い文字列です。'.repeat(6)} | b | c | d | e | f |\n\n${BT}js\nconst long = "${'x'.repeat(200)}";\n${BT}\n\n`;
    md += `### ${s}.1 節\n\n${filler(`${s}.1`)}\n\n### ${s}.2 節\n\n${filler(`${s}.2`)}\n\n`;
  }
  return md;
}

async function exportOf(page: Page, app: RikaiApp, slug: string, md: string): Promise<{ file: string; html: string }> {
  await page.setViewportSize({ width: 1360, height: 900 });
  await app.switchTopic(page, slug, TITLE, md);
  await expect(page.locator('#article .blk').first()).toBeVisible();
  const saved = await download(page);
  return { file: saved.file, html: saved.html };
}

/** 窓の上端から見た、見出しの位置 */
const topOf = (p: Page, id: string): Promise<number> =>
  p.evaluate((i) => (document.getElementById(i) as HTMLElement).getBoundingClientRect().top, id);
const nav = (p: Page): Locator => p.locator('#rk-toc');
const toggle = (p: Page): Locator => p.getByRole('button', { name: /^目次を(開く|閉じる)$/ });
const item = (p: Page, n: number): Locator => p.locator('#rk-toc a').nth(n);
const current = (p: Page): Promise<number> =>
  p.evaluate(() =>
    [...document.querySelectorAll('#rk-toc a')].findIndex((a) => a.getAttribute('aria-current') === 'location'),
  );
const instant = (p: Page, y: number | 'end'): Promise<void> =>
  p.evaluate(
    (to) => window.scrollTo({ top: to === 'end' ? document.documentElement.scrollHeight : to, behavior: 'instant' }),
    y,
  );

const PARSE = `(s) => { const n = (s.match(/-?[0-9.]+/g) || []).map(Number); return s.startsWith('color(') ? [n[1] * 255, n[2] * 255, n[3] * 255, n[4] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1]; }`;
/** サイドバーの文字（題・ラベル・項目〔H2・H3・強調〕）の、地に対するコントラストの最低（AA：4.5） */
const tocContrast = (p: Page): Promise<{ min: number; worst: string }> =>
  p.evaluate(`(() => {
    const parse = ${PARSE};
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] >= 0.99) return c; } return [255, 255, 255, 1]; };
    let min = 99, worst = '';
    const sel = ['.rk-toc-title', '.rk-toc-label', '.rk-toc-a[data-lv="0"]', '.rk-toc-a[data-lv="1"]', '.rk-toc-a[data-lv="2"]', '.rk-toc-a[aria-current]'];
    for (const s of sel) for (const el of [...document.querySelectorAll(s)].slice(0, 2)) {
      if (el.getBoundingClientRect().width === 0) continue;
      const a = lum(parse(getComputedStyle(el).color)), b = lum(bgOf(el));
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (r < min) { min = r; worst = s; }
    }
    return { min: Math.round(min * 100) / 100, worst };
  })()`) as Promise<{ min: number; worst: string }>;

async function opened(
  browser: Browser,
  page: Page,
  app: RikaiApp,
  slug: string,
  md: string,
  o: Parameters<typeof openFile>[2] = {},
) {
  const { file, html } = await exportOf(page, app, slug, md);
  const op = await openFile(browser, file, o);
  return { file, html, ...op };
}

test.describe('サイドバーの有無・中身・配置（広い窓）', () => {
  test('見出しの多い資料：左に固定のサイドバー（幅 272px）・題・項目（題と同じ H1 を省く）・字下げ・本文はその右。通信 0・CSP 違反 0・スクリプトは定数の 1 つだけ', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-a', bigDoc(15));
    const p = o.page;
    await expect(nav(p)).toBeVisible();
    await expect(nav(p)).toHaveAttribute('aria-label', '目次');
    await expect(p.locator('.rk-toc-title')).toHaveText(TITLE);
    const links = p.locator('#rk-toc a');
    await expect(links).toHaveCount(15 * 3); // 章 15 ×（H2 ＋ H3 2）。題の H1 は、項目にならない
    await expect(links.first()).toHaveText('第 1 章');
    await expect(links.filter({ hasText: TITLE })).toHaveCount(0);
    // 字下げ：H2 より H3 が深い
    const pad = await p.evaluate(() =>
      [0, 1, 2].map((i) =>
        parseFloat(getComputedStyle(document.querySelectorAll('#rk-toc a')[i] as Element).paddingLeft),
      ),
    );
    expect(pad[1] as number).toBeGreaterThan(pad[0] as number);
    expect(pad[1]).toBe(pad[2]);
    // 配置
    const g = await p.evaluate(() => {
      const n = (document.getElementById('rk-toc') as HTMLElement).getBoundingClientRect();
      const a = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
      return {
        pos: getComputedStyle(document.getElementById('rk-toc') as Element).position,
        nW: n.width,
        nBottom: n.bottom,
        a: [a.left, a.right, a.width],
        vw: innerWidth,
        vh: innerHeight,
        docW: document.documentElement.scrollWidth,
      };
    });
    expect(g.pos).toBe('fixed');
    expect(g.nW).toBe(272);
    expect(g.nBottom).toBe(g.vh);
    expect(g.a[0]).toBeGreaterThanOrEqual(272); // 本文は、サイドバーの右
    expect(g.a[2]).toBe(720);
    // 本文は、サイドバーを除いた幅の中央
    expect(Math.abs((g.a[0] as number) - 272 - (g.vw - (g.a[1] as number)))).toBeLessThanOrEqual(1);
    expect(g.docW).toBeLessThanOrEqual(g.vw);
    // 安全
    await p.waitForTimeout(400);
    expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.textContent))).toEqual([HOST_SCRIPT]);
    expect(o.requests).toEqual([]);
    expect(o.errors).toEqual([]);
    expect(o.pageErrors).toEqual([]);
    await o.close();
  });

  test('数式入りの H1：題（<title>・サイドバーの題）は、画面の目次と同じ、数式の元の文字（描いた数式の文字は混ざらない）。先頭の H1 は、題と同じなので、項目から省く', async ({
    page,
    app,
    browser,
  }) => {
    const md = '# 式 $x^2$\n\n導入の段落です。\n\n## 一\n\n本文\n\n## 二\n\n本文\n';
    const o = await opened(browser, page, app, 'tc-math', md);
    const p = o.page;
    await expect(page.locator('nav.toc .toc-item').first()).toHaveText('式 $x^2$'); // 画面の目次（比べる基準）
    expect(await p.title()).toBe('式 $x^2$');
    await expect(p.locator('.rk-toc-title')).toHaveText('式 $x^2$');
    await expect(p.locator('#rk-toc a')).toHaveText(['一', '二']); // 題と同じ先頭の H1 は、省く
    await o.close();
  });

  test('見出しが少ない資料（題を省いて 1 つ・0 個）：サイドバー・目次のボタン・スキップが出ない。本文は従来の見た目（中央・幅 720px）。スクリプトは、外観・枠だけのまま', async ({
    page,
    app,
    browser,
  }) => {
    for (const [slug, md] of [
      ['tc-b1', '# 題\n\n本文\n\n## 一つだけ\n\n本文\n'],
      ['tc-b2', '# 題\n\n本文だけの短い資料\n'],
    ] as const) {
      const o = await opened(browser, page, app, slug, md);
      const p = o.page;
      await expect(p.locator('nav, #rk-toc-toggle, .rk-backdrop, .rk-skip')).toHaveCount(0);
      expect(await p.evaluate(() => document.documentElement.className)).not.toContain('rk-has-toc');
      const a = await p.evaluate(() => {
        const r = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
        return { left: r.left, right: innerWidth - r.right, w: r.width };
      });
      expect(a.w).toBe(720);
      expect(Math.abs(a.left - a.right)).toBeLessThanOrEqual(1); // 中央
      await expect(p.getByRole('button', { name: 'ライトとダークを切り替える' })).toBeVisible();
      expect(await p.locator('script').evaluateAll((n) => n.map((e) => e.textContent))).toEqual([HOST_SCRIPT]);
      await o.close();
    }
  });

  test('長い見出し：項目は折り返す（横にはみ出さない・押す場所は 28px 以上）。項目の文字は、省略しない', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-c', bigDoc(3));
    const p = o.page;
    const long = p.locator('#rk-toc a', { hasText: LONG.slice(0, 10) });
    await expect(long).toHaveText(LONG);
    const m = await p.evaluate(() => {
      const n = document.getElementById('rk-toc') as HTMLElement;
      const as = [...document.querySelectorAll<HTMLElement>('#rk-toc a')];
      return {
        sw: n.scrollWidth,
        cw: n.clientWidth,
        minH: Math.min(...as.map((a) => a.getBoundingClientRect().height)),
        longH: as.find((a) => a.textContent?.startsWith('とても'))?.getBoundingClientRect().height ?? 0,
      };
    });
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    expect(m.minH).toBeGreaterThanOrEqual(28);
    expect(m.longH).toBeGreaterThan(60);
    await o.close();
  });
});

test.describe('項目で移動・ハッシュで開く・スクロール連動の強調', () => {
  test('項目を押す：見出しへ移る（固定ボタンの下）・履歴を積まない（history.length 不変）・ハッシュが更新される・見出しに焦点・項目が強調される。戻るで、書き出し前の場所へ', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-d', bigDoc(15));
    const p = o.page;
    const len = await p.evaluate(() => history.length);
    for (const n of [10, 22, 5]) {
      await item(p, n).click();
      const id = ((await item(p, n).getAttribute('href')) as string).slice(1);
      await expect.poll(async () => Math.round(await topOf(p, id))).toBeGreaterThanOrEqual(60);
      await expect.poll(async () => Math.round(await topOf(p, id))).toBeLessThanOrEqual(68);
      expect(await p.evaluate(() => location.hash)).toBe(`#${id}`);
      expect(await p.evaluate((i) => document.activeElement?.id === i, id)).toBe(true);
      await expect.poll(() => current(p)).toBe(n);
      await expect(item(p, n)).toHaveAttribute('aria-current', 'location');
    }
    expect(await p.evaluate(() => history.length)).toBe(len);
    await o.close();
  });

  test('URL のハッシュで開く：その見出しが、固定ボタンの下に着く（枠の高さが変わっても、操作するまで合わせ直す）。項目が強調される。リロードでも同じ', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const first = await opened(browser, page, app, 'tc-e', bigDoc(15));
    const id = (await item(first.page, 31).getAttribute('href'))?.slice(1) as string;
    await first.close();
    const o = await openFile(browser, first.file, { hash: `#${id}` });
    const p = o.page;
    await expect.poll(async () => Math.round(await topOf(p, id)), { timeout: 10_000 }).toBeGreaterThanOrEqual(60);
    await expect.poll(async () => Math.round(await topOf(p, id))).toBeLessThanOrEqual(68);
    await expect.poll(() => current(p)).toBe(31);
    await p.waitForTimeout(1500); // 枠の高さの知らせ・読み込みが済んだあとも、ずれない
    expect(Math.round(await topOf(p, id))).toBeLessThanOrEqual(68);
    expect(Math.round(await topOf(p, id))).toBeGreaterThanOrEqual(60);
    await p.reload();
    await expect.poll(() => current(p)).toBe(31);
    expect(Math.round(await topOf(p, id))).toBeLessThanOrEqual(80);
    await o.close();
  });

  test('スクロールで、強調が変わる。最初は先頭の項目・途中は読んでいる見出し・いちばん下で最後の見出し。強調は、色だけでなく太字＋左の線', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-f', bigDoc(15));
    const p = o.page;
    await expect.poll(() => current(p)).toBe(0);
    for (const n of [7, 20, 33]) {
      const id = ((await item(p, n).getAttribute('href')) as string).slice(1);
      const y = await p.evaluate(
        (i) => scrollY + (document.getElementById(i) as HTMLElement).getBoundingClientRect().top - 40,
        id,
      );
      await instant(p, y);
      await expect.poll(() => current(p)).toBe(n);
    }
    await instant(p, 'end');
    await expect.poll(() => current(p)).toBe(15 * 3 - 1);
    const look = await item(p, 15 * 3 - 1).evaluate((a) => {
      const cs = getComputedStyle(a);
      return { weight: cs.fontWeight, border: cs.borderLeftColor, bw: cs.borderLeftWidth, bg: cs.backgroundColor };
    });
    expect(Number(look.weight)).toBeGreaterThanOrEqual(600);
    expect(look.bw).toBe('2px');
    expect(look.border).not.toBe('rgba(0, 0, 0, 0)');
    await o.close();
  });

  test('見出しが多い資料：強調された項目が、サイドバーの外に出ないよう、サイドバーの中だけがスクロールする（本文は、動かさない）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-g', bigDoc(15), { height: 700 });
    const p = o.page;
    const scrollable = await p.evaluate(() => {
      const n = document.getElementById('rk-toc') as HTMLElement;
      return n.scrollHeight > n.clientHeight + 50;
    });
    expect(scrollable).toBe(true); // 45 項目：サイドバーは、独立してスクロールする
    for (const n of [12, 30, 44]) {
      const id = ((await item(p, n).getAttribute('href')) as string).slice(1);
      const y = await p.evaluate(
        (i) => scrollY + (document.getElementById(i) as HTMLElement).getBoundingClientRect().top - 40,
        id,
      );
      await instant(p, n === 44 ? 'end' : y);
      await expect.poll(() => current(p)).toBe(n);
      await expect
        .poll(async () =>
          item(p, n).evaluate((a) => {
            const r = a.getBoundingClientRect();
            const nv = (document.getElementById('rk-toc') as HTMLElement).getBoundingClientRect();
            return r.top >= nv.top && r.bottom <= nv.bottom;
          }),
        )
        .toBe(true);
    }
    // サイドバーの中のスクロールは、本文を動かさない
    const y0 = await p.evaluate(() => scrollY);
    await p.evaluate(() => ((document.getElementById('rk-toc') as HTMLElement).scrollTop = 0));
    expect(await p.evaluate(() => scrollY)).toBe(y0);
    await o.close();
  });
});

test.describe('移動の途中', () => {
  test('遠い項目を押して、なめらかに移動する間、強調は、途中の見出しを通り過ぎない（押した項目に固定）。移動が終わったあとは、読んでいる見出しに従う', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-p', bigDoc(15));
    const p = o.page;
    await p.evaluate(() => {
      const seen: number[] = [];
      (window as unknown as { __seen: number[] }).__seen = seen;
      new MutationObserver(() => {
        const i = [...document.querySelectorAll('#rk-toc a')].findIndex(
          (a) => a.getAttribute('aria-current') === 'location',
        );
        if (seen.at(-1) !== i) seen.push(i);
      }).observe(document.getElementById('rk-toc') as Element, {
        attributes: true,
        subtree: true,
        attributeFilter: ['aria-current'],
      });
    });
    await item(p, 40).click();
    const id = ((await item(p, 40).getAttribute('href')) as string).slice(1);
    await expect.poll(async () => Math.round(await topOf(p, id))).toBeLessThanOrEqual(68);
    await p.waitForTimeout(500);
    expect(await p.evaluate(() => (window as unknown as { __seen: number[] }).__seen)).toEqual([40]);
    await o.close();
  });
});

test.describe('開閉と保存（広い窓）', () => {
  test('ボタンで閉じる → 本文が中央へ・ボタンの名前が「目次を開く」・aria-expanded=false。リロードしても閉じたまま（localStorage）。開き直すと、開いたまま', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-h', bigDoc(4));
    const p = o.page;
    const centered = () =>
      p.evaluate(() => {
        const r = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
        return Math.abs(r.left - (innerWidth - r.right));
      });
    await expect(toggle(p)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle(p)).toHaveAttribute('aria-controls', 'rk-toc');
    const box = (await toggle(p).boundingBox()) as { width: number; height: number };
    expect(box.width).toBeGreaterThanOrEqual(32);
    expect(box.height).toBeGreaterThanOrEqual(32);
    await toggle(p).click();
    await expect(nav(p)).toBeHidden();
    await expect(toggle(p)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(p)).toHaveAttribute('aria-label', '目次を開く');
    expect(await centered()).toBeLessThanOrEqual(1);
    expect(await p.evaluate(() => localStorage.getItem('rikai-html-toc'))).toBe('closed');
    await p.reload();
    await expect(nav(p)).toBeHidden();
    await expect(toggle(p)).toHaveAttribute('aria-expanded', 'false');
    await toggle(p).click();
    await expect(nav(p)).toBeVisible();
    await p.reload();
    await expect(nav(p)).toBeVisible();
    await expect(toggle(p)).toHaveAttribute('aria-expanded', 'true');
    await o.close();
  });

  test('閉じた状態・サイドバーの開閉で、枠（html-app）の自動の高さが追従する。表・コード・枠は、本文の幅の中に収まる（1360・1100）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-i', bigDoc(3));
    const p = o.page;
    const f = p.frames().find((x) => x !== p.mainFrame()) as NonNullable<ReturnType<Page['frames']>[number]>;
    const bottom = () => f.evaluate(() => Math.ceil(document.body.getBoundingClientRect().bottom + scrollY));
    const attr = async () => Number(await p.locator('#article iframe').getAttribute('height'));
    for (const width of [1360, 1100]) {
      await p.setViewportSize({ width, height: 900 });
      await toggle(p).click(); // 閉じる／開く：本文の幅が変わる
      await expect
        .poll(async () => Math.abs((await attr()) - (await bottom())), { timeout: 10_000 })
        .toBeLessThanOrEqual(6);
      await expect(async () => {
        await f.locator('#grow').click({ timeout: 2000 });
        expect(await attr()).toBeGreaterThan(300);
      }).toPass({ timeout: 20_000 });
      await expect
        .poll(async () => Math.abs((await attr()) - (await bottom())), { timeout: 10_000 })
        .toBeLessThanOrEqual(6);
      const fit = await p.evaluate(() => {
        const a = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
        const inA = (e: Element) =>
          e.getBoundingClientRect().right <= a.right + 0.5 && e.getBoundingClientRect().left >= a.left - 0.5;
        return {
          frame: inA(document.querySelector('iframe') as Element),
          table: inA(document.querySelector('table') as Element),
          pre: inA(document.querySelector('pre') as Element),
          tableScrolls: getComputedStyle(document.querySelector('table') as Element).overflowX,
          preScrolls: getComputedStyle(document.querySelector('pre') as Element).overflowX,
          docW: document.documentElement.scrollWidth,
          vw: innerWidth,
        };
      });
      expect(fit.frame && fit.table && fit.pre, `${width}：枠・表・コードが、本文の幅の中`).toBe(true);
      expect(['auto', 'scroll']).toContain(fit.tableScrolls);
      expect(['auto', 'scroll']).toContain(fit.preScrolls);
      expect(fit.docW).toBeLessThanOrEqual(fit.vw);
    }
    await o.close();
  });
});

test.describe('狭い窓：ドロワー', () => {
  for (const width of [760, 420]) {
    test(`窓 ${width}：既定で閉じる（本文だけ）。ボタンで開く → 背景・焦点が中へ・Esc で閉じてボタンへ。背景を押す・項目を選ぶ、でも閉じる。開いている間も、本文はスクロールできる`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(120_000);
      const o = await opened(browser, page, app, 'tc-j', bigDoc(6), { width });
      const p = o.page;
      await expect(nav(p)).toBeHidden(); // 既定で閉じている（Tab・読み上げの対象でもない）
      await expect(toggle(p)).toHaveAttribute('aria-label', '目次を開く');
      await expect(toggle(p)).toHaveAttribute('aria-expanded', 'false');
      const art = await p.evaluate(() => {
        const r = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
        return {
          left: r.left,
          right: innerWidth - r.right,
          docW: document.documentElement.scrollWidth,
          vw: innerWidth,
        };
      });
      expect(art.docW).toBeLessThanOrEqual(art.vw);
      // 開く
      await toggle(p).click();
      await expect(nav(p)).toBeVisible();
      await expect(toggle(p)).toHaveAttribute('aria-expanded', 'true');
      await expect(p.locator('#rk-backdrop')).toBeVisible();
      const focusInNav = () =>
        p.evaluate(() => document.getElementById('rk-toc')?.contains(document.activeElement) ?? false);
      expect(await focusInNav()).toBe(true);
      await expect
        .poll(() =>
          p.evaluate(() => Math.round((document.getElementById('rk-toc') as HTMLElement).getBoundingClientRect().left)),
        )
        .toBe(0); // 滑り込みが終わるまで
      const geo = await p.evaluate(() => {
        const n = (document.getElementById('rk-toc') as HTMLElement).getBoundingClientRect();
        const t = (document.getElementById('rk-theme') as HTMLElement).getBoundingClientRect();
        const b = (document.getElementById('rk-toc-toggle') as HTMLElement).getBoundingClientRect();
        return {
          nLeft: n.left,
          nRight: n.right,
          nW: n.width,
          tLeft: t.left,
          bRight: b.right,
          bLeft: b.left,
          vw: innerWidth,
        };
      });
      expect(geo.nLeft).toBe(0);
      expect(geo.nRight).toBeLessThanOrEqual(geo.vw - 64 + 0.5); // 右に、背景（外を押せる所）と外観のボタンが残る
      expect(geo.tLeft).toBeGreaterThanOrEqual(geo.nRight); // 外観のボタンは、ドロワーに重ならない
      expect(geo.bLeft).toBeGreaterThanOrEqual(0); // 目次のボタンは、ドロワーの上（閉じる操作が、同じ場所）
      // 本文のスクロールは、止めない（背景の上のホイール）
      const y0 = await p.evaluate(() => scrollY);
      await p.mouse.move(geo.vw - 20, 500);
      await p.mouse.wheel(0, 400);
      await expect.poll(() => p.evaluate(() => scrollY)).toBeGreaterThan(y0);
      expect(await p.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
      expect(await p.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
      await expect(nav(p)).toBeVisible(); // スクロールしても、開いたまま
      // Esc：閉じて、焦点はボタンへ
      await p.keyboard.press('Escape');
      await expect(nav(p)).toBeHidden();
      await expect(toggle(p)).toBeFocused();
      // 背景を押す
      await toggle(p).click();
      await expect(nav(p)).toBeVisible();
      await p.mouse.click(geo.vw - 20, 600);
      await expect(nav(p)).toBeHidden();
      await expect(toggle(p)).toBeFocused();
      // 項目を選ぶ：閉じて、見出しへ（焦点も）
      await toggle(p).click();
      await item(p, 9).click();
      await expect(nav(p)).toBeHidden();
      const id = ((await item(p, 9).getAttribute('href')) as string).slice(1);
      await expect.poll(async () => Math.round(await topOf(p, id))).toBeLessThanOrEqual(68);
      expect(await p.evaluate((i) => document.activeElement?.id === i, id)).toBe(true);
      expect(o.requests).toEqual([]);
      expect(o.pageErrors).toEqual([]);
      await o.close();
    });
  }

  test('ドロワーの中で Tab：項目を回れる。外へ Tab で出たら閉じる（焦点を、見えない所に残さない）。窓を広げると、ドロワーの状態は捨てて、サイドバーになる', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-k', bigDoc(4), { width: 760 });
    const p = o.page;
    await toggle(p).click();
    await p.keyboard.press('Tab');
    expect(await p.evaluate(() => document.getElementById('rk-toc')?.contains(document.activeElement))).toBe(true);
    await p.getByRole('button', { name: 'ライトとダークを切り替える' }).focus(); // 外へ
    await expect(nav(p)).toBeHidden();
    await toggle(p).click();
    await expect(nav(p)).toBeVisible();
    await p.setViewportSize({ width: 1360, height: 900 });
    await expect(nav(p)).toBeVisible();
    await expect.poll(() => p.evaluate(() => document.documentElement.classList.contains('rk-toc-open'))).toBe(false);
    await expect(toggle(p)).toHaveAttribute('aria-expanded', 'true');
    await o.close();
  });
});

test.describe('キーボード・読み上げ・スクリプトなし・印刷・動きを減らす', () => {
  test('Tab の順：本文へ移動 → 目次のボタン → 外観のボタン → Markdown のダウンロード → サイドバーの項目 → … 。「本文へ移動」で本文へ飛べる（焦点が本文へ）。項目は Enter で移動・見出しへ焦点。nav は landmark（aria-label）・強調は aria-current', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-l', bigDoc(4));
    const p = o.page;
    const label = () =>
      p.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        return e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 12);
      });
    await p.keyboard.press('Tab');
    expect(await label()).toBe('本文へ移動');
    const skipTop = await p.evaluate(() => (document.activeElement as HTMLElement).getBoundingClientRect().top);
    expect(skipTop).toBeGreaterThanOrEqual(0); // フォーカスされたとき、見える
    await p.keyboard.press('Tab');
    expect(await label()).toMatch(/^目次を(開く|閉じる)$/);
    await p.keyboard.press('Tab');
    expect(await label()).toBe('ライトとダークを切り替える');
    await p.keyboard.press('Tab');
    expect(await label()).toBe('Markdown をダウンロード');
    await p.keyboard.press('Tab');
    expect(await label()).toBe('第 1 章');
    await p.keyboard.press('Tab');
    expect(await label()).toBe('1.1 節');
    // Enter で移動
    await p.keyboard.press('Enter');
    const id = await p.evaluate(() => location.hash.slice(1));
    expect(id).toMatch(/^h-\d+$/);
    expect(await p.evaluate((i) => document.activeElement?.id === i, id)).toBe(true);
    // 本文へ移動
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    await p.keyboard.press('Tab');
    await p.keyboard.press('Tab'); // 先頭の外へ出たので、2 回目の Tab が、最初の止まりに戻る
    await p.locator('.rk-skip').focus();
    await p.keyboard.press('Enter');
    expect(await p.evaluate(() => document.activeElement?.id)).toBe('rk-main');
    // landmark
    await expect(p.getByRole('navigation', { name: '目次' })).toBeVisible();
    await expect(p.getByRole('main')).toHaveCount(1);
    expect(await p.locator('#rk-toc a[aria-current="location"]').count()).toBe(1);
    await o.close();
  });

  test('スクリプトなし：広い窓は、サイドバーが開いたまま・目次のボタンは出ない・リンクで見出しへ移れる。狭い窓は、目次が本文の上に、ふつうの箱として並ぶ（ドロワーではない）', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const first = await opened(browser, page, app, 'tc-m', bigDoc(6));
    await first.close();
    // 広い窓
    const w = await openFile(browser, first.file, { js: false });
    await expect(nav(w.page)).toBeVisible();
    await expect(w.page.locator('#rk-toc-toggle')).toBeHidden();
    await expect(nav(w.page)).toHaveCSS('position', 'fixed');
    await item(w.page, 12).click();
    const id = ((await item(w.page, 12).getAttribute('href')) as string).slice(1);
    await expect.poll(async () => Math.round(await topOf(w.page, id))).toBeGreaterThanOrEqual(60); // scroll-margin-top（固定のボタンの下）
    await expect.poll(async () => Math.round(await topOf(w.page, id))).toBeLessThanOrEqual(68);
    await w.close();
    // 狭い窓
    const n = await openFile(browser, first.file, { js: false, width: 420 });
    await expect(nav(n.page)).toBeVisible();
    await expect(n.page.locator('#rk-toc-toggle')).toBeHidden();
    await expect(nav(n.page)).toHaveCSS('position', 'static');
    const g = await n.page.evaluate(() => {
      const t = (document.getElementById('rk-toc') as HTMLElement).getBoundingClientRect();
      const a = (document.getElementById('article') as HTMLElement).getBoundingClientRect();
      return {
        navBottom: t.bottom,
        articleTop: a.top,
        h: t.height,
        vh: innerHeight,
        docW: document.documentElement.scrollWidth,
        vw: innerWidth,
      };
    });
    expect(g.navBottom).toBeLessThanOrEqual(g.articleTop); // 本文の上
    expect(g.h).toBeLessThanOrEqual(g.vh * 0.4 + 30); // 高さの上限（本文を、画面の外へ追い出さない）
    expect(g.docW).toBeLessThanOrEqual(g.vw);
    await item(n.page, 6).click();
    const id2 = ((await item(n.page, 6).getAttribute('href')) as string).slice(1);
    await expect.poll(async () => Math.round(await topOf(n.page, id2))).toBeLessThanOrEqual(68);
    await n.close();
  });

  test('印刷（@media print）：サイドバー・ボタン・背景・スキップが隠れ、本文だけ（左の余白もなし）。動きを減らす設定では、移動は即時（scroll-behavior: auto）・そうでなければ、なめらか', async ({
    page,
    app,
    browser,
  }) => {
    test.setTimeout(120_000);
    const o = await opened(browser, page, app, 'tc-n', bigDoc(4));
    const p = o.page;
    expect(await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('smooth');
    await p.emulateMedia({ media: 'print' });
    await expect(nav(p)).toBeHidden();
    await expect(toggle(p)).toBeHidden();
    await expect(p.getByRole('button', { name: 'ライトとダークを切り替える' })).toBeHidden();
    expect(await p.evaluate(() => getComputedStyle(document.querySelector('main') as Element).marginLeft)).toBe('0px');
    await p.emulateMedia({ media: 'screen' });
    await o.close();
    const r = await openFile(browser, (await exportOf(page, app, 'tc-n2', bigDoc(3))).file, {
      reducedMotion: 'reduce',
    });
    expect(await r.page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
    await r.close();
  });
});

test.describe('外観：ライト／ダーク（切り替えボタンに追従）・AA', () => {
  for (const [os, other] of [
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const) {
    test(`OS が ${os}：サイドバーの地・文字（題・ラベル・H2・H3・強調）が AA。ボタンで ${other} にすると、サイドバーも変わって AA。地は、本文より、わずかに区別できる（境界線つき）`, async ({
      page,
      app,
      browser,
    }) => {
      test.setTimeout(120_000);
      const o = await opened(browser, page, app, 'tc-o', bigDoc(3), { scheme: os });
      const p = o.page;
      const bgs = async () =>
        p.evaluate(() => ({
          nav: getComputedStyle(document.getElementById('rk-toc') as Element).backgroundColor,
          body: getComputedStyle(document.body).backgroundColor,
          edge: getComputedStyle(document.getElementById('rk-toc') as Element).borderRightColor,
          edgeW: getComputedStyle(document.getElementById('rk-toc') as Element).borderRightWidth,
        }));
      for (const mode of [os, other, os] as const) {
        const b = await bgs();
        expect(b.nav, `${mode}：サイドバーの地は、本文と違う`).not.toBe(b.body);
        expect(b.edgeW).toBe('1px');
        expect(b.body).toBe(mode === 'dark' ? 'rgb(9, 9, 11)' : 'rgb(255, 255, 255)');
        const c = await tocContrast(p);
        expect(c.min, `${mode}：AA（最低は ${c.worst}）`).toBeGreaterThanOrEqual(4.5);
        // 強調した項目：地が、ほかの項目と違う
        const cur = await item(p, 2).evaluate((a) => getComputedStyle(a).backgroundColor);
        expect(cur).not.toBe(b.nav);
        await instant(p, 2400);
        await p.getByRole('button', { name: 'ライトとダークを切り替える' }).click();
        await expect(p.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);
        await instant(p, 0);
      }
      expect(o.requests).toEqual([]);
      expect(o.errors).toEqual([]);
      await o.close();
    });
  }
});

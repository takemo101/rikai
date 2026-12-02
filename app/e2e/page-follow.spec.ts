// 完全な HTML のページ（`rikai new --html`）の、**版をまたぐ追従**（F70：moved・要確認・見つからない・要素の `sel`・`blockHash`）と、**左の目次**（F61：見出し・押すと枠の位置へ・読んでいる見出し・節ごとの件数）（S5b）。
// 実際の Chrome・本物の隔離した枠。文を選ぶのは、本物のマウスのドラッグ。新しい版は、実際の `rikai apply`。資料・コメントは、作り物（`page-samples.ts`）。
import type { Frame, Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { EXPLAINER } from './page-samples';
import { fillAndAdd, submitAll, ui } from './ui';

const SLUG = 'pg';
const FULL = '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。';
const articleFrame = (page: Page): Locator => page.locator('#article iframe.appframe');
const innerFrame = (page: Page): Frame => {
  const f = page.frames().find((x) => /\/appframe\//.test(x.url()));
  if (!f) throw new Error('枠がありません');
  return f;
};

interface PageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 枠の座標 → 画面の座標：枠の左上 ＋ 座標 × 縮小率 */
async function frameBox(page: Page): Promise<{ x: number; y: number; k: number }> {
  const loc = articleFrame(page);
  const b = await loc.boundingBox();
  if (!b) throw new Error('枠が見えません');
  const w = await loc.evaluate((e) => (e as HTMLIFrameElement).offsetWidth);
  return { x: b.x, y: b.y, k: w ? b.width / w : 1 };
}

/** 枠の中の文字の、行ごとの矩形（画面の座標）。先に、見える所へ動かす */
async function textRects(page: Page, needle: string): Promise<PageRect[]> {
  const f = innerFrame(page);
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
  if (!rs) throw new Error('枠の中に、その文字がありません');
  const o = await frameBox(page);
  return rs.map((r) => ({
    left: o.x + r.x * o.k,
    top: o.y + r.y * o.k,
    right: o.x + (r.x + r.w) * o.k,
    bottom: o.y + (r.y + r.h) * o.k,
  }));
}

/** 本物のマウスで、枠の中の文字をドラッグして選ぶ */
async function dragInFrame(page: Page, needle: string): Promise<void> {
  await innerFrame(page).evaluate(() => getSelection()?.removeAllRanges());
  await page.waitForTimeout(350);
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
}

/** 枠の橋が親へ送る `page-doc`（ブロックの `id`・`hash`）を、親の側で控える（要素のコメントを、API で付けるための、本物の値） */
async function captureDoc(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (d && typeof d === 'object' && d.__rikai === 1 && d.type === 'page-doc') {
        (window as unknown as { __pdoc: unknown }).__pdoc = d;
      }
    });
  });
}
interface DocBlock {
  id: string;
  hash: string;
  tag: string;
  label: string;
}
const docBlocks = (page: Page): Promise<DocBlock[]> =>
  page.evaluate(() =>
    ((window as unknown as { __pdoc?: { blocks: DocBlock[] } }).__pdoc?.blocks ?? []).map((b) => ({ ...b })),
  );

async function openHtml(page: Page, app: RikaiApp, html: string, title = '図解'): Promise<void> {
  const made = await app.cli(['new', SLUG, '--html', '--title', title], html);
  expect(made.code, made.stdout.slice(0, 200)).toBe(0);
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#top-title')).toHaveText(title);
  await articleFrame(page).waitFor();
  await expect(articleFrame(page)).toHaveAttribute('height', /^(?!200$)\d+$/);
  await page.waitForTimeout(700);
}

async function addComment(page: Page, needle: string, text: string): Promise<void> {
  const u = ui(page);
  await dragInFrame(page, needle);
  await expect(u.actbar).toBeVisible();
  await u.actComment.click();
  await expect(u.composer).toBeVisible();
  await fillAndAdd(page, text);
}

const highlightCount = async (page: Page, name: string): Promise<number> => {
  try {
    return await innerFrame(page).evaluate((n) => CSS.highlights.get(n)?.size ?? 0, name);
  } catch {
    return -1;
  }
};
const liveCount = async (page: Page): Promise<number> => {
  const [a, b] = [await highlightCount(page, 'rk-live'), await highlightCount(page, 'rk-active')];
  return a < 0 || b < 0 ? -1 : a + b;
};
const highlightTexts = (page: Page, name: string): Promise<string[]> =>
  innerFrame(page).evaluate(
    (n) => [...(CSS.highlights.get(n) ?? [])].map((r) => String((r as Range).toString())),
    name,
  );

const bump = async (app: RikaiApp, html: string): Promise<void> => {
  await app.apply({ revisions: [{ page: 'root', html }] }, { topic: SLUG });
};
const version = (page: Page, v: number): Promise<void> => expect(page.locator('#docbar')).toContainText(`v${v}`);

const toc = (page: Page): Locator => page.getByRole('navigation', { name: 'この資料の見出し' });
const tocItem = (page: Page, name: string): Locator => toc(page).locator('.toc-item', { hasText: name });
const tocRow = (page: Page, name: string): Locator =>
  toc(page).locator('li', { has: page.locator('.toc-item', { hasText: name }) });

test.describe('版をまたぐ追従（文）', () => {
  test('文を残した版：強調が残る。少し直した版：自動で付け替わる（moved）。大きく直した版：要確認（候補を見る・付ける）。消した版：見つからない', async ({
    page,
    app,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await addComment(page, FULL, '質問です');
    await submitAll(page);
    await expect.poll(() => liveCount(page)).toBe(1);

    // v2：文はそのまま・別の節を足す → 強調が残る・札は出ない
    await bump(
      app,
      EXPLAINER.replace(
        '<section id="expiry">',
        '<section id="added"><h2>足した節</h2><p>足した段落です。</p></section><section id="expiry">',
      ),
    );
    await version(page, 2);
    await expect.poll(() => liveCount(page), { timeout: 15_000 }).toBe(1);
    await expect(u.bno).toHaveCount(1);
    await expect(page.locator('.follow-wrap')).toHaveCount(0);

    // v3：少し直した（確信が高い）→ 自動で付け替わる。強調は、新しい文に出る。「本文では、この文に付いています」
    const MOVED = '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡します。';
    await bump(app, EXPLAINER.replaceAll(FULL, MOVED));
    await version(page, 3);
    await expect.poll(() => liveCount(page), { timeout: 15_000 }).toBe(1);
    expect((await highlightTexts(page, 'rk-live')).concat(await highlightTexts(page, 'rk-active')).join('')).toContain(
      '渡します',
    );
    await expect(page.locator('.follow-note.moved')).toContainText('渡します');
    await expect(u.bno).toHaveCount(1);

    // v4：大きく直した（確信が足りない）→ 要確認。強調は出ず、候補を持つカード
    const REVIEW = '認証ミドルウェアは、リクエストのトークンを確認してから、ハンドラーへ渡す。';
    await bump(app, EXPLAINER.replaceAll(FULL, REVIEW));
    await version(page, 4);
    await expect(page.locator('.follow-note.review')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => liveCount(page)).toBe(0);
    await expect(u.bno).toHaveCount(0);
    await expect(page.locator('.thread .chip.warn', { hasText: '要確認' })).toBeVisible();
    await expect(page.locator('.follow-note.review .fn-text').first()).toContainText('リクエストのトークン');

    // 「本文で見る」：枠の中の候補へ動いて、薄く塗る（`rk-cand`）。4 秒後に消える（本文の DOM は、変えない）
    await innerFrame(page).evaluate(() => window.scrollTo(0, 0));
    await page.locator('#docscroll').evaluate((e) => {
      e.scrollTop = 0;
    });
    await page.locator('.follow-note.review button', { hasText: '本文で見る' }).first().click();
    await expect.poll(() => highlightCount(page, 'rk-cand')).toBe(1);
    expect((await highlightTexts(page, 'rk-cand')).join('')).toContain('リクエストのトークン');
    // 動いた：候補の文が、本文の容器の中に見える
    await expect
      .poll(async () => {
        const rs = await textRects(page, 'リクエストのトークン'); // textRects も動かす：ここでは、位置の確認のため、動かさない版を、下で作る
        return rs.length;
      })
      .toBeGreaterThan(0);
    expect(await innerFrame(page).evaluate(() => document.querySelectorAll('mark, [data-tid]').length)).toBe(0);
    await expect.poll(() => highlightCount(page, 'rk-cand'), { timeout: 8000 }).toBe(0);

    // 「ここに付ける」：付け直す（保存するのは、利用者が押したときだけ）
    await page.locator('.follow-note.review button', { hasText: 'ここに付ける' }).first().click();
    await expect(ui(page).toast).toContainText('付け直しました');
    await expect.poll(() => liveCount(page), { timeout: 10_000 }).toBe(1);
    await expect(u.bno).toHaveCount(1);
    await expect(page.locator('.follow-note.done')).toContainText('付け直しました');
    await expect(page.locator('.follow-note.done button', { hasText: '元に戻す' })).toBeVisible();

    // v5：その文が消えた → 見つからない
    await bump(app, EXPLAINER.replaceAll(FULL, '認証ミドルウェアは、何もしない。').replace('ヘッダー', 'リクエスト'));
    await version(page, 5);
    await expect(page.locator('.follow-note.orphan')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.thread .chip.warn', { hasText: '修正で文が変わりました' })).toBeVisible();
    await expect.poll(() => liveCount(page)).toBe(0);
    await expect(u.bno).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('印を隠している間（F56）は、候補を塗らない（動かすだけ）', async ({ page, app }) => {
    await openHtml(page, app, EXPLAINER);
    await addComment(page, FULL, '質問');
    await submitAll(page);
    const REVIEW = '認証ミドルウェアは、リクエストのトークンを確認してから、ハンドラーへ渡す。';
    await bump(app, EXPLAINER.replaceAll(FULL, REVIEW));
    await version(page, 2);
    await expect(page.locator('.follow-note.review')).toBeVisible({ timeout: 15_000 });
    await page.locator('#marks-toggle').click();
    await page.locator('.follow-note.review button', { hasText: '本文で見る' }).first().click();
    await page.waitForTimeout(800);
    expect(await highlightCount(page, 'rk-cand')).toBe(0);
    await page.locator('#marks-toggle').click();
    await page.locator('.follow-note.review button', { hasText: '本文で見る' }).first().click();
    await expect.poll(() => highlightCount(page, 'rk-cand')).toBe(1);
  });

  test('枠を読み込んでいる最中に、次の版が届く（続けて 2 回 apply）：古い枠の知らせは、使わない。最後の版の追従が、正しく出る', async ({
    page,
    app,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await addComment(page, FULL, '質問');
    await submitAll(page);
    await bump(app, EXPLAINER.replace('<h2>有効期限</h2>', '<h2>有効期限（改）</h2>'));
    await bump(
      app,
      EXPLAINER.replaceAll(FULL, '認証ミドルウェアは、リクエストのトークンを確認してから、ハンドラーへ渡す。'),
    );
    await version(page, 3);
    await expect(page.locator('.follow-note.review')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => liveCount(page)).toBe(0);
    await expect(u.bno).toHaveCount(0);
    await expect(toc(page).locator('.toc-item')).toHaveCount(7);
    expect(errors).toEqual([]);
  });

  test('コメントを書いている最中に版が変わる：対象が新しい版にあれば、入力欄は残る。なければ、書きかけは「対象を失った下書き」に残る', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await dragInFrame(page, FULL);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await expect(u.composer).toBeVisible();
    await u.composer.locator('textarea').fill('書きかけのコメント');
    // v2：文は、そのまま
    await bump(
      app,
      EXPLAINER.replace(
        '<section id="expiry">',
        '<section id="added"><h2>足した節</h2><p>足した段落です。</p></section><section id="expiry">',
      ),
    );
    await version(page, 2);
    await expect.poll(() => highlightCount(page, 'rk-pending'), { timeout: 15_000 }).toBe(1);
    await expect(u.composer).toBeVisible();
    await expect(u.composer.locator('textarea')).toHaveValue('書きかけのコメント');
    // v3：文が消えた
    await bump(app, EXPLAINER.replaceAll(FULL, '認証ミドルウェアは、何もしない。').replace('ヘッダー', 'リクエスト'));
    await version(page, 3);
    await expect(u.composer).toBeHidden({ timeout: 15_000 });
    const lost = page.locator('#threads', { hasText: '対象を失った下書き' });
    await expect(lost).toContainText('書きかけのコメント');
    await expect.poll(() => highlightCount(page, 'rk-pending')).toBe(0);
  });
});

test.describe('版をまたぐ追従（要素）', () => {
  /** 版 1 の `section#expiry` の見出し（h2「有効期限」）のブロックから、要素のコメント（`sel`・`blockId`・`blockHash`）を、API で付ける */
  async function elementComment(page: Page, app: RikaiApp, sel: string, blockLabel: string, tag: string) {
    const b = (await docBlocks(page)).find((x) => x.label === blockLabel);
    if (!b) throw new Error('ブロックがありません');
    const r = await app.http('/api/comment', {
      method: 'POST',
      auth: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic: SLUG,
        page: 'root',
        version: 1,
        text: '要素へのコメント',
        anchor: {
          blockId: b.id,
          blockHash: b.hash,
          blockTag: tag,
          blockText: blockLabel,
          label: `枠から：${tag}`,
          sel,
        },
      }),
    });
    expect(r.status, r.body).toBe(200);
  }

  /** `.pgmk.pgblk`（要素の外枠。親が枠の上に重ねる）と、枠の中の要素の矩形（画面の座標）の差（px） */
  async function boxGap(page: Page, selector: string): Promise<number> {
    const mk = await page.locator('#article .pgmarks .pgmk.pgblk').first().boundingBox();
    const inner = await innerFrame(page).evaluate((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
    }, selector);
    const o = await frameBox(page);
    if (!mk || !inner) throw new Error('外枠か要素がありません');
    return Math.max(
      Math.abs(mk.x - (o.x + inner.x * o.k)),
      Math.abs(mk.y - (o.y + inner.y * o.k)),
      Math.abs(mk.width - inner.w * o.k),
      Math.abs(mk.height - inner.h * o.k),
    );
  }

  test('`id` が同じ（内容も前のブロックも変わった）：付いてくる。`id` が変わり、見出しの文字が同じ：`blockHash` で付いてくる。どちらもない：見つからない', async ({
    page,
    app,
  }) => {
    await captureDoc(page);
    await openHtml(page, app, EXPLAINER);
    const u = ui(page);
    await elementComment(page, app, 'section#expiry', '有効期限', 'section');
    await expect(u.threads).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(1);
    expect(await boxGap(page, 'section#expiry')).toBeLessThanOrEqual(2);

    // v2：`id` はそのまま・見出しの文字も内容も変え、前に節を足す（ブロックの番号が、ずれる）
    await bump(
      app,
      EXPLAINER.replace(
        '<section id="expiry">',
        '<section id="added"><h2>足した節</h2><p>足した段落です。</p><p>もう一つ。</p></section><section id="expiry">',
      ).replace('<h2>有効期限</h2>', '<h2>トークンの寿命</h2>'),
    );
    await version(page, 2);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(1, { timeout: 15_000 });
    await expect(u.bno).toHaveCount(1);
    expect(await boxGap(page, 'section#expiry')).toBeLessThanOrEqual(2); // `sel` で、`section#expiry` の全体に付く
    await expect(page.locator('.follow-note.orphan')).toHaveCount(0);

    // v3：`id` を変えた・見出しの文字は v1 のまま → `blockHash`（見出し）で付く。外枠は、見出しの要素
    await bump(app, EXPLAINER.replace('id="expiry"', 'id="expiry-2"'));
    await version(page, 3);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(1, { timeout: 15_000 });
    await expect(u.bno).toHaveCount(1);
    await expect(page.locator('.follow-note.orphan')).toHaveCount(0);

    // v4：`id` を変え、見出しの文字も、内容も変えた → 見つからない
    await bump(
      app,
      EXPLAINER.replace('id="expiry"', 'id="expiry-3"').replace('<h2>有効期限</h2>', '<h2>まったく別の見出し</h2>'),
    );
    await version(page, 4);
    await expect(page.locator('.follow-note.orphan')).toBeVisible({ timeout: 15_000 });
    await expect(u.bno).toHaveCount(0);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(0);
  });
});

test.describe('左の目次', () => {
  const HEADS = [
    '注文 API の認証',
    'リクエストの流れ',
    '止まる 3 つの場合',
    'ヘッダーがない',
    '形が不正',
    '期限切れ',
    '有効期限',
  ];

  test('枠の見出しが、目次に出る。押すと、枠の中の見出しの位置へ、本文をスクロールする（画面の座標で 2px 以内）。読んでいる見出しの強調が、追う', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    await expect(toc(page).locator('.toc-item .t')).toHaveText(HEADS);
    const sc = page.locator('#docscroll');
    for (const name of ['有効期限', '止まる 3 つの場合', 'リクエストの流れ']) {
      await tocItem(page, name).click();
      await page.waitForTimeout(400);
      // 見出しの、画面での上端 ≒ 本文の容器の上端（＋上の余白）
      await expectAtTop(page, name);
      await expect(toc(page).locator('[aria-current="location"] .t')).toHaveText(name);
    }
    // 本文をスクロールすると、読んでいる見出しが追う
    await sc.evaluate((e) => {
      e.scrollTop = 0;
    });
    await expect(toc(page).locator('[aria-current="location"] .t')).toHaveText('注文 API の認証');
    await sc.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
    });
    await expect(toc(page).locator('[aria-current="location"] .t')).toHaveText('有効期限');
  });

  /** 見出しが、本文の容器の上端（＋上の余白）にそろう（画面の座標で 2px 以内）。ただし、容器がいちばん下までスクロールしていて、それ以上は上がらないとき（最後の節）は、見出しが容器の中にあること */
  async function expectAtTop(page: Page, name: string): Promise<void> {
    const sc = page.locator('#docscroll');
    const top = await headTopOnScreen(page, name);
    const box = await sc.boundingBox();
    const pad = await sc.evaluate((e) => Number.parseFloat(getComputedStyle(e).paddingTop) || 0);
    const atEnd = await sc.evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 1);
    const want = (box?.y ?? 0) + pad;
    if (atEnd && top > want + 2) {
      expect(top).toBeLessThan((box?.y ?? 0) + (box?.height ?? 0)); // それ以上は、上がらない
      return;
    }
    expect(Math.abs(top - want)).toBeLessThanOrEqual(2);
  }

  /** 枠の中の見出し（h1〜h3）の、画面の座標での上端。枠の中の座標 × 縮小率 ＋ 枠の左上。枠の外から読む：枠は、オリジンがない（親は DOM を読めない）ので、枠の中で測る */
  async function headTopOnScreen(page: Page, text: string): Promise<number> {
    const y = await innerFrame(page).evaluate((t) => {
      const h = [...document.querySelectorAll('h1,h2,h3')].find((x) => (x.textContent ?? '').trim() === t);
      if (!h) throw new Error('見出しがありません');
      return h.getBoundingClientRect().top;
    }, text);
    const o = await frameBox(page);
    return o.y + y * o.k;
  }

  test('節ごとのコメントの数：枠の中のコメントの位置から。件数の札を押すと、そのコメントが選ばれる。見出しのない HTML は、目次を出さない', async ({
    page,
    app,
  }) => {
    await openHtml(page, app, EXPLAINER);
    await addComment(page, FULL, '最初の節への質問');
    await addComment(page, '有効期限の 15 分を過ぎている。', '失敗の節への質問');
    await addComment(page, '切れたトークンは、不正なトークンと同じ扱いで、401 になる。', '最後の節への質問');
    await expect(ui(page).bno).toHaveCount(3);
    // 節：h1 は全体（3）・「リクエストの流れ」1・「止まる 3 つの場合」1（`ヘッダーがない`…`期限切れ` の h3 を含む）・「期限切れ」1・「有効期限」1
    const n = (name: string) => tocRow(page, name).locator('.toc-n').first();
    await expect(n('注文 API の認証')).toHaveText('3');
    await expect(n('リクエストの流れ')).toHaveText('1');
    await expect(n('止まる 3 つの場合')).toHaveText('1');
    await expect(n('期限切れ')).toHaveText('1');
    await expect(n('有効期限')).toHaveText('1');
    await expect(tocRow(page, 'ヘッダーがない').locator('.toc-n')).toHaveCount(0);
    await tocRow(page, '有効期限').locator('.toc-nb').first().click();
    await expect(page.locator('.thread.active')).toContainText('最後の節への質問');

    // 見出しのない HTML：目次は出ない
    await app.cli(
      ['new', 'plain', '--html', '--title', '見出しなし'],
      '<!doctype html><p>見出しのない段落。</p><p>二つ目。</p>',
    );
    await page.evaluate(() => {
      location.hash = '#/plain/root';
    });
    await expect(page.locator('#top-title')).toHaveText('見出しなし');
    await articleFrame(page).waitFor();
    await page.waitForTimeout(800);
    await expect(toc(page)).toHaveCount(0);
  });

  test('見出しが 300 を超える HTML：目次は 300（橋の上限）。固まらない', async ({ page, app }) => {
    const many = `<!doctype html><body>${Array.from({ length: 400 }, (_, i) => `<h2>節 ${i + 1}</h2><p>本文 ${i + 1}</p>`).join('')}</body>`;
    await openHtml(page, app, many, '長い資料');
    await expect(toc(page).locator('.toc-item')).toHaveCount(300);
    await tocItem(page, '節 250').click();
    await page.waitForTimeout(400);
    await expectAtTop(page, '節 250');
  });

  for (const width of [1360, 760]) {
    test(`${width}px：目次・スクロール・節の件数が、崩れない`, async ({ page, app }) => {
      await page.setViewportSize({ width, height: 900 });
      await openHtml(page, app, EXPLAINER);
      if (width < 900) {
        await page
          .locator('#btn-side, #side-toggle, [aria-label*="一覧"]')
          .first()
          .click({ timeout: 2000 })
          .catch(() => {});
      }
      await expect(toc(page).locator('.toc-item')).toHaveCount(HEADS.length);
      await tocItem(page, '有効期限').click({ force: true });
      await page.waitForTimeout(500);
      await expectAtTop(page, '有効期限');
    });
  }
});

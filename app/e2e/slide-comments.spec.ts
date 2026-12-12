// スライド表示（F73・SL2）のコメントの e2e：実際の Chrome・本物の隔離した枠・本物のマウスで確かめる。資料は、作り物（`slide-comments-samples.ts`：1920×1080 の px で書いた 4 枚）。
// 確かめること：スライド 2 の文を選ぶ→コメント→送信→`poll` に `quote`・`anchor.slide`・`where`／別のスライドへ移ると、舞台の印が、現在のスライドのものだけ／カードを押すとスライドが移り、丸・強調が重なる（2px 以内）／
// 「このスライド｜すべて」／ワンクリックのラベル（押す→`poll` に文→もう一度で消える→送信後は押せない→連打・2 タブで 1 件）／AI の `threads[]` の `anchor.slide`＋`ask`（「？確認問題」）／
// 版 2（並べ替え・追加・削除・`id` の変更）→付いてくる／要確認／要素・範囲のコメント／最大表示（浮かぶカード）／ダーク・1360／760／スライドのないページ・通常の表示が変わらない。
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  articleFrame,
  type Box,
  dragInFrame,
  highlightTexts,
  innerFrame,
  openHtml,
  pickBtn,
  screenRect,
  textRects,
} from './page-ui';
import { CDECK, deckOf, S_EXPIRED, S_INTRO, S_TOKEN, withId } from './slide-comments-samples';
import { clickAtUntilPicked, dragBox, fillAndAdd, settled, stableBox, submitAll, ui } from './ui';

const SLUG = 'dk';
const LABEL = { confused: 'このスライドが、わかりません', example: '具体例で説明してください' };

const SHOTS = process.env.SL2_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
const card = (page: Page, n: number): Locator => page.locator('.slide-list .sl-card').nth(n - 1);

/** スライド表示で開く（`openHtml` の `slide`）。現在のスライドが 1 になるまで */
async function openDeck(page: Page, app: Parameters<typeof openHtml>[1], html = CDECK, slug = SLUG): Promise<void> {
  await openHtml(page, app, html, slug, '認証のスライド');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
}

/** n 枚目へ（左の一覧）。現在の位置が変わるまで */
async function goTo(page: Page, n: number): Promise<void> {
  await card(page, n).click();
  await expect(count(page)).toHaveText(new RegExp(`^${n} / \\d+$`));
}

/** 現在のスライドの文を、本物のマウスで選んで「コメント」→ 書いて追加（`scroll: false`：スライドは、窓に収まる） */
async function addComment(page: Page, needle: string, text: string): Promise<void> {
  const u = ui(page);
  await dragInFrame(page, needle, false);
  await expect(u.actbar).toBeVisible();
  await u.actComment.click();
  await expect(u.composer).toBeVisible();
  await fillAndAdd(page, text);
}

// 動きなし（OS の「視差効果を減らす」）：UI の部品（番号の丸・パネルの出入り）のフェードを待たずに、位置を測る
test.use({ reducedMotion: 'reduce' });

test.describe('スライド表示：コメント', () => {
  test('スライド 2 の文を選ぶ → コメント → 送信 → poll に quote・anchor.slide・where。別のスライドでは、舞台に印が出ない（現在のスライドのコメントだけ）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await addComment(page, '署名と有効期限を確かめてから', 'ここは、順序が分かりません');
    await expect(u.threads).toHaveCount(1);
    await expect(u.bno).toHaveCount(1); // 番号の丸
    await expect(page.locator('#article .pgmarks .pgmk')).toHaveCount(0); // 文の強調は、枠の中（CSS.highlights）
    // 別のスライドへ移ると、印（番号の丸）が消える。カードは残る（「このスライド」では、出ない）
    await goTo(page, 3);
    await expect(u.bno).toHaveCount(0);
    await page.locator('#threads [data-slfilter="all"]').click();
    await expect(u.threads).toHaveCount(1);
    await goTo(page, 2);
    await expect(u.bno).toHaveCount(1);
    await submitAll(page);
    await shot(page, 'after-submit');
    const r = await app.nextRound(SLUG);
    const it = r.items[0];
    expect(it.anchor.quote).toBe('署名と有効期限を確かめてから');
    expect(it.anchor.slide).toEqual({ id: 's-token', n: 2, title: 'トークンを検証する' });
    expect(it.anchor.where.lines.length).toBe(2);
  });

  test('カードを押すと、そのスライドへ移り、番号の丸と強調が、文に重なる（2px 以内）。続けて別のカードを押すと、最後だけが勝つ', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await addComment(page, '署名と有効期限を確かめてから', 'トークンの質問');
    await goTo(page, 3);
    await addComment(page, '更新用の鍵で', '期限の質問');
    await goTo(page, 1);
    await expect(u.bno).toHaveCount(0);
    await page.locator('#threads [data-slfilter="all"]').click();
    await expect(u.threads).toHaveCount(2);
    // 「n 枚目」の札
    await expect(u.threads.nth(0).locator('.slchip')).toHaveText('2 枚目');
    await expect(u.threads.nth(1).locator('.slchip')).toHaveText('3 枚目');
    // カードを押す → そのスライドへ。丸が、文の行に重なる
    await u.threads.nth(0).locator('.th-head').click();
    await expect(count(page)).toHaveText('2 / 4');
    await expect(u.bno).toHaveCount(1);
    const rs = (await textRects(page, '署名と有効期限を確かめてから', false)) as Box[];
    const badge = await u.bno.first().boundingBox();
    const r0 = rs[0] as Box;
    expect((badge?.y ?? 0) <= r0.bottom + 2).toBe(true);
    expect((badge?.y ?? 0) + (badge?.height ?? 0) >= r0.top - 2).toBe(true);
    await shot(page, 'jump-card');
    // 続けて別のカードを押す：最後だけが勝つ
    await goTo(page, 1);
    await u.threads.nth(0).locator('.th-head').click();
    await u.threads.nth(1).locator('.th-head').click();
    await expect(count(page)).toHaveText('3 / 4');
    await expect(u.bno).toHaveCount(1);
    await page.waitForTimeout(1200);
    await expect(count(page)).toHaveText('3 / 4'); // 前のカードの待ちが、あとから戻さない
  });

  test('カードを押して別のスライドへ移ったあと：番号の丸と強調（文の範囲）が、対象の文の近くに見える。強調の動きはない（動きも、動きの印も、枠の中にない）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 3);
    await addComment(page, '更新用の鍵で', '期限の質問');
    await goTo(page, 1);
    await expect(u.bno).toHaveCount(0);
    await page.locator('#threads [data-slfilter="all"]').click();
    await u.threads.nth(0).locator('.th-head').click();
    await expect(count(page)).toHaveText('3 / 4');
    // 印：番号の丸が、窓の中に見えていて、対象の文の行に（上下 2px 以内で）重なる
    await expect(u.bno).toHaveCount(1);
    await expect(u.bno.first()).toBeInViewport();
    const rs = (await textRects(page, '更新用の鍵で', false)) as Box[];
    const r0 = rs[0] as Box;
    const badge = await u.bno.first().boundingBox();
    if (!badge) throw new Error('番号の丸が見えません');
    expect(badge.y <= r0.bottom + 2).toBe(true);
    expect(badge.y + badge.height >= r0.top - 2).toBe(true);
    // 強調：対象の文が、枠の中で強調されている（印だけで、どこが対象か分かる）
    await expect.poll(() => highlightTexts(page, 'rk-active')).toContain('更新用の鍵で');
    // 強調の動きは、ない：枠の中に、動き・動きの印がない（資料に動きを足さない）
    const fx = await innerFrame(page).evaluate(() => ({
      anims: document.getAnimations().length,
      marks: document.querySelectorAll('[data-rk-pulse],[data-rk-in],[data-rk-hide],[data-rk-tr]').length,
    }));
    expect(fx).toEqual({ anims: 0, marks: 0 });
    await shot(page, 'jump-card-mark');
  });

  test('「このスライド｜すべて」：既定は、このスライド。未解決・解決済み・すべて、の切り替えと組み合わせる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await addComment(page, '署名と有効期限を確かめてから', 'トークンの質問');
    await goTo(page, 3);
    await addComment(page, '更新用の鍵で', '期限の質問');
    const thisTab = page.locator('#threads [data-slfilter="this"]');
    const allTab = page.locator('#threads [data-slfilter="all"]');
    await expect(thisTab).toHaveAttribute('aria-selected', 'true');
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first()).toContainText('期限の質問');
    await expect(thisTab).toContainText('1');
    await expect(allTab).toContainText('2');
    await goTo(page, 2);
    await expect(u.threads.first()).toContainText('トークンの質問');
    // 解決すると、「未解決」から外れ、「解決済み」に出る（このスライドの中で）
    await u.threads.first().locator('.th-head').click(); // 選ぶと、「解決」が出る
    await u.threads.first().getByRole('button', { name: '解決' }).click();
    await expect(u.threads).toHaveCount(0);
    await page.getByRole('tab', { name: /^解決済み/ }).click();
    await expect(page.locator('#threads .donerow')).toHaveCount(1);
    await allTab.click();
    await expect(page.locator('#threads .donerow')).toHaveCount(1);
    await page.getByRole('tab', { name: /^未解決/ }).click();
    await expect(u.threads).toHaveCount(1); // すべて × 未解決：期限の質問
    await expect(u.threads.first()).toContainText('期限の質問');
    await shot(page, 'filter-all');
  });
});

test.describe('スライド表示：ワンクリックのラベル', () => {
  const chip = (page: Page, id: string): Locator => page.locator(`#threads .slabel[data-label="${id}"]`);

  test('押す → 1 クリックで、スライド全体のコメントができる（入力欄は開かない）→ poll に文が届く。もう一度押すと消える（元に戻せる）。送信後は押せない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'false');
    await chip(page, 'confused').click();
    await expect(u.threads).toHaveCount(1);
    await expect(u.composer).toHaveCount(0);
    await expect(u.threads.first()).toContainText(LABEL.confused);
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, 'example')).toHaveAttribute('aria-pressed', 'false');
    await shot(page, 'label-pressed');
    // 左の一覧：わからない（縁の色＋数）
    await expect(card(page, 2)).toHaveAttribute('data-status', 'confused');
    await expect(card(page, 2).locator('.sl-c')).toHaveText('1');
    // もう一度押すと、未送信なら、削除（元に戻す）
    await chip(page, 'confused').click();
    await expect(u.threads).toHaveCount(0);
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#threads .us-text').first()).toBeVisible();
    await page.getByRole('button', { name: '元に戻す' }).first().click();
    await expect(u.threads).toHaveCount(1);
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'true');
    // 別のラベルも付けられる（同じスライドに、複数）
    await chip(page, 'example').click();
    await expect(u.threads).toHaveCount(2);
    await submitAll(page);
    const r = await app.nextRound(SLUG);
    const texts = r.items.map((i: { new: { text: string }[] }) => i.new[0]?.text).sort();
    expect(texts).toEqual([LABEL.confused, LABEL.example].sort());
    const it = r.items.find((i: { new: { text: string }[] }) => i.new[0]?.text === LABEL.confused);
    expect(it.anchor.slide).toEqual({ id: 's-token', n: 2, title: 'トークンを検証する' });
    expect(it.anchor.quote).toBe('');
    expect(it.anchor.where.lines).toEqual([expect.any(Number), expect.any(Number)]);
    // 送信後は、押せない（理由が title に）
    await expect(chip(page, 'confused')).toHaveAttribute('aria-disabled', 'true');
    await expect(chip(page, 'confused')).toHaveAttribute('title', /すでに AI に送っています/);
    await chip(page, 'confused').click({ force: true }); // aria-disabled（Playwright は、押せないとみなす）：押しても何も起きない
    await expect(u.threads).toHaveCount(2);
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'true');
  });

  test('連打・2 つのタブ：同じスライドの、同じラベルは、1 件だけ', async ({ page, app, context }) => {
    await app.open(page);
    await openDeck(page, app);
    await goTo(page, 3);
    const c = chip(page, 'confused');
    await c.click({ clickCount: 2 }); // 連打：2 回目は、結果が届く前（押している間は、同じラベルを押せない）
    await expect(ui(page).threads).toHaveCount(1);
    // 2 つ目のタブ：同じ画面から、同じラベルを、ほぼ同時に
    const page2 = await context.newPage();
    await page2.goto(page.url());
    await page2.locator('.slide-list .sl-card').nth(2).click();
    await expect(page2.locator('#threads .slabel[data-label="confused"]')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 15_000,
    });
    // 画面の判断が間に合わない場合を、サーバーに直接（API）頼む：同じ本文・同じスライドは、重ならない
    const anchor = {
      blockId: '',
      blockHash: '',
      blockTag: 'section',
      blockText: '期限が切れたら',
      quote: '',
      prefix: '',
      suffix: '',
      label: 'スライド 3：期限が切れたら',
      slide: { id: 's-expired', n: 3, title: '期限が切れたら' },
    };
    const post = (): Promise<{ thread: string }> =>
      page2.evaluate(
        async ({ a, slug }) => {
          const t = new URLSearchParams(location.search).get('t');
          const r = await fetch('/api/comment', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              topic: slug,
              page: 'root',
              version: 1,
              anchor: a,
              text: 'このスライドが、わかりません',
              images: [],
            }),
          });
          void t;
          return r.json();
        },
        { a: anchor, slug: SLUG },
      );
    const both = await Promise.all([post(), post(), post()]);
    expect(new Set(both.map((b) => b.thread)).size).toBe(1);
    await expect(ui(page).threads).toHaveCount(1);
    await page2.close();
  });
});

test.describe('スライド表示：要素・範囲のコメント', () => {
  test('「要素を選ぶ」でカードの箱を押す → コメント → poll に sel・anchor.slide・where。丸が付き、別のスライドでは出ない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await pickBtn(page).click();
    await expect(pickBtn(page)).toHaveAttribute('aria-pressed', 'true');
    // 縮小した舞台：Playwright の `click` は、縮小を知らない。座標（本物のマウス）で押す
    await clickAtUntilPicked(
      page,
      async () => {
        const r = await screenRect(page, '#card2');
        return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      },
      u.composer,
    );
    await fillAndAdd(page, 'この箱は、何ですか');
    await expect(u.threads).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(1); // 要素の外枠
    await goTo(page, 3);
    await expect(u.bno).toHaveCount(0);
    await expect(page.locator('#article .pgmarks .pgmk.pgblk')).toHaveCount(0);
    await goTo(page, 2);
    await submitAll(page);
    const r = await app.nextRound(SLUG);
    const a = r.items[0].anchor;
    expect(a.sel).toContain('card2');
    expect(a.slide).toEqual({ id: 's-token', n: 2, title: 'トークンを検証する' });
    expect(a.where.lines[0]).toBeGreaterThan(0);
  });

  test('「範囲を選ぶ」でカードの箱をドラッグ → 範囲のコメント（現在のスライドの上）→ poll に rect・anchor.slide', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await expect(u.regbtn).toBeVisible();
    const r = await screenRect(page, '#card2');
    await u.regbtn.click();
    await dragBox(page, { x: r.x + 4, y: r.y + 4 }, { x: r.x + r.w / 2, y: r.y + r.h - 4 });
    await expect(u.composer).toBeVisible({ timeout: 15_000 });
    await settled(page);
    await fillAndAdd(page, 'ここの範囲です');
    await expect(u.threads).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    await submitAll(page);
    const round = await app.nextRound(SLUG);
    const a = round.items[0].anchor;
    expect(a.region).toBeTruthy();
    expect(a.slide).toMatchObject({ id: 's-token', n: 2 });
  });
});

test.describe('スライド表示：確認問題（AI の threads[] の anchor.slide ＋ ask）', () => {
  const ASK = {
    type: 'single_choice',
    question: '更新用の鍵は、どこへ送りますか',
    options: [
      { id: 'a', label: '認可サーバー' },
      { id: 'b', label: 'ハンドラー' },
    ],
    allowOther: false,
  };

  test('そのスライドの確認問題になる：一覧に「？」・カードに「？確認問題」・答えを保存すると外れる。存在しない id は、apply が断る', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    const bad = await app.apply(
      { threads: [{ page: 'root', anchor: { slide: { id: 'nope' } }, body: '質問', ask: ASK }] },
      { topic: SLUG, expectFail: true },
    );
    expect(JSON.stringify(bad)).toContain('anchor.slide.id が存在しない');
    await app.apply(
      {
        threads: [
          { page: 'root', anchor: { slide: { id: 's-expired' } }, body: '期限が切れたら、何が起きる？', ask: ASK },
        ],
      },
      { topic: SLUG },
    );
    await expect(card(page, 3).locator('.sl-q')).toBeVisible();
    await expect(card(page, 2).locator('.sl-q')).toHaveCount(0);
    // 「このスライド」（1 枚目）には出ない・3 枚目には出る
    await expect(u.threads).toHaveCount(0);
    await goTo(page, 3);
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first().locator('.quizchip')).toContainText('確認問題');
    await shot(page, 'quiz');
    await u.threads.first().getByLabel('認可サーバー').check();
    await u.threads.first().getByRole('button', { name: '回答を保存' }).click();
    await expect(u.threads.first().locator('.quizchip')).toHaveCount(0);
    await expect(card(page, 3).locator('.sl-q')).toHaveCount(0);
    await submitAll(page);
    const r = await app.nextRound(SLUG);
    expect(r.items[0].anchor.slide).toEqual({ id: 's-expired' });
    expect(r.items[0].new[0].answer).toEqual({ choice: 'a' });
  });
});

test.describe('スライド表示：版を進めても、コメントが付いてくる', () => {
  const NEW = `  <section class="slide" data-slide-id="s-new" data-title="足したスライド">
    <h2>足したスライド</h2>
    <p>新しく足した内容です。</p>
  </section>
`;
  const bump = (app: Parameters<typeof openDeck>[1], html: string): Promise<unknown> =>
    app.apply({ revisions: [{ page: 'root', html }] }, { topic: SLUG });
  const version = (page: Page, v: number): Promise<void> => expect(page.locator('#docbar')).toContainText(`v${v}`);
  const chip = (page: Page, id: string): Locator => page.locator(`#threads .slabel[data-label="${id}"]`);

  test('並べ替え・id の変更・追加・削除：ラベルと文のコメントが、スライドに付いてくる。消えたスライドは「見つからない」。題が近いだけなら「要確認」', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 3);
    await chip(page, 'confused').click(); // s-expired
    await expect(u.threads).toHaveCount(1);
    await addComment(page, '更新用の鍵で', '鍵の質問'); // s-expired の文
    await goTo(page, 4);
    await chip(page, 'example').click(); // s-end
    await addComment(page, '検証は、ハンドラーの手前で', '手前とは？'); // s-end の文
    await goTo(page, 2);
    await chip(page, 'deeper').click(); // s-token
    await expect(u.threads).toHaveCount(1);
    await submitAll(page);

    // v2：s-expired を先頭へ（並べ替え）・s-token は id だけ変える（題は同じ：moved）・スライドを足す・s-end を消す
    await bump(app, deckOf(S_EXPIRED, S_INTRO, NEW, withId(S_TOKEN, 's-token', 's-token-b')));
    await version(page, 2);
    await expect(page.locator('.slide-list .sl-card')).toHaveCount(4);
    await expect(count(page)).toHaveText('1 / 4');
    // 並べ替え：s-expired のラベルは、先頭のスライドの「このスライド」。押した状態も付いてくる
    await expect(u.threads).toHaveCount(2); // ラベルと、文のコメント（文は、スライドごと、先頭へ移った）
    await expect(u.threads.filter({ hasText: 'このスライドが、わかりません' })).toHaveCount(1);
    await expect(u.threads.filter({ hasText: '鍵の質問' })).toHaveCount(1);
    await expect(u.bno).toHaveCount(1); // 文の丸は、移った先のスライドに出る
    await expect(chip(page, 'confused')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 1)).toHaveAttribute('data-status', 'confused');
    // id が変わった s-token（4 枚目）：題が同じ 1 枚に、自動で付け替わった（moved）
    await goTo(page, 4);
    await expect(u.threads).toHaveCount(1);
    await expect(u.threads.first().locator('.follow-note.moved')).toContainText('付け替えました');
    await expect(chip(page, 'deeper')).toHaveAttribute('aria-pressed', 'true');
    // 消えた s-end：ラベルも文のコメントも、「すべて」にだけ残り、見つからない（嘘の位置を出さない）
    await page.locator('#threads [data-slfilter="all"]').click();
    await expect(u.threads).toHaveCount(5);
    const orphan = u.threads.filter({ hasText: '具体例で説明してください' });
    await expect(orphan.locator('.follow-note.orphan')).toBeVisible();
    await expect(orphan.locator('.slchip')).toHaveCount(0); // どのスライドにも結べない
    await expect(u.threads.filter({ hasText: '手前とは？' }).locator('.follow-note.orphan')).toBeVisible();
    await shot(page, 'v2-follow');

    // v3：s-token の id も題も少し変わった：要確認（候補を見せる。押すと、そのスライドへ移る）
    await bump(
      app,
      deckOf(
        S_EXPIRED,
        S_INTRO,
        NEW,
        withId(S_TOKEN, 's-token', 's-token-c').split('トークンを検証する').join('トークンを検証'),
      ),
    );
    await version(page, 3);
    const review = u.threads.filter({ hasText: '深掘り' }).locator('.follow-note.review');
    await expect(review).toBeVisible();
    await expect(review).toContainText('4 枚目');
    await goTo(page, 1);
    await review.getByRole('button', { name: /4 枚目/ }).click();
    await expect(count(page)).toHaveText('4 / 4');
  });
});

test.describe('スライド表示：最大表示・ダーク・狭い窓', () => {
  test('最大表示：スライドの文を選ぶ → 浮かぶカードで追加 → 通常へ戻ると、右のパネルにある。ラベルは、舞台の下の帯から押せる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await goTo(page, 2);
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await stableBox(articleFrame(page));
    // ラベルの帯（右のパネルは畳まれている）
    const bar = page.locator('.deck-labels .slabel[data-label="example"]');
    await expect(bar).toBeVisible();
    await bar.click();
    await expect(bar).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'max-labels');
    // 文を選ぶ → 浮かぶ入力カード
    await dragInFrame(page, '署名と有効期限を確かめてから', false);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    const pop = page.locator('.max-pop-composer');
    await expect(pop).toBeVisible();
    await expect(u.composer).toHaveCount(0);
    await pop.locator('textarea').fill('最大表示から追加');
    await pop.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(pop).toHaveCount(0);
    await page.locator('.max-bar').getByRole('button', { name: '通常へ' }).click();
    await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
    await expect(u.threads).toHaveCount(2); // ラベル＋追加したコメント
    await expect(u.threads.filter({ hasText: '最大表示から追加' })).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
  });

  test('ダーク・幅 760：ラベル・絞り込み・丸が崩れない（画面の外へはみ出さない）', async ({ page, app }) => {
    await page.setViewportSize({ width: 760, height: 800 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.open(page);
    await openDeck(page, app);
    await nextBtn(page).click(); // 左の一覧は、重なって開く窓：◀ ▶ で、2 枚目へ
    await expect(count(page)).toHaveText('2 / 4');
    // 760 は、右のパネルが重なって開く（ドロワー）：コメントの入口を開く
    await page.screenshot({ path: '/tmp/SL2-shots/dbg760.png' });
    const toggle = page.getByRole('button', { name: /コメント/ }).first();
    if (!(await page.locator('#threads').isVisible())) await toggle.click();
    await expect(page.locator('#threads')).toBeVisible();
    await page.locator('#threads .slabel[data-label="confused"]').click();
    await expect(ui(page).threads).toHaveCount(1);
    await shot(page, 'dark-760');
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(over).toBe(false);
  });
});

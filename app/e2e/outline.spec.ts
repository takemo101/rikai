// 見出しの目次：左の一覧（ページの木の下）に、この資料の見出し（H1〜H3）を出す。読んでいる見出しの強調（スクロール連動）・押すと移る（焦点も。URL のハッシュは壊さない）・節ごとのコメントの件数（あなたの番は青）・
// 版の切り替え・更新で集め直す・見出しが 2 つ未満なら出さない・1360/1100/760px・ライト/ダーク・範囲コメントの枠・番号の丸の位置が、目次の有無で変わらない。実際の Chrome。資料・コメントは、作り物。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';
import { addTextComment, box, dragBox, fillAndAdd, settled, stableBox, submitAll, ui } from './ui';

const BT = '```';
const SLUG = 'outline';
/** 見出しごとに、長い本文（スクロールできる長さ）。最後の「まとめ」だけ、短い（いちばん下でも、線まで上がれない） */
const para = (tag: string, n: number): string =>
  Array.from(
    { length: n },
    (_, i) => `${tag}の段落 ${i + 1}：猫は静かに過ごします。作り物の文章を並べて、本文を長くしています。`,
  ).join('\n\n');
const LONG = '長い見出しの例：とても長い見出しは、一覧の幅に収まらないので、省略して、全文は title に持たせます';
const DOC = [
  '# 猫の観察日記',
  para('導入', 3),
  '## 食事',
  para('食事', 6),
  '### 朝のごはん',
  para('朝', 6),
  '### 夜のごはん',
  para('夜', 6),
  '## 睡眠',
  para('睡眠', 8),
  `${BT}md\n# コードの中の見出し\n## これも見出しではない\n${BT}`,
  `## ${LONG}`,
  para('長い', 4),
  '## まとめ',
  '最後の短い節です。',
  '',
].join('\n\n');
const ITEMS = ['猫の観察日記', '食事', '朝のごはん', '夜のごはん', '睡眠', LONG, 'まとめ'];

const toc = (page: Page) => page.getByRole('navigation', { name: 'この資料の見出し' });
const item = (page: Page, name: string) => toc(page).locator('.toc-item', { hasText: name });
/** 見出しの行（見出しのボタンと、件数の札のボタンが並ぶ）。背景・左の線は、行に付く */
const row = (page: Page, name: string) =>
  toc(page).locator('li', { has: page.locator('.toc-item', { hasText: name }) });
const currentItem = (page: Page) => toc(page).locator('[aria-current="location"]');
/** 読んでいる見出しの名前（件数の札の文字を含まない） */
const current = (page: Page) => currentItem(page).locator('.t');

async function open(page: Page, app: RikaiApp, md = DOC, width = 1360, height = 900) {
  await page.setViewportSize({ width, height });
  await app.switchTopic(page, SLUG, '目次の確認', md);
}

/** 本文の見出し（H1〜H3）の、容器の上端からの距離（px） */
const headTop = (page: Page, text: string): Promise<number> =>
  page.evaluate((t) => {
    const h = [...document.querySelectorAll<HTMLElement>('#article h1, #article h2, #article h3')].find((e) =>
      e.textContent?.startsWith(t),
    );
    const sc = document.getElementById('docscroll') as HTMLElement;
    if (!h) throw new Error('見出しがありません');
    return h.getBoundingClientRect().top - sc.getBoundingClientRect().top;
  }, text);

/** 本物のホイールで、見出しを、容器の上へ寄せる（位置の指定でなく、利用者の操作と同じ経路でスクロールする） */
async function wheelTo(page: Page, text: string, from = 40) {
  const d = ui(page).docscroll;
  const b = await box(d);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, (await headTop(page, text)) - from);
}

test.describe('見出しの目次', () => {
  test('見出しが並ぶ：H1〜H3 の階層（字下げ）・コードブロックの # は出ない・nav の landmark・長い見出しは省略（title に全文）', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await expect(toc(page)).toBeVisible();
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS);
    // 階層：H1 < H2 < H3 の順に、字下げが深い（左の余白）
    const pad = (name: string) => item(page, name).evaluate((e) => Number.parseFloat(getComputedStyle(e).paddingLeft));
    const [h1, h2, h3] = [await pad('猫の観察日記'), await pad('食事'), await pad('朝のごはん')];
    expect(h1).toBeLessThan(h2);
    expect(h2).toBeLessThan(h3);
    expect(await pad('夜のごはん')).toBe(h3);
    expect(await pad('睡眠')).toBe(h2);
    // 長い見出し：一覧に収まり（横にはみ出さない）、title に全文
    const long = item(page, '長い見出しの例');
    await expect(long).toHaveAttribute('title', LONG);
    const side = await box(ui(page).side);
    const lb = await box(long);
    expect(lb.x + lb.width).toBeLessThanOrEqual(side.x + side.width + 0.5);
    expect(await long.locator('.t').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true); // 省略している
    expect(await ui(page).side.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    // 順序：トピック → ページ → 見出し → 版（一覧の下）
    const ys = await page.evaluate(() =>
      ['.topics', '.tree', '.toc', '.side-ver'].map(
        (s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1,
      ),
    );
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  test('押すと、その見出しへ移る：容器の上端に寄る・キーボードの焦点も移る・URL のハッシュは変わらない・読んでいる見出しになる', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const hash = await page.evaluate(() => location.hash);
    await item(page, '夜のごはん').click();
    expect(Math.abs((await headTop(page, '夜のごはん')) - 32)).toBeLessThan(4); // 容器の上の余白（32px）の下に、そろう
    await expect(page.locator('#article h3:focus')).toHaveText('夜のごはん');
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    await expect(current(page)).toHaveText('夜のごはん');
    await expect(current(page)).toHaveCount(1);
    // キーボード：目次の項目へ Tab で着いて Enter で移れる（もう 1 つの見出しへ）
    await item(page, '食事').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#article h2:focus')).toHaveText('食事');
    await expect(current(page)).toHaveText('食事');
    // 焦点を移した見出しは、本来、焦点を受けない要素：離れたら、元に戻る（tabindex を残さない）
    await item(page, '睡眠').click();
    await expect(page.locator('#article [tabindex]')).toHaveCount(1);
    await expect(page.locator('#article h2[tabindex]')).toHaveText('睡眠');
  });

  test('最後の短い節：下まで押しても、押した見出しが読んでいる見出し。上へ読み戻すと、前の見出しへ移る', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await item(page, 'まとめ').click();
    await expect(current(page)).toHaveText('まとめ');
    // 押したあと、本物のホイールで、上の見出し（睡眠）へ戻すと、そちらへ変わる（押した見出しに、固定されない）
    await wheelTo(page, '睡眠');
    await expect(current(page)).toHaveText('睡眠');
  });

  test('読んでいる見出しが、一覧の外にあるとき：☰ の一覧（ドロワー）を開くと、一覧の見える所へ寄る（先頭の項目の下に、隠れたままにならない）', async ({
    page,
    app,
  }) => {
    await open(page, app, DOC, 1100, 420); // 低い窓：一覧（トピック・ページ・見出し）が、縦にあふれる
    const d = await box(ui(page).docscroll);
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
    await page.mouse.wheel(0, 20000);
    await expect(page.locator('#docscroll')).toBeVisible();
    await page.locator('#btn-side').click();
    await expect(toc(page)).toBeVisible();
    await expect(current(page)).toHaveText('まとめ');
    const inside = async (): Promise<boolean> => {
      const side = await box(ui(page).side);
      const c = await box(currentItem(page));
      return c.y >= side.y && c.y + c.height <= side.y + side.height;
    };
    await expect.poll(inside).toBe(true);
  });

  test('キーボード：Tab の止まりは 1 つ（見出しの数だけ Tab を押させない）。止まるのは、読んでいる見出し。矢印・Home・End で見出しの間を動き、Tab で目次を出る', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const stops = toc(page).locator('.toc-item[tabindex="0"]');
    await expect(stops).toHaveCount(1);
    await expect(stops.locator('.t')).toHaveText('猫の観察日記'); // 先頭を読んでいる
    await wheelTo(page, '睡眠');
    await expect(current(page)).toHaveText('睡眠');
    await expect(stops.locator('.t')).toHaveText('睡眠'); // 止まりは、読んでいる見出しに付いてくる
    await expect(toc(page).locator('.toc-item[tabindex="-1"]')).toHaveCount(ITEMS.length - 1);
    await stops.focus();
    await page.keyboard.press('ArrowUp');
    await expect(toc(page).locator('.toc-item:focus .t')).toHaveText('夜のごはん');
    await page.keyboard.press('Home');
    await expect(toc(page).locator('.toc-item:focus .t')).toHaveText('猫の観察日記');
    await page.keyboard.press('End');
    await expect(toc(page).locator('.toc-item:focus .t')).toHaveText(ITEMS[ITEMS.length - 1] as string);
    await page.keyboard.press('ArrowDown'); // 端で止まる
    await expect(toc(page).locator('.toc-item:focus .t')).toHaveText(ITEMS[ITEMS.length - 1] as string);
    await page.keyboard.press('Tab'); // 目次を出る（次の見出しへ、動かない）
    await expect(toc(page).locator('.toc-item:focus')).toHaveCount(0);
  });

  test('スクロールで、読んでいる見出しが変わる（本物のホイール）。強調は、色だけでなく、太字と左の線・aria-current', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await expect(current(page)).toHaveText('猫の観察日記'); // 先頭
    for (const name of ['食事', '朝のごはん', '夜のごはん', '睡眠']) {
      await wheelTo(page, name);
      await expect(current(page), `${name} へスクロール`).toHaveText(name);
    }
    // 強調：太字・左の線（色以外の手がかり）。読んでいない項目にはない
    const style = (loc: Locator) =>
      loc.evaluate((e) => {
        const cs = getComputedStyle(e);
        return {
          weight: Number.parseInt(cs.fontWeight, 10),
          shadow: getComputedStyle(e.closest('li') as Element).boxShadow,
        };
      });
    const cur = await style(currentItem(page));
    const other = await style(item(page, '食事'));
    expect(cur.weight).toBeGreaterThan(other.weight);
    expect(cur.shadow).not.toBe('none');
    expect(other.shadow).toBe('none');
    // 本文のいちばん下まで：最後の短い節
    await page.mouse.wheel(0, 20000);
    await expect(current(page)).toHaveText('まとめ');
  });

  test('コメントの件数：節の中のコメントを数える（下の階層の分は、上に含める）。解決すると減る。本文の印・番号の丸・枠は、変わらない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const count = (name: string) => row(page, name).locator('.toc-n');
    await expect(toc(page).locator('.toc-n')).toHaveCount(0); // コメントがなければ、件数は出ない
    await addTextComment(page, '朝の段落 2', '朝へのコメント');
    await expect(count('朝のごはん')).toHaveText('1');
    await expect(count('食事')).toHaveText('1'); // 食事の節は、朝・夜の節を含む
    await expect(count('猫の観察日記')).toHaveText('1');
    await expect(count('夜のごはん')).toHaveCount(0);
    await expect(count('睡眠')).toHaveCount(0);
    await addTextComment(page, '食事の段落 3', '食事へのコメント');
    await addTextComment(page, '睡眠の段落 2', '睡眠へのコメント');
    await expect(count('食事')).toHaveText('2');
    await expect(count('朝のごはん')).toHaveText('1');
    await expect(count('睡眠')).toHaveText('1');
    await expect(count('猫の観察日記')).toHaveText('3');
    // 見出しそのものへのコメントも、その節
    await addTextComment(page, 'まとめ', 'まとめの見出しへのコメント');
    await expect(count('まとめ')).toHaveText('1');
    await expect(count('猫の観察日記')).toHaveText('4');
    // 解決したコメントは、数えない（左の「ページ」の件数と同じ）。読み上げの名前に、件数が入る
    const t = JSON.parse((await app.http(`/api/topic/${SLUG}`, { auth: true })).body);
    const id = t.threads.find((x: { messages: { text: string }[] }) => x.messages[0]?.text === '朝へのコメント')?.id;
    const r = await page.request.post(`${app.origin}/api/resolve`, {
      headers: { Origin: app.origin },
      data: { topic: SLUG, thread: id, resolved: true },
    });
    expect(r.status()).toBe(200);
    await expect(count('朝のごはん')).toHaveCount(0);
    await expect(count('食事')).toHaveText('1');
    await expect(count('猫の観察日記')).toHaveText('3');
    await expect(row(page, '食事').getByRole('button', { name: 'この節のコメント 1 件を選ぶ' })).toHaveCount(1);
  });

  test('あなたの番：AI の返信が来た節の件数は、青く目立つ（人のアイコン）。カードを見る（既読）と、ふつうの件数に戻る。印を隠すモードでも、目次・件数は出る', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await addTextComment(page, '食事の段落 2', '食事の質問');
    await addTextComment(page, '睡眠の段落 2', '睡眠の質問');
    await submitAll(page);
    const r = await app.nextRound();
    const tid = r.items.find((i: { anchor: { quote: string } }) => i.anchor.quote.includes('食事の段落 2'))
      ?.thread as string;
    expect(tid).toBeTruthy();
    await app.apply({ round: r.round, replies: [{ thread: tid, body: '答えです。' }] });
    const mine = row(page, '食事').locator('.toc-n.yours');
    await expect(mine).toHaveText('1');
    await expect(mine.locator('svg')).toHaveCount(1);
    await expect(row(page, '食事').getByRole('button', { name: 'この節のあなたの番 1 件を選ぶ' })).toHaveCount(1);
    await expect(row(page, '睡眠').locator('.toc-n')).toHaveText('1');
    await expect(row(page, '睡眠').locator('.toc-n.yours')).toHaveCount(0);
    // 上の階層は、含む：灰色の札＝未解決の数（2）・青い札＝そのうち、あなたの番の数（1）。数字 1 つで「あなたの番が 2」と読み違えない
    await expect(row(page, '猫の観察日記').locator('.toc-n:not(.yours)')).toHaveText('2');
    await expect(row(page, '猫の観察日記').locator('.toc-n.yours')).toHaveText('1');
    // 印を隠す（F56）：本文の印は消えるが、目次と件数は、そのまま（右のカード・左の「ページ」の件数と同じ一覧の数）
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body.hide-marks')).toHaveCount(1);
    await expect(toc(page)).toBeVisible();
    await expect(mine).toBeVisible();
    await page.locator('#marks-toggle').click();
    // カードを開いて、AI の返信を見る（既読）と、あなたの番ではなくなる
    await ui(page).threads.filter({ hasText: '食事の質問' }).locator('.th-head').click();
    await expect(row(page, '食事').locator('.toc-n')).toHaveText('1');
    await expect(row(page, '食事').locator('.toc-n.yours')).toHaveCount(0);
  });

  test('版が変わると、集め直す：更新（v2）で、見出しが増え・減り・変わる。過去の版（v1）へ切り替えると、その版の見出し', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS);
    await addTextComment(page, '食事の段落 2', '食事へ');
    await submitAll(page);
    const r = await app.nextRound();
    const v2 = DOC.replace('### 夜のごはん', '### 間食').replace(
      '## まとめ',
      '## 新しい節\n\n増えた段落です。\n\n## まとめ',
    );
    await app.apply({
      round: r.round,
      revisions: [{ page: 'root', markdown: v2 }],
      replies: r.items.map((i: { thread: string }) => ({ thread: i.thread, body: '直しました。' })),
    });
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(toc(page).locator('.toc-item .t')).toHaveText([
      '猫の観察日記',
      '食事',
      '朝のごはん',
      '間食',
      '睡眠',
      LONG,
      '新しい節',
      'まとめ',
    ]);
    await expect(toc(page).getByText('夜のごはん')).toHaveCount(0); // 古い見出しを残さない
    // v1 へ（過去の版）：その版の見出し
    await page.locator('#docbar select').selectOption('1');
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS);
    await page.locator('#docbar select').selectOption('2');
    await expect(toc(page).getByText('新しい節')).toHaveCount(1);
    // 集め直した見出しは、いまの本文の要素：押すと、移る
    await item(page, '新しい節').click();
    await expect(page.locator('#article h2:focus')).toHaveText('新しい節');
  });

  test('版を並べて比べる画面（F44）では、出さない（本文が 2 つの版に分かれる）。閉じると、元の本文の目次に戻る', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await app.apply(
      { revisions: [{ page: 'root', markdown: DOC.replace('### 夜のごはん', '### 間食') }] },
      { topic: SLUG },
    );
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await expect(toc(page)).toBeVisible();
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare .cmprow').first()).toBeVisible();
    await expect(toc(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS.map((t) => (t === '夜のごはん' ? '間食' : t)));
  });

  test('見出しが 2 つ未満なら、目次の節を出さない（0 個・1 個）。2 個から出る', async ({ page, app }) => {
    await open(page, app, '# 見出しは 1 つだけ\n\n本文です。\n\n- 項目\n');
    await expect(page.locator('#side .topics')).toBeVisible();
    await expect(toc(page)).toHaveCount(0);
    await expect(page.locator('#side .toc')).toHaveCount(0);
    await app.switchTopic(
      page,
      'none',
      '見出しなし',
      '見出しのない本文です。\n\n```md\n# コードの中だけ\n## これも\n```\n',
    );
    await expect(toc(page)).toHaveCount(0); // コードブロックの # は、数えない
    await app.switchTopic(page, 'two', '見出し 2 つ', '# 1 つ目\n\n本文\n\n## 2 つ目\n\n本文\n');
    await expect(toc(page).locator('.toc-item .t')).toHaveText(['1 つ目', '2 つ目']);
  });

  test('終了したトピック（F54）でも出る：押して移れる・件数も出る', async ({ page, app }) => {
    await open(page, app);
    await addTextComment(page, '睡眠の段落 2', '睡眠へ');
    await ui(page).end.click();
    await ui(page).enddlg.getByRole('button', { name: '終了する' }).click();
    await expect(ui(page).closedbar).toBeVisible();
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS);
    await expect(row(page, '睡眠').locator('.toc-n')).toHaveText('1');
    await item(page, '睡眠').click();
    await expect(page.locator('#article h2:focus')).toHaveText('睡眠');
  });

  test('件数の札は、ボタン：押すと、その節のコメントを選ぶ（もう一度押すと、次へ巡る）。見出しの行を押す動き（見出しへ移る）とは、別。Tab の止まりは増えない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    // 食事の節に 3 つ（本文の順：食事 → 朝 → 夜）・睡眠に 1 つ
    await addTextComment(page, '食事の段落 2', '食事A');
    await addTextComment(page, '朝の段落 2', '朝B');
    await addTextComment(page, '夜の段落 2', '夜C');
    await addTextComment(page, '睡眠の段落 2', '睡眠D');
    const active = page.locator('#threads .thread.active');
    await ui(page).threads.filter({ hasText: '睡眠D' }).locator('.th-head').click(); // 食事の節のコメントは、どれも選んでいない
    await expect(active).toContainText('睡眠D');
    const badge = row(page, '食事').getByRole('button', { name: 'この節のコメント 3 件を選ぶ' });
    // 押せるボタン：24px 以上・Tab の止まりにしない・押せると分かる（cursor・title）
    const b = await box(badge);
    expect(b.width).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeGreaterThanOrEqual(24);
    await expect(badge).toHaveAttribute('tabindex', '-1');
    expect(await badge.evaluate((e) => getComputedStyle(e).cursor)).toBe('pointer');
    await expect(badge).toHaveAttribute('title', /押すたびに、次のコメントへ/);
    const selectedInView = () =>
      page.evaluate(() => {
        const sc = (document.getElementById('docscroll') as HTMLElement).getBoundingClientRect();
        const m = (document.querySelector('#article mark.hl.active') as HTMLElement).getBoundingClientRect();
        return m.top >= sc.top && m.bottom <= sc.bottom;
      });
    // 本文の順に、先頭から（食事A → 朝B → 夜C）。最後の次は、先頭へ戻る。選んだ対象は、見える所へ
    for (const text of ['食事A', '朝B', '夜C', '食事A']) {
      await badge.click();
      await expect(active).toContainText(text);
      await expect(page.locator('#article mark.hl.active')).toHaveCount(1);
      await expect.poll(selectedInView).toBe(true);
    }
    // 見出しの行を押す動きとは別：札では、見出しへ移らない。行（見出し）を押すと、見出しへ移り、コメントの選びは変えない
    await expect(page.locator('#article h2:focus')).toHaveCount(0);
    await item(page, '食事').click();
    await expect(page.locator('#article h2:focus')).toHaveText('食事');
    await expect(active).toContainText('食事A');
    // Tab の止まりは、1 つのまま（札は、止まりにしない）。Tab で、目次を出る
    await expect(
      toc(page).locator('button.toc-item:not([tabindex="-1"]), button.toc-nb:not([tabindex="-1"])'),
    ).toHaveCount(1);
    await item(page, '食事').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.toc'))).toBe(false);
  });

  test('「あなたの番」の札：押すと、最初のあなたの番のスレッドを選ぶ（見ると、次のあなたの番へ）。キーボードは、見出しから → で札へ動き、Enter で押せる。札が消えても、焦点は失われない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await addTextComment(page, '朝の段落 2', '朝B');
    await addTextComment(page, '夜の段落 2', '夜C');
    await submitAll(page);
    const r = await app.nextRound();
    const tidOf = (quote: string) =>
      r.items.find((i: { anchor: { quote: string } }) => i.anchor.quote.includes(quote))?.thread as string;
    await app.apply({
      round: r.round,
      replies: [
        { thread: tidOf('夜の段落 2'), body: '夜の答えです。' },
        { thread: tidOf('朝の段落 2'), body: '朝の答えです。' },
      ],
    });
    const meal = row(page, '食事');
    const total = meal.getByRole('button', { name: 'この節のコメント 2 件を選ぶ' });
    const yours2 = meal.getByRole('button', { name: 'この節のあなたの番 2 件を選ぶ' });
    await expect(yours2).toBeVisible();
    const active = page.locator('#threads .thread.active');
    // キーボード：見出し → 総数の札 → あなたの番の札（← で、戻る）
    await item(page, '食事').focus();
    await page.keyboard.press('ArrowRight');
    await expect(total).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(yours2).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(total).toBeFocused();
    await page.keyboard.press('ArrowRight');
    // Enter：本文の順で、最初のあなたの番（返信の順でなく、朝 → 夜）
    await page.keyboard.press('Enter');
    await expect(active).toContainText('朝B');
    // 見た（既読）ので、あなたの番は 1 件に。同じ札（焦点は、そのまま）。もう一度で、次のあなたの番
    const yours1 = meal.getByRole('button', { name: 'この節のあなたの番 1 件を選ぶ' });
    await expect(yours1).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(active).toContainText('夜C');
    // あなたの番が、なくなった：札が消えて、焦点は、その行の見出しへ戻る（body に落ちない）
    await expect(meal.getByRole('button', { name: /あなたの番/ })).toHaveCount(0);
    await expect(item(page, '食事')).toBeFocused();
    await expect(total).toBeVisible(); // 総数の札は、残る
  });

  test('先頭が、トピックの題と同じ H1 なら、目次から省く（全角半角・空白・記号は無視）。省いても、読んでいる見出しは空にならず、件数はページの件数に出る', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 900 });
    await app.switchTopic(page, SLUG, '目次の確認 (v2)', DOC.replace('# 猫の観察日記', '# 目次の確認（ｖ２）'));
    // 左の一覧は、トピックの行・ページの行が題を出している。目次には、同じ題の行がない（3 行が同じ題にならない）
    await expect(page.locator('#side .topics li.cur .t')).toHaveText('目次の確認 (v2)');
    await expect(page.locator('#side .tree a.cur .t')).toHaveText('目次の確認 (v2)');
    await expect(toc(page).locator('.toc-item .t')).toHaveText(ITEMS.slice(1));
    // 字下げは、残った見出しで決める（H2 が最上位）。先頭にいても、読んでいる見出しは空にならない（最初の見出し）
    expect(await item(page, '食事').evaluate((e) => Number.parseFloat(getComputedStyle(e).paddingLeft))).toBe(
      await item(page, '睡眠').evaluate((e) => Number.parseFloat(getComputedStyle(e).paddingLeft)),
    );
    await expect(current(page)).toHaveText('食事');
    await wheelTo(page, '睡眠');
    await expect(current(page)).toHaveText('睡眠');
    await page.mouse.wheel(0, -20000);
    await expect(current(page)).toHaveText('食事'); // 先頭へ戻っても、空にならない
    // 件数：最初の見出しより前（H1 の導入）のコメントは、どの節にも入らず、ページの件数に出る。節のコメントは、その節に
    await addTextComment(page, '導入の段落 2', '導入へ');
    await expect(page.locator('#side .tree .badge')).toHaveText('1');
    await expect(toc(page).locator('.toc-n')).toHaveCount(0);
    await addTextComment(page, '食事の段落 2', '食事へ');
    await expect(page.locator('#side .tree .badge')).toHaveText('2');
    await expect(row(page, '食事').locator('.toc-n')).toHaveText('1');
    // 省いたあとの数で、2 個未満なら出さない（1 行だけの目次は、出さない）。題が違えば、H1 も残るので出る
    const one = '# 題\n\n本文\n\n## 唯一の節\n\n本文\n';
    await app.switchTopic(page, 'one', '題', one);
    await expect(toc(page)).toHaveCount(0);
    await app.switchTopic(page, 'two', '別の題', one);
    await expect(toc(page).locator('.toc-item .t')).toHaveText(['題', '唯一の節']);
  });
});

test.describe('幅・外観', () => {
  for (const width of [1360, 1100, 760]) {
    test(`${width}px：目次が崩れない（横スクロールなし・一覧の中に収まる）。1100px 以下は、☰ の一覧（ドロワー）の中に出て、見出しを選ぶとしまう`, async ({
      page,
      app,
    }) => {
      await open(page, app, DOC, width, 800);
      await addTextComment(page, '朝の段落 2', '朝へ'); // 件数の札つきでも、崩れない
      const drawer = width <= 1100;
      if (drawer) {
        await expect(toc(page)).toBeHidden(); // 自動で隠れている
        await page.locator('#btn-side').click();
        await expect(page.locator('#app.side-drawer')).toHaveCount(1);
      }
      await expect(toc(page)).toBeVisible();
      const side = await box(ui(page).side);
      for (const li of await toc(page).locator('.toc-item').all()) {
        const b = await box(li);
        expect(b.x).toBeGreaterThanOrEqual(side.x - 0.5);
        expect(b.x + b.width).toBeLessThanOrEqual(side.x + side.width + 0.5);
      }
      expect(await ui(page).side.evaluate((e) => e.scrollWidth <= e.clientWidth), '一覧の横スクロール').toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        '窓の横スクロール',
      ).toBe(true);
      // 件数の札は、項目の中に収まり、長い見出しも、札を押し出さない
      const longB = await box(item(page, '長い見出しの例'));
      expect(longB.width).toBeGreaterThan(40);
      await item(page, '睡眠').click();
      await expect(page.locator('#article h2:focus')).toHaveText('睡眠');
      if (drawer) await expect(page.locator('#app.side-drawer')).toHaveCount(0); // 選んだら、しまう
      expect(Math.abs((await headTop(page, '睡眠')) - (width <= 900 ? 20 : 32))).toBeLessThan(4);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：目次の文字・件数の札が AA（4.5:1）以上。読んでいる見出し・あなたの番の札も`, async ({
      page,
      app,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, app);
      await addTextComment(page, '食事の段落 2', '食事の質問');
      await addTextComment(page, '睡眠の段落 2', '睡眠の質問');
      await submitAll(page);
      const r = await app.nextRound();
      const tid = r.items.find((i: { anchor: { quote: string } }) => i.anchor.quote.includes('食事の段落 2'))
        ?.thread as string;
      await app.apply({ round: r.round, replies: [{ thread: tid, body: '答えです。' }] });
      await expect(row(page, '食事').locator('.toc-n.yours')).toBeVisible();
      await wheelTo(page, '睡眠');
      await expect(current(page)).toHaveText('睡眠');
      const rows = await toc(page).evaluate((nav) => {
        type C = [number, number, number, number];
        const parse = (c: string): C => {
          const p = (c.match(/[\d.]+/g) ?? []).map(Number);
          return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1];
        };
        const lin = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const lum = (c: C) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const over = (f: C, b: C): C =>
          [0, 1, 2].map((i) => (f[i] as number) * f[3] + (b[i] as number) * (1 - f[3])).concat(1) as C;
        // 親 → 子に、背景を重ねて、実際に見える背景の色を出す
        const backdrop = (el: Element): C => {
          const chain: Element[] = [];
          for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
          return chain.reduce<C>(
            (acc, e) => {
              const bg = parse(getComputedStyle(e).backgroundColor);
              return bg[3] > 0 ? over(bg, acc) : acc;
            },
            [255, 255, 255, 1],
          );
        };
        const out: { what: string; ratio: number }[] = [];
        for (const el of nav.querySelectorAll<HTMLElement>('.toc-item .t, .toc-n, .side-h')) {
          const fg = parse(getComputedStyle(el).color);
          const bg = backdrop(el);
          const t = over(fg, bg);
          const ratio = (Math.max(lum(t), lum(bg)) + 0.05) / (Math.min(lum(t), lum(bg)) + 0.05);
          const cur = el.closest('[aria-current]') ? '（読んでいる）' : '';
          out.push({ what: `${el.className}${cur} ${el.textContent?.slice(0, 8)}`, ratio });
        }
        return out;
      });
      expect(rows.length).toBeGreaterThan(8);
      for (const r of rows) expect(r.ratio, r.what).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toContain(scheme);
    });
  }
});

test.describe('本文・範囲コメントに影響しない', () => {
  const imgDoc = (extra: string) => `# 画像の確認\n\n${extra}\n\n![色見本](assets/p.png)\n\n終わりの段落です。\n`;

  /** 範囲コメントを、画像に付ける（画面の操作：「範囲を選ぶ」→ ドラッグ → コメントを追加）。枠・丸の位置を、画像・本文・右のパネルとの相対で測る */
  async function measure(page: Page, app: RikaiApp, slug: string, md: string) {
    await app.switchTopic(page, slug, `範囲 ${slug}`, md, { 'p.png': makePng(600, 300) });
    await expect.poll(() => page.locator('#article img').evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
    const u = ui(page);
    await u.regbtn.click();
    const ib = await box(page.locator('#article img'));
    await dragBox(
      page,
      { x: ib.x + ib.width * 0.2, y: ib.y + ib.height * 0.2 },
      { x: ib.x + ib.width * 0.6, y: ib.y + ib.height * 0.7 },
    );
    await expect(u.composer).toBeVisible();
    await settled(page);
    await fillAndAdd(page, '範囲へのコメント');
    await expect(page.locator('#badges .regionbox')).toHaveCount(1);
    await expect(u.bno).toHaveCount(1);
    for (const loc of [page.locator('#article img'), page.locator('#badges .regionbox'), u.bno]) await stableBox(loc);
    const rel = (b: { x: number; y: number; width: number; height: number }, o: { x: number; y: number }) => ({
      x: Math.round((b.x - o.x) * 100) / 100,
      y: Math.round((b.y - o.y) * 100) / 100,
      w: Math.round(b.width * 100) / 100,
      h: Math.round(b.height * 100) / 100,
    });
    const img = await box(page.locator('#article img'));
    const art = await box(u.article);
    const panel = await box(u.panel);
    const reg = await box(page.locator('#badges .regionbox'));
    const bno = await box(u.bno);
    return {
      // 画像・本文・右のパネルの幅と位置（本文の列の左端から）
      article: { x: art.x, w: art.width },
      panel: { x: panel.x, w: panel.width },
      image: { x: img.x, w: img.width },
      region: rel(reg, img), // 枠：画像からの相対の位置と大きさ
      badge: rel(bno, img), // 番号の丸：画像からの相対
      links: await page.locator('#links .cn-g').count(),
    };
  }

  /** 枠・丸・本文・右のパネルの、画面での位置と大きさ（絶対） */
  const absolute = async (page: Page) => {
    const u = ui(page);
    const r = (b: { x: number; y: number; width: number; height: number }) => [b.x, b.y, b.width, b.height];
    return {
      article: r(await box(u.article)),
      panel: r(await box(u.panel)),
      image: r(await box(page.locator('#article img'))),
      region: r(await box(page.locator('#badges .regionbox'))),
      badge: r(await box(u.bno)),
    };
  };

  const same = (a: Record<string, number>, b: Record<string, number>, tol: number) => {
    for (const k of Object.keys(a)) expect(Math.abs((a[k] as number) - (b[k] as number)), k).toBeLessThanOrEqual(tol);
  };

  test('範囲コメントの枠・番号の丸・関連の線は、目次の有無で変わらない（実測で比べる）：同じ資料の目次を外した場合は、同じ位置。目次のない資料（見出し 1 つ）と相対の位置・大きさは、画素の丸めの範囲で同じ', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 900 });
    // (A) 目次なしの資料：見出しは 1 つだけ（2 つ未満は、目次の節ごと出さない）
    const without = await measure(page, app, 'plain', imgDoc('本文です。'));
    await expect(toc(page)).toHaveCount(0);
    // (B) 目次ありの資料：同じ形で、段落を見出しに変えただけ
    const withToc = await measure(page, app, 'tocd', imgDoc('## 見出しが増えた節\n\n本文です。'));
    await expect(toc(page)).toBeVisible();
    // 本文の幅・右のパネルの位置と幅・画像の左端と幅は、同じ（目次が、列を増やしたり、本文の幅を変えたりしない）
    expect(withToc.article).toEqual(without.article);
    expect(withToc.panel).toEqual(without.panel);
    expect(withToc.image).toEqual(without.image);
    // 枠・丸：画像からの相対。縦は、描くときの 1px 以下の丸め（画像の縦位置が、小数のため）
    same(withToc.region, without.region, 1);
    same(withToc.badge, without.badge, 1);
    expect(withToc.links).toBe(without.links);
    // (C) 同じ画面で、目次の表示だけを外して（CSS で隠す：測るためだけ）、絶対位置を比べる：全く同じ
    const on = await absolute(page);
    await page.addStyleTag({ content: '#side .toc { display: none !important; }' });
    await expect(toc(page)).toBeHidden();
    for (const loc of [ui(page).article, ui(page).panel, page.locator('#badges .regionbox'), ui(page).bno])
      await stableBox(loc);
    const off = await absolute(page);
    expect(off).toEqual(on);
  });
});

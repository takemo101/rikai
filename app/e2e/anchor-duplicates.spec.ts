// 同じ語句・同じ文が資料に複数あるとき、コメントが、付けた箇所のまま動かない（F12）：実際の Chrome で、本物のマウスで付け、apply の revisions で版を重ね、本文の強調（mark）の位置を実測する。
// 単体（test/shared/anchor-duplicates.test.ts・test/web/doc/highlights-duplicates.test.ts）が見ない、実際の画面の描画・選択・版の切り替えを確かめる。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { fillAndAdd, submitAll, ui } from './ui';

// n 番目（0 始まり）に出てくる needle を、本物のマウスでドラッグして選び、「コメント」を押して、入力欄に書く
async function commentOnNth(page: Page, needle: string, n: number, text: string) {
  const u = ui(page);
  const b = await page.evaluate(
    ([needle, n]) => {
      const root = document.querySelector('#article');
      if (!root) return null;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let node = w.nextNode(); node; node = w.nextNode()) {
        const v = node.nodeValue ?? '';
        for (let i = v.indexOf(needle); i >= 0; i = v.indexOf(needle, i + 1)) {
          if (seen++ !== n) continue;
          (node.parentElement as HTMLElement).scrollIntoView({ block: 'center' });
          const r = document.createRange();
          r.setStart(node, i);
          r.setEnd(node, i + needle.length);
          const rs = r.getClientRects();
          const first = rs[0] as DOMRect;
          const last = rs[rs.length - 1] as DOMRect;
          return { x1: first.left, y1: first.top + first.height / 2, x2: last.right, y2: last.top + last.height / 2 };
        }
      }
      return null;
    },
    [needle, n] as const,
  );
  if (!b) throw new Error('その語句は、本文にありません');
  await page.mouse.move(b.x1 + 1, b.y1);
  await page.mouse.down();
  await page.mouse.move((b.x1 + b.x2) / 2, b.y2, { steps: 4 });
  await page.mouse.move(b.x2 - 1, b.y2, { steps: 4 });
  await page.mouse.up();
  await expect(u.actbar).toBeVisible();
  await u.actComment.click();
  await expect(u.composer).toBeVisible();
  await fillAndAdd(page, text);
}

// 強調（mark）の、いる節（直前の見出しの文字）と、その縦の位置が、その節の見出しの下・次の見出しの上にあること
async function sectionOf(mark: Locator): Promise<string> {
  return mark.evaluate((m) => {
    let e: Element | null = m.closest('p, li, td, th, blockquote, pre');
    if (e?.closest('table')) e = e.closest('table');
    if (e?.tagName === 'LI') e = e.parentElement;
    while (e && !/^H[1-6]$/.test(e.tagName)) e = e.previousElementSibling;
    return e?.textContent ?? '';
  });
}
async function insideSection(page: Page, mark: Locator, heading: string, next: string | null) {
  const y = (await mark.boundingBox())?.y ?? Number.NaN;
  const top = (await page.locator('#article h2', { hasText: heading }).boundingBox())?.y ?? Number.NaN;
  const bottom = next
    ? ((await page.locator('#article h2', { hasText: next }).boundingBox())?.y ?? Number.NaN)
    : Number.POSITIVE_INFINITY;
  expect(y, `${heading} の節の中`).toBeGreaterThan(top);
  expect(y).toBeLessThan(bottom);
}

// 作り物の資料：3 つの節に、同じ文・同じ語句がある
const V1 = [
  '# 観察日記',
  '',
  '## 食事',
  '',
  '猫は一日に三回、ごはんを食べます。確認が必要です。',
  '',
  '## 睡眠',
  '',
  '猫は一日に十六時間ほど眠ります。確認が必要です。',
  '',
  '## 遊び',
  '',
  '猫は紐のおもちゃが好きです。確認が必要です。',
  '',
].join('\n');

// v2：前（先頭の節）・節の中（同じ段落）・後ろ（末尾の節）に、同じ文・同じ語句が足される
const V2 = `${V1.replace(
  '## 食事',
  '## 準備\n\n道具は、そろっています。確認が必要です。猫は待っています。\n\n## 食事',
).replace(
  '眠ります。確認が必要です。',
  '眠ります。確認が必要です。念のため、確認が必要です。',
)}\n## 付録\n\n最後に、確認が必要です。猫は、おしまいです。\n`;

// v3：さらに、睡眠の節の前に、同じ文だけの節が入る
const V3 = V2.replace('## 睡眠', '## 休憩\n\n確認が必要です。\n\n## 睡眠');

async function sendAndRevise(page: Page, app: RikaiApp, markdown: string, version: number) {
  await submitAll(page);
  const r = await app.nextRound();
  await app.apply({
    round: r.round,
    revisions: [{ page: 'root', markdown }],
    replies: r.items.map((i: { thread: string }) => ({ thread: i.thread, body: '資料を直しました。' })),
  });
  await expect(page.locator('#docbar select')).toHaveValue(String(version));
}

test.describe('同じ語句・同じ文が複数ある資料のコメント（F12）', () => {
  test('3 つの節の同じ文：2 番目の節に付けたコメントは、同じ文が前・中・後に足された版でも、版を重ねても、その節の同じ文のまま', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.switchTopic(page, 'dup', '重複語句', V1);
    await commentOnNth(page, '確認が必要です。', 1, '睡眠の確認');
    await commentOnNth(page, '猫は', 2, '遊びの猫');
    // 付けた版（v1）：2 つの強調が、それぞれの節にある
    await expect(u.article.locator('mark.hl')).toHaveCount(2);
    expect(await sectionOf(u.article.locator('mark.hl').first())).toBe('睡眠');

    // v2：同じ文が、前（準備）・同じ段落の中・後（付録）に増える
    await sendAndRevise(page, app, V2, 2);
    const marks = u.article.locator('mark.hl');
    await expect(marks).toHaveCount(2); // 新しい同じ文・同じ語句には、強調が付かない（増えない）
    const sleep = u.threads.filter({ hasText: '睡眠の確認' });
    const play = u.threads.filter({ hasText: '遊びの猫' });
    await expect(sleep).toContainText('v1'); // 付けた版の札
    await expect(sleep).not.toContainText('修正で文が変わりました');
    await expect(play).not.toContainText('修正で文が変わりました');
    await expect(u.bno).toHaveText(['1', '2']);
    const m1 = marks.filter({ hasText: '確認が必要です。' });
    const m2 = marks.filter({ hasText: '猫は' });
    await expect(m1).toHaveCount(1);
    await expect(m2).toHaveCount(1);
    expect(await sectionOf(m1)).toBe('睡眠');
    expect(await sectionOf(m2)).toBe('遊び');
    await insideSection(page, m1, '睡眠', '遊び');
    await insideSection(page, m2, '遊び', '付録');
    // 同じ節の中の、直前の文で見分ける：睡眠の節の、最初の「確認が必要です。」（足された 2 つ目ではない）
    expect(await m1.evaluate((m) => m.previousSibling?.textContent ?? '')).toContain('眠ります。');
    expect(await m1.evaluate((m) => m.nextSibling?.textContent ?? '')).toContain('念のため');

    // v3：睡眠の節の前に、同じ文だけの節が入る（送るものが要るので、v2 で、もう 1 つコメントを付ける）
    await commentOnNth(page, '最後に', 0, '付録のメモ');
    await sendAndRevise(page, app, V3, 3);
    await expect(marks).toHaveCount(3);
    expect(await sectionOf(m1)).toBe('睡眠');
    expect(await sectionOf(m2)).toBe('遊び');
    await insideSection(page, m1, '睡眠', '遊び');
    await expect(sleep).not.toContainText('修正で文が変わりました');

    // 古い版（v1）に戻すと、付けた版の本文で、同じ節（足された文はない）。v2 で付けたコメントは、出ない
    await page.locator('#docbar select').selectOption('1');
    await expect(marks).toHaveCount(2);
    expect(await sectionOf(marks.filter({ hasText: '確認が必要です。' }))).toBe('睡眠');
  });

  test('表の、続く同じセル（3 回以上）：真ん中の行のセルに付けたコメントは、行が足されても、同じセル', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const table = (rows: string[]) =>
      ['## 一覧', '', '| 項目 | 結果 | 備考 |', '| --- | --- | --- |', ...rows, ''].join('\n');
    await app.switchTopic(
      page,
      'cells',
      '表のセル',
      table(['| 甲 | はい | はい |', '| 乙 | いいえ | はい |', '| 丙 | はい | いいえ |']),
    );
    await commentOnNth(page, 'はい', 2, '乙の備考'); // 0 甲:結果・1 甲:備考・2 乙:備考（「いいえ」は、含まない）
    await expect(u.article.locator('mark.hl')).toHaveCount(1);
    expect(await u.article.locator('mark.hl').evaluate((m) => m.closest('tr')?.textContent?.replace(/\s+/g, ''))).toBe(
      '乙いいえはい',
    );
    await sendAndRevise(
      page,
      app,
      table([
        '| 丁 | はい | はい |',
        '| 甲 | はい | はい |',
        '| 乙 | いいえ | はい |',
        '| 丙 | はい | いいえ |',
        '| 戊 | はい | はい |',
      ]),
      2,
    );
    const mark = u.article.locator('mark.hl');
    await expect(mark).toHaveCount(1);
    expect(await mark.evaluate((m) => m.closest('tr')?.textContent?.replace(/\s+/g, ''))).toBe('乙いいえはい');
    expect(await mark.evaluate((m) => (m.closest('td') as HTMLTableCellElement).cellIndex)).toBe(2); // 備考の列
    await expect(u.threads.filter({ hasText: '乙の備考' })).not.toContainText('修正で文が変わりました');
  });

  // 以前の不具合（F70 で直した）：前後の文脈（32 文字）まで同じ文は、最初の箇所が選ばれていた。いまは、描いたブロック（番号・ハッシュ）が同じ箇所に決める。
  test('前後の文脈まで同じ文：2 番目に付けたコメントは、1 番目を塗らない（付けた箇所か、見つからない）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const filler = '前の文脈をそろえるための、同じ長さの、同じ文字の並びです。ここは、三十二文字より長く続きます。';
    const tail = '後ろの文脈をそろえるための、同じ長さの、同じ文字の並びです。ここも、三十二文字より長く続きます。';
    const twin = [
      '## 一回目',
      '',
      `${filler}承認が必要です。${tail}`,
      '',
      '## 二回目',
      '',
      `${filler}承認が必要です。${tail}`,
      '',
    ].join('\n');
    await app.switchTopic(page, 'twin', '同じ文脈', twin);
    await commentOnNth(page, '承認が必要です。', 1, '二回目の承認');
    const mark = u.article.locator('mark.hl');
    await expect(mark).toHaveCount(1);
    expect(await sectionOf(mark)).toBe('二回目');
  });
  // 手動の付け直し（F70：`/api/reanchor`）は、同じ版・同じ引用の文字列のまま、位置（番号・文脈）だけを替えうる。リロードしなくても、強調は、新しい位置へ移る
  test('同じ版・同じ引用の文字列のまま、別の箇所へ付け直す（API）：リロードしなくても、強調が、新しい箇所へ移る', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const filler = '前の文脈をそろえるための、同じ長さの、同じ文字の並びです。ここは、三十二文字より長く続きます。';
    const tail = '後ろの文脈をそろえるための、同じ長さの、同じ文字の並びです。ここも、三十二文字より長く続きます。';
    const twin = [
      '## 一回目',
      '',
      `${filler}承認が必要です。${tail}`,
      '',
      '## 二回目',
      '',
      `${filler}承認が必要です。${tail}`,
      '',
    ].join('\n');
    await app.switchTopic(page, 'twin2', '同じ文脈の付け直し', twin);
    await commentOnNth(page, '承認が必要です。', 1, '二回目の承認'); // 位置の見本（あとで消す）
    await commentOnNth(page, '承認が必要です。', 0, '一回目の承認');
    const topic = async () => JSON.parse((await app.http(`/api/topic/${app.slug}`, { auth: true })).body);
    type T = { id: string; anchor: unknown; messages: { id: string; text: string }[] };
    const byText = (th: { threads: T[] }, text: string) => th.threads.find((t) => t.messages[0]?.text === text) as T;
    const th = await topic();
    const sample = byText(th, '二回目の承認');
    const mine = byText(th, '一回目の承認');
    const post = (name: string, body: object) =>
      app.http(`/api/${name}`, {
        method: 'POST',
        auth: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: app.slug, ...body }),
      });
    expect((await post('delete', { thread: sample.id, msg: sample.messages[0]?.id })).status).toBe(200);
    const mark = u.article.locator('mark.hl');
    await expect(mark).toHaveCount(1);
    expect(await sectionOf(mark)).toBe('一回目');
    // 同じ版（最新版）・同じ引用の文字列のまま、位置だけが、二回目の箇所になる
    const r = await post('reanchor', { thread: mine.id, version: 1, anchor: sample.anchor });
    expect(r.status).toBe(200);
    await expect.poll(async () => (await mark.count()) === 1 && (await sectionOf(mark))).toBe('二回目');
  });
});

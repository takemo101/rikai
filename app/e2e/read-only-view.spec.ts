// 閲覧しただけで、`.rikai/` が書き換わらない（N4・F54）：トピックを開く・版を切り替える・並べて比べる・終了したトピックを見る・目次・密度ストリップ・コメントを選ぶ・拡大表示・印を隠す・再読み込み・読む API。
// 実際の Chrome で、本物の操作をしたあと、`.rikai/` の全部（ファイルの中身・大きさ・更新時刻・フォルダの更新時刻）が、操作の前と同じであることを確かめる。
// 除くのは、サーバーの起動情報（`.server.json`・`.server.log`）だけ。資料・コメントは、作り物。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';
import { addTextComment, selectCard, submitAll, ui } from './ui';

const SERVER_FILES = ['.server.json', '.server.log'];

/** `.rikai/` の全体：相対パス → 種類・中身の SHA-1・大きさ・更新時刻（ms）。フォルダは、更新時刻（ロックの作り消しでも変わる） */
function snapshot(root: string): Record<string, string> {
  const base = path.join(root, '.rikai');
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      const rel = path.relative(base, file);
      if (dir === base && SERVER_FILES.includes(e.name)) continue;
      const st = fs.statSync(file);
      if (e.isDirectory()) {
        out[`${rel}/`] = `dir mtime=${st.mtimeMs}`;
        walk(file);
      } else {
        const sha = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
        out[rel] = `${sha} size=${st.size} mtime=${st.mtimeMs}`;
      }
    }
  };
  walk(base);
  return out;
}

/** 前後の差（追加・消えた・変わった）。資料・コメントの中身は出さない（パスと、変わったことだけ） */
function diff(before: Record<string, string>, after: Record<string, string>): string[] {
  const lines: string[] = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[k] === undefined) lines.push(`+ ${k}`);
    else if (after[k] === undefined) lines.push(`- ${k}`);
    else if (before[k] !== after[k]) lines.push(`~ ${k}`);
  }
  return lines.sort();
}

const DOC = [
  '# 閲覧の確認',
  ...Array.from({ length: 36 }, (_, i) =>
    i % 12 === 0 && i > 0 ? `## 節${i / 12}` : `段落${i + 1}です。猫は朝によく鳴きます。`,
  ),
  '![色見本](assets/p.png)',
  '',
]
  .join('\n\n')
  .replace('段落14です。', '段落14です。\n\n別の段落です。');
const DOC_V2 = DOC.replace('段落3です。', '段落3です。追記の一文です。');
const ASK = { type: 'yes_no', question: '猫は夜行性ですか' } as const;

/** コメントを 1 件付けて送り、AI が返信（質問つき）して、新しい版（v2）にする。終わると、その版の画面 */
async function revise(page: Page, app: RikaiApp, slug: string, needle: string, version = 2) {
  const u = ui(page);
  await addTextComment(page, needle, `${needle}のコメント`);
  await submitAll(page);
  const r = await app.nextRound(slug);
  await app.apply(
    {
      round: r.round,
      revisions: [{ page: 'root', markdown: DOC_V2 }],
      replies: r.items.map((i: { thread: string }, n: number) => ({
        thread: i.thread,
        body: '資料を直しました。',
        ...(n === 0 ? { ask: ASK } : {}),
      })),
    },
    { topic: slug },
  );
  await expect(page.locator('#docbar select')).toHaveValue(String(version));
  await expect(u.panel).toContainText('資料を直しました。');
}

/** 書き込みが落ち着くまで待つ（続けて 2 回撮って、同じになるまで）。そのときの全体を返す */
async function settledSnapshot(root: string): Promise<Record<string, string>> {
  let prev = snapshot(root);
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    const cur = snapshot(root);
    if (diff(prev, cur).length === 0) return cur;
    prev = cur;
  }
  throw new Error('書き込みが、落ち着かない');
}

test.describe('閲覧しただけで、.rikai/ は書き換わらない', () => {
  test('開く・版・並べて比べる・目次・密度・コメントを選ぶ・拡大表示・印を隠す・再読み込み・終了したトピック・読む API：中身も更新時刻も、同じ', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 900 });
    const u = ui(page);
    const png = { 'p.png': makePng(600, 300) };

    // 終了したトピック（コメント・返信・v2 つき）
    await app.switchTopic(page, 'done', '終了済み', DOC, png);
    await revise(page, app, 'done', '段落3です');
    const ended = await page.request.post(`${app.origin}/api/end`, {
      headers: { Origin: app.origin },
      data: { topic: 'done' },
    });
    expect(ended.status()).toBe(200);
    // 開いているトピック：コメント 2 件（1 件は返信つき）・v2・未送信の下書き 1 件
    await app.switchTopic(page, 'rd', '閲覧の確認', DOC, png);
    await expect.poll(() => page.locator('#article img').evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
    await revise(page, app, 'rd', '段落3です');
    await addTextComment(page, '段落20です', '未送信の下書き');
    await expect(u.threads).toHaveCount(2);
    await expect(u.submit).toHaveText('AI に送る（1）');

    const before = await settledSnapshot(app.root);
    // 空振りでない確認：資料・コメント・画像・送った記録が、そろっている
    for (const k of [
      'rd/meta.json',
      'rd/threads.json',
      'rd/pages/root/v1.md',
      'rd/pages/root/v2.md',
      'rd/assets/',
      'rd/rounds/001.json',
      'done/meta.json',
      'done/threads.json',
    ])
      expect(before[k], k).toBeDefined();
    expect(Object.keys(before).filter((k) => k.startsWith('rd/assets/') && k !== 'rd/assets/')).toHaveLength(1);

    // --- 書かない操作 ---
    const hash = (h: string) => page.evaluate((x) => (location.hash = x), h);
    // 版の切り替え（v1 → v2）・変更を重ねる／並べて比べる／通常
    await page.locator('#docbar select').selectOption('1');
    await expect(u.docbar).toContainText('過去の版');
    await page.locator('#docbar select').selectOption('2');
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare .cmprow').first()).toBeVisible();
    await page.locator('[data-compare-select="left"]').selectOption('1');
    await page.locator('#docbar [data-mode="normal"]').click();
    await expect(u.article).toBeVisible();
    await page.locator('#docbar [data-mode="overlay"]').click();
    // コメントを選ぶ（カード・番号の丸）。返信欄が開くだけ（書かない）
    await selectCard(u.threads.first());
    await u.bno.first().click();
    // 目次（見出し）・密度ストリップ
    const toc = page.getByRole('navigation', { name: 'この資料の見出し' });
    await toc.locator('.toc-item', { hasText: '節2' }).click();
    const tick = page.locator('#density .ds-tick').last();
    await expect(tick).toBeVisible();
    await tick.click();
    // 本文の画像の拡大表示（開いて、閉じる）
    await u.article.locator('img').first().scrollIntoViewIfNeeded();
    await u.article.locator('img').first().click();
    await expect(u.lightbox).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(u.lightbox).toBeHidden();
    // コメントの印を隠す・戻す
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body')).toHaveClass(/hide-marks/);
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body')).not.toHaveClass(/hide-marks/);
    // 再読み込み（最初から読み直す）
    await page.reload();
    await page.locator('#article .blk').first().waitFor();
    // 終了したトピックを見る：本文・版・並べて比べる・コメントの選択
    await hash('#/done/root');
    await expect(u.closedbar).toBeVisible();
    await expect(u.article).toContainText('段落3です');
    await page.locator('#docbar select').selectOption('1');
    await page.locator('#docbar select').selectOption('2');
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare .cmprow').first()).toBeVisible();
    await page.locator('#docbar [data-mode="normal"]').click();
    await selectCard(u.threads.first());
    await page.reload();
    await expect(u.closedbar).toBeVisible();
    // 読む API を、直接（合言葉つき）
    for (const p of [
      '/api/ping',
      '/api/topics',
      '/api/topic/rd',
      '/api/topic/done',
      '/api/page/rd/root/1',
      '/api/page/rd/root/2',
      '/api/page/done/root/2',
    ]) {
      const r = await app.http(p, { auth: true });
      expect(r.status, p).toBe(200);
    }
    await hash('#/rd/root');
    await expect(u.article).toContainText('段落3です');

    const after = await settledSnapshot(app.root);
    expect(diff(before, after)).toEqual([]);
    expect(after).toEqual(before); // 中身・大きさ・更新時刻（ファイルもフォルダも）
    expect(app.external).toEqual([]);
  });

  test('書き込みは、書く操作だけ：コメントすると、threads.json と meta.json が変わる（空振りでない確認）', async ({
    page,
    app,
  }) => {
    await app.switchTopic(page, 'wr', '書く操作', DOC, { 'p.png': makePng(600, 300) });
    const before = snapshot(app.root);
    await addTextComment(page, '段落5です', 'コメント');
    const changed = diff(before, snapshot(app.root)).filter((l) => !l.endsWith('/'));
    expect(changed).toEqual(['~ wr/meta.json', '~ wr/threads.json']);
  });
});

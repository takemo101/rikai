// コメントの位置の追従（F70）：版を重ねたとき、文が少し変わる→自動で付く（moved）・近い文がある→要確認（review）・消える→孤児（orphan）。手動の付け直しと、元に戻す。
// 資料・コメントは、すべて作り物。
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { addTextComment, dragSelect, selectCard, submitAll, ui } from './ui';

const V1 = `# 認証の仕組み（見本）

この資料は、見本の認証の流れを説明するための、作り物の文章です。

## トークン

トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。

ログイン後にセッションを発行し、トークンを返却します。

古いトークンは、更新後も使用できます。

再試行は最大 3 回までです。

## 権限

管理者はユーザーを削除できます。

閲覧者は、ドキュメントを読むことだけができます。

## 手順

ステップ 1 でアカウントを作成し、ステップ 2 でメールを確認します。

この節の最後の文は、あとで消える予定の、見本の一文です。

## まとめ

全体として、認証は 3 つの段階で成り立っています。
`;

const V2 = `# 認証の仕組み（見本）

この資料は、見本の認証の流れを説明するための、作り物の文章です。

## トークン

トークンの有効期間は 15 分で、期限が切れると再ログインが必要です。

トークンを返却する前に、ログイン後にセッションを発行します。

古いトークンは、更新後は使用できません。

再試行は最大 5 回までです。

## 権限

管理者はユーザーを無効化できます。

管理者はユーザーを停止できます。

閲覧者は、ドキュメントを読むことだけができます。

## 手順

ステップ 1 でアカウントを作成し、ステップ 2 でメールを確認します。

## まとめ

全体として、認証は 3 つの段階で成り立っています。
`;

const SHOTS = '/tmp/ReAnchor-shots';
const shot = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const C = {
  moved: ['トークンの有効期限は 15 分で、期限が切れると再ログインが必要です', '期限のコメント'],
  order: ['ログイン後にセッションを発行し、トークンを返却します', '語順のコメント'],
  neg: ['古いトークンは、更新後も使用できます', '否定のコメント'],
  num: ['再試行は最大 3 回までです', '回数のコメント'],
  dup: ['管理者はユーザーを削除できます', '削除のコメント'],
  gone: ['この節の最後の文は、あとで消える予定の、見本の一文です', '消えるコメント'],
  same: ['閲覧者は、ドキュメントを読むことだけができます', '変わらないコメント'],
} as const;
type Key = keyof typeof C;

const threadsFile = (app: RikaiApp) => path.join(app.root, '.rikai', 'follow', 'threads.json');
const metaFile = (app: RikaiApp) => path.join(app.root, '.rikai', 'follow', 'meta.json');
const read = (f: string) => fs.readFileSync(f);

/** v1 に 7 件付けて送り、v2 に直す（AI が返信して、apply）。v2 の画面を開いた状態で、apply の結果を返す */
async function reviseToV2(page: Page, app: RikaiApp) {
  await app.switchTopic(page, 'follow', '認証の仕組み', V1);
  for (const [needle, text] of Object.values(C)) await addTextComment(page, needle, text);
  await submitAll(page);
  const r = await app.nextRound('follow');
  const applied = await app.apply(
    {
      round: r.round,
      revisions: [{ page: 'root', markdown: V2 }],
      replies: r.items.map((i: { thread: string }) => ({ thread: i.thread, body: '直しました。' })),
    },
    { topic: 'follow' },
  );
  await expect(ui(page).toast).toContainText('資料が v2 に更新されました');
  await expect(page.locator('#docbar select')).toHaveValue('2');
  return applied;
}

const card = (page: Page, k: Key) => ui(page).threads.filter({ hasText: C[k][1] });

/** 全部のスレッドに返信して、送り、poll・pull が出す items を、コメントの文で引ける形で返す */
async function pullAfterRevision(page: Page, app: RikaiApp) {
  const u = ui(page);
  for (let i = 0; i < 7; i++) {
    const c = u.threads.nth(i);
    await selectCard(c);
    await c.locator('textarea').fill(`返信${i}`);
    await c.getByRole('button', { name: '追加', exact: true }).click();
  }
  await submitAll(page);
  const out = await app.nextRound('follow');
  const byQuote = (k: Key) => out.items.find((it: { anchor: { quote: string } }) => it.anchor.quote === C[k][0]);
  return { out, byQuote };
}

test.describe('コメントの位置の追従（F70）', () => {
  test('版を重ねる：少し変わった文は自動で付く・近い文は要確認（付け替えない）・消えた文は孤児。アンカーは書き換わらない・リロードしても同じ', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    const applied = await reviseToV2(page, app);
    // apply の結果に、位置が変わったコメントが出る（AI が、次の返信の手がかりにする）。そのまま見つかるもの（変わらないコメント）は、出ない
    const byState = (st: string) => (applied.follow ?? []).filter((f: { state: string }) => f.state === st).length;
    expect([byState('moved'), byState('review'), byState('orphan')]).toEqual([1, 4, 1]);
    expect(applied.follow).toHaveLength(6);

    const check = async () => {
      // 自動で付いた：本文の、いまの文に強調・番号。札と、いまの文
      const moved = card(page, 'moved');
      await expect(moved.locator('.chip.moved')).toHaveText('文が少し変わりました');
      await expect(moved.locator('.follow-note.moved')).toContainText('トークンの有効期間は 15 分で');
      await expect(u.article.locator('mark.hl', { hasText: 'トークンの有効期間は 15 分で' })).toBeVisible();
      await expect(moved.locator('.no')).toHaveText('1');
      // 要確認：付け替えない（本文に印も番号もない）。近い文を示す
      for (const k of ['order', 'neg', 'num', 'dup'] as const) {
        await expect(card(page, k).locator('.chip.warn', { hasText: '要確認' }), k).toBeVisible();
        await expect(card(page, k).locator('.no'), k).toHaveCount(0);
        await expect(card(page, k).locator('.fn-cands li').first(), k).toBeVisible();
      }
      await expect(card(page, 'neg').locator('.follow-note.review')).toContainText('否定の言葉が違います');
      await expect(card(page, 'num').locator('.follow-note.review')).toContainText('数字が違います');
      await expect(card(page, 'num').locator('.fn-cands li')).toContainText('再試行は最大 5 回までです');
      // 孤児：最後の引用が残る。別の文に付け直せる
      const gone = card(page, 'gone');
      await expect(gone.locator('.chip.warn')).toHaveText('修正で文が変わりました');
      await expect(gone.locator('.quote')).toHaveText(C.gone[0]);
      await expect(gone.getByRole('button', { name: '別の文に付け直す' })).toBeVisible();
      // 変わらない：札なし
      await expect(card(page, 'same').locator('.follow-note')).toHaveCount(0);
      // 本文の印は、見つかった 2 つだけ（要確認・孤児に、誤って付けない）
      await expect(u.article.locator('mark.hl[data-tid]')).toHaveCount(2);
      await expect(u.bno).toHaveText(['1', '2']);
    };
    await check();
    await shot(page, 'v2-states');

    // 目次の件数・右端のストリップ：位置のあるものだけ（moved は、数える。要確認・孤児は、数えない）
    await expect(page.locator('.toc-n').first()).toBeVisible();
    await expect(page.locator('.ds-tick')).toHaveCount(2);

    // 見るだけでは、書かない：リロードしても、threads.json・meta.json は、バイトまで同じ。付け直しの記録もない
    const before = [read(threadsFile(app)), read(metaFile(app))];
    await app.open(page, '#/follow/root');
    await check();
    expect([read(threadsFile(app)), read(metaFile(app))]).toEqual(before);
    expect(JSON.parse(before[0]?.toString() ?? '{}').threads.some((t: { reanchor?: unknown }) => t.reanchor)).toBe(
      false,
    );
  });

  test('AI への出力：poll・pull の anchor.follow に、状態と、元の引用が出る。画面と同じ状態。そのまま見つかるものには、付かない', async ({
    page,
    app,
  }) => {
    await reviseToV2(page, app);
    const { out, byQuote } = await pullAfterRevision(page, app);
    const f = (k: Key) => byQuote(k).anchor.follow;
    expect(f('moved')).toMatchObject({ state: 'moved', reason: 'similar' });
    expect(f('moved').now).toContain('トークンの有効期間は 15 分で');
    expect(byQuote('moved').anchor.quote).toBe(C.moved[0]); // 元の引用は、そのまま残る
    expect(f('order').state).toBe('review');
    expect(f('neg')).toMatchObject({ state: 'review', reason: 'negation' });
    expect(f('num')).toMatchObject({ state: 'review', reason: 'number' });
    expect(f('num').candidates[0].text).toBe('再試行は最大 5 回までです');
    expect(f('dup').state).toBe('review');
    expect(f('gone')).toMatchObject({ state: 'orphan' });
    expect(f('same')).toBeUndefined();
    // 出力に、状態だけを足した：保存したアンカーは、そのまま
    const saved = JSON.parse(read(threadsFile(app)).toString());
    expect(saved.threads.length, '保存したスレッドがある（空なら every は真になる）').toBeGreaterThan(0);
    expect(saved.threads.every((t: { anchor: Record<string, unknown> }) => !('follow' in t.anchor))).toBe(true);
    expect(out.items).toHaveLength(7);
  });

  test('要確認：候補を本文で見る→「ここに付ける」で、その文に付く。スレッド・発言は残る。「付け直しを元に戻す」で、要確認へ戻る。リロードしても同じ', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await reviseToV2(page, app);
    const num = card(page, 'num');
    await selectCard(num);
    await num.getByRole('button', { name: '本文で見る' }).click(); // 動かして、薄く塗る（本文の DOM は、変えない）
    await expect(u.article.locator('mark.hl[data-tid]')).toHaveCount(2);
    expect(
      await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has('rikai-cand')),
    ).toBe(true);
    await num.getByRole('button', { name: 'ここに付ける' }).click();
    await expect(u.toast).toContainText('付け直しました');
    // 付いた：本文に強調・番号・記録。発言は残る
    await expect(u.article.locator('mark.hl', { hasText: '再試行は最大 5 回までです' })).toBeVisible();
    await expect(num.locator('.no')).toHaveCount(1);
    await expect(num.locator('.follow-note.done')).toContainText(
      'v1 の「再試行は最大 3 回までです」から、付け直しました',
    );
    await expect(num).toContainText('回数のコメント');
    await expect(num).toContainText('直しました。');
    await expect(num.locator('.chip.warn')).toHaveCount(0);
    const saved = JSON.parse(read(threadsFile(app)).toString()).threads.find(
      (t: { id: string; messages: unknown[] }) => t.messages.length && JSON.stringify(t).includes('回数のコメント'),
    );
    expect(saved.version).toBe(2);
    expect(saved.reanchor.fromVersion).toBe(1);
    expect(saved.reanchor.from.quote).toBe(C.num[0]);
    expect(saved.anchor.quote).toBe('再試行は最大 5 回までです');
    expect(saved.messages.length).toBe(2); // 発言は、消えない
    await app.open(page, '#/follow/root');
    await expect(card(page, 'num').locator('.no')).toHaveCount(1);
    await shot(page, 'reanchored');
    // 元に戻す
    await card(page, 'num').getByRole('button', { name: '付け直しを元に戻す' }).click();
    await expect(u.toast).toContainText('元に戻しました');
    await expect(card(page, 'num').locator('.chip.warn', { hasText: '要確認' })).toBeVisible();
    await expect(card(page, 'num').locator('.follow-note.done')).toHaveCount(0);
    const back = JSON.parse(read(threadsFile(app)).toString()).threads.find((t: { id: string }) => t.id === saved.id);
    expect(back.version).toBe(1);
    expect(back.anchor.quote).toBe(C.num[0]);
    expect('reanchor' in back).toBe(false);
    expect(back.messages.length).toBe(2);
  });

  test('孤児：「別の文に付け直す」→ 本文で文を選ぶ → 入口のバーが「ここに付ける」。付くと戻る。やめる・Esc で、状態を抜ける。入力欄とは同時にしない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await reviseToV2(page, app);
    const gone = card(page, 'gone');
    await selectCard(gone);
    await gone.getByRole('button', { name: '別の文に付け直す' }).click();
    await expect(gone.locator('.fn-pick')).toContainText('付け直す先の文を、本文で選んでください');
    await dragSelect(page, 'ステップ 1 でアカウントを作成し、ステップ 2 でメールを確認します');
    await expect(u.actbar).toBeVisible();
    await expect(page.locator('#act-comment')).toHaveCount(0); // 「コメント」は出ない（新しい入力欄は開かない）
    await shot(page, 'reanchor-picking');
    // やめる：状態を抜ける（入口のバーは、また「コメント」）
    await gone.getByRole('button', { name: 'やめる' }).click();
    await expect(gone.locator('.fn-pick')).toHaveCount(0);
    await page.evaluate(() => getSelection()?.removeAllRanges()); // 選択済みの文を、もう一度ドラッグすると、文字の移動（ドラッグ＆ドロップ）になる
    await dragSelect(page, 'ステップ 1 でアカウントを作成し、ステップ 2 でメールを確認します');
    await expect(page.locator('#act-comment')).toBeVisible();
    // もう一度：Esc でも抜ける
    await gone.getByRole('button', { name: '別の文に付け直す' }).click();
    await page.keyboard.press('Escape');
    await expect(gone.locator('.fn-pick')).toHaveCount(0);
    // 付け直す
    await gone.getByRole('button', { name: '別の文に付け直す' }).click();
    await page.evaluate(() => getSelection()?.removeAllRanges()); // 選択済みの文を、もう一度ドラッグすると、文字の移動（ドラッグ＆ドロップ）になる
    await dragSelect(page, 'ステップ 1 でアカウントを作成し、ステップ 2 でメールを確認します');
    await page.locator('#act-reanchor').click();
    await expect(u.toast).toContainText('付け直しました');
    await expect(u.article.locator('mark.hl', { hasText: 'ステップ 1 でアカウントを作成し' })).toBeVisible();
    await expect(card(page, 'gone').locator('.chip.warn')).toHaveCount(0);
    await expect(card(page, 'gone').locator('.no')).toHaveCount(1);
    await expect(card(page, 'gone')).toContainText('直しました。'); // 発言は残る
    await expect(card(page, 'gone').locator('.follow-note.done')).toContainText(
      'この節の最後の文は、あとで消える予定の、見本の一文です',
    );
  });

  test('付け直せない場面：過去の版・終了したトピックには、付け直しの入口がない（状態の札は、読むだけで出る）。付け直しの API は、終了で 409・最新版でなければ 400', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await reviseToV2(page, app);
    const ids = JSON.parse(read(threadsFile(app)).toString()).threads.map((t: { id: string }) => t.id);
    // 過去の版（v1）：そのまま見つかる。札も入口もない
    await page.locator('#docbar select').selectOption('1');
    await expect(u.article.locator('mark.hl[data-tid]')).toHaveCount(7);
    await expect(page.locator('.follow-note')).toHaveCount(0);
    await page.locator('#docbar select').selectOption('2');
    await expect(card(page, 'gone').getByRole('button', { name: '別の文に付け直す' })).toBeVisible();
    // API：最新版でない version は、400（何も書かない）
    const before = read(threadsFile(app));
    const post = (b: object) =>
      app.http('/api/reanchor', {
        method: 'POST',
        auth: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: 'follow', ...b }),
      });
    const anchor = {
      blockId: 'b1',
      blockHash: 'x',
      blockTag: 'p',
      blockText: '',
      quote: 'ステップ 1',
      prefix: '',
      suffix: '',
      label: '',
    };
    expect((await post({ thread: ids[0], version: 1, anchor })).status).toBe(400);
    expect((await post({ thread: 'nope', version: 2, anchor })).status).toBe(404);
    expect((await post({ thread: ids[0], version: 2, anchor: { quote: '', blockId: '', blockHash: '' } })).status).toBe(
      400,
    );
    expect(read(threadsFile(app))).toEqual(before);
    // 終了：入口は出ない。札は、出る。API は 409
    await page.getByRole('button', { name: '終了' }).click();
    await page.locator('#enddlg').getByRole('button', { name: /終了/ }).last().click();
    await expect(u.closedbar).toBeVisible();
    await expect(card(page, 'gone').locator('.chip.warn')).toHaveText('修正で文が変わりました');
    await expect(page.getByRole('button', { name: '別の文に付け直す' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ここに付ける' })).toHaveCount(0);
    expect((await post({ thread: ids[0], version: 2, anchor })).status).toBe(409);
  });

  test('760px・ダーク：カードが横にはみ出さない・押す場所は 24×24px 以上・札と案内の文字が AA（4.5:1）以上', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await reviseToV2(page, app);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 760, height: 900 });
      await expect(card(page, 'order').locator('.follow-note.review')).toBeVisible();
      await shot(page, `narrow-${scheme}`);
      // はみ出さない
      const over = await page.evaluate(() => {
        const bad: string[] = [];
        for (const n of document.querySelectorAll('#threads .follow-note, #threads .follow-note *')) {
          const p = (n.closest('.thread') as HTMLElement).getBoundingClientRect();
          const r = n.getBoundingClientRect();
          if (r.width && (r.right > p.right + 0.5 || r.left < p.left - 0.5)) bad.push(`${n.tagName}.${n.className}`);
        }
        return bad;
      });
      expect(over, `${scheme}：はみ出し`).toEqual([]);
      // 押す場所
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#threads .follow-note button')]
          .map((b) => b.getBoundingClientRect())
          .filter((r) => r.width < 24 || r.height < 24)
          .map((r) => `${r.width}x${r.height}`),
      );
      expect(small, `${scheme}：小さい押す場所`).toEqual([]);
      // 文字のコントラスト（背景は、いちばん近い、透明でない祖先）
      const low = await page.evaluate(() => {
        const lin = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        const lumOf = (c: number[]) =>
          0.2126 * lin(c[0] as number) + 0.7152 * lin(c[1] as number) + 0.0722 * lin(c[2] as number);
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>(
          '#threads .follow-note, #threads .follow-note *, #threads .chip',
        )) {
          if (![...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim())) continue;
          let bg: number[] = [255, 255, 255];
          for (let e: HTMLElement | null = el; e; e = e.parentElement) {
            const c = rgb(getComputedStyle(e).backgroundColor);
            if ((c[3] ?? 1) > 0.9) {
              bg = c;
              break;
            }
          }
          const fg = rgb(getComputedStyle(el).color);
          const [a, b] = [lumOf(fg), lumOf(bg)];
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.5) out.push(`${el.className} ${ratio.toFixed(2)}`);
        }
        return out;
      });
      expect(low, `${scheme}：コントラスト`).toEqual([]);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sw, `${scheme}：横スクロール`).toBeLessThanOrEqual(0);
    }
    await expect(u.threads).toHaveCount(7);
  });

  test('印を隠す（F56）：自動で付け替えた文の強調も、隠れる（本文に、印が残らない）', async ({ page, app }) => {
    const u = ui(page);
    await reviseToV2(page, app);
    const mark = u.article.locator('mark.hl', { hasText: 'トークンの有効期間は 15 分で' });
    await expect(mark).toBeVisible();
    expect(await mark.evaluate((m) => getComputedStyle(m).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body.hide-marks')).toHaveCount(1);
    expect(await mark.evaluate((m) => getComputedStyle(m).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    // 候補を本文で見る：印を隠している間は、塗らず、動かすだけ
    await card(page, 'num').getByRole('button', { name: '本文で見る' }).click();
    expect(
      await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has('rikai-cand')),
    ).toBe(false);
  });
});

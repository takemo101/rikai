// フローのコメント（F77・FL2）：カード・線に、コメントを付ける。実際の Chrome・本物のマウスで確かめる。資料・コメントは、作り物。
// 確かめること：カードを選ぶ→詳細の「コメント」→入力欄（対象の行・点線の枠）→追加→番号の丸（カードの右上・数・色以外の手がかり）→送信→`poll` に `anchor.flow`・`where`／線も同様（札のある線・札のない線）／
// 右のパネル「選んだもの｜すべて」・スレッドを押すとカードが選ばれ中央へ・丸を押すとコメントが開く／版 2（`id` 変更：付いてくる・題も変更：要確認・削除：位置なし）／AI の `threads[].anchor.flow`（確認問題：あなたの番）／
// 印を隠す（F56）・最大表示（浮かぶ入力カード・スレッド）・終了したトピック・過去の版では入口が出ない・ダーク・狭い窓／Markdown ページのコメントが、いままでどおり（番号の丸が `#badges` に出る）。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { contrast } from './color';
import { expect, type Json, type RikaiApp, test } from './fixtures';
import { addTextComment, fillAndAdd, submitAll, ui } from './ui';

const SLUG = 'fc';
const TITLE = '経費の申請';

const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, kind: 'step', title, ...over });
const EXPENSE = (over: { renameCheck?: boolean; drop?: string[]; retitleBoss?: boolean; extra?: boolean } = {}) => {
  const checkId = over.renameCheck ? 'amount' : 'check';
  const cards = [
    card('apply', '申請する', { kind: 'start', tag: '申請者' }),
    card(checkId, '金額は 5 万円以上？', { kind: 'decision' }),
    card(over.retitleBoss ? 'boss2' : 'boss', over.retitleBoss ? '上長が承認します' : '上長が承認する', {
      tone: 'info',
    }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('reject', '差し戻す', { kind: 'end', tone: 'bad' }),
    ...(over.extra ? [card('audit', '監査する')] : []),
  ].filter((c) => !over.drop?.includes(c.id));
  const bossId = over.retitleBoss ? 'boss2' : 'boss';
  const edges = [
    { from: 'apply', to: checkId },
    { from: checkId, to: bossId, label: 'はい', condition: 'amount >= 50000' },
    { from: checkId, to: 'pay', label: 'いいえ' },
    { from: bossId, to: 'pay', label: '承認' },
    { from: bossId, to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ].filter((e) => !over.drop?.includes(e.from) && !over.drop?.includes(e.to));
  return { direction: 'LR', cards, edges };
};

async function make(app: RikaiApp, flow: unknown = EXPENSE()): Promise<void> {
  const made = await app.cli(['new', SLUG, '--flow', '--title', TITLE], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}

async function openFlow(page: Page): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#top-title')).toHaveText(TITLE);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
}

const cardOf = (page: Page, id: string): Locator => page.locator(`#article [data-card="${id}"]`);
const labelOf = (page: Page, id: string): Locator => page.locator(`#article [data-edge-label="${id}"]`);
const markOf = (page: Page, key: string): Locator => page.locator(`#article .fm[data-fmark="${key}"]`);
const threads = (page: Page): Locator => page.locator('#threads .thread:not(.composer)');
/** カードを選ぶ（もう選んでいるなら、押さない：もう一度押すと、詳細〔モーダル〕が開く） */
async function pickCard(page: Page, id: string): Promise<void> {
  if ((await cardOf(page, id).getAttribute('aria-pressed')) !== 'true') await cardOf(page, id).click();
  await expect(cardOf(page, id)).toHaveAttribute('aria-pressed', 'true');
}
const commentBtn = (page: Page): Locator => page.locator('.flowstrip .fs-comment');

/** 線（札のない線も）の、中ほどの画面の座標：押せる太い線の上 */
async function edgePoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  return page.locator(`#article g.fe[data-edge="${id}"] .fe-hit`).evaluate((p) => {
    const path = p as unknown as SVGGeometryElement;
    const pt = path.getPointAtLength(path.getTotalLength() / 2);
    const m = path.getScreenCTM() as DOMMatrix;
    return { x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f };
  });
}

/** カードを選んで、コメントを書いて、追加する */
async function commentOnCard(page: Page, id: string, text: string): Promise<void> {
  await cardOf(page, id).click();
  await expect(cardOf(page, id)).toHaveAttribute('aria-pressed', 'true');
  await commentBtn(page).click();
  await expect(ui(page).composer).toBeVisible();
  await fillAndAdd(page, text);
}

/** 保存した原本（`vN.flow.json`）の、その行の範囲の文字 */
function linesOf(file: string, lines: [number, number]): string {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .slice(lines[0] - 1, lines[1])
    .join('\n');
}

const box = async (loc: Locator) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return b;
};

test.describe.configure({ timeout: 90_000 });
test.use({ reducedMotion: 'reduce' });

test('カードにコメント：詳細の「コメント」→入力欄（対象の行・点線の枠）→追加→丸（カードの右上・数・読み上げ）→送信→poll に anchor.flow・where（原本の、そのカードの行）', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  const u = ui(page);
  await cardOf(page, 'check').click();
  await expect(page.locator('.flowstrip[data-sel-bar]')).toBeVisible();
  await commentBtn(page).click();
  await expect(u.composer).toBeVisible();
  await expect(u.composer.locator('.quote')).toContainText('カード：金額は 5 万円以上？');
  await expect(cardOf(page, 'check')).toHaveClass(/\bpending\b/); // 入力中の対象：点線の枠
  await fillAndAdd(page, 'この条件の根拠は？');
  await expect(threads(page)).toHaveCount(1);
  await expect(cardOf(page, 'check')).not.toHaveClass(/\bpending\b/);

  // 丸：カードの右上の角・数と読み上げ（色だけにしない）
  const m = markOf(page, 'card:check');
  await expect(m).toHaveText('1');
  await expect(m).toHaveAttribute('aria-label', '未解決のコメント 1 件');
  const cb = await box(cardOf(page, 'check'));
  const mb = await box(m);
  expect(Math.abs(mb.x + mb.width / 2 - (cb.x + cb.width))).toBeLessThan(3);
  expect(Math.abs(mb.y + mb.height / 2 - cb.y)).toBeLessThan(3);
  expect(mb.width).toBeGreaterThanOrEqual(24);
  expect(mb.height).toBeGreaterThanOrEqual(24);
  await expect(markOf(page, 'card:pay')).toHaveCount(0);

  await submitAll(page);
  const r = await app.nextRound(SLUG);
  const it = r.items[0];
  expect(r.items).toHaveLength(1);
  expect(it.anchor.flow).toEqual({ kind: 'card', id: 'check', title: '金額は 5 万円以上？' });
  expect(it.anchor.quote).toBe('');
  expect(it.anchor.label).toBe('カード：金額は 5 万円以上？');
  expect(it.anchor.where.lines).toHaveLength(2);
  const file = (await app.status(SLUG)).pages.root.file as string;
  expect(linesOf(file, it.anchor.where.lines)).toContain('"id": "check"');
  expect(linesOf(file, it.anchor.where.lines)).not.toContain('"id": "pay"');
  expect(it.anchor.where.version).toBe(1);
  expect(app.external).toEqual([]);
});

test('線にコメント：札のある線（札を押す）も、札のない線（押せる太い線を押す）も。poll に anchor.flow（導いた ID・端点・ラベル）・where。丸は、札の右上／線の中ほど', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  const u = ui(page);
  // 札のある線
  await labelOf(page, 'check>boss').click();
  await expect(page.locator('.flowstrip')).toContainText('線');
  await commentBtn(page).click();
  await expect(u.composer.locator('.quote')).toContainText('線：金額は 5 万円以上？ → 上長が承認する（はい）');
  await expect(labelOf(page, 'check>boss')).toHaveClass(/\bpending\b/);
  await fillAndAdd(page, 'この条件は、数字で書けますか');
  // 札のない線：押せる太い線を、本物のマウスで押す
  const p = await edgePoint(page, 'apply>check');
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('.flowstrip')).toContainText('申請する');
  await commentBtn(page).click();
  await fillAndAdd(page, 'ここで、何が確定しますか');
  await page.locator('[data-flfilter="all"]').click();
  await expect(threads(page)).toHaveCount(2);
  await expect(markOf(page, 'edge:check>boss')).toHaveText('1');
  await expect(markOf(page, 'edge:apply>check')).toHaveText('1');
  const lb = await box(labelOf(page, 'check>boss'));
  const mb = await box(markOf(page, 'edge:check>boss'));
  expect(Math.abs(mb.x + mb.width / 2 - (lb.x + lb.width))).toBeLessThan(3);
  expect(Math.abs(mb.y + mb.height / 2 - lb.y)).toBeLessThan(3);

  await submitAll(page);
  const r = await app.nextRound(SLUG);
  const byId = (id: string): Json => r.items.find((x: Json) => x.anchor.flow.id === id);
  expect(byId('check>boss').anchor.flow).toEqual({
    kind: 'edge',
    id: 'check>boss',
    from: 'check',
    to: 'boss',
    label: 'はい',
  });
  expect(byId('apply>check').anchor.flow).toEqual({ kind: 'edge', id: 'apply>check', from: 'apply', to: 'check' });
  const file = (await app.status(SLUG)).pages.root.file as string;
  expect(linesOf(file, byId('check>boss').anchor.where.lines)).toContain('"label": "はい"');
  expect(linesOf(file, byId('apply>check').anchor.where.lines)).toContain('"to": "check"');
});

test('右のパネル：選んだもの｜すべて（選んでいなければ、すべて）・スレッドを押すとカードが選ばれ、画面の中央へ動く・丸を押すとコメントが開く', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  const u = ui(page);
  await commentOnCard(page, 'check', '条件の入口について');
  await commentOnCard(page, 'boss', '承認の時期について');
  await page.locator('.flowvp').click({ position: { x: 4, y: 4 } }); // 背景を押して、選びを外す
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'false');
  // 選んでいなければ、すべて
  await expect(page.locator('[data-flfilter="sel"] .n')).toHaveText('2');
  await expect(threads(page)).toHaveCount(2);
  // カードを選ぶ → そのカードのコメントだけ
  await cardOf(page, 'boss').click();
  await expect(threads(page)).toHaveCount(1);
  await expect(threads(page).first()).toContainText('承認の時期');
  await expect(page.locator('[data-flfilter="sel"] .n')).toHaveText('1');
  await page.locator('[data-flfilter="all"]').click();
  await expect(threads(page)).toHaveCount(2);
  await expect(page.locator('[data-flfilter="all"]')).toHaveAttribute('aria-selected', 'true');

  // 拡大して、窓の外へ出たカードのスレッドを押す → そのカードが選ばれ、窓の中へ（中央へ寄せる。図の端は、動かせる範囲に収まる）
  for (let i = 0; i < 3; i++) await page.locator('.flowbar button[aria-label="拡大"]').click(); // 開いた倍率（0.9）から 3 回：約 1.8 倍：カードが、窓に収まる大きさ
  const vp = page.locator('.flowvp');
  const inside = async (id: string): Promise<boolean> => {
    const c = await box(cardOf(page, id));
    const v = await box(vp);
    return (
      c.x >= v.x - 1 && c.y >= v.y - 1 && c.x + c.width <= v.x + v.width + 1 && c.y + c.height <= v.y + v.height + 1
    );
  };
  const hidden = (await inside('check')) ? 'boss' : 'check';
  expect(await inside(hidden), `${hidden} は、窓の外`).toBe(false);
  await threads(page)
    .filter({ hasText: hidden === 'check' ? '条件の入口' : '承認の時期' })
    .locator('.th-head')
    .click();
  await expect(cardOf(page, hidden)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => inside(hidden)).toBe(true);

  // 丸を押す：そのカードを選んで、コメントを開く（active）
  await page.locator('.flowbar button.fb-fit').click();
  await markOf(page, 'card:boss').click();
  await expect(cardOf(page, 'boss')).toHaveAttribute('aria-pressed', 'true');
  await expect(threads(page).filter({ hasText: '承認の時期' })).toHaveClass(/\bactive\b/);
  // 丸の上へマウスを置くと、スレッドのカードが光る（お互いに）
  await markOf(page, 'card:check').hover();
  await expect(u.panel.locator('.thread.linked')).toHaveCount(1);
});

test('版 2：id が変わった（題は同じ）→付いてくる（moved）・題も変わった→要確認（候補を押すと、そのカードへ）・削除→位置なし（丸なし・「すべて」に残る）', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  await commentOnCard(page, 'check', '条件は？');
  await commentOnCard(page, 'boss', '承認の期限は？');
  await commentOnCard(page, 'reject', '差し戻しの理由は？');
  await submitAll(page);
  await app.nextRound(SLUG);
  // AI が、新しい版（v2）を作る：check→amount（題は同じ）・boss→boss2（題が近い）・reject を削除
  const out = await app.apply(
    { revisions: [{ page: 'root', flow: EXPENSE({ renameCheck: true, retitleBoss: true, drop: ['reject'] }) }] },
    { topic: SLUG },
  );
  expect(out.ok).not.toBe(false);
  // v2 は、既定で「変更を重ねる」（削除したカードも図に残る）。コメントの追従は、今の版だけで見る：「通常」へ
  await page.locator('#docbar [data-mode="normal"]').click();
  await expect(page.locator('#article.flow .fc')).toHaveCount(4);
  await page.locator('[data-flfilter="all"]').click();
  await expect(threads(page)).toHaveCount(3);
  const t = (needle: string): Locator => threads(page).filter({ hasText: needle });
  // moved：丸は、新しいカード（amount）に出る・「付け先が変わりました」
  await expect(markOf(page, 'card:amount')).toHaveText('1');
  await expect(t('条件は？').locator('[data-flow-follow="moved"]')).toContainText('金額は 5 万円以上？');
  await expect(t('条件は？')).toContainText('付け先が変わりました');
  // 要確認：丸は出ない・候補のボタン
  await expect(markOf(page, 'card:boss2')).toHaveCount(0);
  const review = t('承認の期限').locator('[data-flow-follow="review"]');
  await expect(t('承認の期限')).toContainText('要確認');
  await expect(review).toContainText('上長が承認する');
  await review.getByRole('button', { name: /上長が承認します/ }).click();
  await expect(cardOf(page, 'boss2')).toHaveAttribute('aria-pressed', 'true');
  // 位置なし：丸なし・文言
  await expect(markOf(page, 'card:reject')).toHaveCount(0);
  await expect(t('差し戻しの理由').locator('[data-flow-follow="orphan"]')).toContainText('見つかりません');
  await expect(t('差し戻しの理由')).toContainText('付け先が見つかりません');
  // 文の言葉（「修正で文が変わりました」「付け直す」）は、フローのコメントに出ない
  for (const needle of ['条件は？', '承認の期限', '差し戻しの理由']) {
    await expect(t(needle).locator('.follow-wrap')).toHaveCount(0);
    await expect(t(needle)).not.toContainText('文が');
    await expect(t(needle)).not.toContainText('付け直');
  }
  // 「選んだもの」では、位置のないものは、出ない（カードを選んでいる間）
  await page.locator('[data-flfilter="sel"]').click();
  await expect(threads(page)).toHaveCount(0);
  await expect(page.locator('#threads .empty')).toContainText('選んだカード・線には、コメントがありません');
  // 左のカード一覧の未解決の数は、付いてきた先（amount）に出る
  await expect(page.locator('nav.fl-list [data-card="amount"]')).toHaveAttribute('aria-label', /未解決のコメント 1 件/);
  expect(app.external).toEqual([]);
});

test('AI が threads[].anchor.flow で作るスレッドも、同じ丸で出る（カード・線）。確認問題は「あなたの番」（青の丸・文言）。poll を読む AI に、位置が見える', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  const ASK = {
    type: 'single_choice',
    question: '5 万円ちょうどは、どちらですか',
    options: [
      { id: 'a', label: '承認が要る' },
      { id: 'b', label: '要らない' },
    ],
    allowOther: false,
  };
  await app.apply(
    {
      threads: [
        {
          page: 'root',
          anchor: { flow: { kind: 'card', id: 'check' } },
          body: '境界の扱いを、確認させてください',
          ask: ASK,
        },
        {
          page: 'root',
          anchor: { flow: { kind: 'edge', id: 'boss>reject' } },
          body: 'この却下の条件は、決まっていますか',
        },
      ],
    },
    { topic: SLUG },
  );
  await expect(markOf(page, 'card:check')).toHaveClass(/\bfm-yours\b/);
  await expect(markOf(page, 'card:check')).toHaveAttribute('aria-label', /あなたの番：未解決のコメント 1 件/);
  await expect(markOf(page, 'edge:boss>reject')).toHaveText('1');
  await expect(markOf(page, 'edge:boss>reject')).toHaveClass(/\bfm-yours\b/); // AI の新しい発言も、あなたの番
  await page.locator('[data-flfilter="all"]').click();
  await expect(threads(page)).toHaveCount(2);
  await expect(threads(page).first()).toContainText('未回答の質問');
  // スレッドを押す → 付け先が選ばれる（線も）
  await threads(page).filter({ hasText: '却下の条件' }).locator('.th-head').click();
  await expect(page.locator('.flowstrip')).toContainText('線');
  await expect(page.locator('.flowstrip')).toContainText('上長が承認する');
  // 解決すると、丸は「✓」つきの緑（解決済みだけ）
  await page.locator('[data-flfilter="all"]').click();
  await threads(page).filter({ hasText: '却下の条件' }).getByRole('button', { name: '解決' }).click();
  await expect(markOf(page, 'edge:boss>reject')).toHaveClass(/\bfm-done\b/);
  await expect(markOf(page, 'edge:boss>reject')).toHaveAttribute('aria-label', '解決済みのコメント 1 件');
  await expect(markOf(page, 'edge:boss>reject').locator('svg')).toHaveCount(1); // 「✓」
});

test('印を隠す（F56）：丸は消える（入力中の対象の点線の枠は残る）。戻すと出る。選んでいる間も、隠れたまま', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  await commentOnCard(page, 'check', '条件は？');
  await expect(markOf(page, 'card:check')).toBeVisible();
  await page.locator('#marks-toggle').click();
  await expect(page.locator('body')).toHaveClass(/hide-marks/);
  await expect(page.locator('#article .fm')).toHaveCount(0);
  await pickCard(page, 'check');
  await commentBtn(page).click(); // 入力中の対象は、隠さない
  await expect(cardOf(page, 'check')).toHaveClass(/\bpending\b/);
  await expect(page.locator('#article .fm')).toHaveCount(0);
  await page.locator('#marks-toggle').click();
  await expect(markOf(page, 'card:check')).toBeVisible();
});

test('最大表示（F74）：丸を押すと、その場の浮かぶカードでコメントが開く。選んで「コメント」を押すと、カードの近くに浮かぶ入力カード', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  await commentOnCard(page, 'check', '条件は？');
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await expect(page.locator('#threads')).toBeHidden();
  await markOf(page, 'card:check').click();
  const pop = page.locator('.max-pop-thread');
  await expect(pop).toBeVisible();
  await expect(pop).toContainText('条件は？');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  // 入力カード：選んだカードの近く（窓の中・カードと重ならない）
  await cardOf(page, 'pay').click();
  await commentBtn(page).click();
  const comp = page.locator('.max-pop-composer');
  await expect(comp).toBeVisible();
  const pb = await box(comp);
  const cb = await box(cardOf(page, 'pay'));
  const vw = page.viewportSize() as { width: number; height: number };
  expect(pb.x).toBeGreaterThanOrEqual(0);
  expect(pb.x + pb.width).toBeLessThanOrEqual(vw.width);
  expect(pb.y + pb.height).toBeLessThanOrEqual(vw.height);
  const near = Math.hypot(pb.x + pb.width / 2 - (cb.x + cb.width / 2), pb.y + pb.height / 2 - (cb.y + cb.height / 2));
  expect(near).toBeLessThan(500);
  await comp.locator('textarea').fill('支払いの時期は？');
  await comp.getByRole('button', { name: 'コメントを追加' }).click();
  await expect(markOf(page, 'card:pay')).toHaveText('1');
});

test('入口が出ない：過去の版（最新版でない）・終了したトピック。過去の版では、丸が出ても、コメントは付けられない', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  await commentOnCard(page, 'check', '条件は？');
  await app.apply({ revisions: [{ page: 'root', flow: EXPENSE({ extra: true }) }] }, { topic: SLUG });
  await expect(page.locator('#article.flow .fc')).toHaveCount(6);
  await cardOf(page, 'apply').click();
  await expect(commentBtn(page)).toHaveCount(1);
  // 過去の版へ
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root/v1`);
  await expect(page.locator('#article.flow .fc')).toHaveCount(5);
  await pickCard(page, 'apply');
  await expect(page.locator('.flowstrip[data-sel-bar]')).toBeVisible();
  await expect(commentBtn(page)).toHaveCount(0);
  // 最新版へ戻して、終了する
  await page.evaluate((h) => {
    location.hash = h;
  }, `#/${SLUG}/root`);
  await expect(page.locator('#article.flow .fc')).toHaveCount(6);
  await ui(page).end.click();
  await ui(page).enddlg.getByRole('button', { name: /終了/ }).last().click();
  await expect(ui(page).closedbar).toBeVisible();
  await pickCard(page, 'apply');
  await expect(page.locator('.flowstrip[data-sel-bar]')).toBeVisible();
  await expect(commentBtn(page)).toHaveCount(0);
});

test('ダーク・狭い窓：丸の文字は、背景と 4.5:1 以上・押せる大きさは 24px 以上。760px でも、丸を押せる', async ({
  page,
  app,
}) => {
  await make(app);
  await openFlow(page);
  await commentOnCard(page, 'check', '条件は？');
  await app.apply(
    {
      threads: [
        {
          page: 'root',
          anchor: { flow: { kind: 'card', id: 'pay' } },
          body: '確認',
          ask: { type: 'yes_no', question: '支払いは、翌月ですか' },
        },
      ],
    },
    { topic: SLUG },
  );
  await expect(markOf(page, 'card:pay')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const key of ['card:check', 'card:pay']) {
      const c = await markOf(page, key).evaluate((e) => {
        const s = getComputedStyle(e);
        return { fg: s.color, bg: s.backgroundColor };
      });
      expect(contrast(c.fg, c.bg), `${scheme} ${key}`).toBeGreaterThan(4.5);
    }
  }
  await page.setViewportSize({ width: 760, height: 800 });
  await expect(markOf(page, 'card:check')).toBeVisible();
  const mb = await box(markOf(page, 'card:check'));
  expect(mb.width).toBeGreaterThanOrEqual(24);
  expect(mb.height).toBeGreaterThanOrEqual(24);
  await markOf(page, 'card:check').click();
  await expect(cardOf(page, 'check')).toHaveAttribute('aria-pressed', 'true');
});

test('Markdown のページのコメントは、いままでどおり：番号の丸は #badges に出て、フローの丸・絞り込みは出ない', async ({
  page,
  app,
}) => {
  await app.switchTopic(page, 'md', '文章', '# 文章\n\n猫は朝によく鳴きます。夜は静かです。\n');
  await addTextComment(page, '猫は朝によく鳴きます', 'どの猫ですか');
  await expect(ui(page).bno).toHaveCount(1);
  await expect(page.locator('#article .fm')).toHaveCount(0);
  await expect(page.locator('#threads [data-flfilter]')).toHaveCount(0);
  await expect(page.locator('#links-toggle')).toBeVisible();
});

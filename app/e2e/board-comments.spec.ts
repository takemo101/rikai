// ボードのコメント（F78。BD2）。実際の Chrome・本物のマウス・キーで確かめる。画像・コメントは、作り物。
// 確かめること：フレーム全体にコメント（カードの「コメント」→入力欄〔対象の行・点線の枠〕→追加→札〔琥珀・数・読み上げ〕→再読み込みで残る→送信→`poll` の `anchor.board`・`where`）・解決（灰の札）・
// ワンクリックのラベル（「わからない」連打→1 件・「わかった」→解決済みで届く〔`userMarked: resolved`〕・もう一度押す→削除→元に戻す）・AI の質問に答える（`threads[].anchor.board`＋`ask`：青の札・回答・送信）・
// 版の追従（画像が新しくなる→コメントは付いてくる・「v1 への印」・画像の上に印を描かない〔前の画像を選ぶと描く〕・「v1 と v2 を比べる」→比較〔左の前の画像の上に印〕・フレームが消える・id が変わる〔moved・review〕・書きかけの入力欄〔画像が新しくなったら「対象を失った下書き」〕）・
// 印を隠す（F56）・最大表示（浮かぶ入力カード・浮かぶスレッド・Esc の段）・狭い窓・ライト／ダーク（コントラスト）・複数トピックの切り替え・過去の版／終了したトピックで入口が出ない・外への通信 0 件。
// 目で見る撮影は、`RIKAI_SHOTS=<dir>`。
import type { Locator, Page } from '@playwright/test';
import {
  cardOf,
  FRAMES,
  listOf,
  makeBoard,
  openBoard,
  reviseImage,
  SLUG,
  screenPng,
  stable,
  viewBtn,
} from './board-ui';
import { contrast } from './color';
import { expect, type RikaiApp, test } from './fixtures';
import { box, fillAndAdd, shot, submitAll, ui } from './ui';

test.describe.configure({ timeout: 90_000 });
test.use({ reducedMotion: 'reduce' });

const NOTIFY_V2 = {
  image: 'onb-notify-v2.png',
  data: screenPng(3, { variant: 2 }),
  change: '理由を見せる画面を 1 枚はさみました。',
};

/** 背景色（透明を含む）を、`base`（不透明）の上に重ねた、不透明の色の文字にする（コントラストを測るため：`color-mix` の半透明の背景を、そのまま測ると、字の色と同じになる） */
function over(bg: string, base: string): string {
  const num = (x: string): number[] => (x.match(/[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  const unit = (x: string): number => (x.startsWith('color(') ? 255 : 1);
  const b = num(bg);
  const a = b.length > 3 ? (b[3] as number) : 1;
  const k = num(base);
  const mix = [0, 1, 2].map((i) => (b[i] as number) * unit(bg) * a + (k[i] as number) * unit(base) * (1 - a));
  return `rgb(${mix.join(', ')})`;
}

const threadsIn = (page: Page): Locator => ui(page).threads;
const badge = (page: Page, id: string): Locator => cardOf(page, id).locator('.bd-fb');
const label = (page: Page, id: 'ok' | 'confused'): Locator => page.locator(`#threads [data-label="${id}"]`);
const scopeTab = (page: Page, key: 'frame' | 'all'): Locator => page.locator(`#threads [data-bdfilter="${key}"]`);
const quickComment = (page: Page, id: string): Locator => cardOf(page, id).locator('[data-act="comment"]');

/** フレームの、全体へのコメントを、カードの「コメント」から付ける（マウスを置く→押す→書く→追加） */
async function commentOn(page: Page, id: string, text: string): Promise<void> {
  await cardOf(page, id).hover();
  await quickComment(page, id).click();
  await expect(ui(page).composer).toBeVisible();
  await fillAndAdd(page, text);
}

/** HTTP の `/api/comment`（画面の入力と、同じ経路）で、印つきのコメントを付ける。書き込みの画面（BD3）は、まだないので、印は、ここから */
async function postMarked(
  page: Page,
  app: RikaiApp,
  c: { frame: string; image: string; n: number; title: string; marks: unknown[]; text: string; version: number },
): Promise<string> {
  const r = await page.request.post(`${app.origin}/api/comment`, {
    headers: { Origin: app.origin },
    data: {
      topic: SLUG,
      page: 'root',
      version: c.version,
      anchor: {
        blockId: '',
        blockHash: '',
        blockTag: 'figure',
        blockText: c.title,
        quote: '',
        prefix: '',
        suffix: '',
        label: `フレーム ${c.n}・四角：${c.title}`,
        board: { frame: { id: c.frame, image: c.image, n: c.n, title: c.title }, marks: c.marks },
      },
      text: c.text,
      images: [],
    },
  });
  expect(r.status()).toBe(200);
  const made: { thread: string } = await r.json();
  return made.thread;
}
const RECT = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.3, 0.55],
    [0.7, 0.7],
  ],
};

async function enterMax(page: Page): Promise<void> {
  await page.locator('#btn-max').click();
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
}

test('フレーム全体にコメント：カードの「コメント」→入力欄（対象の行・点線の枠）→追加→札（琥珀・数・読み上げ）→再読み込みで残る→送信→poll の anchor.board・where', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  const u = ui(page);
  await expect(quickComment(page, 'notify')).toBeHidden(); // マウスを置くまで、出ていない
  await cardOf(page, 'notify').hover();
  await expect(quickComment(page, 'notify')).toBeVisible();
  await expect(quickComment(page, 'notify')).toHaveText('コメント');
  await quickComment(page, 'notify').click();
  await expect(u.composer).toBeVisible();
  await expect(u.composer.locator('.quote')).toContainText('フレーム 3：通知の許可');
  await expect(cardOf(page, 'notify')).toHaveClass(/\bpending\b/); // 入力中の対象：点線の枠
  expect(await cardOf(page, 'notify').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('dashed');
  await fillAndAdd(page, 'この画面の文言を見直したい');
  await expect(cardOf(page, 'notify')).not.toHaveClass(/\bpending\b/);
  await expect(threadsIn(page)).toHaveCount(1);
  // 札：未送信＝琥珀・数・読み上げ（色だけにしない）・札の行の文字
  const b = badge(page, 'notify');
  await expect(b).toHaveClass(/\bunsent\b/);
  await expect(b).toHaveText('1');
  await expect(b).toHaveAttribute('aria-label', /未解決のコメント 1 件.*うち未送信 1 件/);
  await expect(cardOf(page, 'notify').locator('[data-chip="count"]')).toHaveText('1 件（未送信 1）');
  await expect(listOf(page, 'notify').locator('.bd-fb')).toHaveText('1'); // 左の一覧にも
  const bb = await box(b);
  expect(bb.width).toBeGreaterThanOrEqual(24);
  expect(bb.height).toBeGreaterThanOrEqual(24);
  await expect(badge(page, 'splash')).toHaveCount(0);
  await shot(page, 'c01-grid-unsent');

  // 再読み込みで、残る（保存してある）
  await page.reload();
  await openBoard(page);
  await expect(badge(page, 'notify')).toHaveText('1');
  await expect(badge(page, 'notify')).toHaveClass(/\bunsent\b/);
  await expect(scopeTab(page, 'frame')).toContainText('0'); // いまのフレームは、splash
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  await expect(threadsIn(page)).toHaveCount(1);
  await expect(threadsIn(page).first()).toContainText('この画面の文言を見直したい');
  await expect(threadsIn(page).first().locator('.quote')).toContainText('フレーム 3：通知の許可');

  // 送信 → poll：anchor.board（frame の id・image・位置・題・画像の版）・印なし・where（原本の、そのフレームの行）
  await submitAll(page);
  await expect(badge(page, 'notify')).toHaveClass(/\bsent\b/); // 送信済み＝青
  const r = await app.nextRound(SLUG);
  expect(r.items).toHaveLength(1);
  const it = r.items[0];
  expect(it.anchor.board.frame).toEqual({ id: 'notify', image: 'onb-notify.png', n: 3, title: '通知の許可', rev: 1 });
  expect(it.anchor.board.marks).toBeUndefined();
  expect(it.anchor.board.composite).toBeUndefined();
  expect(it.anchor.board.no).toBeUndefined();
  expect(it.anchor.label).toBe('フレーム 3：通知の許可');
  expect(it.anchor.where.lines).toHaveLength(2);
  expect(it.new[0].text).toBe('この画面の文言を見直したい');
  expect(app.external).toEqual([]);
});

test('解決：カードを選んで「解決」→ 灰の札（✓）・「このフレーム」の未解決から消え、解決済みに出る。「再開する」で戻る', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await commentOn(page, 'home', '空のホームの案内文を、もう少し短く');
  await cardOf(page, 'home').locator('.bd-card-main').click();
  await expect(badge(page, 'home')).toHaveClass(/\bunsent\b/);
  await submitAll(page);
  await expect(badge(page, 'home')).toHaveClass(/\bsent\b/);
  const card = threadsIn(page).first();
  await card.locator('.th-head').click();
  await card.getByRole('button', { name: '解決' }).click();
  await expect(badge(page, 'home')).toHaveClass(/\bdone\b/); // 解決済み＝灰
  await expect(badge(page, 'home')).toHaveAttribute('aria-label', /解決済み 1 件/);
  await expect(cardOf(page, 'home').locator('[data-chip="count"]')).toHaveText('解決済み 1 件');
  await expect(page.locator('#threads .donerow')).toHaveCount(0); // 「未解決」のタブでは、見えない
  await page.locator('#threads .tabs:not(.slfilter) [role="tab"]', { hasText: '解決済み' }).click();
  await expect(page.locator('#threads .donerow')).toHaveCount(1);
  await page.locator('#threads .donerow').click();
  await page.getByRole('button', { name: '再開する' }).click();
  await expect(badge(page, 'home')).not.toHaveClass(/\bdone\b/);
});

test('ワンクリックのラベル：「わからない」を連打しても 1 件・カードの「わからない」の札・poll に 1 件。「わかった」は、解決済みで届く（userMarked: resolved）・送信後は押せない', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  const u = ui(page);
  await cardOf(page, 'account').locator('.bd-card-main').click();
  await expect(label(page, 'confused')).toHaveAttribute('aria-pressed', 'false');
  await label(page, 'confused').click({ clickCount: 3, delay: 20 });
  await expect(threadsIn(page)).toHaveCount(1);
  await expect(label(page, 'confused')).toHaveAttribute('aria-pressed', 'true');
  await expect(label(page, 'confused').locator('svg')).toBeVisible();
  await expect(threadsIn(page).first()).toContainText('このフレームが、わかりません');
  await expect(u.composer).toHaveCount(0); // 入力欄は、開かない
  await expect(cardOf(page, 'account').locator('[data-chip="confused"]')).toHaveText('わからない');
  await expect(listOf(page, 'account').locator('.bd-lconf')).toHaveText('わからない'); // 左の一覧の縮小図の上
  // 別のフレームでは、押していない状態
  await cardOf(page, 'splash').locator('.bd-card-main').click();
  await expect(label(page, 'confused')).toHaveAttribute('aria-pressed', 'false');
  await label(page, 'ok').click();
  await expect(label(page, 'ok')).toHaveAttribute('aria-pressed', 'true');
  await expect(cardOf(page, 'splash').locator('[data-chip="ok"]')).toHaveText('わかった');
  await expect(cardOf(page, 'splash')).toHaveAttribute('data-status', 'ok'); // フレームの状態：confused ＞ open ＞ ok ＞ done ＞ none
  await expect(cardOf(page, 'account')).toHaveAttribute('data-status', 'confused');
  await expect(listOf(page, 'account')).toHaveAttribute('data-status', 'confused');
  await expect(cardOf(page, 'notify')).toHaveAttribute('data-status', 'none');
  await expect(badge(page, 'splash')).toHaveCount(0); // 「わかった」は、コメントの数に入れない
  await shot(page, 'c03-labels');

  await submitAll(page);
  const r = await app.nextRound(SLUG);
  const by = (id: string) =>
    r.items.filter((x: { anchor: { board: { frame: { id: string } } } }) => x.anchor.board.frame.id === id);
  expect(by('account')).toHaveLength(1);
  expect(by('account')[0].new[0].text).toBe('このフレームが、わかりません');
  expect(by('account')[0].userMarked).toBeUndefined();
  expect(by('splash')).toHaveLength(1);
  expect(by('splash')[0].new[0].text).toBe('このフレームは、わかりました');
  expect(by('splash')[0].userMarked).toBe('resolved'); // 解決済みで届く
  expect(by('splash')[0].anchor.board.marks).toBeUndefined();
  // 送信済み：押せない（取り消さない）
  await expect(label(page, 'ok')).toHaveAttribute('aria-disabled', 'true');
  await label(page, 'ok').click({ force: true }); // aria-disabled：押しても、何も起きない
  await expect(label(page, 'ok')).toHaveAttribute('aria-pressed', 'true');
  await cardOf(page, 'account').locator('.bd-card-main').click();
  await expect(label(page, 'confused')).toHaveAttribute('aria-disabled', 'true');
  expect(app.external).toEqual([]);
});

test('ラベルを、もう一度押す：未送信なら取り消す（元に戻す）。「わかった」は、解決済みでも押した状態として数える', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await cardOf(page, 'task').locator('.bd-card-main').click();
  await label(page, 'ok').click();
  await expect(label(page, 'ok')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#threads .donerow')).toHaveCount(0); // 解決済みは、未解決のタブには出ない
  await label(page, 'ok').click(); // もう一度：取り消す
  await expect(label(page, 'ok')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#threads .undo-strip')).toBeVisible();
  await page.locator('#threads .undo-strip').getByRole('button').click();
  await expect(label(page, 'ok')).toHaveAttribute('aria-pressed', 'true'); // 元に戻した
  await expect(cardOf(page, 'task').locator('[data-chip="ok"]')).toBeVisible();
});

test('AI の質問：threads[].anchor.board＋ask → 青の札（あなたの番）・カードの「AI の質問」・回答の保存（未送信）→ 送る → poll に answer。印・番号は付かない', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  const ASK = {
    type: 'single_choice',
    question: '空のホームに、サンプルのタスクを 1 件置きますか？',
    options: [
      { id: 'a', label: '置く（薄い色で）' },
      { id: 'b', label: '置かない（文だけで案内）' },
    ],
  };
  await app.apply(
    {
      threads: [
        { page: 'root', body: '空のホームについて、確認です', anchor: { board: { frame: { id: 'home' } } }, ask: ASK },
      ],
    },
    { topic: SLUG },
  );
  await expect(badge(page, 'home')).toHaveClass(/\byours\b/); // あなたの番：青の太い縁
  await expect(cardOf(page, 'home').locator('[data-chip="ask"]')).toHaveText('AI の質問');
  await cardOf(page, 'home').locator('.bd-card-main').click();
  const card = threadsIn(page).first();
  await expect(card.locator('[data-bd-q]')).toBeVisible();
  await expect(card.locator('.quote')).toContainText('フレーム 4：空のホーム'); // 手がかりは、apply が最新のボードから付けた
  await expect(card).toContainText(ASK.question);
  await card.getByLabel('置かない（文だけで案内）').check();
  await card.getByRole('button', { name: '回答を保存' }).click();
  await expect(card.getByRole('button', { name: '保存済み（未送信）' })).toBeDisabled();
  await expect(badge(page, 'home')).toHaveClass(/\bunsent\b/); // 回答は未送信＝琥珀
  await shot(page, 'c04-ask');
  await submitAll(page);
  const r = await app.nextRound(SLUG);
  expect(r.items).toHaveLength(1);
  expect(r.items[0].anchor.board.frame).toMatchObject({ id: 'home', image: 'onb-home.png', n: 4, title: '空のホーム' });
  expect(r.items[0].anchor.board.no).toBeUndefined();
  expect(r.items[0].new).toEqual([expect.objectContaining({ kind: 'answer', answer: { choice: 'b' } })]); // 選んだ選択肢の id
});

test('版の追従：画像が新しくなる → コメントは付いてくる・「v1 への印」・いまの画像の上には印を描かない（前の画像を選ぶと描く）・「v1 と v2 を比べる」で比較へ（左の前の画像の上に印）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  const tid = await postMarked(page, app, {
    frame: 'notify',
    image: 'onb-notify.png',
    n: 3,
    title: '通知の許可',
    marks: [RECT],
    text: '「許可しない」が目立たない',
    version: 2,
  });
  await openBoard(page);
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  // 画像が新しくなる前：同じ画像の上に、印と番号の丸
  await viewBtn(page, 'draw').click();
  const no = page.locator('#article .bd-marks .bd-mno');
  await expect(no).toHaveText('1');
  await expect(no).toHaveAttribute('aria-label', 'コメント 1・四角・未送信');
  await expect(page.locator('#article .bd-marks svg path')).toHaveCount(2);
  // 番号の丸は、画像の上で、印の外接の左上（正規化の座標 0.3, 0.55）。画面の大きさ 26px
  const w = await box(page.locator('#article .bd-world'));
  const nb = await box(no);
  expect(Math.abs(nb.x + nb.width / 2 - (w.x + w.width * 0.3))).toBeLessThan(2);
  expect(Math.abs(nb.y + nb.height / 2 - (w.y + w.height * 0.55))).toBeLessThan(2);
  expect(nb.width).toBeGreaterThanOrEqual(24);
  await shot(page, 'c05-mark-v1');
  await submitAll(page); // 送信済みにしておく
  await app.nextRound(SLUG);

  // 画像が新しくなる（v2）
  await reviseImage(app, FRAMES, 'notify', NOTIFY_V2);
  await page.reload();
  await openBoard(page);
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  await expect(badge(page, 'notify')).toHaveText('1'); // コメントは、付いてきた
  await scopeTab(page, 'frame').click();
  const card = threadsIn(page).first();
  await expect(card).toContainText('「許可しない」が目立たない');
  await expect(card.locator('[data-bd-older]')).toHaveText('v1 への印');
  await expect(card.locator('[data-board-older]')).toContainText('いまの画像の上には、出しません');
  await expect(card.locator('[data-bd-kinds]')).toHaveText('四角');
  await expect(card.locator('.no')).toHaveText('1');
  // いまの画像（v2）の上には、印を描かない
  await viewBtn(page, 'draw').click();
  await expect(page.locator('#article .bd-marks')).toHaveCount(0);
  // 前の画像（v1）を選ぶと、前の画像への印が出る。丸を押すと、そのコメントが選ばれる
  await page.locator('#article .bd-vseg button', { hasText: 'v1' }).click();
  await expect(page.locator('#article .bd-marks .bd-mno')).toHaveText('1');
  await page.locator('#article .bd-marks .bd-mno').click();
  await expect(card).toHaveClass(/\bactive\b/);
  // 「v1 と v2 を比べる」→ 比較（左＝前の画像）
  await card.getByRole('button', { name: 'v1 と v2 を比べる' }).click();
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'compare');
  const left = page.locator('#article [data-layer="left"] .bd-marks .bd-mno');
  await expect(left).toHaveText('1');
  await expect(page.locator('#article .bd-marks')).toHaveCount(1); // 右（いまの画像）には、描かない
  await shot(page, 'c06-compare-marks');
  // 返信して送る → poll：コメントは、前の画像のもの（olderImage）・composite はない（このラウンドの印の画像は、送っていない）
  await page.keyboard.press('Escape');
  await expect(page.locator('#article')).toHaveAttribute('data-view', 'grid'); // 入る前の view へ
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  await threadsIn(page).first().locator('textarea').fill('v2 を見ました');
  await threadsIn(page).first().getByRole('button', { name: '追加' }).click();
  await submitAll(page);
  const r2 = await app.nextRound(SLUG);
  expect(r2.items).toHaveLength(1);
  expect(r2.items[0].thread).toBe(tid);
  expect(r2.items[0].anchor.board.olderImage).toBe(true);
  expect(r2.items[0].anchor.board.frame.image).toBe('onb-notify.png');
  expect(r2.items[0].anchor.board.marks[0]).toMatchObject({ kind: 'rect', at: '中央' });
  expect(app.external).toEqual([]);
});

test('比較（重ねる）：印は、その画像の上にだけ描く（v1 の印は左の v1・v2 の印は右の v2）。右（下の層）の印・丸が、仕切りの左（上の v1 の層）の画像の上に出ない・押せない', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await postMarked(page, app, {
    frame: 'notify',
    image: 'onb-notify.png',
    n: 3,
    title: '通知の許可',
    marks: [RECT],
    text: 'v1 への印',
    version: 2,
  });
  await reviseImage(app, FRAMES, 'notify', NOTIFY_V2); // v3
  await postMarked(page, app, {
    frame: 'notify',
    image: 'onb-notify-v2.png',
    n: 3,
    title: '通知の許可',
    marks: [
      {
        kind: 'rect',
        color: 'blue',
        width: 2,
        points: [
          [0.08, 0.1],
          [0.4, 0.3],
        ],
      },
    ],
    text: 'v2 への印',
    version: 3,
  });
  await openBoard(page);
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  await viewBtn(page, 'compare').click();
  const world = page.locator('#article .bd-world.bd-cmp');
  const leftLayer = world.locator('[data-layer="left"]');
  const rightLayer = world.locator('.bd-layer:not(.top)');
  await expect(leftLayer.locator('.bd-marks .bd-mk')).toHaveCount(1); // v1 の印だけ
  await expect(rightLayer.locator('.bd-marks .bd-mk')).toHaveCount(1); // v2 の印だけ
  await expect(leftLayer.locator('.bd-marks .bd-mno')).toHaveAttribute('aria-label', /コメント 1・/);
  await expect(rightLayer.locator('.bd-marks .bd-mno')).toHaveAttribute('aria-label', /コメント 2・/);
  // 仕切り（既定 50%）の左は、上の層（v1）が見える：そこでは、下の層（v2）の印の丸は、見えない・押せない（v1 の層が、上にある）
  const divider = await box(page.locator('#article [data-divider]'));
  const hit = async (loc: Locator): Promise<{ x: number; inLeft: boolean }> => {
    const b = await box(loc);
    return loc.evaluate(
      (_el, c) => {
        const at = document.elementFromPoint(c.x, c.y);
        return { x: c.x, inLeft: !!at?.closest('[data-layer="left"]') };
      },
      { x: b.x + b.width / 2, y: b.y + b.height / 2 },
    );
  };
  const v2 = await hit(rightLayer.locator('.bd-marks .bd-mno'));
  expect(v2.x, '試験の前提：v2 の丸は、仕切りの左').toBeLessThan(divider.x);
  expect(v2.inLeft, 'v2 の丸は、v1 の層に隠れる（上に出ない）').toBe(true);
  const v1 = await hit(leftLayer.locator('.bd-marks .bd-mno'));
  expect(v1.x, '試験の前提：v1 の丸は、仕切りの左').toBeLessThan(divider.x);
  expect(v1.inLeft).toBe(true);
  await shot(page, 'c06b-compare-two-marks');
});

test('版の追従：フレームが消える（orphan：「すべて」に残る）・id が変わる（題が同じ：moved で付いてくる／近い題：review で候補）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await commentOn(page, 'lock', 'ロック画面の通知の文言');
  await commentOn(page, 'settings', '設定の項目の並び');
  await commentOn(page, 'done', '紙吹雪の量');
  await submitAll(page);
  await app.nextRound(SLUG);
  // lock を消す・settings は id を変える（題は同じ）・done は id と題を変える（題が近い）
  const next = FRAMES.filter((f) => f.id !== 'lock').map((f) =>
    f.id === 'settings'
      ? { ...f, id: 'prefs' }
      : f.id === 'done'
        ? { ...f, id: 'finish', title: '完了のごほうびです' }
        : f,
  );
  next.forEach((f, i) => {
    app.writeAsset(
      f.image ?? `onb-${f.id === 'prefs' ? 'settings' : f.id === 'finish' ? 'done' : f.id}.png`,
      screenPng(i + 1),
    );
  });
  await app.apply(
    {
      revisions: [
        {
          page: 'root',
          board: {
            aspect: '4:3',
            frames: next.map((f) => ({
              id: f.id,
              image: `onb-${f.id === 'prefs' ? 'settings' : f.id === 'finish' ? 'done' : f.id}.png`,
              title: f.title,
            })),
          },
        },
      ],
    },
    { topic: SLUG },
  );
  await page.reload();
  await openBoard(page);
  await scopeTab(page, 'all').click();
  await expect(threadsIn(page)).toHaveCount(3);
  const note = (state: string) => page.locator(`#threads [data-board-follow="${state}"]`);
  await expect(note('moved')).toContainText('題が同じ');
  await expect(note('review')).toContainText('題が近いフレームがあります');
  await expect(note('review').getByRole('button')).toHaveText('フレーム 6「完了のごほうびです」を見る');
  await expect(note('orphan')).toContainText('この版では見つかりません');
  await expect(note('orphan')).toContainText('「すべて」のコメントとして残っています');
  // moved：付け替え先のフレームに、札が付く。orphan・review：どのフレームにも付かない
  await expect(badge(page, 'prefs')).toHaveText('1');
  await expect(badge(page, 'finish')).toHaveCount(0);
  // 「ここに付ける」（手動の付け直し）は出ない
  await expect(page.getByRole('button', { name: /ここに付ける/ })).toHaveCount(0);
  await note('review').getByRole('button').click(); // 候補を押す：そのフレームを選ぶ（見るだけ）
  await expect(cardOf(page, 'finish')).toHaveClass(/\bcur\b/);
});

test('版の追従：書きかけの入力欄は、画像が新しくなったら「対象を失った下書き」へ（別の画像に付けない）。同じ画像なら続く', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  const u = ui(page);
  await cardOf(page, 'splash').hover();
  await quickComment(page, 'splash').click();
  await u.composer.locator('textarea').fill('スプラッシュの書きかけ');
  await app.apply(
    {
      revisions: [
        {
          page: 'root',
          board: {
            aspect: '4:3',
            frames: FRAMES.map((f) => ({
              id: f.id,
              image: `onb-${f.id}.png`,
              title: f.id === 'splash' ? 'スプラッシュ（改）' : f.title,
            })),
          },
        },
      ],
    },
    { topic: SLUG },
  );
  await expect(page.locator('#docbar select option')).toHaveCount(3);
  await expect(u.composer).toBeVisible(); // 画像は同じ：続く
  await expect(u.composer.locator('textarea')).toHaveValue('スプラッシュの書きかけ');
  await u.composer.getByRole('button', { name: 'やめる' }).click();
  await expect(u.composer).toHaveCount(0);

  await cardOf(page, 'notify').hover();
  await quickComment(page, 'notify').click();
  await u.composer.locator('textarea').fill('通知の書きかけ');
  await reviseImage(app, FRAMES, 'notify', NOTIFY_V2);
  await expect(u.composer).toHaveCount(0);
  const lost = page.locator('[data-lost-draft]');
  await expect(lost).toBeVisible();
  await expect(lost).toContainText('通知の書きかけ');
  await expect(lost).toContainText('画像が新しくなりました');
});

test('印を隠す（F56）：札・左の一覧の丸・画像の上の印を、すべて隠す。札の行の文字は残る。戻すと出る', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await postMarked(page, app, {
    frame: 'splash',
    image: 'onb-splash.png',
    n: 1,
    title: 'スプラッシュ',
    marks: [RECT],
    text: '印のコメント',
    version: 2,
  });
  await openBoard(page);
  await commentOn(page, 'account', '全体のコメント');
  await expect(page.locator('.bd-fb')).toHaveCount(4); // カード 2・左の一覧 2
  await cardOf(page, 'splash').locator('.bd-card-main').click();
  await page.locator('#marks-toggle').click();
  await expect(page.locator('.bd-fb')).toHaveCount(0);
  await expect(cardOf(page, 'account').locator('[data-chip="count"]')).toBeVisible();
  await viewBtn(page, 'draw').click();
  await expect(page.locator('#article .bd-marks')).toHaveCount(0);
  await page.locator('#marks-toggle').click();
  await expect(page.locator('#article .bd-marks .bd-mno')).toHaveText('1');
});

test('最大表示：カードの「コメント」→ 浮かぶ入力カード（そのカードの近く）→ 追加 → 札を押すと、その場の浮かぶスレッド。Esc の段：入力カード → スレッド → 最大表示', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  const u = ui(page);
  await enterMax(page);
  await cardOf(page, 'splash').hover();
  await quickComment(page, 'splash').click();
  const pop = page.locator('.max-pop-composer');
  await expect(pop).toBeVisible();
  await expect(u.composer).toHaveCount(0); // 右のパネルには、出さない（入力欄は 1 つだけ）
  const c = await box(cardOf(page, 'splash'));
  const p = await box(pop);
  // カードの近くに置く：横は、カードと重なり・縦の隙間は、小さい（対象が見つからないと、窓の中央の上寄りに出る）
  const gapY = p.y >= c.y + c.height ? p.y - (c.y + c.height) : c.y >= p.y + p.height ? c.y - (p.y + p.height) : 0;
  expect(gapY).toBeLessThan(60);
  expect(Math.min(p.x + p.width, c.x + c.width) - Math.max(p.x, c.x)).toBeGreaterThan(0);
  await shot(page, 'c07-max-composer');
  await pop.locator('textarea').fill('最大表示での、コメント');
  await pop.getByRole('button', { name: 'コメントを追加' }).click();
  await expect(pop).toHaveCount(0);
  await expect(badge(page, 'splash')).toHaveText('1');
  await badge(page, 'splash').click(); // 札を押す：その場の浮かぶスレッド
  const tp = page.locator('.max-pop-thread');
  await expect(tp).toBeVisible();
  await expect(tp).toContainText('最大表示での、コメント');
  // Esc の段：浮かぶスレッド → 最大表示を解く
  await page.keyboard.press('Escape');
  await expect(tp).toHaveCount(0);
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  // 入力カードを開き直して、Esc：入力カードだけが閉じる（下書きは残る）→ もう一度で、最大表示を解く
  await cardOf(page, 'home').hover();
  await quickComment(page, 'home').click();
  await expect(pop).toBeVisible();
  await pop.locator('textarea').fill('書きかけ');
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
  await expect(u.composer.locator('textarea')).toHaveValue('書きかけ'); // 通常へ戻ると、右のパネルに残る
});

test('過去の版・終了したトピック：コメントの入口（ラベル・全体へのコメント・カードの「コメント」）が出ない。札は、そのまま出る', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await commentOn(page, 'splash', '最初のコメント');
  await submitAll(page);
  await app.nextRound(SLUG);
  await reviseImage(app, FRAMES, 'notify', NOTIFY_V2); // v3
  // 過去の版（v2）：入口なし
  await openBoard(page, { hash: `#/${SLUG}/root/v2` });
  await expect(page.locator('#threads [data-act="frame-comment"]')).toHaveCount(0);
  await expect(label(page, 'confused')).toHaveAttribute('aria-disabled', 'true');
  await cardOf(page, 'splash').hover();
  await expect(quickComment(page, 'splash')).toHaveCount(0);
  await expect(badge(page, 'splash')).toHaveText('1');
  // 終了したトピック
  await openBoard(page);
  await page.locator('#btn-end').click();
  await ui(page).enddlg.getByRole('button', { name: '終了する' }).click();
  await expect(ui(page).closedbar).toBeVisible();
  await expect(page.locator('#threads [data-bd-labels]')).toHaveCount(0);
  await expect(page.locator('#threads [data-act="frame-comment"]')).toHaveCount(0);
  await expect(quickComment(page, 'splash')).toHaveCount(0);
  await expect(badge(page, 'splash')).toHaveText('1');
});

test('ライト／ダーク：札（3 つの状態）・札の行の文字・ラベルの押した状態が、読める（コントラスト 4.5 以上）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await commentOn(page, 'splash', '未送信のコメント');
  await commentOn(page, 'account', '送ったコメント');
  await commentOn(page, 'notify', '解決するコメント');
  await cardOf(page, 'account').locator('.bd-card-main').click();
  await label(page, 'confused').click();
  await submitAll(page);
  await cardOf(page, 'notify').locator('.bd-card-main').click();
  const nc = threadsIn(page).first();
  await nc.locator('.th-head').click();
  await nc.getByRole('button', { name: '解決' }).click();
  await commentOn(page, 'splash', '2 つ目の未送信'); // splash：未送信を残す
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await expect(page.locator('#app')).toBeVisible();
    const colors = async (loc: Locator) =>
      stable(async () =>
        loc.evaluate((e) => JSON.stringify([getComputedStyle(e).color, getComputedStyle(e).backgroundColor])),
      );
    for (const [id, tone] of [
      ['splash', 'unsent'],
      ['account', 'sent'],
      ['notify', 'done'],
    ] as const) {
      const b = badge(page, id);
      await expect(b).toHaveClass(new RegExp(`\\b${tone}\\b`));
      const [fg, bg] = JSON.parse(await colors(b)) as [string, string];
      expect(contrast(fg, bg), `${scheme} ${tone} の札`).toBeGreaterThanOrEqual(4.5);
    }
    const cardBg = await cardOf(page, 'splash').evaluate((e) => getComputedStyle(e).backgroundColor);
    for (const [id, chip] of [
      ['splash', 'count'],
      ['account', 'confused'],
    ] as const) {
      const [fg] = JSON.parse(await colors(cardOf(page, id).locator(`[data-chip="${chip}"]`))) as [string, string];
      expect(contrast(fg, cardBg), `${scheme} ${chip} の札の行`).toBeGreaterThanOrEqual(4.5);
    }
    await shot(page, `c08-${scheme}-grid`);
    await cardOf(page, 'account').locator('.bd-card-main').click();
    const [pfg, pbg] = JSON.parse(await colors(label(page, 'confused'))) as [string, string];
    const panelBg = await page.locator('#threads').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(contrast(pfg, over(pbg, panelBg)), `${scheme} 押したラベル`).toBeGreaterThanOrEqual(4.5);
  }
});

test('狭い窓（560px）：カードの札・「コメント」・ラベルが使える（押せる大きさ・横にはみ出さない）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await page.setViewportSize({ width: 560, height: 900 });
  await expect(page.locator('#article.board .bd-top')).toBeVisible();
  await cardOf(page, 'splash').hover();
  await expect(quickComment(page, 'splash')).toBeVisible();
  const q = await box(quickComment(page, 'splash'));
  expect(q.width).toBeGreaterThanOrEqual(24);
  expect(q.height).toBeGreaterThanOrEqual(24);
  await quickComment(page, 'splash').click();
  await expect(ui(page).composer.or(page.locator('.max-pop-composer'))).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, 'c09-w560');
});

test('複数トピックの切り替え：別のボードへ移ると、札・右のパネル・書きかけが混ざらない（書きかけは「対象を失った下書き」へ）', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await makeBoard(app, { slug: 'bd2', title: '二つ目のボード', frames: FRAMES.slice(0, 3) });
  await openBoard(page);
  await commentOn(page, 'splash', '最初のボードのコメント');
  await expect(badge(page, 'splash')).toHaveText('1');
  await cardOf(page, 'account').hover();
  await quickComment(page, 'account').click();
  await ui(page).composer.locator('textarea').fill('書きかけ');
  await openBoard(page, { slug: 'bd2', title: '二つ目のボード' });
  await expect(page.locator('#article li.bd-card')).toHaveCount(3);
  await expect(page.locator('.bd-fb')).toHaveCount(0); // 札が、前のボードから、持ち越されない
  await expect(threadsIn(page)).toHaveCount(0);
  await expect(page.locator('[data-lost-draft]')).toContainText('書きかけ');
  await expect(ui(page).composer).toHaveCount(0);
  // 戻る：最初のボードの札は、そのまま
  await openBoard(page);
  await expect(badge(page, 'splash')).toHaveText('1');
});

test('ホバーで、お互いに光る：右のカードにマウスを置くと、そのフレームのカードが光る（.linked：枠・影）。カードを押すと、そのフレームが選ばれる', async ({
  app,
  page,
}) => {
  await makeBoard(app);
  await openBoard(page);
  await commentOn(page, 'home', 'ホームのコメント');
  await commentOn(page, 'task', 'タスクのコメント'); // 選んでいるフレームは task
  await scopeTab(page, 'all').click();
  await expect(threadsIn(page)).toHaveCount(2);
  const shadow = (id: string) => cardOf(page, id).evaluate((e) => getComputedStyle(e).boxShadow);
  expect(await shadow('home')).toBe('none');
  await threadsIn(page).nth(0).hover();
  await expect(cardOf(page, 'home')).toHaveClass(/\blinked\b/);
  expect(await shadow('home')).not.toBe('none'); // 光る：影（枠）が付く
  await expect(cardOf(page, 'task')).not.toHaveClass(/\blinked\b/);
  await page.mouse.move(5, 5);
  await expect(cardOf(page, 'home')).not.toHaveClass(/\blinked\b/);
  expect(await shadow('home')).toBe('none');
  await threadsIn(page).nth(0).locator('.th-head').click();
  await expect(cardOf(page, 'home')).toHaveClass(/\bcur\b/); // カードを押す：そのフレームを選ぶ
  await expect(listOf(page, 'home')).toHaveAttribute('aria-current', 'true');
});

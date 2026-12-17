// 画面の操作の補助。本物のマウス（page.mouse）・キーで操作する。
// 旧・新どちらの画面にもあるセレクター（ID・クラス・表示される文言）だけを使い、画面の内部（window の変数・関数）には触れない。
import fs from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';

/** 撮影の置き場（`RIKAI_SHOTS`：目で確かめる用。通常の実行では、何も書かない）。未設定は空 */
export const SHOTS = process.env.RIKAI_SHOTS ?? '';

/** 置き場があるときだけ、そこに `name` で書く（置き場がなければ、何もしない） */
export function saveShot(name: string, write: (path: string) => void): void {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  write(`${SHOTS}/${name}`);
}

/** 窓全体の撮影（置き場があるときだけ）。動き（幕の出入り）が終わってから撮る */
export async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

export const ui = (page: Page) => ({
  top: page.locator('#top'),
  side: page.locator('#side'),
  doc: page.locator('#doc'),
  docbar: page.locator('#docbar'),
  docscroll: page.locator('#docscroll'),
  article: page.locator('#article'),
  badges: page.locator('#badges'),
  regbtn: page.locator('#regbtn'),
  regsel: page.locator('#regsel'),
  actbar: page.locator('#actbar'),
  actComment: page.locator('#act-comment'),
  panel: page.locator('#threads'),
  submit: page.locator('#btn-submit'),
  end: page.locator('#btn-end'),
  toast: page.locator('#toast'),
  submitdlg: page.locator('#submitdlg'),
  enddlg: page.locator('#enddlg'),
  closedbar: page.locator('#closedbar'),
  lightbox: page.locator('#lightbox'),
  // 拡大表示の中：ステージ・コメントのドック・ドックの入力欄
  lbStage: page.locator('#lightbox .lb-stage'),
  dock: page.locator('#lightbox .fv-dock'),
  dockComposer: page.locator('#lightbox .fv-dock .thread.composer'),
  threads: page.locator('#threads .thread:not(.composer)'),
  composer: page.locator('#threads .thread.composer'),
  // 本文の番号の丸（#badges の中）
  bno: page.locator('#badges .bno'),
});

// 本文（#article）の中の文字（単一のテキストノードの中にある）の位置を、画面の座標で返す（先に、見える所へ動かす）
async function textBox(page: Page, needle: string) {
  const box = await page.evaluate((n) => {
    const root = document.querySelector('#article');
    if (!root) return null;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = w.nextNode(); node; node = w.nextNode()) {
      const i = (node.nodeValue ?? '').indexOf(n);
      if (i < 0) continue;
      (node.parentElement as HTMLElement).scrollIntoView({ block: 'center' });
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + n.length);
      const rs = r.getClientRects();
      const first = rs[0] as DOMRect;
      const last = rs[rs.length - 1] as DOMRect;
      return { x1: first.left, y1: first.top + first.height / 2, x2: last.right, y2: last.top + last.height / 2 };
    }
    return null;
  }, needle);
  if (!box) throw new Error('本文に、その文字がありません（またはテキストノードをまたいでいます）');
  return box;
}

// 本物のマウスで、文字をドラッグして選ぶ（始まりは最初の文字の左端、終わりは最後の文字の右端）
export async function dragSelect(page: Page, needle: string) {
  const b = await textBox(page, needle);
  await page.mouse.move(b.x1 + 1, b.y1);
  await page.mouse.down();
  await page.mouse.move((b.x1 + b.x2) / 2, b.y2, { steps: 4 });
  await page.mouse.move(b.x2 - 1, b.y2, { steps: 4 });
  await page.mouse.up();
}

// 文を選んで「コメント」を押し、入力欄を開く
export async function openComposerOnText(page: Page, needle: string) {
  const u = ui(page);
  await dragSelect(page, needle);
  await expect(u.actbar).toBeVisible();
  await u.actComment.click();
  await expect(u.composer).toBeVisible();
}

// 入力欄に書いて「コメントを追加」を押す（入力欄は、開いている）
export async function fillAndAdd(page: Page, text: string) {
  const u = ui(page);
  await u.composer.locator('textarea').fill(text);
  await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
  await expect(u.composer).toHaveCount(0);
}

// 文を選んで、コメントを 1 件、下書きとして追加する
export async function addTextComment(page: Page, needle: string, text: string) {
  await openComposerOnText(page, needle);
  await fillAndAdd(page, text);
  await expect(ui(page).panel).toContainText(text);
}

// カードを選ぶ（見出しを押す）。返信欄は、選んでいないカードでは 1 行に畳まれていて、選ぶと開く（「画像を付ける」「追加」「解決」が出る：P5）
export async function selectCard(card: Locator) {
  await card.locator('.th-head').click();
}

// 本文のブロック（テキストを含む）の中ほどに、マウスを置く
export async function hoverBlock(page: Page, block: Locator) {
  await block.scrollIntoViewIfNeeded();
  const r = await block.boundingBox();
  if (!r) throw new Error('ブロックが見えません');
  await page.mouse.move(r.x + Math.min(r.width / 2, 120), r.y + r.height / 2, { steps: 3 });
}

// AI に送る：ダイアログを開いて（メモを書いて）送る
export async function submitAll(page: Page, note?: string) {
  const u = ui(page);
  await u.submit.click();
  await expect(u.submitdlg).toBeVisible();
  if (note) await u.submitdlg.locator('textarea').fill(note);
  await u.submitdlg.getByRole('button', { name: 'AI に送る' }).click();
  await expect(u.submitdlg).toBeHidden();
}

// 本文の範囲を、本物のマウスでドラッグして選ぶ（「範囲を選ぶ」ボタンを押したあと）。座標は、画面（viewport）
export async function dragBox(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

// 要素の中心
export async function center(loc: Locator) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('要素が見えません');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
}

// 要素の位置・大きさ。範囲の枠・丸は、描き直しの一瞬、なくなる（次のフレームで戻る）ので、見えるまで待つ
export async function box(loc: Locator) {
  let b: { x: number; y: number; width: number; height: number } | null = null;
  await expect
    .poll(async () => {
      b = await loc.boundingBox();
      return b !== null;
    })
    .toBe(true);
  return b as unknown as { x: number; y: number; width: number; height: number };
}

/** 続けて 2 回、同じ値が読めるまで待つ。その値を返す（動きの途中・描き直しの途中の値を、読まない）。同じかどうかは、JSON にして比べる（文字列・数・箱・配列のどれでも） */
export async function stable<T>(read: () => Promise<T>): Promise<T> {
  let last: T | undefined;
  let lastJson: string | undefined;
  let seen = false;
  await expect
    .poll(async () => {
      const now = await read();
      const json = JSON.stringify(now);
      const same = seen && json === lastJson;
      last = now;
      lastJson = json;
      seen = true;
      return same;
    })
    .toBe(true);
  return last as T;
}

/** 要素の、計算後のスタイルの値 */
export const css = (loc: Locator, prop: string): Promise<string> =>
  loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);

// 範囲を選んだあと、画像の作成・アップロードが終わり、枠・丸の描き直しが落ち着くまで待つ（つかむ前に、枠が作り直されて、つかんだ枠が消えないように）
export async function settled(page: Page) {
  await expect(ui(page).composer).not.toContainText('アップロード中');
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

// html-app の「要素を選ぶ」：親が選択モードに入ったあと、枠の中が、それを知る（postMessage は非同期）前に、枠の中の要素を押すと、選択として扱われない（負荷が高いと起きる）。
// 入力欄（`done`）が出るまで、押し直す（選択モードでない間の押下は、枠の中のページの click になるだけで、害はない）。
async function pressUntilPicked(press: () => Promise<void>, done: Locator): Promise<void> {
  await expect(async () => {
    await press();
    await expect(done).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

export const clickUntilPicked = (target: Locator, done: Locator): Promise<void> =>
  pressUntilPicked(() => target.click({ timeout: 3000 }), done);

// 座標を押す版（縮小した枠など、Playwright の `click` が使えない押下：本物のマウス）。座標は、押すたびに測り直す（枠が動いても、今の位置を押す）
export const clickAtUntilPicked = (
  page: Page,
  point: () => Promise<{ x: number; y: number }>,
  done: Locator,
): Promise<void> =>
  pressUntilPicked(async () => {
    const { x, y } = await point();
    await page.mouse.click(x, y);
  }, done);

// 枠の中のボタンを押して、枠の中の数（`counter`）が `count` になるまで待つ。負荷が高いと、押しても、枠の中のハンドラーが付く前（または、枠が作り直される前）で、数が増えない：
// 数が `count - 1` のときだけ、押し直す（押し過ぎで、`count` を超えない）。
export async function clickToCount(button: Locator, counter: Locator, count: number): Promise<void> {
  await expect(async () => {
    if ((await counter.textContent({ timeout: 2000 })) === String(count - 1)) await button.click({ timeout: 2000 });
    await expect(counter).toHaveText(String(count), { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

// 要素の位置・大きさが、続けて 3 回の描画で同じになるまで待つ（読み込み・描き直し・窓の大きさの変更のあとの、レイアウトの落ち着き）。固定秒数では待たない。
// 待っている間に要素が外れたら（描き直し）、新しい要素で、最初からやり直す
export async function stableBox(loc: Locator): Promise<void> {
  await expect(async () => {
    await loc.evaluate(
      (el) => {
        const { promise, resolve, reject } = Promise.withResolvers<void>();
        let prev = '';
        let same = 0;
        const tick = () => {
          if (!el.isConnected) return reject(new Error('要素が外れました'));
          const r = el.getBoundingClientRect();
          const now = `${r.x}|${r.y}|${r.width}|${r.height}`;
          same = now === prev ? same + 1 : 0;
          prev = now;
          if (same >= 3) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
        return promise;
      },
      undefined,
      { timeout: 5000 },
    );
  }).toPass({ timeout: 20_000 });
}

// html-app の枠（`scope` の中の iframe.appframe）が、使える状態になるまで待つ：枠が見える・枠の中の文書の読み込みが終わる（スクリプトも動いた後）・枠の位置と大きさが落ち着く。
// 「枠の中の読み込み・自動の高さが、落ち着くまで」の固定の待ちの代わり。枠が 1 つもない間は、出るまで待つ
export async function appFramesReady(page: Page, scope = '#article'): Promise<void> {
  const frames = page.locator(`${scope} iframe.appframe`);
  await expect(frames.first()).toBeVisible();
  for (let i = 0; i < (await frames.count()); i++) {
    const frame = frames.nth(i);
    await expect(async () => {
      const inner = await (await frame.elementHandle({ timeout: 2000 }))?.contentFrame();
      if (!inner) throw new Error('枠の中の文書が、まだありません');
      await inner.waitForLoadState('load', { timeout: 5000 });
    }).toPass({ timeout: 20_000 });
    await stableBox(frame);
  }
}

// 枠の情報の行（F45）を開いて（開いていなければ）、メタデータの本体（読み取り専用）を返す
export async function openRow(row: Locator): Promise<Locator> {
  const toggle = row.locator('.fm-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const body = row.locator('.fm-body');
  await expect(body).toBeVisible();
  return body;
}

export interface BlockRef {
  id: string | undefined;
  hash: string | undefined;
  tag: string;
}

// 本文のブロックの識別子（画面が付けた data-bid・data-bhash とタグ名）を読む。手で決めない。ブロックは、selector か、含む文字で指す
export async function blockRef(page: Page, at: { sel?: string; text?: string }): Promise<BlockRef> {
  return page.evaluate(({ sel, text }) => {
    const b = sel
      ? document.querySelector<HTMLElement>(sel)
      : [...document.querySelectorAll<HTMLElement>('#article [data-bid]')].find((e) =>
          e.textContent?.includes(text ?? ''),
        );
    if (!b) throw new Error('ブロックがありません');
    return { id: b.dataset.bid, hash: b.dataset.bhash, tag: b.tagName };
  }, at);
}

// コメントを 1 件、HTTP の /api/comment で付ける（本物の画面の入力と同じ経路）。200 を確かめる。錨の中身（quote・label・rect・blockText）は、呼ぶ側が決める
export async function postComment(
  page: Page,
  app: { origin: string },
  c: {
    topic: string;
    block: BlockRef;
    text: string;
    anchor: {
      label: string;
      quote?: string;
      blockText?: string;
      rect?: { x: number; y: number; w: number; h: number };
    };
  },
): Promise<void> {
  const { block, anchor } = c;
  const r = await page.request.post(`${app.origin}/api/comment`, {
    headers: { Origin: app.origin },
    data: {
      topic: c.topic,
      page: 'root',
      version: 1,
      anchor: {
        blockId: block.id,
        blockHash: block.hash,
        blockTag: block.tag,
        blockText: anchor.blockText ?? 'x',
        quote: anchor.quote ?? '',
        prefix: '',
        suffix: '',
        label: anchor.label,
        ...(anchor.rect ? { rect: anchor.rect } : {}),
      },
      text: c.text,
      images: [],
    },
  });
  expect(r.status()).toBe(200);
}

type Rect = { x: number; y: number; w: number; h: number };
const rectDiff = (a: Rect, b: Rect): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
const fmtRect = (a: Rect | null | undefined): string =>
  a ? `[${[a.x, a.y, a.w, a.h].map((v) => v.toFixed(1)).join(',')}]` : 'null';

// 範囲の枠（box）が、図形・ノード（mark）に、`tol`px 以内で重なるまで、測り直す（再描画・スクロール・窓の大きさの変更が落ち着くまでを、固定秒数でなく観測で待つ）。
// 落ちたときは、最後に測った枠・図形の矩形を、文面に出す
export async function expectOverlap(
  label: string,
  get: () => Promise<[Rect | null | undefined, Rect | null | undefined]>,
  tol = 2,
): Promise<void> {
  await expect(async () => {
    const [box, mark] = await get();
    expect(box && mark, label).toBeTruthy();
    expect(
      rectDiff(box as Rect, mark as Rect),
      `${label} 枠 ${fmtRect(box)} 目印 ${fmtRect(mark)}`,
    ).toBeLessThanOrEqual(tol);
  }).toPass({ timeout: 10_000 });
}

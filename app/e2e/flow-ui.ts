// フロー（F77）の e2e 共通の道具：フローの spec が、それぞれ持っていた `card`・`make`・`openFlow`・`cardOf`・`listOf`・`labelOf`・`css`・`pct`・`worldTransform`・`settledTransform`・見本 `EXPENSE` を 1 か所に集めた。
// 画面の位置・大きさを測る `box` は、`ui.ts` のもの（見えるまで待つ）を使う。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp } from './fixtures';

/** 既定のトピックの名前と題（`make`・`openFlow` が、指定がなければ使う） */
export const SLUG = 'fx';
export const TITLE = '経費の申請';

export const card = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'step',
  title,
  ...over,
});

type ExpenseId = 'apply' | 'check' | 'boss' | 'pay' | 'reject';
export interface ExpenseOptions {
  /** 書いたときだけ入れる（省略は、上から下：TB） */
  direction?: 'LR' | 'TB';
  /** 判断・上長に、子ページの名前を付ける（`check-rules`・`boss-approval`） */
  pages?: boolean;
  /** 題・あらすじに、実行されてはならない文字を入れる */
  evil?: boolean;
  /** カードごとの、足す・上書きする項目（値が `undefined` なら、その項目は書かない） */
  tweak?: Partial<Record<ExpenseId, Record<string, unknown>>>;
}
/** 経費の申請：開始・判断（はい・いいえ）・上長・終了 2 つ・戻り線（reject → apply）。分岐は、横に広がる */
export const EXPENSE = (over: ExpenseOptions = {}) => ({
  ...(over.direction ? { direction: over.direction } : {}),
  cards: [
    card('apply', '申請する', { kind: 'start', summary: '申請者が、金額と理由を入力する', tag: '申請者' }),
    card('check', over.evil ? '金額は？<img src=x onerror="window.__xss=1">' : '金額は 5 万円以上？', {
      kind: 'decision',
      ...(over.pages ? { page: 'check-rules' } : {}),
      ...(over.evil ? { summary: '<script>window.__xss=2</script>' } : {}),
    }),
    card('boss', '上長が承認する', {
      summary: '3 営業日以内に判断する',
      tag: '上長',
      tone: 'info',
      ...(over.pages ? { page: 'boss-approval' } : {}),
    }),
    card('pay', '支払う', { kind: 'end', tone: 'good' }),
    card('reject', '差し戻す', { kind: 'end', tone: 'bad' }),
  ].map((c) => ({ ...c, ...over.tweak?.[c.id as ExpenseId] })),
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', label: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
});

/** フローのトピックを作る（`new --flow`） */
export async function make(
  app: RikaiApp,
  flow: unknown,
  { slug = SLUG, title = TITLE }: { slug?: string; title?: string } = {},
): Promise<void> {
  const made = await app.cli(['new', slug, '--flow', '--title', title], JSON.stringify(flow));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
}

export const cardOf = (page: Page, id: string): Locator => page.locator(`#article [data-card="${id}"]`);
export const listOf = (page: Page, id: string): Locator => page.locator(`nav.fl-list [data-card="${id}"]`);
export const labelOf = (page: Page, id: string): Locator => page.locator(`#article [data-edge-label="${id}"]`);
export const edgeOf = (page: Page, id: string): Locator => page.locator(`#article g.fe[data-edge="${id}"]`);
export const css = (loc: Locator, prop: string): Promise<string> =>
  loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);

/** 続けて 2 回、同じ値が読めるまで待つ。その値を返す（動きの途中・描き直しの途中の値を、読まない） */
export async function stable<T>(read: () => Promise<T>): Promise<T> {
  let last: T | undefined;
  let seen = false;
  await expect
    .poll(async () => {
      const now = await read();
      const same = seen && Object.is(now, last);
      last = now;
      seen = true;
      return same;
    })
    .toBe(true);
  return last as T;
}

/** 倍率（図の操作帯の「％」） */
export const pct = async (page: Page): Promise<number> =>
  Number.parseInt((await page.locator('.fb-pct').textContent()) ?? '0', 10);
export const worldTransform = (page: Page): Promise<string> =>
  page.locator('.flowworld').evaluate((e) => (e as HTMLElement).style.transform);
/** 姿勢が落ち着くまで待つ（窓の大きさが変わると、姿勢が、範囲に収め直される）：続けて 2 回、同じ値 */
export const settledTransform = (page: Page): Promise<string> => stable(() => worldTransform(page));

export interface OpenFlowOptions {
  slug?: string;
  title?: string;
  /** 開く場所（既定は、そのトピックの `root`） */
  hash?: string;
  /** 版が 2 つ以上あるとき「変更を重ねる」が既定：印なしの「通常」にする */
  normal?: boolean;
  /** 動きを見る試験だけ true：既定は、動きを減らす（選んだ直後の不透明度・位置が、途中の値にならない） */
  motion?: boolean;
}
/** フローのページを開く：題とカードが出て、開いたときの姿勢（倍率）が落ち着くまで待つ */
export async function openFlow(
  page: Page,
  { slug = SLUG, title = TITLE, hash = `#/${slug}/root`, normal = false, motion = false }: OpenFlowOptions = {},
): Promise<void> {
  await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('#top-title')).toHaveText(title);
  await expect(page.locator('#article.flow .fc').first()).toBeVisible();
  if (normal) {
    const mode = page.locator('#docbar .modeseg [data-mode="normal"]');
    if (await mode.isVisible()) await mode.click();
  }
  await stable(() => pct(page));
}

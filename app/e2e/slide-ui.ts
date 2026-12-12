// スライド表示の e2e 共通の道具：スライドの spec が、それぞれ持っていた `openDeck`・`count`・`goTo`・`shot` などを 1 か所に集めた。
// 撮影（目で確かめる用）は、環境変数 `RIKAI_SHOTS=<dir>` を付けたときだけ書く（未設定なら何も書かない：`/tmp` に跡を残さない）。
import fs from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp } from './fixtures';
import { articleFrame, innerFrame, openHtml } from './page-ui';
import type { Png } from './png';
import { stableBox } from './ui';

/** 撮影の置き場（`RIKAI_SHOTS`）。未設定は空：何も書かない */
export const SHOTS = process.env.RIKAI_SHOTS ?? '';

/** 置き場があるときだけ、そこに `name` で書く（置き場がなければ、何もしない） */
export function saveShot(name: string, write: (path: string) => void): void {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  write(`${SHOTS}/${name}`);
}

/** 窓全体の撮影（`RIKAI_SHOTS` があるときだけ） */
export const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  }
};

/** 操作帯の「n / N」 */
export const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
export const nextBtn = (page: Page): Locator => page.getByRole('button', { name: '次へ進む' });
export const prevBtn = (page: Page): Locator => page.getByRole('button', { name: '前へ戻る' });
/** 左の一覧の、`n` 枚目（1 始まり）のカード */
export const card = (page: Page, n: number): Locator => page.locator('.slide-list .sl-card').nth(n - 1);
/** 舞台（枠を縮める入れ物） */
export const stage = (page: Page): Locator => page.locator('#article.deck .stagewrap');

interface OpenDeckOptions {
  slug?: string;
  title?: string;
  /** 枚数：指定があれば、「1 / n」と完全に一致するまで。なければ、「1 / 数」 */
  n?: number;
  /** 開く道具：既定は、枠の橋が使える状態まで待つ `openHtml`。トピックを作って開くだけなら `openHtmlTopic` */
  open?: typeof openHtml;
}

/** スライド表示で開く：`#article.htmlpage.deck` が見え、現在のスライドが 1 になるまで */
export async function openDeck(
  page: Page,
  app: RikaiApp,
  html: string,
  { slug, title, n, open = openHtml }: OpenDeckOptions = {},
): Promise<void> {
  await open(page, app, html, slug, title);
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(n === undefined ? /^1 \/ \d+$/ : `1 / ${n}`);
}

/** 枠・舞台・解説欄などの位置・大きさが、窓に合わせて落ち着くまで：それぞれが、続けて 3 回の描画で同じ（`stableBox`）。無いものは、見ない。固定の秒数では待たない */
export async function settleBoxes(...locs: Locator[]): Promise<void> {
  for (const loc of locs) if ((await loc.count()) > 0) await stableBox(loc);
}

/**
 * 偽の時計（`page.clock`）を進めたあと、その間に起きた状態の変化が、画面に描かれるまで進める（React の描き直しは、次のタスク：進めた直後に測ると、「何も起きていない」ように見える）。
 * `MessageChannel` の 1 往復：描き直しの予約（同じ種類のタスク）より後ろに並ぶので、予約が済んでから戻る
 */
export const flushRender = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => resolve();
        ch.port2.postMessage(0);
      }),
  );

/** 左の一覧で `n` 枚目へ：位置が変わり、現在のスライドの印が付き、枠の位置・大きさが落ち着くまで。`total` があれば、「n / total」と完全に一致するまで */
export async function goTo(page: Page, n: number, total?: number): Promise<void> {
  await card(page, n).click();
  await expect(count(page)).toHaveText(total === undefined ? new RegExp(`^${n} / \\d+$`) : `${n} / ${total}`);
  await expect(innerFrame(page).locator('section.slide[data-rk-cur]')).toHaveCount(1);
  await stableBox(articleFrame(page));
}

/**
 * 2 つの PNG（同じ大きさに切り揃える：`inset`＝四辺を除く px）の、「相手に見つからない画素」の割合（両方向の大きい方）。
 * 画素 (x, y) は、相手の (x, y) の周り `reach` px 以内に、色の差が `tol`（0〜255）以下の画素があれば、「見つかった」。
 * 縮小の仕方（枠の拡大・`transform: scale`・`zoom`）の違いで、文字や線が 1〜3px ずれる・縁の濃さが違うのは、見た目の違いではない：これを吸収する。
 * 部品が見えない・位置が大きくずれる・色が違う、は、周りに見つからない画素の塊になる：割合が大きく出る。
 */
export function pngDiff(
  a: Png,
  b: Png,
  tol: number,
  reach: number,
  inset = 0,
): { ratio: number; w: number; h: number } {
  const w = Math.min(a.width, b.width) - inset * 2;
  const h = Math.min(a.height, b.height) - inset * 2;
  const near = (p: [number, number, number], q: [number, number, number]): boolean =>
    Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol && Math.abs(p[2] - q[2]) <= tol;
  const lost = (from: Png, to: Png): number => {
    let bad = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = from.pixel(x + inset, y + inset);
        let found = near(p, to.pixel(x + inset, y + inset));
        for (let dy = -reach; dy <= reach && !found; dy++)
          for (let dx = -reach; dx <= reach && !found; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            found = near(p, to.pixel(xx + inset, yy + inset));
          }
        if (!found) bad++;
      }
    return bad / (w * h);
  };
  return { ratio: Math.max(lost(a, b), lost(b, a)), w, h };
}

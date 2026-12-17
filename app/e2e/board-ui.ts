// ボード（F78）の e2e 共通の道具：作り物の画面の画像（Node で書き出す PNG：番号・色・版つき）・ボードを作る（`new --board` → 画像を置く → `apply`）・開く・要素の取り方・画像の版を新しくする。
// 画像・文は、作り物。画面の位置・大きさを測る `box` は、`ui.ts` のもの（見えるまで待つ）を使う。
import type { Locator, Page } from '@playwright/test';
import { expect, type Json, type RikaiApp } from './fixtures';
import { encodePng } from './samples';
import { stable } from './ui';

export const SLUG = 'bd';
export const TITLE = 'アプリの初回オンボーディング';

// ---- 作り物の画像 ----

type Rgb = [number, number, number];
class Canvas {
  readonly data: Buffer;
  constructor(
    readonly w: number,
    readonly h: number,
    bg: Rgb,
  ) {
    this.data = Buffer.alloc(w * h * 3);
    this.rect(0, 0, w, h, bg);
  }
  rect(x: number, y: number, w: number, h: number, c: Rgb): void {
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++)
      for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) this.data.set(c, (j * this.w + i) * 3);
  }
  /** 角を丸めた四角（角の半径 `r`） */
  rrect(x: number, y: number, w: number, h: number, r: number, c: Rgb): void {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) {
        const cx = i < x + r ? x + r : i >= x + w - r ? x + w - r - 1 : i;
        const cy = j < y + r ? y + r : j >= y + h - r ? y + h - r - 1 : j;
        if ((i - cx) ** 2 + (j - cy) ** 2 <= r * r && i >= 0 && j >= 0 && i < this.w && j < this.h)
          this.data.set(c, (j * this.w + i) * 3);
      }
  }
  png(): Buffer {
    const stride = this.w * 3;
    const raw = Buffer.alloc((stride + 1) * this.h);
    for (let y = 0; y < this.h; y++) this.data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    return encodePng(this.w, this.h, raw);
  }
}

/** 3×5 の数字（`digit` の `#` が画素） */
const DIGITS: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};

const PALETTE: Rgb[] = [
  [219, 234, 254],
  [254, 243, 199],
  [220, 252, 231],
  [252, 231, 243],
  [233, 213, 255],
  [254, 215, 170],
  [207, 250, 254],
  [226, 232, 240],
];

export interface ScreenOpts {
  w?: number;
  h?: number;
  /** 画像の版：2 以降は、ボタンの色と帯が違う（見分けられる） */
  variant?: number;
  /** 暗い地 */
  dark?: boolean;
}

/** 作り物の「スマホの画面」：地・端末の枠・画面・見出しの帯・大きな番号・ボタン。`n`＝フレームの番号（画像の中に、番号が見える） */
export function screenPng(n: number, { w = 800, h = 600, variant = 1, dark = false }: ScreenOpts = {}): Buffer {
  const bg: Rgb = dark ? [24, 24, 32] : (PALETTE[(n - 1) % PALETTE.length] as Rgb);
  const c = new Canvas(w, h, bg);
  const pw = Math.round(h * 0.5);
  const px = Math.round((w - pw) / 2);
  const py = Math.round(h * 0.06);
  const ph = Math.round(h * 0.88);
  c.rrect(px, py, pw, ph, Math.round(pw * 0.12), [30, 30, 36]);
  c.rrect(px + 6, py + 6, pw - 12, ph - 12, Math.round(pw * 0.1), dark ? [40, 44, 60] : [255, 255, 255]);
  c.rect(px + 24, py + 36, pw - 48, 18, [37, 99, 235]); // 見出しの帯
  const scale = Math.max(4, Math.round(h / 40));
  const digits = String(n).split('');
  const dw = (3 * scale + scale) * digits.length - scale;
  digits.forEach((d, k) => {
    const rows = DIGITS[d] ?? [];
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < 3; rx++)
        if (row[rx] === '#')
          c.rect(
            px + Math.round((pw - dw) / 2) + k * 4 * scale + rx * scale,
            py + Math.round(ph * 0.3) + ry * scale,
            scale,
            scale,
            dark ? [250, 250, 250] : [24, 24, 27],
          );
    });
  });
  // ボタン：版 1 は青・版 2 以降は緑（もう 1 つ、細い帯）
  const btn: Rgb = variant > 1 ? [22, 163, 74] : [37, 99, 235];
  c.rrect(px + 24, py + ph - 90, pw - 48, 44, 10, btn);
  if (variant > 1) c.rect(px + 24, py + ph - 130, pw - 48, 14, [250, 204, 21]);
  return c.png();
}

// ---- ボード ----

export interface FrameSpec {
  id: string;
  title: string;
  caption?: string;
  note?: string;
  change?: string;
  /** 画像の名前（既定：`onb-<id>.png`） */
  image?: string;
}

/** モックと同じ、8 つのフレーム（作り物の、アプリの初回オンボーディング） */
export const FRAMES: FrameSpec[] = [
  {
    id: 'splash',
    title: 'スプラッシュ',
    caption: 'アプリを初めて開く。ロゴだけを 1.2 秒見せて、自動で次へ。',
    note: '音：なし／起動の「ポン」を検討',
  },
  {
    id: 'account',
    title: 'アカウント作成',
    caption: 'メールとパスワードを入れる。下に「Apple で続ける」「Google で続ける」。',
  },
  {
    id: 'notify',
    title: '通知の許可',
    caption: 'OS の許可ダイアログ。許可するかどうかを、その場で決める。',
    note: 'メモ：許可率が低いと、翌朝のお知らせが届かない',
  },
  { id: 'home', title: '空のホーム', caption: 'タスクが 0 件のホーム。右下の＋から、最初の 1 件を作るよう促す。' },
  {
    id: 'task',
    title: '最初のタスク',
    caption: '「牛乳を買う」を入力して、日付を「明日」にして保存する。',
    note: '音：保存で、軽い「カチッ」',
  },
  {
    id: 'done',
    title: '完了のごほうび',
    caption: 'タスクにチェックを入れる。紙吹雪と、「最初のタスクを完了！」の帯。',
    note: '音：完了のチャイム（0.5 秒）／触覚：軽く 1 回',
  },
  { id: 'lock', title: 'ロック画面の通知', caption: '翌朝の通知。タスク名と期限が、ロック画面に出る。' },
  { id: 'settings', title: '設定', caption: '通知の時刻・ダークモード・アカウント。' },
];

export const imageOf = (f: FrameSpec): string => f.image ?? `onb-${f.id}.png`;

/** AI が書く Board JSON（`apply` の `revisions[].board`・`new --board` の標準入力） */
export const boardJson = (frames: readonly FrameSpec[], aspect = '4:3') => ({
  aspect,
  frames: frames.map((f) => ({
    id: f.id,
    image: imageOf(f),
    title: f.title,
    ...(f.caption ? { caption: f.caption } : {}),
    ...(f.note ? { note: f.note } : {}),
    ...(f.change ? { change: f.change } : {}),
  })),
});

export interface MakeBoardOptions {
  slug?: string;
  title?: string;
  frames?: readonly FrameSpec[];
  aspect?: string;
  /** フレームごとの画像（なければ、`screenPng` の、フレームの位置の番号の画像）。名前 → 中身 */
  images?: Record<string, Buffer>;
  /** 画像を置いたあとの `apply`（asset を付けた版）をしない：`new --board` のままの v1 だけ（画像がまだない） */
  skipApply?: boolean;
}

/** ボードのトピックを作る：`new --board`（画像はまだない）→ `assets/` に画像を置く → `apply`（画像を検査して、`asset` を付けた版 v2）。最新版は v2 */
export async function makeBoard(
  app: RikaiApp,
  {
    slug = SLUG,
    title = TITLE,
    frames = FRAMES,
    aspect = '4:3',
    images = {},
    skipApply = false,
  }: MakeBoardOptions = {},
): Promise<void> {
  const board = boardJson(frames, aspect);
  const made = await app.cli(['new', slug, '--board', '--title', title], JSON.stringify(board));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  if (skipApply) return;
  frames.forEach((f, i) => {
    app.writeAsset(imageOf(f), images[imageOf(f)] ?? screenPng(i + 1), slug);
  });
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: slug });
}

/** あるフレームの画像を、新しい名前の画像に替えた版を出す（`id` は同じまま・`change` つき）。`frames` は、直したあとの全体 */
export async function reviseImage(
  app: RikaiApp,
  frames: readonly FrameSpec[],
  id: string,
  to: { image: string; data: Buffer; change?: string },
  { slug = SLUG, aspect = '4:3' }: { slug?: string; aspect?: string } = {},
): Promise<FrameSpec[]> {
  const next = frames.map((f) =>
    f.id === id ? { ...f, image: to.image, ...(to.change ? { change: to.change } : {}) } : f,
  );
  app.writeAsset(to.image, to.data, slug);
  await app.apply({ revisions: [{ page: 'root', board: boardJson(next, aspect) }] }, { topic: slug });
  return next;
}

/** `notify` の画像を替えた版（v2 の画像）：`makeWithV2` が出す */
export const NOTIFY_V2 = {
  image: 'onb-notify-v2.png',
  data: screenPng(3, { variant: 2 }),
  change: 'OS の許可を出す前に、理由を見せる画面を 1 枚はさみました。',
};

/** 8 フレーム・画像の版が 2 つのフレーム（`notify`）つきのボード（最新版は v3） */
export async function makeWithV2(app: RikaiApp): Promise<FrameSpec[]> {
  await makeBoard(app);
  return reviseImage(app, FRAMES, 'notify', NOTIFY_V2);
}

export interface OpenBoardOptions {
  slug?: string;
  title?: string;
  /** 開く場所（既定は、そのトピックの `root`） */
  hash?: string;
}
/** ボードのページを開く：題が出て、ボードが描かれるまで待つ。動きを減らす（選んだ直後の値が、途中にならない） */
export async function openBoard(
  page: Page,
  { slug = SLUG, title = TITLE, hash = `#/${slug}/root` }: OpenBoardOptions = {},
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('#top-title')).toHaveText(title);
  await expect(page.locator('#article.board .bd-top')).toBeVisible();
}

// ---- 要素 ----

export const viewBtn = (page: Page, v: 'grid' | 'strip' | 'draw' | 'compare'): Locator =>
  page.locator(`#article.board .bd-seg [data-view="${v}"]`);
export const cardOf = (page: Page, id: string): Locator => page.locator(`#article li.bd-card[data-frame="${id}"]`);
export const listOf = (page: Page, id: string): Locator => page.locator(`nav.bd-list [data-frame="${id}"]`);
export const filmOf = (page: Page, id: string): Locator => page.locator(`#article nav.bd-film [data-frame="${id}"]`);
export const world = (page: Page): Locator => page.locator('#article .bd-world').first();
export const vp = (page: Page): Locator => page.locator('#article .bd-vp');
export const pctOf = async (page: Page): Promise<number> =>
  Number.parseInt((await page.locator('#article .bd-pct').textContent()) ?? '0', 10);
export const posText = (page: Page): Locator => page.locator('#article .bd-pos');
export const worldTransform = (page: Page): Promise<string> =>
  world(page).evaluate((e) => (e as HTMLElement).style.transform);

// ---- 書き込み（F79：描く view） ----

export const tool = (page: Page, t: string): Locator => page.locator(`[data-bd-tools] [data-tool="${t}"]`);
export const popup = (page: Page): Locator => page.locator('.max-pop-composer [data-bd-mcomp]');

export interface Pt {
  x: number;
  y: number;
}

/** 画像（世界）の箱の、比率 `(fx, fy)` の、画面の座標 */
export async function at(page: Page, fx: number, fy: number): Promise<Pt> {
  const r = await stable(
    async () => (await world(page).boundingBox()) as { x: number; y: number; width: number; height: number },
  );
  return { x: r.x + fx * r.width, y: r.y + fy * r.height };
}

/** 書き込みを開く：フレーム `id` を選んで、書き込みの view へ（カードのダブルクリック） */
export async function openDraw(page: Page, id: string): Promise<void> {
  await cardOf(page, id).locator('.bd-card-main').dblclick();
  await expect(viewBtn(page, 'draw')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bd-tools]')).toBeVisible();
  await expect(page.locator('#article .bd-vp')).toBeVisible();
}

export interface ThreadJson {
  id: string;
  origin: string;
  messages: { text: string; sent?: boolean }[];
  anchor?: { board?: { frame: { id: string; image: string }; marks?: Json[] } };
}

/** サーバーに保存してあるスレッド（画面の操作が、実際に保存した結果） */
export async function threadsOf(page: Page, app: RikaiApp): Promise<ThreadJson[]> {
  const r = await page.request.get(`${app.origin}/api/topic/${SLUG}`);
  expect(r.status()).toBe(200);
  return ((await r.json()) as { threads: ThreadJson[] }).threads;
}

/** 送る画像（PNG）の、画素を測る：画面の中で、アセットを読み込んで、比率の位置の色を返す */
export async function pixelsOf(page: Page, app: RikaiApp, name: string, pts: [number, number][]): Promise<number[][]> {
  return page.evaluate(
    async ({ url, pts }) => {
      const res = await fetch(url);
      const bmp = await createImageBitmap(await res.blob());
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bmp, 0, 0);
      return pts.map(([fx, fy]) => [
        ...ctx.getImageData(Math.round(fx * (bmp.width - 1)), Math.round(fy * (bmp.height - 1)), 1, 1).data,
      ]);
    },
    { url: `${app.origin}/asset/${SLUG}/${name}`, pts },
  );
}

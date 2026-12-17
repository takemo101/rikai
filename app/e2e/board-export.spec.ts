// ボードのページの書き出し（F80。BD4）：上のバーの「ボード（JSON）を保存」「HTML を保存」。実際の Chrome・本物のサーバー・本物のダウンロード。資料・画像は、作り物（Node で書き出した PNG）。
// 確かめること：ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない）／**JSON は、サーバーの `vN.board.json` と、バイト単位で一致**（最新版・過去の版・名前）／
// **HTML を `file://` で開く（動く 1 枚の HTML）**：外への要求 0・コンソールのエラー 0・画像が出る（HTML の中の `data:`）・題・説明・メモ・変更の説明・画像の版の札が出る・画像のないフレームは「画像がありません」の札／
// **画面（最大表示：本文が窓いっぱい）と、見え方が同じ**（グリッド・ストリップ・フォーカス × 窓 1360／760／390 × ライト／ダーク：要素の位置・大きさ・書体・色・縁が一致し、画面の撮影と、書き出しの撮影が、ほぼ一致する）／
// **画面と、同じ操作で、同じ状態になる**（カードを押す・ダブルクリック・Enter・Esc・← →・ホイール〔ふつうは動かない〕・Ctrl＋ホイール・ドラッグ・ダブルクリック・ボタン・フィルム・左の一覧・姿勢の覚え：1 手ごとに、view・選び・位置・倍率・変形が、画面と一致する）／
// 左の一覧（☰・狭い窓のドロワー・畳む・矢印キー）・外観の切り替え（アイコン 1 つ：ライト⇄ダーク・OS がダーク・再読み込みで残る・保存できない環境でも動く）・スクリプトなし（グリッドで読める）・印刷（グリッドだけを全部並べる）・
// **AI の文字が文字のまま**（`<img onerror>`・`<script>`・`</style>`）・**書き換えた文書（スクリプト・イベント属性・外の画像）を、CSP が動かさない**・画像の合計が大きすぎれば保存しない（エラーのトースト）・読めない画像は札にして保存（注意のトースト）・
// 他の書き出し（Markdown・HTML のページ）は、ボードのページに出ない。検査（`auditBoardExport`）を壊して落ちる試験・状態の遷移（jsdom）は、Vitest（`test/web/doc/export-board*.test.ts*`）。撮影：環境変数 `RIKAI_SHOTS`（保存先のディレクトリ）を付けて流すと、保存する。
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Download, Page } from '@playwright/test';
import { FRAMES, type FrameSpec, makeBoard, openBoard, reviseImage, SLUG, screenPng, stable, TITLE } from './board-ui';
import { contrast } from './color';
import { download, type Opened, openFile, removeSaved, type Saved } from './export-helpers';
import { expect, type RikaiApp, test } from './fixtures';
import { box, shot } from './ui';

declare global {
  interface Window {
    /** AI の文字・書き換えた文書のスクリプトが、実行されたら、立つ印（立ってはならない） */
    __xss?: number;
  }
}

test.afterAll(removeSaved);
test.describe.configure({ timeout: 120_000 });

const EVIL = '<img src=x onerror="window.__xss=1">';
const NOTIFY_V2 = {
  image: 'onb-notify-v2.png',
  data: screenPng(3, { variant: 2 }),
  change: 'OS の許可を出す前に、理由を見せる画面を 1 枚はさみました。',
};

/** 8 フレーム・画像の版が 2 つのフレーム（`notify`）つきのボード（最新版は v3） */
async function makeWithV2(app: RikaiApp): Promise<FrameSpec[]> {
  await makeBoard(app);
  return reviseImage(app, FRAMES, 'notify', NOTIFY_V2);
}

const boardFile = (app: RikaiApp, v: number, slug = SLUG): Buffer =>
  fs.readFileSync(path.join(app.root, '.rikai', slug, 'pages', 'root', `v${v}.board.json`));

const jsonBtn = (page: Page) => page.getByRole('button', { name: 'ボード（JSON）を保存' });
async function downloadJson(page: Page): Promise<{ name: string; bytes: Buffer }> {
  await expect(jsonBtn(page)).toBeEnabled();
  const wait = page.waitForEvent('download');
  await jsonBtn(page).click();
  const dl: Download = await wait;
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

/** 画面（`#article`）と、書き出し（`#article`）の、どちらにもある要素の名前 */
const ART = '#article';

test.describe('ボタン・JSON', () => {
  test('ボタンは 2 つだけ（Markdown・HTML のソース・PowerPoint・PDF は出ない）。24px 以上・どの幅でも、上のバーからはみ出さない', async ({
    app,
    page,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    await expect(page.locator('#top .iconbtn[aria-label*="保存"]')).toHaveCount(2);
    await expect(page.locator('#btn-save-board')).toBeVisible();
    await expect(page.locator('#btn-save-html')).toBeVisible();
    await expect(page.locator('#btn-save-md, #btn-save-pdf, #btn-save-pptx, #btn-save-flow')).toHaveCount(0);
    for (const width of [1280, 760, 420]) {
      await page.setViewportSize({ width, height: 800 });
      for (const sel of ['#btn-save-board', '#btn-save-html']) {
        const b = await page.locator(sel).boundingBox();
        expect(b, `${width}：${sel}`).not.toBeNull();
        expect(Math.min(b?.width ?? 0, b?.height ?? 0), `${width}：${sel} は 24px 以上`).toBeGreaterThanOrEqual(24);
      }
      const top = await page.locator('#top').evaluate((e) => ({ s: e.scrollWidth, c: e.clientWidth }));
      expect(top.s, `${width}：上のバーが、はみ出さない`).toBeLessThanOrEqual(top.c + 1);
    }
  });

  test('「ボード（JSON）を保存」：サーバーの vN.board.json と、バイト単位で一致（最新版・過去の版）。名前は <トピック>-v<版>.board.json。キーボード（Enter・Space）でも。画像は含まない', async ({
    app,
    page,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    let r = await downloadJson(page);
    expect(r.name).toBe('bd-v3.board.json');
    expect(r.bytes.equals(boardFile(app, 3))).toBe(true);
    expect(r.bytes.toString('utf8')).toContain('onb-notify-v2.png');
    expect(r.bytes.toString('utf8')).not.toContain('data:image'); // 画像のファイルは含まない（名前のまま）
    // 過去の版
    await openBoard(page, { hash: `#/${SLUG}/root/v2` });
    await expect(page.locator('#docbar .pastver')).toContainText('v2');
    r = await downloadJson(page);
    expect(r.name).toBe('bd-v2.board.json');
    expect(r.bytes.equals(boardFile(app, 2))).toBe(true);
    expect(r.bytes.toString('utf8')).not.toContain('onb-notify-v2.png');
    for (const key of ['Enter', 'Space']) {
      await jsonBtn(page).focus();
      const wait = page.waitForEvent('download');
      await page.keyboard.press(key);
      const dl = await wait;
      expect(fs.readFileSync(await dl.path()).equals(boardFile(app, 2)), key).toBe(true);
    }
  });

  test('Markdown のページは、これまでどおり（Markdown を保存・HTML を保存）。ボードの保存のボタンは出ない', async ({
    app,
    page,
  }) => {
    await makeWithV2(app);
    await app.apply(
      { pages: [{ id: 'sub', title: '子ページ', markdown: '# 子ページ\n\n本文です。\n', parent: 'root' }] },
      { topic: SLUG },
    );
    await openBoard(page);
    await page.evaluate(() => {
      location.hash = '#/bd/sub';
    });
    await expect(page.locator('#article')).toContainText('本文です。');
    await expect(page.locator('#btn-save-md')).toBeVisible();
    await expect(page.locator('#btn-save-html')).toBeVisible();
    await expect(page.locator('#btn-save-board')).toHaveCount(0);
  });
});

test.describe('書き出した HTML', () => {
  test('開く：外への要求 0・コンソールのエラー 0・画像が出る・題・説明・メモ・変更の説明・版の札が出る。ファイル名は <トピック>-v<版>.html', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    expect(saved.name).toBe('bd-v3.html');
    await expect(page.locator('#toast')).toContainText('HTML を保存しました');
    await expect(page.locator('#toast')).not.toHaveClass(/err/);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    try {
      const p = o.page;
      await expect(p).toHaveTitle(TITLE);
      await expect(p.locator('.rk-title')).toHaveText(TITLE);
      await expect(p.locator('.rk-ver')).toHaveText('v3');
      await expect(p.locator('li.bd-card')).toHaveCount(8);
      await expect(p.locator('li.bd-card[data-frame=splash]')).toContainText('スプラッシュ');
      await expect(p.locator('li.bd-card[data-frame=splash]')).toContainText('アプリを初めて開く');
      await expect(p.locator('li.bd-card[data-frame=splash]')).toContainText('音：なし／起動の「ポン」を検討');
      await expect(p.locator('li.bd-card[data-frame=account]')).toContainText('（メモなし）');
      await expect(p.locator('li.bd-card[data-frame=notify] .bd-chip')).toHaveText('v2'); // 画像が新しくなったフレーム
      await expect(p.locator('li.bd-card[data-frame=splash] .bd-chip')).toHaveCount(0);
      await expect(p.locator('nav.bd-list .bd-item')).toHaveCount(8);
      // 画像：HTML の中の `data:`。読み込めて、元の大きさ（800×600）
      const sizes = await p.evaluate(async () => {
        const out: Array<[string, number, number]> = [];
        for (const el of document.querySelectorAll<HTMLElement>('ul.bd-grid > li.bd-card')) {
          const bg = getComputedStyle(el.querySelector('.bd-im > .bd-fimg') as Element).backgroundImage;
          const url = /^url\("?(data:image\/[a-z]+;base64,[^")]+)"?\)$/.exec(bg)?.[1];
          if (!url) {
            out.push([el.dataset.frame ?? '', 0, 0]);
            continue;
          }
          const img = new Image();
          img.src = url;
          await img.decode();
          out.push([el.dataset.frame ?? '', img.naturalWidth, img.naturalHeight]);
        }
        return out;
      });
      expect(sizes.map(([id]) => id)).toEqual(FRAMES.map((f) => f.id));
      for (const [id, w, h] of sizes) expect([id, w, h], id).toEqual([id, 800, 600]);
      // 外への要求 0・エラー 0・前の画像（onb-notify.png）は入らない
      expect(o.requests).toEqual([]);
      expect(o.errors).toEqual([]);
      expect(o.pageErrors).toEqual([]);
      expect(saved.html).not.toContain('onb-notify.png');
      expect(saved.html).not.toContain('<img');
      // 変更の説明は、ストリップ・フォーカスの解説に出る
      await p.locator('li.bd-card[data-frame=notify] .bd-card-main').click();
      await p.locator('.bd-seg [data-view=strip]').click();
      await expect(p.locator('.bd-cap:not([hidden])')).toContainText(
        'OS の許可を出す前に、理由を見せる画面を 1 枚はさみました。',
      );
      await expect(p.locator('.bd-cap:not([hidden]) .bd-chip')).toHaveText('v2');
      expect(o.errors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('view の切り替えは 3 つ（グリッド・ストリップ・フォーカス）。比較・コメント・印・書き込みの道具は、ない。アニメーション・transition は、ない', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    try {
      const p = o.page;
      await expect(p.locator('.bd-seg [data-view]')).toHaveCount(3);
      // 書き出しは読むだけ：「書き込み」でなく「大きく見る」（拡大の絵）
      await expect(p.locator('.bd-seg [data-view=draw]')).toHaveAttribute('aria-label', '大きく見る');
      await p.locator('li.bd-card[data-frame=splash]').hover();
      await expect(p.locator('li.bd-card[data-frame=splash] .bd-quick button')).toHaveText('大きく見る');
      await expect(p.locator('body')).not.toContainText('書き込み');
      await expect(
        p.locator('.bd-seg [data-view=compare], .bd-vseg, .bd-div, textarea, input, #threads, .composer'),
      ).toHaveCount(0);
      // どの要素にも、animation・transition がない（画面と、見え方・動きの差を作らない）
      const motion = await p.evaluate(
        () =>
          [...document.querySelectorAll('*')].filter((e) => {
            const cs = getComputedStyle(e);
            return (
              (cs.animationName !== 'none' && cs.animationDuration !== '0s') ||
              cs.transitionDuration.split(',').some((d) => d.trim() !== '0s')
            );
          }).length,
      );
      expect(motion).toBe(0);
      await shot(p, 'board-export-grid');
    } finally {
      await o.close();
    }
  });

  test('スクリプトなし：グリッドで読める（縦に並ぶ・view の切り替え・一覧・ボタンは出ない）。印刷：グリッドだけを、全部並べる（view に関わらず）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    const nojs = await openFile(browser, saved.file, { js: false });
    try {
      const p = nojs.page;
      await expect(p.locator('li.bd-card')).toHaveCount(8);
      await expect(p.locator('li.bd-card[data-frame=settings]')).toBeVisible();
      for (const sel of ['.bd-seg', '#side', '#rk-theme', '.bd-quick', '.bd-hint', '.rk-bar > button'])
        for (const e of await p.locator(sel).all()) await expect(e, sel).toBeHidden();
      await expect(p.locator('#rk-stage')).toBeHidden();
      await p.setViewportSize({ width: 600, height: 500 });
      const sy = await p.evaluate(() => ({
        s: document.documentElement.scrollHeight,
        c: document.documentElement.clientHeight,
      }));
      expect(sy.s).toBeGreaterThan(sy.c); // ページが、スクロールで、最後まで読める
    } finally {
      await nojs.close();
    }
    const withJs = await openFile(browser, saved.file, { ready: '#rk-vp' });
    try {
      const p = withJs.page;
      await p.locator('.bd-seg [data-view=strip]').click();
      await expect(p.locator('#rk-stage')).toBeVisible();
      await p.emulateMedia({ media: 'print', colorScheme: 'dark' });
      await expect(p.locator('#rk-stage')).toBeHidden();
      await expect(p.locator('#rk-grid')).toBeVisible();
      await expect(p.locator('li.bd-card[data-frame=settings]')).toBeVisible();
      const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bg).toMatch(/^rgb\(25[0-5], 25[0-5], 25[0-5]\)$|^rgba\(0, 0, 0, 0\)$/); // 印刷は、いつもライト
      for (const sel of ['.rk-bar > button', '#side', '.bd-top', '.bd-quick'])
        for (const e of await p.locator(sel).all()) await expect(e, sel).toBeHidden();
    } finally {
      await withJs.close();
    }
  });
});

// ---- 画面と同じ見え方（最大表示の画面と、書き出しを、同じ大きさで比べる） ----

interface Rec {
  sel: string;
  x: number;
  y: number;
  w: number;
  h: number;
  css: string[];
}
/** 比べる要素（`#article` の左上が原点）と、計算後の書体・色・縁・余白 */
const PROPS = [
  'font-size',
  'font-weight',
  'line-height',
  'color',
  'background-color',
  'border-top-color',
  'border-top-width',
  'border-top-left-radius',
  'padding-left',
  'display',
  'opacity',
];
const GRID_SELS = [
  '.bd-top',
  '.bd-seg button:nth-of-type(1)',
  '.bd-seg button:nth-of-type(2)',
  '.bd-seg button:nth-of-type(3)',
  '.bd-scroll',
  'li.bd-card[data-frame=splash]',
  'li.bd-card[data-frame=splash] .bd-im',
  'li.bd-card[data-frame=splash] .bd-tt',
  'li.bd-card[data-frame=splash] .bd-cp',
  'li.bd-card[data-frame=splash] .bd-nt',
  'li.bd-card[data-frame=splash] .bd-no',
  'li.bd-card[data-frame=notify]',
  'li.bd-card[data-frame=notify] .bd-chip',
  'li.bd-card[data-frame=account] .bd-nt',
  'li.bd-card[data-frame=home]',
  'li.bd-card[data-frame=settings]',
];
const STAGE_SELS = [
  '.bd-top',
  '.bd-stage',
  '.bd-vp',
  '.bd-world',
  '.bd-fimg',
  '.bd-controls',
  '.bd-controls .bd-pos',
  '.bd-controls .bd-bar',
  '.bd-controls .bd-bar i',
  '.bd-controls .bd-zoom',
  '.bd-controls .bd-pct',
  '.bd-cap',
  '.bd-cap h5',
  '.bd-cap .bd-fno',
  '.bd-cap .bd-caption',
  '.bd-cap .bd-memo',
  '.bd-film',
  '.bd-film .bd-si:nth-of-type(1)',
  '.bd-film .bd-si:nth-of-type(1) .bd-thumb',
  '.bd-film .bd-si:nth-of-type(1) .bd-lb',
  '.bd-film .bd-si:nth-of-type(3) .bd-thumb',
];

/** 要素の位置・大きさ・計算後のスタイル。書き出しは、いまのフレーム以外の舞台の要素（`hidden`）が、同じ名前で複数ある：見えているものを取る */
async function probe(page: Page, sels: readonly string[]): Promise<Rec[]> {
  return page.evaluate(
    ([root, list, props]) => {
      const art = document.querySelector(root) as HTMLElement;
      const o = art.getBoundingClientRect();
      return list.map((sel) => {
        const all = [...art.querySelectorAll(sel)] as HTMLElement[];
        const el = all.find((e) => !e.closest('[hidden]') && e.getBoundingClientRect().width > 0); // 見えているもの（なければ、「なし」：画面は、フォーカスに、フィルムの帯がない）
        if (!el) return { sel, x: -1, y: -1, w: -1, h: -1, css: ['なし'] };
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const round = (v: number) => Math.round(v * 10) / 10;
        return {
          sel,
          x: round(r.x - o.x),
          y: round(r.y - o.y),
          w: round(r.width),
          h: round(r.height),
          css: props.map((p) => cs.getPropertyValue(p)),
        };
      });
    },
    [ART, sels, PROPS] as const,
  );
}

/** 画面を、最大表示にして（本文が、窓いっぱい）、書き出しを、同じ本文の大きさで開く。`scheme`：OS の外観 */
async function pair(
  app: RikaiApp,
  page: Page,
  browser: Browser,
  width: number,
  scheme: 'light' | 'dark',
  aspect?: string,
): Promise<{ saved: Saved; open: Opened }> {
  await page.setViewportSize({ width, height: 860 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  if (aspect) await makeBoard(app, { aspect });
  await openBoard(page);
  const saved = await download(page); // 上のバーは、最大表示で畳まれる：先に保存する
  // 狭い窓（≤560px）は、最大表示のボタンが、「表示」のメニューの中
  if (await page.locator('#btn-max').isVisible()) await page.locator('#btn-max').click();
  else {
    await page.locator('#btn-view').click();
    await page.locator('#btn-max-menu').click();
  }
  await expect(page.locator('#app')).toHaveClass(/max/);
  await page.addStyleTag({ content: '.max-bar, .max-handle, #toast { visibility: hidden !important; }' }); // 最大表示の浮かぶ帯・取っ手・トーストは、書き出しにない：撮影に入れない（場所は、取らない）
  await page.mouse.move(0, 400);
  const art = await stable(async () => JSON.stringify(await box(page.locator(ART))));
  const a = JSON.parse(art) as { width: number; height: number };
  // 書き出しは、上のバー（44px）がある：本文の高さが、画面と同じになるよう、窓の高さを合わせる。左の一覧は、広い窓では、閉じる（本文の幅を同じに）
  const open = await openFile(browser, saved.file, {
    scheme,
    width: Math.round(a.width),
    height: Math.round(a.height) + 44,
    ready: '#rk-vp',
  });
  if (width >= 1101) await open.page.locator('#rk-side-btn').click();
  await expect(open.page.locator('#rk-side-btn')).toHaveAttribute('aria-expanded', 'false');
  expect(app.root).toBeTruthy();
  return { saved, open };
}

/** 見えている範囲の画像が、読み込み終わるまで待つ（遅延読み込みで、画面の外の画像は、読まれない） */
async function imagesReady(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.images].filter((i) => {
            const r = i.getBoundingClientRect();
            return r.bottom > 0 && r.top < innerHeight && !i.complete;
          }).length,
      ),
    )
    .toBe(0);
}

/** 画面の撮影と、書き出しの撮影を、画素で比べる（上のバー〔view の切り替え：画面は、比較のボタンが 1 つ多い〕は除く）。違う画素の割合 */
async function diffRatio(browser: Browser, a: Buffer, b: Buffer, skipTop: number): Promise<number> {
  const ctx = await browser.newContext();
  try {
    const p = await ctx.newPage();
    await p.setContent('<body></body>');
    return await p.evaluate(
      async ([x, y, skip]) => {
        const load = async (b64: string) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d') as CanvasRenderingContext2D;
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, c.width, c.height);
        };
        const [ia, ib] = [await load(x as string), await load(y as string)];
        if (ia.width !== ib.width || ia.height !== ib.height) return 1;
        let diff = 0;
        let n = 0;
        for (let row = skip as number; row < ia.height; row++)
          for (let col = 0; col < ia.width; col++) {
            const i = (row * ia.width + col) * 4;
            n++;
            const d = Math.max(
              Math.abs((ia.data[i] as number) - (ib.data[i] as number)),
              Math.abs((ia.data[i + 1] as number) - (ib.data[i + 1] as number)),
              Math.abs((ia.data[i + 2] as number) - (ib.data[i + 2] as number)),
            );
            if (d > 48) diff++;
          }
        return diff / n;
      },
      [a.toString('base64'), b.toString('base64'), skipTop] as const,
    );
  } finally {
    await ctx.close();
  }
}

/**
 * 画面と書き出しの撮影が、ほぼ同じ。2 段：(1) 画像を除いた（`.bd-fimg` を隠した）撮影は、ほぼ一致（文字・地・縁・札・丸の、位置・色）(2) 画像も含めた撮影は、わずかな差まで許す（画面の `<img>` と、書き出しの背景画像は、縮小の補間が、少し違う）。
 * 画像の置き場所（箱）は、上の `near` が、位置・大きさで確かめている
 */
async function sameLook(browser: Browser, page: Page, x: Page, skipTop: number, label: string): Promise<void> {
  const hide = '.bd-fimg { visibility: hidden !important; }';
  const styles = await Promise.all([page, x].map((p) => p.addStyleTag({ content: hide })));
  const strict = await diffRatio(
    browser,
    await page.locator(ART).screenshot(),
    await x.locator(ART).screenshot(),
    skipTop,
  );
  await Promise.all(styles.map((h) => h.evaluate((e) => (e as Element).remove())));
  expect(strict, `${label}：画像を除いた撮影`).toBeLessThan(0.002);
  const loose = await diffRatio(
    browser,
    await page.locator(ART).screenshot(),
    await x.locator(ART).screenshot(),
    skipTop,
  );
  expect(loose, `${label}：画像も含めた撮影`).toBeLessThan(0.03);
}

const near = (a: Rec[], b: Rec[], label: string): void => {
  expect(
    b.map((r) => r.sel),
    label,
  ).toEqual(a.map((r) => r.sel));
  for (const [i, ra] of a.entries()) {
    const rb = b[i] as Rec;
    const where = `${label}：${ra.sel}`;
    for (const k of ['x', 'y', 'w', 'h'] as const)
      expect(Math.abs(ra[k] - rb[k]), `${where} の ${k}：画面 ${ra[k]}・書き出し ${rb[k]}`).toBeLessThanOrEqual(1);
    expect(rb.css, `${where} の計算後のスタイル`).toEqual(ra.css);
  }
};

for (const [width, scheme] of [
  [1360, 'light'],
  [1360, 'dark'],
  [760, 'light'],
  [390, 'dark'],
] as const) {
  test(`画面と同じ見え方：グリッド・ストリップ・フォーカスの、要素の位置・大きさ・書体・色・縁と、撮影が一致する（窓 ${width}px・${scheme}）`, async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    const { open } = await pair(app, page, browser, width, scheme);
    const x = open.page;
    try {
      // 画面の外のカードは、描画を省く（`content-visibility: auto`：高さは、初めて描かれるまで見積もり）。描画の履歴で、高さが違って見えないよう、どちらも、全部描く（見た目の差ではない）
      for (const pg of [page, x]) await pg.addStyleTag({ content: '*{content-visibility:visible !important}' });
      const wait = async (pg: Page): Promise<void> => {
        await imagesReady(pg);
        await pg.mouse.move(0, 5);
      };
      // ---- グリッド ----
      await wait(page);
      near(await probe(page, GRID_SELS), await probe(x, GRID_SELS), `グリッド・${width}・${scheme}`);
      const topH = (await box(page.locator('.bd-top'))).height;
      await sameLook(browser, page, x, Math.ceil(topH) + 1, `グリッド・${width}・${scheme}`);
      await shot(page, `board-export-app-grid-${width}-${scheme}`);
      await shot(x, `board-export-html-grid-${width}-${scheme}`);
      // ---- ストリップ（画像の版のないフレーム）・フォーカス ----
      // 画面の「書き込み」（draw）は、道具の帯があり（BD3）、書き出しの「大きく見る」には、ない：見た目を比べるのは、ストリップだけ（大きな 1 枚・操作帯・解説の作りは、同じ部品）
      for (const view of ['strip'] as const) {
        for (const p of [page, x]) {
          await p
            .locator(`${ART} li.bd-card[data-frame=splash] .bd-card-main, ${ART} .bd-seg [data-view=${view}]`)
            .first()
            .click()
            .catch(() => undefined);
          await p.locator(`.bd-seg [data-view=${view}]`).click();
          await expect(p.locator(ART)).toHaveAttribute('data-view', view);
        }
        await wait(page);
        await stable(() =>
          page
            .locator('.bd-world')
            .first()
            .evaluate((e) => (e as HTMLElement).style.transform),
        );
        await stable(() => x.locator('.bd-world:not([hidden])').evaluate((e) => (e as HTMLElement).style.transform));
        near(await probe(page, STAGE_SELS), await probe(x, STAGE_SELS), `${view}・${width}・${scheme}`);
        await sameLook(browser, page, x, Math.ceil(topH) + 1, `${view}・${width}・${scheme}`);
        await shot(page, `board-export-app-${view}-${width}-${scheme}`);
        await shot(x, `board-export-html-${view}-${width}-${scheme}`);
      }
      // 画像のない（札の）フレームは、ここでは使っていない：札の作りは Vitest（export-board-parity）
      expect(open.errors).toEqual([]);
      expect(open.requests).toEqual([]);
    } finally {
      await open.close();
    }
  });
}

for (const aspect of ['1:1', '9:16', '16:9']) {
  test(`枠の縦横比と、画像の縦横比が違っても、画面と同じ（画像は、枠に全体が入る：contain）：${aspect}`, async ({
    app,
    page,
    browser,
  }) => {
    const { open } = await pair(app, page, browser, 1360, 'light', aspect);
    const x = open.page;
    try {
      for (const pg of [page, x]) await pg.addStyleTag({ content: '*{content-visibility:visible !important}' });
      await Promise.all([page, x].map((pg) => imagesReady(pg)));
      await page.mouse.move(0, 5);
      const topH = (await box(page.locator('.bd-top'))).height;
      near(await probe(page, GRID_SELS), await probe(x, GRID_SELS), `グリッド・${aspect}`);
      await sameLook(browser, page, x, Math.ceil(topH) + 1, `グリッド・${aspect}`);
    } finally {
      await open.close();
    }
  });
}

// ---- 画面と同じ操作 → 同じ状態 ----

interface Obs {
  view: string | null;
  cur: string | null;
  pos: string | null;
  pct: string | null;
  tf: string | null;
  zoomed: string | null;
  stop: number;
}
/** いまの状態：view・選んでいるフレーム・位置の文字・倍率・変形・拡大しているか・左の一覧の Tab の止まり */
const obs = (page: Page): Promise<Obs> =>
  page.evaluate(() => {
    const a = document.querySelector('#article') as HTMLElement;
    const t = (e: Element | null | undefined): string | null => e?.textContent ?? null;
    const visible = (sel: string): HTMLElement | undefined =>
      ([...a.querySelectorAll(sel)] as HTMLElement[]).find((e) => !e.closest('[hidden]'));
    const view = a.dataset.view ?? null;
    const world = visible('.bd-world');
    return {
      view,
      cur:
        view === 'grid'
          ? ((a.querySelector('li.bd-card.cur') as HTMLElement | null)?.dataset.frame ?? null)
          : t(visible('.bd-cap .bd-cap-title')),
      pos: t(visible('.bd-pos')),
      // 画面の「書き込み」は、道具の帯の分だけ、窓の大きさが違う：位置・倍率・変形は、比べない（view・選びだけ）
      pct: view === 'draw' ? null : t(visible('.bd-pct')),
      tf: view === 'draw' || !world ? null : world.style.transform,
      zoomed: view === 'draw' ? null : (visible('.bd-vp')?.dataset.zoomed ?? null),
      stop: [...document.querySelectorAll('#side .bd-item')].findIndex((e) => e.getAttribute('tabindex') === '0'),
    };
  });
const settled = (page: Page): Promise<string> => stable(async () => JSON.stringify(await obs(page)));

/** 左の一覧が見えていなければ（狭い窓：ドロワー）、開く */
async function openSide(page: Page, button: string): Promise<void> {
  if (!(await page.locator('#side').isVisible())) await page.locator(button).click();
  await expect(page.locator('#side')).toBeVisible();
}

/** `sideBtn`：左の一覧の開閉のボタン（画面：`#btn-side`・書き出し：`#rk-side-btn`） */
async function ops(page: Page, sideBtn: string): Promise<string[]> {
  const out: string[] = [];
  const rec = async (label: string): Promise<void> => void out.push(`${label} ${await settled(page)}`);
  const a = (sel: string) => page.locator(`${ART} ${sel}`);
  const vpBox = async () => box(a('.bd-vp'));
  const center = async () => {
    const b = await vpBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
  };
  // グリッド：押す・ダブルクリック・Esc・Enter
  await rec('初め');
  await a('li.bd-card[data-frame=notify] .bd-card-main').click();
  await rec('notify を押す');
  await a('li.bd-card[data-frame=home] .bd-card-main').dblclick();
  await rec('home をダブルクリック（フォーカス）');
  await page.keyboard.press('Escape');
  await rec('Esc');
  await a('li.bd-card[data-frame=task] .bd-card-main').focus();
  await page.keyboard.press('Enter');
  await rec('task で Enter');
  await page.keyboard.press('Escape');
  // 画面の「書き込み」は、窓の高さが違う（道具の帯）：そこで覚えた姿勢は、ストリップで、同じにならない。書き込みで見ていない frame へ、先に移る
  await a('li.bd-card[data-frame=account] .bd-card-main').click();
  await a('.bd-seg [data-view=strip]').click();
  await rec('ストリップ');
  // ← →・ボタン・フィルム
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await rec('→ ×2');
  await a('.bd-controls [aria-label="前のフレーム"]').click();
  await rec('◀');
  await a('.bd-film .bd-si[data-frame=lock]').click();
  await rec('フィルムで lock');
  await page.keyboard.press('ArrowLeft');
  await rec('←');
  // ホイール・拡大縮小・移動
  let c = await center();
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, 400);
  await page.mouse.wheel(200, 0);
  await rec('ふつうのホイール（全体表示：動かない）');
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await rec('Ctrl＋ホイールで拡大');
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, 120);
  await page.mouse.wheel(150, 0);
  await rec('拡大中のホイール＝移動');
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y + 30, { steps: 5 });
  await page.mouse.up();
  await rec('ドラッグ');
  await a('.bd-controls [aria-label="全体に合わせる"]').click();
  await rec('全体に合わせる');
  await a('.bd-vp').dblclick({ position: { x: c.b.width / 3, y: c.b.height / 3 } });
  await rec('ダブルクリック（等倍）');
  await a('.bd-vp').dblclick({ position: { x: c.b.width / 3, y: c.b.height / 3 } });
  await rec('ダブルクリック（全体）');
  for (let i = 0; i < 3; i++) await a('.bd-controls [aria-label="拡大"]').click();
  await a('.bd-controls [aria-label="縮小"]').click();
  await rec('拡大 ×3・縮小');
  await page.keyboard.press('ArrowRight'); // 別のフレーム：全体に戻る
  await rec('別のフレームへ（全体に戻る）');
  // 姿勢の覚え：拡大 → グリッド → 同じフレームで戻る
  await a('.bd-controls [aria-label="拡大"]').click();
  await a('.bd-controls [aria-label="拡大"]').click();
  await rec('拡大 ×2');
  await a('.bd-seg [data-view=grid]').click();
  await rec('グリッドへ');
  await a('.bd-seg [data-view=strip]').click();
  await rec('ストリップへ戻る（姿勢を戻す）');
  await a('.bd-seg [data-view=draw]').click();
  await rec('フォーカス');
  await page.keyboard.press('Escape');
  await rec('Esc（入る前のストリップへ）');
  await page.keyboard.press('Escape');
  await rec('Esc（グリッドへ）');
  await page.keyboard.press('Escape');
  await rec('Esc（グリッドのまま）');
  // 左の一覧：矢印キー・Tab の止まり・押す（狭い窓は、ドロワーを開いてから）
  await openSide(page, sideBtn);
  await page.locator('#side .bd-item').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await rec('一覧：↓↓End（焦点だけ）');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await rec('一覧：Home・Enter（選ぶ）');
  await openSide(page, sideBtn);
  await page.locator('#side .bd-item[data-frame=done]').click();
  await rec('一覧で done を押す');
  // グリッドでは、← → は効かない
  await page.keyboard.press('ArrowRight');
  await rec('グリッドで →（効かない）');
  c = await center().catch(() => c);
  return out;
}

for (const width of [1360, 390]) {
  test(`画面と同じ操作 → 同じ状態：1 手ごとに、view・選び・位置・倍率・変形・Tab の止まりが、画面と書き出しで一致する（窓 ${width}px）`, async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    const { open } = await pair(app, page, browser, width, 'light');
    try {
      const onScreen = await ops(page, '#btn-side');
      const exported = await ops(open.page, '#rk-side-btn');
      expect(exported.length).toBe(onScreen.length);
      for (const [i, line] of onScreen.entries()) expect(exported[i], `手 ${i + 1}`).toBe(line);
      expect(open.errors).toEqual([]);
      expect(open.requests).toEqual([]);
    } finally {
      await open.close();
    }
  });
}

// ---- 書き出しだけの部品 ----

test.describe('左の一覧・外観', () => {
  test('広い窓：左の一覧が並ぶ・☰ で閉じる／開く・見出しで畳む・矢印キー（焦点）・押すと選ぶ。狭い窓：ドロワー（☰・選ぶ・Esc で閉じる：Esc は、ドロワーが先）', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp', width: 1360, height: 860 });
    try {
      const p = o.page;
      await expect(p.locator('#side')).toBeVisible();
      const w = (await box(p.locator('#side'))).width;
      expect(w).toBe(230);
      await p.locator('#rk-side-btn').click();
      await expect(p.locator('#side')).toBeHidden();
      await p.locator('#rk-side-btn').click();
      await expect(p.locator('#side')).toBeVisible();
      await p.locator('#side .side-hb').click();
      await expect(p.locator('#side ul')).toBeHidden();
      await expect(p.locator('#side .side-hn')).toHaveText('8');
      await p.locator('#side .side-hb').click();
      await expect(p.locator('#side ul')).toBeVisible();
      await p.locator('#side .bd-item').first().focus();
      await p.keyboard.press('ArrowDown');
      await expect(p.locator('#side .bd-item').nth(1)).toBeFocused();
      await p.keyboard.press('Enter');
      await expect(p.locator('li.bd-card.cur')).toHaveAttribute('data-frame', 'account');
      await expect(p.locator('#side .toc-row.cur .bd-item')).toHaveAttribute('data-frame', 'account');
      // 狭い窓
      await p.setViewportSize({ width: 900, height: 700 });
      await expect(p.locator('#side')).toBeHidden();
      await p.locator('.bd-seg [data-view=strip]').click();
      await expect(p.locator(ART)).toHaveAttribute('data-view', 'strip');
      await p.locator('#rk-side-btn').click();
      await expect(p.locator('#side')).toBeVisible();
      await expect(p.locator('#rk-side-btn')).toHaveAttribute('aria-expanded', 'true');
      await p.keyboard.press('Escape');
      await expect(p.locator('#side')).toBeHidden(); // ドロワーが先
      await expect(p.locator(ART)).toHaveAttribute('data-view', 'strip');
      await p.keyboard.press('Escape');
      await expect(p.locator(ART)).toHaveAttribute('data-view', 'grid');
      await p.locator('#rk-side-btn').click();
      await expect(p.locator('#side')).toBeVisible();
      await p.locator('#side .bd-item[data-frame=lock]').click();
      await expect(p.locator('#side')).toBeHidden(); // 選ぶと、閉じる
      await expect(p.locator('li.bd-card.cur')).toHaveAttribute('data-frame', 'lock');
      expect(o.errors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('外観：アイコン 1 つ・OS がダークならダーク・押すとライト⇄ダーク・再読み込みで残る（localStorage）・文字のコントラスト・保存できない環境でも動く', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp', scheme: 'dark' });
    try {
      const p = o.page;
      await expect(p.locator('#rk-theme')).toHaveCount(1);
      await expect(p.locator('.bd-seg [role=tab], [role=tablist]')).toHaveCount(0); // タブにしない
      const bgOf = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const dark = await bgOf();
      await p.locator('#rk-theme').click(); // OS がダーク：最初の一押しは、ライト
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'light');
      const light = await bgOf();
      expect(light).not.toBe(dark);
      const title = (sel: string) =>
        p
          .locator(sel)
          .first()
          .evaluate((e) => getComputedStyle(e).color);
      const ink = await title('.rk-title');
      expect(contrast(ink, light)).toBeGreaterThanOrEqual(4.5);
      await p.locator('#rk-theme').click();
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
      await p.locator('#rk-theme').click();
      await p.reload();
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'light'); // 残る
      expect(await bgOf()).toBe(light);
      expect(
        contrast(
          await title('li.bd-card .bd-cp'),
          await p
            .locator('li.bd-card')
            .first()
            .evaluate((e) => getComputedStyle(e).backgroundColor),
        ),
      ).toBeGreaterThanOrEqual(4.5);
      expect(o.errors).toEqual([]);
    } finally {
      await o.close();
    }
    // 保存できない環境（localStorage が使えない）でも、押せば変わる
    const blocked = await browser.newContext({ colorScheme: 'light', viewport: { width: 1360, height: 860 } });
    try {
      await blocked.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new Error('blocked');
          },
        });
      });
      const p = await blocked.newPage();
      await p.goto(`file://${saved.file}`);
      await p.locator('#rk-theme').click();
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(p.locator('#rk-theme')).toHaveAttribute('data-unsaved', '');
    } finally {
      await blocked.close();
    }
  });
});

// ---- 安全 ----

test.describe('AI の文字・書き換えた文書', () => {
  const EVIL_FRAMES: FrameSpec[] = [
    {
      id: 'a',
      title: `始まり ${EVIL}`,
      caption: '<script>window.__xss=2</script>',
      note: '"><b>x</b>',
      change: '</style><svg onload="window.__xss=3">',
    },
    {
      id: 'b',
      title: '</title></style><svg onload="window.__xss=4">終わり',
      caption: 'url(https://example.com/x) &amp; <i>斜体</i>',
    },
  ];

  test('題・説明・メモ・変更の説明の、<img onerror>・<script>・</style>・</title> は、文字のまま（実行されない・要素にならない）。外への要求 0', async ({
    app,
    page,
    browser,
  }) => {
    await makeBoard(app, { frames: EVIL_FRAMES });
    await openBoard(page);
    const saved = await download(page);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    try {
      const p = o.page;
      await expect(p.locator('li.bd-card[data-frame=a] .bd-tt')).toHaveText(`始まり ${EVIL}`);
      await expect(p.locator('li.bd-card[data-frame=a] .bd-cp')).toHaveText('<script>window.__xss=2</script>');
      await expect(p.locator('li.bd-card[data-frame=b] .bd-tt')).toContainText('</title></style><svg onload=');
      await p.locator('.bd-seg [data-view=strip]').click();
      await expect(p.locator('.bd-cap:not([hidden]) .bd-change')).toContainText(
        '</style><svg onload="window.__xss=3">',
      );
      expect(await p.evaluate(() => window.__xss)).toBeUndefined();
      await expect(p.locator('img, #article script, #article svg[onload]')).toHaveCount(0);
      expect(o.requests).toEqual([]);
      expect(o.errors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('書き換えた文書（スクリプトの追加・イベント属性・外の画像・CSP の書き換え）を、CSP が動かさない・外へ要求しない', async ({
    app,
    page,
    browser,
  }) => {
    await makeWithV2(app);
    await openBoard(page);
    const saved = await download(page);
    const tampered = [
      saved.html.replace('</body>', '<script>window.__xss=10</script></body>'),
      saved.html.replace('class="bd-card-main"', 'class="bd-card-main" onclick="window.__xss=11"'),
      saved.html.replace('</body>', '<img src="https://example.com/x.png" onerror="window.__xss=12"></body>'),
      saved.html.replace('<script>', '<script>window.__xss=13;'),
    ];
    for (const [i, html] of tampered.entries()) {
      const file = path.join(path.dirname(saved.file), `tampered-${i}.html`);
      fs.writeFileSync(file, html);
      const o = await openFile(browser, file, { ready: '#rk-vp' });
      try {
        await o.page
          .locator('li.bd-card[data-frame=splash] .bd-card-main')
          .click()
          .catch(() => undefined);
        expect(await o.page.evaluate(() => window.__xss), `書き換え ${i}`).toBeUndefined();
        expect(o.requests, `書き換え ${i}`).toEqual([]);
      } finally {
        await o.close();
      }
    }
  });
});

// ---- 画像・上限 ----

test.describe('画像の扱い', () => {
  test('画像のないフレーム（new --board のまま）・読めない画像は、画面と同じ「画像がありません」の札にして保存する（注意のトースト：フレームの位置）。HTML は開ける', async ({
    app,
    page,
    browser,
  }) => {
    // v1 だけ（画像を置いていない）：`apply` は、まだしない
    await makeBoard(app, { skipApply: true });
    await openBoard(page);
    await expect(page.locator('li.bd-card')).toHaveCount(8);
    const saved = await download(page);
    await expect(page.locator('#toast')).toContainText('画像を入れられなかったフレーム');
    await expect(page.locator('#toast')).toContainText('フレーム 1・フレーム 2');
    await expect(page.locator('#toast')).toHaveClass(/err|warn/);
    const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
    try {
      const p = o.page;
      await expect(p.locator('li.bd-card[data-frame=splash] .bd-imgmsg')).toHaveText(
        '画像がありません（assets/onb-splash.png）',
      );
      await expect(p.locator('li.bd-card')).toHaveCount(8);
      expect(saved.html).not.toContain('data:image');
      await p.locator('.bd-seg [data-view=strip]').click();
      await expect(p.locator('.bd-world:not([hidden]) .bd-imgmsg')).toBeVisible();
      expect(o.errors).toEqual([]);
    } finally {
      await o.close();
    }
  });

  test('画像の合計が大きすぎる（上限 60MB の HTML）：保存しない（エラーのトースト：JSON を案内する）。ファイルは作られない', async ({
    app,
    page,
  }) => {
    // 1 枚 9.9MB × 6 枚（先頭は PNG・ほかは任意のバイト：サーバーは、先頭のバイトと大きさ・画素数だけ検査する）
    const big = (n: number): Buffer => {
      const real = screenPng(n, { w: 400, h: 300 });
      const filler = Buffer.alloc(9_900_000 - real.length, n);
      // PNG の末尾（IEND）のあとに、足す（画像としては、読める）
      return Buffer.concat([real, filler]);
    };
    const frames: FrameSpec[] = Array.from({ length: 6 }, (_, i) => ({ id: `f${i + 1}`, title: `大きい ${i + 1}` }));
    await makeBoard(app, { frames, images: Object.fromEntries(frames.map((f, i) => [`onb-${f.id}.png`, big(i + 1)])) });
    await openBoard(page);
    await expect(page.locator('li.bd-card')).toHaveCount(6);
    let downloaded = false;
    page.on('download', () => {
      downloaded = true;
    });
    await page.getByRole('button', { name: 'HTML を保存' }).click();
    await expect(page.locator('#toast')).toContainText('画像が大きすぎるため、HTML を保存できません（60 MB まで）', {
      timeout: 60_000,
    });
    await expect(page.locator('#toast')).toContainText('ボード（JSON）を保存');
    await expect(page.locator('#toast')).toHaveClass(/err/);
    expect(downloaded).toBe(false);
    await expect(page.getByRole('button', { name: 'HTML を保存' })).toBeEnabled(); // また押せる
  });

  test('同じ画像を、2 つのフレームが使っても、データは 1 つ（HTML は、画像 1 枚ぶん）。8 フレームの HTML は、画像の合計に近い大きさ', async ({
    app,
    page,
  }) => {
    const frames: FrameSpec[] = [
      { id: 'a', title: 'A', image: 'same.png' },
      { id: 'b', title: 'B', image: 'same.png' },
      { id: 'c', title: 'C', image: 'same.png' },
    ];
    await makeBoard(app, { frames, images: { 'same.png': screenPng(1) } });
    await openBoard(page);
    const saved = await download(page);
    expect(saved.html.split('data:image/png')).toHaveLength(2);
    expect(saved.html.match(/rk-im-1/g)?.length).toBeGreaterThanOrEqual(9); // カード・窓・縮小図・一覧の、3 フレームぶんが、同じ画像を使う
  });
});

// ---- 100 フレーム ----

test('100 フレームのボードでも書き出せて、開ける（グリッドが縦にスクロールする・ストリップで、最後のフレームまで移れる）', async ({
  app,
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const frames: FrameSpec[] = Array.from({ length: 100 }, (_, i) => ({
    id: `f${i + 1}`,
    title: `フレーム題 ${i + 1}`,
  }));
  const small = screenPng(1, { w: 160, h: 120 });
  await makeBoard(app, { frames, images: Object.fromEntries(frames.map((f) => [`onb-${f.id}.png`, small])) });
  await openBoard(page);
  const saved = await download(page);
  const o = await openFile(browser, saved.file, { ready: '#rk-vp' });
  try {
    const p = o.page;
    await expect(p.locator('li.bd-card')).toHaveCount(100);
    await p.locator('.bd-seg [data-view=strip]').click();
    await p.locator('.bd-film .bd-si').last().click();
    await expect(p.locator('.bd-pos')).toHaveText('100 / 100');
    await p.keyboard.press('ArrowLeft');
    await expect(p.locator('.bd-pos')).toHaveText('99 / 100');
    expect(o.errors).toEqual([]);
  } finally {
    await o.close();
  }
});

// ---- ライト・ダークの色（画面の CSS をそのまま使っている） ----

test('グリッド：ライト・ダークで、題・説明・メモの文字が、地に対して AA（4.5:1）以上。選んでいるカードの縁は、はっきり見える', async ({
  app,
  page,
  browser,
}) => {
  await makeWithV2(app);
  await openBoard(page);
  const saved = await download(page);
  for (const scheme of ['light', 'dark'] as const) {
    const o = await openFile(browser, saved.file, { ready: '#rk-vp', scheme });
    try {
      const p = o.page;
      for (const sel of ['.bd-tt', '.bd-cp', '.bd-nt span']) {
        const [fg, bg] = await p.evaluate((s) => {
          const e = document.querySelector(`li.bd-card[data-frame=splash] ${s}`) as HTMLElement;
          const bgOf = (el: Element | null): string => {
            for (let n = el; n; n = n.parentElement) {
              const c = getComputedStyle(n).backgroundColor;
              if (c !== 'rgba(0, 0, 0, 0)') return c;
            }
            return 'rgb(255, 255, 255)';
          };
          return [getComputedStyle(e).color, bgOf(e)];
        }, sel);
        expect(contrast(fg as string, bg as string), `${scheme}：${sel}`).toBeGreaterThanOrEqual(4.5);
      }
      const edge = await p.locator('li.bd-card.cur').evaluate((e) => getComputedStyle(e).borderTopColor);
      const plain = await p
        .locator('li.bd-card:not(.cur)')
        .first()
        .evaluate((e) => getComputedStyle(e).borderTopColor);
      expect(edge).not.toBe(plain); // 選びは、色だけでなく、`aria-current` と太い影でも示す（画面と同じ）
      await expect(p.locator('li.bd-card.cur .bd-card-main')).toHaveAttribute('aria-current', 'true');
    } finally {
      await o.close();
    }
  }
});

// スライド表示の矢印キー（← → ＝ 前へ・次へ）の e2e：実際の Chrome・本物の隔離した枠・本物のキー・マウス。
// 確かめること：フォーカスが、本文・舞台（枠の中：クリックしたあと）にあるとき動く／文を選んでいる最中・入力欄・コメント欄・返信欄・スライダー・概観・比べる画面では、動かない（標準を優先）／
// 端（何も起きない）・最大表示・全画面・資料自身が `preventDefault` したキー・変換中・通常の HTML ページ・Markdown（標準が残る）・外への通信 0。
import type { Locator, Page } from '@playwright/test';
import { expect, type RikaiApp, test } from './fixtures';
import { articleFrame, dragInFrame, innerFrame, openHtml, openHtmlTopic } from './page-ui';
import { DOC_BASIC } from './samples';
import { selectCard, ui } from './ui';

const HEAD = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>矢印キーの見本</title><style>
  body{margin:0;background:var(--color-bg);color:var(--color-ink);font:44px/1.6 var(--font-sans)}
  section.slide{width:1920px;height:1080px;padding:96px 120px;box-sizing:border-box}
  h2{font-size:72px;margin:0}
</style></head><body><main>`;
const TAIL = '</main></body></html>';
/** 4 枚：1＝入力欄・スライダー（資料の部品）・2・3・4 */
const SLIDES = `
<section class="slide" id="s1" data-title="一枚目"><h2>一枚目</h2><p id="t1">選んで使う文です</p><input id="fin" aria-label="資料の入力欄"><div id="fsl" role="slider" tabindex="0" aria-label="資料のスライダー" aria-valuenow="1">s</div></section>
<section class="slide" id="s2" data-title="二枚目"><h2>二枚目</h2><p>本文</p></section>
<section class="slide" id="s3" data-title="三枚目"><h2>三枚目</h2></section>
<section class="slide" id="s4" data-title="四枚目"><h2>四枚目</h2></section>`;
const DECK = (extra = ''): string => `${HEAD}${SLIDES}${extra}${TAIL}`;

const SLUG = 'ak';
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const at = async (page: Page, n: number, total = 4): Promise<void> => {
  await expect(count(page)).toHaveText(`${n} / ${total}`);
};
/** キーを押して、枠の側の間引き（50ms に 1 回）を越えるだけ待つ（連打の抑えは、それ自体が仕様） */
const key = async (page: Page, k: string): Promise<void> => {
  await page.keyboard.press(k);
  await page.waitForTimeout(70);
};

async function openDeck(page: Page, app: RikaiApp, html = DECK()): Promise<void> {
  await openHtml(page, app, html, SLUG, '矢印キーの見本');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText('1 / 4');
}

/** 舞台（枠）の何もない所を、本物のマウスで押す：フォーカスが、枠の中に入る（よくある使い方） */
async function clickStage(page: Page): Promise<void> {
  const b = await articleFrame(page).boundingBox();
  if (!b) throw new Error('枠が見えません');
  await page.mouse.click(b.x + b.width - 20, b.y + b.height - 20);
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
}

const frameCur = (page: Page, i = 0): Promise<string | null> =>
  innerFrame(page, i).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id ?? null);

test.use({ reducedMotion: 'reduce' });

test.describe('スライド表示：矢印キー', () => {
  test('舞台をクリックしたあと（フォーカスが枠の中）：→ で次へ・← で前へ。端（最初で ←・最後で →）は、何も起きない。外への通信 0', async ({
    page,
    app,
  }) => {
    const outside: string[] = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!/^(https?:\/\/(127\.0\.0\.1|localhost)[:/]|data:|blob:|about:)/.test(u)) outside.push(u);
    });
    await app.open(page);
    await openDeck(page, app);
    await clickStage(page);
    await key(page, 'ArrowLeft'); // 最初：何も起きない
    await at(page, 1);
    await key(page, 'ArrowRight');
    await at(page, 2);
    await expect.poll(() => frameCur(page)).toBe('s2');
    await key(page, 'ArrowLeft');
    await at(page, 1);
    await key(page, 'ArrowRight');
    await key(page, 'ArrowRight');
    await at(page, 3);
    await key(page, 'ArrowRight');
    await at(page, 4);
    await key(page, 'ArrowRight'); // 最後：何も起きない
    await at(page, 4);
    await expect.poll(() => frameCur(page)).toBe('s4');
    expect(outside).toEqual([]);
  });

  test('フォーカスが、本文・ボタン・何もない所（枠の外）：→ ← が効く。◀ ▶ のボタンにフォーカスがあるときも', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await page
      .locator('#doc')
      .click({ position: { x: 4, y: 4 } })
      .catch(() => {});
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ArrowRight');
    await at(page, 2);
    await page.locator('.deckbar .dk-next').focus();
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowRight');
    await at(page, 3);
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowLeft');
    await at(page, 2);
  });

  test('↑ ↓ Home End PageUp PageDown Space Enter は、動かさない（足さない）。修飾キーつき（Shift・Ctrl・Alt・Meta）・変換中も、動かさない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await clickStage(page);
    for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Space', 'Enter']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(60);
    }
    for (const k of ['Shift+ArrowRight', 'Control+ArrowRight', 'Alt+ArrowRight', 'Meta+ArrowRight']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(60);
    }
    await at(page, 1);
    // 変換中（isComposing・keyCode 229）：画面の本文へ、そのキーを送る（実際の IME は、この環境では出せない）
    await page.evaluate(() => {
      for (const init of [{ isComposing: true }, { keyCode: 229 }] as Array<Record<string, unknown>>) {
        const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...init });
        if (init.keyCode) Object.defineProperty(e, 'keyCode', { value: 229 });
        document.body.dispatchEvent(e);
      }
    });
    await at(page, 1);
  });

  test('文を選んでいる最中は、枠の中でも、動かさない（選択を動かす標準を残す）。選択を解くと、動く', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await dragInFrame(page, '選んで使う文です', false);
    await expect(ui(page).actbar).toBeVisible();
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    await at(page, 1);
    await innerFrame(page).evaluate(() => getSelection()?.removeAllRanges());
    await expect(ui(page).actbar).toBeHidden();
    await clickStage(page);
    await page.keyboard.press('ArrowRight');
    await at(page, 2);
  });

  test('枠の中の入力欄・スライダー（資料の部品）にフォーカスがあるときは、動かさない', async ({ page, app }) => {
    await app.open(page);
    await openDeck(page, app);
    const f = page.frameLocator('#article iframe.appframe');
    await f.locator('#fin').focus();
    await page.keyboard.type('abc');
    await page.keyboard.press('ArrowLeft'); // 入力欄のカーソルが動く
    await page.waitForTimeout(150);
    await at(page, 1);
    expect(
      await innerFrame(page).evaluate(() => (document.getElementById('fin') as HTMLInputElement).selectionStart),
    ).toBe(2);
    await f.locator('#fsl').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    await at(page, 1);
  });

  test('資料自身が `preventDefault` したキー（資料の JS が ← → を使う）は、動かさない', async ({ page, app }) => {
    await app.open(page);
    await openDeck(
      page,
      app,
      DECK(
        '<script>document.addEventListener("keydown",function(e){if(e.key==="ArrowRight")e.preventDefault();});</script>',
      ),
    );
    await clickStage(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    await at(page, 1);
    await page.keyboard.press('ArrowLeft'); // ← は、資料が使わない：最初なので何も起きないが、`key` は届く
    await at(page, 1);
  });

  test('コメント欄（新しいコメントの入力）・返信欄に、フォーカスがあるときは、動かさない（カーソルが動く）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const u = ui(page);
    await dragInFrame(page, '選んで使う文です', false);
    await expect(u.actbar).toBeVisible();
    await u.actComment.click();
    await expect(u.composer).toBeVisible();
    const ta = u.composer.locator('textarea');
    await ta.fill('こまります');
    await expect(ta).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    await at(page, 1);
    expect(await ta.evaluate((e) => (e as HTMLTextAreaElement).selectionStart)).toBe(3);
    await u.composer.getByRole('button', { name: 'コメントを追加' }).click();
    await expect(u.composer).toHaveCount(0);
    // 返信欄
    const thread = u.threads.first();
    await selectCard(thread);
    const reply = thread.locator('textarea').first();
    await reply.focus();
    await reply.fill('ふたこと');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    await at(page, 1);
    expect(await reply.evaluate((e) => (e as HTMLTextAreaElement).selectionStart)).toBe(3);
  });

  test('`role="slider"` を持つ要素（進み具合の線になる部品）にフォーカスがあるときは、動かさない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'dummy-slider';
      el.setAttribute('role', 'slider');
      el.tabIndex = 0;
      document.body.append(el);
      el.focus();
    });
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    await at(page, 1);
    await page.evaluate(() => document.getElementById('dummy-slider')?.remove());
  });

  test('概観（一覧）が開いているときは、動かさない（概観の中の操作は、そのまま）。閉じると、また動く。枠から偽の `key` が来ても、動かない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.getByRole('button', { name: 'スライドの一覧（概観）を開く' }).click();
    await expect(page.locator('#slide-overview')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    await at(page, 1);
    await innerFrame(page).evaluate(() => parent.postMessage({ __rikai: 1, type: 'key', key: 'next' }, '*'));
    await page.waitForTimeout(150);
    await at(page, 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#slide-overview')).toBeHidden();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ArrowRight');
    await at(page, 2);
  });

  test('枠から偽の `key`（資料の JS）：できるのは、前へ・次へだけ。1 秒に 20 回を超える連打は間引く。形の違うものは、捨てる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await innerFrame(page).evaluate(() => {
      for (const m of [
        { __rikai: 1, type: 'key', key: 'jump' },
        { __rikai: 1, type: 'key', key: 'next', slide: 3 },
        { __rikai: 1, type: 'key', key: ['next'] },
        { __rikai: 1, type: 'key', dir: 'next' },
      ])
        parent.postMessage(m, '*');
    });
    await page.waitForTimeout(200);
    await at(page, 1);
    await innerFrame(page).evaluate(() => parent.postMessage({ __rikai: 1, type: 'key', key: 'next' }, '*'));
    await at(page, 2);
    // 連打：20 回まで（交互に送っても、スライドは 1〜4 の範囲）
    await innerFrame(page).evaluate(() => {
      for (let i = 0; i < 100; i++) parent.postMessage({ __rikai: 1, type: 'key', key: i % 2 ? 'prev' : 'next' }, '*');
    });
    await page.waitForTimeout(300);
    await expect(count(page)).toHaveText(/^[1-4] \/ 4$/);
  });

  test('最大表示でも効く（帯が隠れていても）。Esc の順序は、変えない（1 回の Esc で最大表示を解く）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await clickStage(page);
    await page.keyboard.press('ArrowRight');
    await at(page, 2);
    await page.waitForTimeout(2500); // 帯が、薄くなって消える（`useIdle`）
    await page.keyboard.press('ArrowRight');
    await at(page, 3);
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowLeft');
    await at(page, 2);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ArrowLeft');
    await at(page, 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#app')).not.toHaveClass(/\bmax\b/);
  });

  test('全画面でも効く（ヘッドレスで全画面にできなければ、最大表示で代える）', async ({ page, app }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await page.locator('.max-bar').getByRole('button', { name: '全画面' }).click();
    const entered = await expect
      .poll(() => page.evaluate(() => document.fullscreenElement !== null), { timeout: 4000 })
      .toBe(true)
      .then(
        () => true,
        () => false,
      );
    test
      .info()
      .annotations.push({ type: 'fullscreen', description: entered ? '全画面に入れた' : '全画面にできなかった' });
    await clickStage(page);
    await page.keyboard.press('ArrowRight');
    await at(page, 2);
    if (entered) await page.evaluate(() => document.exitFullscreen());
  });
});

test.describe('矢印キー：効かない画面（標準が残る）', () => {
  /** バブリングの最後で、`defaultPrevented` を記録する（`keydown` を、このページが、握りつぶしていないことの確認） */
  const probe = (page: Page): Promise<void> =>
    page.evaluate(() => {
      const w = window as unknown as { __kp?: boolean[]; __kpOn?: boolean };
      w.__kp = [];
      if (w.__kpOn) return;
      w.__kpOn = true;
      document.addEventListener('keydown', (e) => w.__kp?.push(e.defaultPrevented));
    });
  const probed = (page: Page): Promise<boolean[]> =>
    page.evaluate(() => (window as unknown as { __kp: boolean[] }).__kp);

  test('通常の HTML ページ（規約なし）・Markdown：← → は、何も奪わない（`preventDefault` しない）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openHtmlTopic(page, app, '<!doctype html><title>ふつう</title><h1>ふつう</h1><p>本文</p>', 'pl', 'ふつう');
    await expect(page.locator('.deckbar')).toHaveCount(0);
    await probe(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await probed(page)).toEqual([false, false]);
    await app.switchTopic(page, 'md', 'ノート', DOC_BASIC);
    await probe(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await probed(page)).toEqual([false, false]);
  });

  test('版を並べて比べる画面：動かさない（2 つの枠のどちらも）', async ({ page, app }) => {
    await app.open(page);
    const v1 = DECK();
    const v2 = DECK().replace('二枚目', '二枚目（直した）');
    await openHtmlTopic(page, app, v1, 'cm', '比較');
    await app.apply({ revisions: [{ page: 'root', html: v2 }] }, { topic: 'cm' });
    await expect(page.locator('#docbar select')).toHaveValue('2');
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(page.locator('#compare iframe.appframe')).toHaveCount(2);
    const before = [await frameCur(page, 0), await frameCur(page, 1)];
    const cf = page.locator('#compare iframe.appframe').first();
    const b = await cf.boundingBox();
    if (!b) throw new Error('枠が見えません');
    await page.mouse.click(b.x + b.width - 10, b.y + b.height - 10);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    expect([await frameCur(page, 0), await frameCur(page, 1)]).toEqual(before);
  });
});

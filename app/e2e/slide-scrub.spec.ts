// 進み具合の線（動画のシークバーのように、スライドを選ぶ：F73・`layout/DeckScrub.tsx`）の e2e：実際の Chrome・本物の隔離した枠・本物のマウス／キー／タッチで確かめる。資料は作り物（`slide-scrub-samples.ts`：12 枚・背景色・3 枚目は段階 3・7 枚目は段階 2）。
// 確かめること：クリックでその位置のスライドの先頭（段階のあるスライドは最初の段階）へ・ドラッグで動かしながら移る（枠への `goto` は、枚数を超えない・同じ位置を重ねない・離すと最後の位置に落ち着く・つかんでいる間は枠の動きが止まり、離すと戻る・
// 線の外へ出ても続く）・連打・往復しても最後の位置に落ち着く・`role="slider"` の属性とキー（← →・Home End・PageUp PageDown：フォーカスのあるときだけ・IME・修飾キーは無視）・押せる高さ 24px 以上・
// ホバーのプレビュー（n / N・題・縮小図〔撮れていれば絵の画素・撮っていなければカード：**このために撮影を頼まない**〕・窓の端で切れない・マウスだけ：タッチは札だけ）・最大表示（帯・ドラッグ中は消えない）・窓 1360／760／375・ライト／ダーク・外への通信 0。
import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { articleFrame, innerFrame, openHtml } from './page-ui';
import { SCRUB_COLORS, SCRUB_TITLES, scrubDeck } from './slide-scrub-samples';

const SHOTS = process.env.SCRUB_SHOTS ?? '';
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** 操作帯と、その上の浮かぶプレビューを含む、舞台の下の部分（見た目の確認用） */
const bandShot = async (page: Page, name: string): Promise<void> => {
  if (!SHOTS) return;
  const b = await page.locator('.deckbar').boundingBox();
  if (!b) return;
  await page.screenshot({
    path: `${SHOTS}/${name}.png`,
    clip: { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 190), width: Math.min(b.width + 20, 1000), height: 240 },
  });
};

const N = 12;
const count = (page: Page): Locator => page.locator('.deckbar .dk-count');
const bar = (page: Page): Locator => page.getByRole('slider', { name: 'スライドを選ぶ' });
const track = (page: Page): Locator => page.locator('.deckbar .dk-track');
const preview = (page: Page): Locator => page.locator('.dk-pv');
const stepText = (page: Page): Locator => page.locator('.deckbar .dk-step');

async function openDeck(page: Page, app: Parameters<typeof openHtml>[1], html = scrubDeck(N)): Promise<void> {
  await openHtml(page, app, html, 'sc', 'シークバーの見本');
  await expect(page.locator('#article.htmlpage.deck')).toBeVisible();
  await expect(count(page)).toHaveText(new RegExp(`^1 / ${N}$`));
  await expect(track(page)).toBeVisible();
}

/** 線の上の、`n` 枚目（1 始まり）の区間の、`frac`（0〜1）の所の x・線の中央の y（画面） */
async function at(page: Page, n: number, frac = 0.5): Promise<{ x: number; y: number }> {
  const b = await track(page).boundingBox();
  if (!b) throw new Error('線が見えません');
  return { x: b.x + ((n - 1 + frac) / N) * b.width, y: b.y + b.height / 2 };
}

/** 枠の中で、親から届いた `goto`・`fx`、枠が親へ頼まれた `thumb-req` を記録する（枠の中の `message` を数える：親の `postMessage` は、枠を越えて差し替えられない） */
async function record(page: Page): Promise<void> {
  await innerFrame(page).evaluate(() => {
    const w = window as unknown as { __log?: Array<Record<string, unknown>> };
    if (w.__log) return;
    const log: Array<Record<string, unknown>> = [];
    w.__log = log;
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (d && typeof d === 'object' && (d.type === 'goto' || d.type === 'fx' || d.type === 'thumb-req'))
        log.push({ ...d, t: performance.now() });
    });
  });
}
const logged = (page: Page, type: string): Promise<Array<Record<string, number | string>>> =>
  innerFrame(page).evaluate(
    (t) =>
      ((window as unknown as { __log: Array<Record<string, number | string>> }).__log ?? []).filter(
        (m) => m.type === t,
      ),
    type,
  );
const curSlide = (page: Page): Promise<string | undefined> =>
  innerFrame(page).evaluate(() => document.querySelector('section.slide[data-rk-cur]')?.id);
const motionOf = (page: Page): Promise<string | null> =>
  innerFrame(page).evaluate(() => document.documentElement.getAttribute('data-rk-motion'));

const go = async (page: Page, n: number): Promise<void> => {
  const p = await at(page, n);
  await page.mouse.click(p.x, p.y);
  await expect(count(page)).toHaveText(`${n} / ${N}`);
};

test.use({ reducedMotion: 'reduce' }); // 切り替えの動きを待たない（枠の位置の確認を、安定させる）

test.describe('進み具合の線：クリック', () => {
  test('線の上を押すと、その位置のスライドへ移る（先頭から）：中ほど・左端・右端。「n / N」・つまみ・`aria-valuenow`・枠の現在のスライドが、そろう', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await expect(bar(page)).toHaveAttribute('aria-valuenow', '1');
    await go(page, 5);
    expect(await curSlide(page)).toBe('c5');
    await expect(bar(page)).toHaveAttribute('aria-valuenow', '5');
    await expect(bar(page)).toHaveAttribute('aria-valuetext', `5 / ${N}：第 5 枚：${SCRUB_TITLES[4]}`);
    await go(page, N);
    expect(await curSlide(page)).toBe(`c${N}`);
    await go(page, 1);
    expect(await curSlide(page)).toBe('c1');
    // つまみは、現在のスライドの区間の真ん中（線の幅に対する割合）
    await go(page, 4);
    const t = await track(page).boundingBox();
    const th = await page.locator('.dk-thumb').boundingBox();
    if (!t || !th) throw new Error('つまみが見えません');
    expect(th.x + th.width / 2 - t.x).toBeCloseTo((3.5 / N) * t.width, 0);
    await shot(page, 'click-1360-light');
  });

  test('段階のあるスライド（3 枚目：3 段階）を押すと、最初の段階から（「段階 1/3」）。◀ ▶ の ▶ と同じ。いまのスライドを押しても、段階は、巻き戻らない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await go(page, 3);
    await expect(stepText(page)).toHaveText('段階 1/3');
    await page.getByRole('button', { name: '次へ進む' }).click();
    await expect(stepText(page)).toHaveText('段階 2/3');
    await record(page);
    const p = await at(page, 3, 0.2);
    await page.mouse.click(p.x, p.y); // いまのスライド：何も頼まない
    await page.waitForTimeout(300); // 起きないこと（否定）の確認
    await expect(stepText(page)).toHaveText('段階 2/3');
    expect(await logged(page, 'goto')).toHaveLength(0);
  });

  test('帯の中身（「段階 a/b」の札）が変わっても、線の幅は変わらない：段階のあるスライド（3・7 枚目）を通っても、つかんだつまみが、手からずれない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const widths: number[] = [];
    for (const n of [1, 3, 4, 7, 12]) {
      await go(page, n);
      const b = await track(page).boundingBox();
      if (!b) throw new Error('線が見えません');
      widths.push(Math.round(b.width * 10) / 10);
    }
    expect(new Set(widths).size).toBe(1);
  });

  test('押せる高さは 24px 以上（見える線は細いまま）・線の外（左右の余白）を押しても、端のスライドへ', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const b = await bar(page).boundingBox();
    const t = await track(page).boundingBox();
    if (!b || !t) throw new Error('線が見えません');
    expect(b.height).toBeGreaterThanOrEqual(24);
    expect(t.height).toBeLessThanOrEqual(8); // 見える線は、細いまま
    await page.mouse.click(b.x + b.width - 1, b.y + b.height / 2); // 線の右の余白（つまみのはみ出し用）
    await expect(count(page)).toHaveText(`${N} / ${N}`);
    await page.mouse.click(b.x + 1, b.y + b.height - 2);
    await expect(count(page)).toHaveText(`1 / ${N}`);
    // 当たり判定は、線の上下にも広い：線から 9px 上（見える線の外）でも効く
    const p = await at(page, 6);
    await page.mouse.click(p.x, t.y - 9);
    await expect(count(page)).toHaveText(`6 / ${N}`);
  });
});

test.describe('進み具合の線：ドラッグ', () => {
  test('端から端へ、ゆっくりドラッグ：枠への `goto` は、枚数（12）を超えず、同じ位置を重ねない。離したときに、最後の位置（12 枚目）に落ち着く', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await record(page);
    const a = await at(page, 1, 0.1);
    const z = await at(page, N, 0.9);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(z.x, z.y, { steps: 90 });
    await page.mouse.up();
    await expect(count(page)).toHaveText(`${N} / ${N}`);
    const gotos = await logged(page, 'goto');
    expect(gotos.length).toBeGreaterThan(1);
    expect(gotos.length).toBeLessThanOrEqual(N);
    const slides = gotos.map((g) => Number(g.slide));
    expect(new Set(slides).size).toBe(slides.length); // 同じスライドを、2 度は頼まない（往路だけ）
    expect(slides.at(-1)).toBe(N - 1);
    expect([...slides].sort((x, y) => x - y)).toEqual(slides); // 単調
  });

  test('同じ 1 フレームの中に、押す・何十回の移動・離すが来ても、枠への `goto` は 1 回（離した位置）。途中の位置は、頼まない', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await record(page);
    await bar(page).evaluate((el) => {
      const r = (el.querySelector('.dk-track') as HTMLElement).getBoundingClientRect();
      const x = (n: number): number => r.left + ((n - 0.5) / 12) * r.width; // n 枚目（1 始まり）の真ん中
      const y = r.top + r.height / 2;
      const fire = (type: string, n: number): void => {
        el.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 7,
            pointerType: 'mouse',
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: x(n),
            clientY: y,
            bubbles: true,
          }),
        );
      };
      fire('pointerdown', 1);
      for (let n = 2; n <= 12; n++) fire('pointermove', n);
      for (let n = 11; n >= 3; n--) fire('pointermove', n);
      fire('pointerup', 9);
    });
    await expect(count(page)).toHaveText(`9 / ${N}`);
    const gotos = await logged(page, 'goto');
    expect(gotos.map((g) => g.slide)).toEqual([8]);
  });

  test('つかんでいる間は、枠の動きを止める（`fx`：none）。離すと、設定の値に戻る。つまみは、ポインターに付いてくる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await record(page);
    const a = await at(page, 2);
    const z = await at(page, 9);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await expect.poll(() => motionOf(page)).toBe('none');
    await page.mouse.move(z.x, z.y, { steps: 12 });
    // つまみは、ポインターのスライド（9 枚目の区間）に、すぐ出る
    const t = await track(page).boundingBox();
    const th = await page.locator('.dk-thumb').boundingBox();
    if (!t || !th) throw new Error('見えません');
    expect(Math.abs(th.x + th.width / 2 - z.x)).toBeLessThanOrEqual(t.width / N / 2 + 1);
    await shot(page, 'drag-1360-light');
    await page.mouse.up();
    await expect(count(page)).toHaveText(`9 / ${N}`);
    await expect.poll(() => motionOf(page)).toBe('none'); // この見本は reducedMotion：設定の値（auto → none）に戻っても、none
    const fx = await logged(page, 'fx');
    expect(fx.length).toBeGreaterThanOrEqual(2); // つかむ（none）→ 離す（設定の値）
    expect(fx.at(-1)).toMatchObject({ motion: 'none', transition: 'slide' }); // 戻った値（切り替えは、利用者の設定）
    expect(fx.some((m) => m.transition === 'none' && m.motion === 'none')).toBe(true);
  });

  test('つかんだまま、線の外（上・下・窓の外）へ出ても、続く。離した位置の x のスライドに落ち着く', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const a = await at(page, 3);
    const z = await at(page, 8);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(z.x, a.y - 300, { steps: 10 }); // 線の遥か上（舞台の上）
    await page.mouse.move(z.x, 5, { steps: 5 });
    await page.mouse.up();
    await expect(count(page)).toHaveText(`8 / ${N}`);
    expect(await curSlide(page)).toBe('c8');
  });

  test('素早く往復・連打しても、最後に動かした位置に落ち着く（途中の位置が、残らない）。ドラッグを離した直後のクリックも', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const pts = [2, 11, 4, 9, 1, 7, 12, 5];
    for (let r = 0; r < 3; r++) {
      for (const n of pts) {
        const p = await at(page, n);
        await page.mouse.click(p.x, p.y);
      }
    }
    const last = pts.at(-1) as number;
    await expect(count(page)).toHaveText(`${last} / ${N}`);
    // 押したまま、大きく往復して、最後は 6 枚目
    const a = await at(page, 1);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (const n of [12, 1, 12, 1, 10, 3, 6]) {
      const p = await at(page, n);
      await page.mouse.move(p.x, p.y, { steps: 3 });
    }
    await page.mouse.up();
    await expect(count(page)).toHaveText(`6 / ${N}`);
    await page.waitForTimeout(600); // 落ち着いたあとで、動かないこと（否定）の確認
    await expect(count(page)).toHaveText(`6 / ${N}`);
    expect(await curSlide(page)).toBe('c6');
    await expect(bar(page)).toHaveAttribute('aria-valuenow', '6');
  });
});

test.describe('進み具合の線：キーボード', () => {
  test('Tab でフォーカスが入る（フォーカスの輪）。→ ← は 1 枚・Home End は端・PageUp PageDown は 5 枚。段階のあるスライドへは、最初の段階から', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await go(page, 2); // 「戻る」が押せる（無効なボタンには、フォーカスが入らない）
    await page.getByRole('button', { name: '前へ戻る' }).focus();
    await page.keyboard.press('Tab');
    await expect(bar(page)).toBeFocused();
    await expect(count(page)).toHaveText(`2 / ${N}`);
    const ring = await bar(page).evaluate((e) => {
      const c = getComputedStyle(e);
      return { style: c.outlineStyle, width: Number.parseFloat(c.outlineWidth) };
    });
    expect(ring.style).not.toBe('none'); // 色以外の手がかり：フォーカスの輪
    expect(ring.width).toBeGreaterThanOrEqual(2);
    await shot(page, 'focus-1360-light');
    await page.keyboard.press('ArrowRight');
    await expect(count(page)).toHaveText(`3 / ${N}`);
    await expect(stepText(page)).toHaveText('段階 1/3');
    await page.keyboard.press('ArrowLeft');
    await expect(count(page)).toHaveText(`2 / ${N}`);
    await page.keyboard.press('PageUp');
    await expect(count(page)).toHaveText(`7 / ${N}`);
    await expect(stepText(page)).toHaveText('段階 1/2');
    await page.keyboard.press('PageDown');
    await expect(count(page)).toHaveText(`2 / ${N}`);
    await page.keyboard.press('End');
    await expect(count(page)).toHaveText(`${N} / ${N}`);
    await page.keyboard.press('PageUp'); // 端で止まる
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    await expect(count(page)).toHaveText(`${N} / ${N}`);
    await page.keyboard.press('Home');
    await expect(count(page)).toHaveText(`1 / ${N}`);
    await page.keyboard.press('PageDown'); // 端で止まる
    await expect(count(page)).toHaveText(`1 / ${N}`);
    await expect(bar(page)).toBeFocused();
  });

  test('押しっぱなし（キーの連打）でも、最後の位置に落ち着く。線のキー（Home End PageUp PageDown）は、フォーカスが線にないとき（ボタン・本文）は効かない：新しい全体のショートカットは、足していない。IME の変換中・修飾キーつきは、無視', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await bar(page).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(count(page)).toHaveText(`7 / ${N}`);
    // 修飾キーつき・IME
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Control+ArrowLeft');
    await page.keyboard.press('Alt+ArrowLeft');
    await page.keyboard.press('Meta+ArrowLeft');
    await bar(page).dispatchEvent('keydown', { key: 'ArrowLeft', isComposing: true, bubbles: true });
    await bar(page).dispatchEvent('keydown', { key: 'ArrowLeft', keyCode: 229, bubbles: true });
    await page.waitForTimeout(300); // 起きないこと（否定）の確認
    await expect(count(page)).toHaveText(`7 / ${N}`);
    // フォーカスが別（「次へ」ボタン・本文）：線だけのキー（Home End PageUp PageDown）は、効かない。← → は、線の外では、線のものではない（別の機能：全体の ← →）ので、ここでは確かめない
    await page.getByRole('button', { name: '次へ進む' }).focus();
    for (const k of ['Home', 'End', 'PageUp', 'PageDown']) await page.keyboard.press(k);
    await page.waitForTimeout(300); // 起きないこと（否定）の確認
    await expect(count(page)).toHaveText(`7 / ${N}`);
    await page.locator('body').click({ position: { x: 3, y: 3 } });
    for (const k of ['Home', 'End', 'PageUp', 'PageDown']) await page.keyboard.press(k);
    await page.waitForTimeout(300);
    await expect(count(page)).toHaveText(`7 / ${N}`);
  });
});

test.describe('進み具合の線：ホバーのプレビュー', () => {
  test('線の上にマウスを置くと、その位置のスライドの「n / N」・題・縮小図が、線の上に浮かぶ（ポインターに追従）。離れると消える。縮小図は、撮れている絵（左の一覧が撮ったもの）：画素が、そのスライドの色', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    // 左の一覧が、見えている行を撮る（キャッシュに入る）
    for (const n of [1, 5, 6])
      await expect(page.locator('.slide-list .sl-card .slthumb').nth(n - 1)).toHaveAttribute('data-state', 'img', {
        timeout: 15000,
      });
    await record(page);
    const p = await at(page, 5);
    await page.mouse.move(p.x, p.y);
    await expect(preview(page)).toBeVisible();
    await expect(preview(page)).toContainText(`5 / ${N}`);
    await expect(preview(page)).toContainText(`第 5 枚：${SCRUB_TITLES[4]}`);
    const thumb = preview(page).locator('.slthumb');
    await expect(thumb).toHaveAttribute('data-state', 'img');
    const rgb = await thumb.locator('img').evaluate(async (el) => {
      const im = el as HTMLImageElement;
      await im.decode();
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth;
      cv.height = im.naturalHeight;
      const g = cv.getContext('2d') as CanvasRenderingContext2D;
      g.drawImage(im, 0, 0);
      const d = g.getImageData(4, 4, 1, 1).data;
      return [d[0], d[1], d[2]];
    });
    const want = SCRUB_COLORS[4] as string;
    const wantRgb = [1, 3, 5].map((i) => Number.parseInt(want.slice(i, i + 2), 16));
    for (const [i, v] of wantRgb.entries()) expect(Math.abs((rgb[i] ?? 0) - v)).toBeLessThanOrEqual(8);
    // 線の上に出る・ポインターの x を中心にする
    const pb = await preview(page).boundingBox();
    const bb = await bar(page).boundingBox();
    if (!pb || !bb) throw new Error('見えません');
    expect(pb.y + pb.height).toBeLessThanOrEqual(bb.y);
    expect(Math.abs(pb.x + pb.width / 2 - p.x)).toBeLessThanOrEqual(2);
    // 追従：6 枚目へ動かすと、プレビューも動く
    const q = await at(page, 6);
    await page.mouse.move(q.x, q.y);
    await expect(preview(page)).toContainText(`6 / ${N}`);
    const pb2 = await preview(page).boundingBox();
    expect(pb2 && pb2.x > pb.x).toBe(true);
    await shot(page, 'hover-1360-light');
    // 押さずに動かしただけでは、移らない
    await expect(count(page)).toHaveText(`1 / ${N}`);
    expect(await curSlide(page)).toBe('c1');
    await page.mouse.move(50, 300);
    await expect(preview(page)).toHaveCount(0);
    // 通りすがりに、撮影を頼まない（左の一覧が、すでに撮ったものだけ）：プレビューのための `thumb-req` は、0
    expect((await logged(page, 'thumb-req')).length).toBe(0);
  });

  test('撮っていない縮小図は、番号のカード。**線の上を大量になぞっても、撮影を頼まない**（`thumb-req` が 0）。左の一覧が出ない狭い窓（760）で確かめる', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 760, height: 800 });
    await app.open(page);
    await openDeck(page, app);
    await record(page);
    const a = await at(page, 1);
    const z = await at(page, N);
    await page.mouse.move(a.x, a.y);
    await page.mouse.move(z.x, z.y, { steps: 60 });
    await expect(preview(page)).toBeVisible();
    await expect(preview(page).locator('.slthumb')).toHaveAttribute('data-state', /^(wait|card)$/);
    await expect(preview(page).locator('.slthumb-n')).toHaveText(/\d+/);
    await page.mouse.move(a.x, a.y, { steps: 60 });
    await shot(page, 'hover-card-760-light');
    expect((await logged(page, 'thumb-req')).length).toBe(0);
  });

  test('窓の端で、切れない：左端・右端にポインターを置いても、プレビューは窓の中（余白 8px）。ドラッグ中も出る（押した状態）', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const vp = page.viewportSize() as { width: number; height: number };
    for (const n of [1, N]) {
      const p = await at(page, n, n === 1 ? 0 : 1);
      await page.mouse.move(p.x, p.y);
      await expect(preview(page)).toBeVisible();
      const pb = await preview(page).boundingBox();
      if (!pb) throw new Error('見えません');
      expect(pb.x).toBeGreaterThanOrEqual(8 - 0.5);
      expect(pb.x + pb.width).toBeLessThanOrEqual(vp.width - 8 + 0.5);
      expect(pb.y).toBeGreaterThanOrEqual(0);
    }
    // 押した状態でも出る
    const m = await at(page, 4);
    await page.mouse.move(m.x, m.y);
    await page.mouse.down();
    await expect(preview(page)).toContainText(`4 / ${N}`);
    const m2 = await at(page, 8);
    await page.mouse.move(m2.x, m2.y, { steps: 6 });
    await expect(preview(page)).toContainText(`8 / ${N}`);
    await shot(page, 'drag-preview-1360-light');
    await page.mouse.up();
    await expect(count(page)).toHaveText(`8 / ${N}`);
  });

  test('状態の点：「わからない」（琥珀）・コメントあり（青）のスライドの区間に、小さな点。プレビューに、状態の文字', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await go(page, 2);
    await page.locator('#threads .slabel[data-label="confused"]').click();
    await go(page, 6);
    await page.locator('#threads .slabel[data-label="example"]').click();
    await expect(page.locator('.dk-dot')).toHaveCount(2);
    await expect(page.locator('.dk-dot[data-status="confused"]')).toHaveCount(1);
    await expect(page.locator('.dk-dot[data-status="open"]')).toHaveCount(1);
    const d = await page.locator('.dk-dot[data-status="confused"]').boundingBox();
    const t = await track(page).boundingBox();
    if (!d || !t) throw new Error('見えません');
    expect(d.x + d.width / 2 - t.x).toBeCloseTo((1.5 / N) * t.width, 0);
    expect(d.y + d.height).toBeLessThanOrEqual(t.y + 0.5); // 線の上
    const p = await at(page, 2);
    await page.mouse.move(p.x, p.y);
    await expect(preview(page)).toContainText('わからない');
    await bandShot(page, 'dots-confused-1360-light');
    const q = await at(page, 6);
    await page.mouse.move(q.x, q.y);
    await expect(preview(page)).toContainText('コメントあり');
    await bandShot(page, 'dots-open-1360-light');
    await page.mouse.move(50, 300);
    await expect(page.locator('#toast')).toBeHidden({ timeout: 15000 });
    await bandShot(page, 'dots-1360-light');
  });
});

test.describe('進み具合の線：タッチ', () => {
  test.use({ hasTouch: true });
  test('タップで移る・押している間だけ「n / N・題」の札（縮小図なし）・離すと消える。ドラッグで動かせる', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number): Promise<unknown> =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const p = await at(page, 4);
    await touch('touchStart', p.x, p.y);
    await expect(preview(page)).toBeVisible();
    await expect(preview(page)).toContainText(`4 / ${N}`);
    await expect(preview(page).locator('.slthumb')).toHaveCount(0); // 縮小図は出さない
    const q = await at(page, 9);
    await touch('touchMove', q.x, q.y);
    await expect(preview(page)).toContainText(`9 / ${N}`);
    await touch('touchEnd', q.x, q.y);
    await expect(preview(page)).toHaveCount(0);
    await expect(count(page)).toHaveText(`9 / ${N}`);
    await page.touchscreen.tap((await at(page, 2)).x, (await at(page, 2)).y);
    await expect(count(page)).toHaveText(`2 / ${N}`);
  });
});

test.describe('進み具合の線：最大表示', () => {
  test('最大表示でも、押して選べる・ドラッグで動かせる・プレビューが出る（帯の外：body）。外への通信は 0', async ({
    page,
    app,
  }) => {
    await app.open(page);
    await openDeck(page, app);
    await page.locator('#btn-max').click();
    await expect(page.locator('#app')).toHaveClass(/\bmax\b/);
    await expect(track(page)).toBeVisible();
    await go(page, 6);
    const a = await at(page, 6);
    const z = await at(page, 10);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(z.x, z.y, { steps: 8 });
    await expect(preview(page)).toBeVisible();
    await expect(preview(page)).toContainText(`10 / ${N}`);
    await shot(page, 'max-drag-1360-light');
    await page.mouse.up();
    await expect(count(page)).toHaveText(`10 / ${N}`);
    // 動かさずに 3 秒たっても、操作帯は、見えたまま（つかんでいる間は消えない・離したあとも、線の上にいる間は消えない）
    await page.mouse.move(z.x, z.y);
    await page.mouse.down();
    await page.waitForTimeout(3000);
    await expect(track(page)).toBeVisible();
    await expect(page.locator('#app')).not.toHaveClass(/\bidle\b/);
    await page.mouse.up();
    expect(app.external).toEqual([]);
  });
});

test.describe('進み具合の線：窓の大きさ・配色', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const [w, h] of [
      [1360, 900],
      [760, 800],
      [375, 760],
    ] as const) {
      test(`窓 ${w}×${h}・${scheme}：線が帯からはみ出さない・押せる高さ 24px 以上・つまみが線の中・ホバー／ドラッグ／フォーカスの見え方`, async ({
        page,
        app,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await app.open(page);
        await openDeck(page, app);
        await shot(page, `normal-${w}-${scheme}`);
        const deckbar = await page.locator('.deckbar').boundingBox();
        const b = await bar(page).boundingBox();
        if (!deckbar || !b) throw new Error('見えません');
        expect(b.height).toBeGreaterThanOrEqual(24);
        expect(b.width).toBeGreaterThanOrEqual(56);
        expect(b.x).toBeGreaterThanOrEqual(deckbar.x - 0.5);
        expect(b.x + b.width).toBeLessThanOrEqual(deckbar.x + deckbar.width + 0.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        // 押せる：窓の幅に関係なく、クリックで移れる
        await go(page, 7);
        const th = await page.locator('.dk-thumb').boundingBox();
        if (!th) throw new Error('見えません');
        expect(th.width).toBeGreaterThanOrEqual(12);
        const t = await track(page).boundingBox();
        if (!t) throw new Error('見えません');
        expect(th.x).toBeGreaterThanOrEqual(b.x - 0.5);
        expect(th.x + th.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
        // ホバー・ドラッグ
        const p = await at(page, 3);
        await page.mouse.move(p.x, p.y);
        await expect(preview(page)).toBeVisible();
        const pb = await preview(page).boundingBox();
        if (!pb) throw new Error('見えません');
        expect(pb.x).toBeGreaterThanOrEqual(7.5);
        expect(pb.x + pb.width).toBeLessThanOrEqual(w - 7.5);
        await shot(page, `hover-${w}-${scheme}`);
        await page.mouse.down();
        const q = await at(page, 10);
        await page.mouse.move(q.x, q.y, { steps: 6 });
        await shot(page, `drag-${w}-${scheme}`);
        await page.mouse.up();
        await expect(count(page)).toHaveText(`10 / ${N}`);
        await page.mouse.move(5, 5);
        await bar(page).focus();
        await page.keyboard.press('ArrowLeft');
        await expect(count(page)).toHaveText(`9 / ${N}`);
        await shot(page, `focus-${w}-${scheme}`);
        // 色はトークン：つまみの色は、アクセント（塗りと同じ）
        const colors = await page.evaluate(() => {
          const c = (s: string): string => getComputedStyle(document.querySelector(s) as Element).backgroundColor;
          return { thumb: c('.dk-thumb'), fill: c('.dk-fill'), rail: c('.dk-track') };
        });
        expect(colors.thumb).toBe(colors.fill);
        expect(colors.rail).not.toBe(colors.fill);
        expect(app.external).toEqual([]);
      });
    }
  }
});

// ---- 最大表示：操作帯は、舞台の下に浮かび、マウスを止めて 2 秒で消える（F74・`.max-float`） ----

const appEl = (page: Page): Locator => page.locator('#app');
const deckbar = (page: Page): Locator => page.locator('.deckbar');
const stageEl = (page: Page): Locator => page.locator('#article.deck .stagewrap');

interface R {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const rectOf = async (loc: Locator): Promise<R> => {
  const b = await loc.boundingBox();
  if (!b) throw new Error('見えません');
  return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
};
const overlap = (a: R, b: R): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** 最大表示に入る（狭い窓〔≤ 560px〕は、「表示」のメニューの中のボタンから） */
async function enterMax(page: Page): Promise<void> {
  const vp = page.viewportSize();
  if (vp && vp.width <= 560) {
    await page.locator('#btn-view').click();
    await page.locator('#btn-max-menu').click();
  } else await page.locator('#btn-max').click();
  await expect(appEl(page)).toHaveClass(/\bmax\b/);
  await expect(deckbar(page)).toBeVisible();
}
const opacityOf = (page: Page): Promise<string> => deckbar(page).evaluate((e) => getComputedStyle(e).opacity);

test.describe('最大表示：操作帯は、舞台の下に浮かぶ', () => {
  test('通常は、舞台の下に固定（場所を取る）。最大表示では、舞台の下の中央に浮かぶ（幅 min(560px, 92%)・下 18px・層 40）。通常へ戻ると、元に戻る', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    await openDeck(page, app);
    const st = await deckbar(page).evaluate((e) => {
      const c = getComputedStyle(e);
      return { pos: c.position, cls: e.classList.contains('max-float') };
    });
    expect(st.pos).toBe('static'); // 通常：いまのまま
    const s0 = await rectOf(stageEl(page));
    const d0 = await rectOf(deckbar(page));
    expect(d0.top).toBeGreaterThanOrEqual(s0.bottom - 0.5); // 舞台の下
    await enterMax(page);
    const f = await deckbar(page).evaluate((e) => {
      const c = getComputedStyle(e);
      return { pos: c.position, z: c.zIndex, op: c.opacity, cls: e.classList.contains('max-float') };
    });
    expect(f).toMatchObject({ pos: 'absolute', z: '40', op: '1', cls: true });
    const s = await rectOf(stageEl(page));
    const d = await rectOf(deckbar(page));
    expect(d.bottom).toBeCloseTo(s.bottom - 18, 0); // 舞台の下の端から 18px 上
    expect(d.top).toBeGreaterThanOrEqual(s.top);
    expect(d.right - d.left).toBeLessThanOrEqual(560 + 0.5);
    expect(d.right - d.left).toBeGreaterThanOrEqual(500);
    expect((d.left + d.right) / 2).toBeCloseTo(1360 / 2, 0); // 窓の中央
    await shot(page, 'maxfloat-1360-light');
    await page.locator('.max-bar').getByRole('button', { name: '通常へ' }).click();
    await expect(appEl(page)).not.toHaveClass(/\bmax\b/);
    expect(await deckbar(page).evaluate((e) => getComputedStyle(e).position)).toBe('static');
  });

  test('マウスを止めて約 2 秒で、薄くなる（opacity 0・押せない）。動かすと戻る。帯の上にいる間・帯の中にフォーカスがある間・つかんでいる間は、消えない', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    await openDeck(page, app);
    await enterMax(page);
    await page.mouse.move(300, 200);
    await expect.poll(() => opacityOf(page), { timeout: 6000 }).toBe('0');
    expect(await deckbar(page).evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    await page.mouse.move(320, 220); // 動かすと戻る
    await expect.poll(() => opacityOf(page), { timeout: 3000 }).toBe('1');
    // 帯の上にポインターがある間は、消えない
    const p = await at(page, 4);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(3200); // 消えないこと（否定）の確認：消える時間（2 秒）より、長く待つ
    expect(await opacityOf(page)).toBe('1');
    // 帯の中にフォーカスがある間は、消えない（マウスは、帯の外）
    await bar(page).focus();
    await page.mouse.move(300, 200);
    await page.waitForTimeout(3200);
    expect(await opacityOf(page)).toBe('1');
    await page.keyboard.press('ArrowRight');
    await expect(count(page)).toHaveText(`2 / ${N}`);
    // フォーカスを外し、マウスを止める：消える
    await page.locator('body').click({ position: { x: 300, y: 300 } });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(310, 210);
    await expect.poll(() => opacityOf(page), { timeout: 6000 }).toBe('0');
    // つかんでいる間は、動かさなくても、消えない
    await page.mouse.move(310, 220);
    await expect.poll(() => opacityOf(page), { timeout: 3000 }).toBe('1');
    const q = await at(page, 6);
    await page.mouse.move(q.x, q.y);
    await page.mouse.down();
    await page.waitForTimeout(3200);
    expect(await opacityOf(page)).toBe('1');
    await page.mouse.up();
  });

  test('帯の上から、舞台（隔離した枠）の上へ出ても、約 2 秒で消える（枠の上の動きは、親に届かない）。消えたあと、舞台の上で動かすと戻る。消えている間に押しても、帯は、押せる状態には戻る', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1360, height: 800 });
    await app.open(page);
    await openDeck(page, app);
    await enterMax(page);
    const p = await at(page, 4);
    await page.mouse.move(p.x, p.y);
    await page.mouse.move(p.x, p.y - 150, { steps: 12 }); // 帯から、舞台（枠）の上へ
    await expect.poll(() => opacityOf(page), { timeout: 6000 }).toBe('0');
    await page.waitForTimeout(1500); // 消えたまま、戻らない（否定）の確認
    expect(await opacityOf(page)).toBe('0');
    await page.mouse.move(p.x + 40, p.y - 170, { steps: 4 }); // 舞台の上で動かす
    await expect.poll(() => opacityOf(page), { timeout: 3000 }).toBe('1');
    // 戻ったあと、枠は、また、ポインターを受ける（舞台の中のスライドへ、ホバーが届く）
    expect(await articleFrame(page).evaluate((e) => getComputedStyle(e).pointerEvents)).not.toBe('none');
  });

  for (const [w, h] of [
    [1360, 800],
    [760, 800],
    [500, 760],
    [375, 760],
  ] as const) {
    for (const [notes, scheme] of [
      ['なし', 'light'],
      ['短い', 'light'],
      ['長い', 'light'],
      ['短い', 'dark'],
      ['長い', 'dark'],
    ] as const) {
      test(`窓 ${w}×${h}・解説${notes}・${scheme}：浮かぶ帯は、解説のシート・ラベル・「範囲を選ぶ」・取っ手・小さな帯と重ならず、押せる（線・戻る・次へ・一覧）`, async ({
        page,
        app,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await app.open(page);
        await openDeck(page, app, scrubDeck(N, true));
        await enterMax(page);
        // 解説のあるスライドへ（なし＝1 枚目・短い＝2 枚目・長い＝5 枚目）
        const slide = notes === 'なし' ? 1 : notes === '短い' ? 2 : 5;
        await go(page, slide);
        if (notes !== 'なし') {
          await page.locator('.max-bar').getByRole('button', { name: '解説' }).click();
          await expect(page.locator('.slide-notes .sn-body')).toBeVisible();
        }
        await page.mouse.move(w / 2, h / 2);
        await expect(deckbar(page)).toBeVisible();
        await shot(page, `maxfloat-${w}-notes-${notes}-${scheme}`);
        const d = await rectOf(deckbar(page));
        const st = await rectOf(stageEl(page));
        expect(d.bottom).toBeCloseTo(st.bottom - 18, 0);
        expect(d.left).toBeGreaterThanOrEqual(-0.5);
        expect(d.right).toBeLessThanOrEqual(w + 0.5);
        // 帯の中身（ボタン・線）が、帯からはみ出さない（狭い窓は、線が 1 行を使う）
        for (const sel of ['.dk-bar', '.dk-prev', '.dk-count', '.dk-next', '.dk-list']) {
          const r = await rectOf(page.locator(sel));
          expect(r.left, `${sel} が帯の左へはみ出す`).toBeGreaterThanOrEqual(d.left - 0.5);
          expect(r.right, `${sel} が帯の右へはみ出す`).toBeLessThanOrEqual(d.right + 0.5);
          expect(r.bottom, `${sel} が帯の下へはみ出す`).toBeLessThanOrEqual(d.bottom + 0.5);
        }
        // 線は、押せる長さがある（狭い窓では 1 行を使う：帯の幅が 440px 前後でも、細い線にならない）
        if (w <= 760)
          expect(
            (await rectOf(page.locator('.dk-bar'))).right - (await rectOf(page.locator('.dk-bar'))).left,
          ).toBeGreaterThanOrEqual(w <= 500 ? 200 : 120);
        // 帯が、窓の中に全部ある・シートの下端まで含めて、シートと重ならない
        if (notes !== 'なし') {
          const sheet = await rectOf(page.locator('.slide-notes'));
          expect(overlap(d, sheet)).toBe(false);
          expect(d.bottom).toBeLessThanOrEqual(sheet.top + 0.5);
          expect(sheet.bottom).toBeLessThanOrEqual(h + 0.5);
        }
        const others: Array<[string, Locator]> = [
          ['小さな帯', page.locator('.max-bar')],
          ['左の取っ手', page.locator('.max-handle-l')],
          ['右の取っ手', page.locator('.max-handle-r')],
          ['ラベル', page.locator('.deck-labels')],
          ['範囲を選ぶ', page.locator('#regbtn')],
        ];
        for (const [name, loc] of others) {
          if (!(await loc.isVisible())) continue;
          expect(overlap(d, await rectOf(loc)), `帯が ${name} と重なっている`).toBe(false);
        }
        // 押せる：線・戻る・次へ・一覧の中心の最前面が、それ自身
        for (const sel of ['.dk-bar', '.dk-prev', '.dk-next', '.dk-list']) {
          const ok = await page.locator(sel).evaluate((e) => {
            const r = e.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !!top && (top === e || e.contains(top));
          });
          expect(ok, `${sel} が、ほかの要素に覆われている`).toBe(true);
        }
        const p = await at(page, 8);
        await page.mouse.click(p.x, p.y);
        await expect(count(page)).toHaveText(`8 / ${N}`);
        await page.getByRole('button', { name: '次へ進む' }).click();
        await expect(count(page)).toHaveText(`9 / ${N}`);
        // 「範囲を選ぶ」も使える（HTML のページ）
        if (await page.locator('#regbtn').isVisible()) {
          const ok = await page.locator('#regbtn').evaluate((e) => {
            const r = e.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !!top && (top === e || e.contains(top));
          });
          expect(ok).toBe(true);
        }
      });
    }
  }
});

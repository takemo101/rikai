// 密度ストリップ（F65）：本文の右端の細い縦の帯。コメントのスレッド 1 つに 1 つの目盛り（位置＝本文全体の高さに対する割合・種類＝色と長さと太さ）・見えている範囲の枠・
// 押すとスクロールしてカードを選ぶ・キーボード（Tab の止まりは 1 つ）・印を隠すと消える・狭い窓では出さない・ライト／ダーク・本文の幅・折り返し・範囲コメントの枠・番号の丸・関連の線を動かさない。実際の Chrome。資料・コメントは、作り物。
import type { Page } from '@playwright/test';
import { CHROME } from './env';
import { expect, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';
import { box, selectCard, ui } from './ui';

// Playwright は、既定で `--hide-scrollbars` を付ける（スクロールバーが、出ない）：従来型のスクロールバー（15px）のある窓でも、帯が重ならないことを測るため、外す
test.use({
  launchOptions: { executablePath: CHROME, args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] },
});

const SLUG = 'ds';
const N = 60;
const paras = Array.from({ length: N }, (_, i) => `段落${i + 1}です。猫は朝によく鳴きます。夜は静かに過ごします。`);
paras.splice(30, 0, '![色見本](assets/p.png)');
const DOC = `# 密度の確認\n\n${paras.join('\n\n')}\n`;
const R = { x: 0.1, y: 0.2, w: 0.4, h: 0.4 };

const strip = (page: Page) => page.locator('#density');
const ticks = (page: Page) => page.locator('#density .ds-tick');
const tick = (page: Page, tid: string) => page.locator(`#density .ds-tick[data-tid="${tid}"]`);

async function open(page: Page, app: RikaiApp, width = 1360, height = 900, doc = DOC) {
  await page.setViewportSize({ width, height });
  await app.switchTopic(page, SLUG, '密度の確認', doc, { 'p.png': makePng(600, 300) });
  // 本文が、新しいトピックのものになるまで待つ（前のトピックの本文に、コメントを付けにいかない）
  await expect(page.locator('#article h1')).toHaveText(/^(密度の確認|短い資料)$/);
  if (doc.includes('p.png'))
    await expect.poll(() => page.locator('#article img').evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
}

/** 本文の段落（quote）に、利用者のコメントを付ける（HTTP の /api/comment）。rect があれば、画像の範囲 */
async function post(
  page: Page,
  app: RikaiApp,
  at: string,
  text: string,
  anchor: { quote?: string; rect?: typeof R } = {},
) {
  const info = await page.evaluate((at) => {
    const b = [...document.querySelectorAll<HTMLElement>('#article [data-bid]')].find((e) =>
      at === 'img' ? e.querySelector('img') || e.tagName === 'IMG' : e.textContent?.includes(at),
    );
    if (!b) throw new Error('ブロックがありません');
    return { id: b.dataset.bid, hash: b.dataset.bhash, tag: b.tagName };
  }, at);
  const r = await page.request.post(`${app.origin}/api/comment`, {
    headers: { Origin: app.origin },
    data: {
      topic: SLUG,
      page: 'root',
      version: 1,
      anchor: {
        blockId: info.id,
        blockHash: info.hash,
        blockTag: info.tag,
        blockText: 'x',
        quote: anchor.quote ?? '',
        prefix: '',
        suffix: '',
        label: anchor.rect ? '範囲' : '',
        ...(anchor.rect ? { rect: anchor.rect } : {}),
      },
      text,
      images: [],
    },
  });
  expect(r.status()).toBe(200);
}

interface Ids {
  open: string;
  mine: string;
  region: string;
  resolved: string;
}

/** 4 つのスレッド：未解決（段落 6）・あなたの番（AI 起点。段落 20）・画像の範囲・解決済み（段落 50）。本文の順 */
async function seed(page: Page, app: RikaiApp): Promise<Ids> {
  await post(page, app, '段落6です', 'ふつうのコメント', { quote: '段落6です' });
  await app.apply({ threads: [{ page: 'root', anchor: { quote: '段落20です' }, body: '確認です' }] }, { topic: SLUG });
  await post(page, app, 'img', '画像の範囲', { rect: R });
  await post(page, app, '段落50です', '解決するコメント', { quote: '段落50です' });
  await expect(ui(page).threads).toHaveCount(4);
  const t = JSON.parse((await app.http(`/api/topic/${SLUG}`, { auth: true })).body);
  const idOf = (text: string): string =>
    t.threads.find((x: { messages: { text: string }[] }) => x.messages[0]?.text === text)?.id;
  const ids = {
    open: idOf('ふつうのコメント'),
    mine: idOf('確認です'),
    region: idOf('画像の範囲'),
    resolved: idOf('解決するコメント'),
  };
  const r = await page.request.post(`${app.origin}/api/resolve`, {
    headers: { Origin: app.origin },
    data: { topic: SLUG, thread: ids.resolved, resolved: true },
  });
  expect(r.status()).toBe(200);
  await expect(ticks(page)).toHaveCount(4);
  await expect(tick(page, ids.resolved)).toHaveAttribute('data-kind', 'resolved');
  return ids;
}

/** 対象の高さの割合（本文全体に対して）：DOM から、独立に測る（文＝最初の強調の最初の行・画像の範囲＝画像の高さに対する範囲の上端） */
const expectedRatio = (page: Page, tid: string, regionY?: number): Promise<number> =>
  page.evaluate(
    ([tid, regionY]) => {
      const sc = document.querySelector('#docscroll') as HTMLElement;
      let top: number;
      const mark = document.querySelector(`#article mark.hl[data-tid="${tid}"]`);
      if (mark) top = (mark.getClientRects()[0] as DOMRect).top;
      else {
        const r = (document.querySelector('#article img') as HTMLElement).getBoundingClientRect();
        top = r.top + (regionY ?? 0) * r.height;
      }
      return (top - sc.getBoundingClientRect().top + sc.scrollTop) / sc.scrollHeight;
    },
    [tid, regionY] as const,
  );

/** 目盛りの見える線の、帯の高さに対する割合（押せる範囲は、隣との境で区切るので、箱の中心ではなく、`--up` の所） */
const tickRatio = (page: Page, tid: string): Promise<number> =>
  page.evaluate((tid) => {
    const s = (document.querySelector('#density') as HTMLElement).getBoundingClientRect();
    const el = document.querySelector(`#density .ds-tick[data-tid="${tid}"]`) as HTMLElement;
    const t = el.getBoundingClientRect();
    return (t.top + Number.parseFloat(el.style.getPropertyValue('--up')) - s.top) / s.height;
  }, tid);

/** すべての目盛りが、対象の高さと対応する（描き直し・遅延の落ち着きを待つ） */
async function expectAligned(page: Page, ids: Ids, label: string) {
  // 変更の直後は、置き直し（rAF 1 回）の前：変更前の、合っていた位置を見て、通らないように、待つ
  for (let i = 0; i < 3; i++) await frames(page);
  for (const [name, tid] of Object.entries(ids)) {
    await expect
      .poll(
        async () =>
          Math.abs(
            (await tickRatio(page, tid)) - (await expectedRatio(page, tid, name === 'region' ? R.y : undefined)),
          ),
        {
          message: `${label}：${name}`,
        },
      )
      .toBeLessThan(0.004);
  }
}

// 描き直しの落ち着きを待つ（rAF 2 回）
const frames = (page: Page) =>
  page.evaluate(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    return promise;
  });

// 本文のスクロールが止まるまで待つ（滑らかなスクロールの途中で、測らない）
const scrollIdle = (page: Page) =>
  page.evaluate(() => {
    const sc = document.querySelector('#docscroll') as HTMLElement;
    const { promise, resolve } = Promise.withResolvers<void>();
    let last = -1;
    let still = 0;
    const step = (): void => {
      still = sc.scrollTop === last ? still + 1 : 0;
      last = sc.scrollTop;
      if (still >= 10) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return promise;
  });

const scrollTo = (page: Page, top: number | 'end') =>
  page.evaluate((top) => {
    const sc = document.querySelector('#docscroll') as HTMLElement;
    sc.scrollTop = top === 'end' ? sc.scrollHeight : top;
  }, top);

/** 目盛りの見た目（::before：幅・高さ・色）。種類ごと */
const looks = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, { w: number; h: number; color: string; track: string }> = {};
    const track = getComputedStyle(document.querySelector('#density .ds-track') as HTMLElement).backgroundColor;
    for (const t of document.querySelectorAll<HTMLElement>('#density .ds-tick')) {
      const cs = getComputedStyle(t, '::before');
      out[t.dataset.kind as string] = {
        w: Number.parseFloat(cs.width),
        h: Number.parseFloat(cs.height),
        color: cs.backgroundColor,
        track,
      };
    }
    return out;
  });

type Rgb = [number, number, number];
const rgbOf = (s: string): Rgb => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as Rgb;
const lum = ([r, g, b]: Rgb): number => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(rgbOf(a)), lum(rgbOf(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test.describe('密度ストリップ：目盛りと見えている範囲', () => {
  test('目盛りは、コメントの数だけ（本文の順）。位置は、対象の高さの割合と対応する。見えている範囲の枠は、スクロールに追従する', async ({
    page,
    app,
  }) => {
    await open(page, app);
    // コメントが 0 件の間は、出ない
    await expect(strip(page)).toHaveCount(0);
    const ids = await seed(page, app);
    await expect(strip(page)).toBeVisible();
    expect(await ticks(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tid))).toEqual([
      ids.open,
      ids.mine,
      ids.region,
      ids.resolved,
    ]);
    const sc = await page.locator('#docscroll').evaluate((e) => ({ s: e.scrollHeight, c: e.clientHeight }));
    expect(sc.s).toBeGreaterThan(sc.c * 2); // 長い資料
    await expectAligned(page, ids, 'スクロール 0');
    // スクロールしても、目盛りの位置は動かない（本文全体の中の位置）。枠が動く
    const frame = async () =>
      page.evaluate(() => {
        const s = (document.querySelector('#density .ds-track') as HTMLElement).getBoundingClientRect();
        const f = (document.querySelector('#density .ds-frame') as HTMLElement).getBoundingClientRect();
        const d = document.querySelector('#docscroll') as HTMLElement;
        return {
          top: (f.top - s.top) / s.height,
          height: f.height / s.height,
          wantTop: d.scrollTop / d.scrollHeight,
          wantHeight: d.clientHeight / d.scrollHeight,
        };
      });
    for (const to of [0, 1500, 'end'] as const) {
      await scrollTo(page, to);
      await expect
        .poll(async () => {
          const f = await frame();
          return Math.abs(f.top - Math.min(f.wantTop, 1 - f.wantHeight)) + Math.abs(f.height - f.wantHeight);
        })
        .toBeLessThan(0.01);
      await expectAligned(page, ids, `スクロール ${to}`);
    }
    const end = await frame();
    expect(end.top + end.height).toBeGreaterThan(0.98); // 下端まで来たら、枠の下端が、帯の下端
    // スクロールした状態で、置き直す（窓の高さが変わる）：割合は、スクロールの量を含めて、測る
    await scrollTo(page, 1200);
    await page.setViewportSize({ width: 1360, height: 760 });
    await expectAligned(page, ids, 'スクロール 1200・窓の高さ 760');
    // 名前：番号（番号の丸・カードと同じ）と、種類の言葉（色だけに頼らない）
    await expect(page.getByRole('button', { name: 'コメント 2（あなたの番）' })).toHaveAttribute('data-tid', ids.mine);
    await expect(page.getByRole('button', { name: 'コメント 1（未解決）' })).toHaveAttribute('data-tid', ids.open);
    await expect(page.getByRole('button', { name: 'コメント 4（解決済み）' })).toHaveAttribute(
      'data-tid',
      ids.resolved,
    );
  });

  test('種類は、色・長さ・太さで違う（色だけにしない）。返信すると「あなたの番」が未解決に・解決すると解決済みに変わる', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    const l = await looks(page);
    expect(l.mine?.w).toBeGreaterThan(l.open?.w ?? 99);
    expect(l.open?.w).toBeGreaterThan(l.resolved?.w ?? 99);
    expect(l.mine?.h).toBeGreaterThan(l.open?.h ?? 99);
    expect(l.open?.h).toBeGreaterThan(l.resolved?.h ?? 99);
    expect(new Set([l.mine?.color, l.open?.color, l.resolved?.color]).size).toBe(3);
    const u = ui(page);
    // あなたの番のスレッドに、返信を書く（未送信の自分の発言が最後になる）→ 未解決の見た目
    const mineCard = u.threads.filter({ hasText: '確認です' });
    await selectCard(mineCard);
    await mineCard.locator('textarea').fill('返信です');
    await mineCard.getByRole('button', { name: '追加', exact: true }).click();
    await expect(tick(page, ids.mine)).toHaveAttribute('data-kind', 'open');
    await expect(tick(page, ids.mine)).toHaveAccessibleName('コメント 2（未解決）');
    // 未解決のスレッドを解決すると、解決済み（薄く・短く・細く）
    const openCard = u.threads.filter({ hasText: 'ふつうのコメント' });
    await selectCard(openCard);
    await openCard.getByRole('button', { name: '解決', exact: true }).click();
    await expect(tick(page, ids.open)).toHaveAttribute('data-kind', 'resolved');
    const after = await looks(page);
    expect(after.mine).toBeUndefined(); // あなたの番は、もうない
    expect(after.resolved?.w).toBe(l.resolved?.w);
    expect(after.open?.w).toBe(l.open?.w);
  });

  test('ライト・ダーク：目盛りと枠が、帯の背景から読める（あなたの番・未解決：3:1 以上。解決済みは「薄い」が、帯と区別できる）', async ({
    page,
    app,
  }) => {
    await open(page, app);
    await seed(page, app);
    const min = { mine: 3, open: 3, resolved: 1.8 };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
        .toBe(scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(9, 9, 11)');
      const l = await looks(page);
      for (const k of ['mine', 'open', 'resolved'] as const) {
        const v = l[k];
        if (!v) throw new Error(`${scheme} ${k}：目盛りがありません`);
        expect(contrast(v.color, v.track), `${scheme} ${k}`).toBeGreaterThanOrEqual(min[k]);
      }
      expect(new Set(Object.values(l).map((v) => v.color)).size, `${scheme}：色が、3 種類`).toBe(3);
      // 見えている範囲の枠：帯から、見分けられる
      const frame = await page.evaluate(() => {
        const f = getComputedStyle(document.querySelector('#density .ds-frame') as HTMLElement);
        return { border: f.borderTopColor, width: Number.parseFloat(f.borderTopWidth) };
      });
      expect(frame.width).toBeGreaterThan(0);
      expect(contrast(frame.border, l.mine?.track ?? ''), `${scheme} 枠`).toBeGreaterThanOrEqual(3);
    }
  });
});

test.describe('密度ストリップ：操作', () => {
  test('目盛りを押すと、対象が画面の中央へスクロールし、右のカードを選ぶ（本文の強調を押したときと同じ）。1 枚だけ見る状態は、解く', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    const u = ui(page);
    const centered = (tid: string) =>
      page.evaluate((tid) => {
        const sc = (document.querySelector('#docscroll') as HTMLElement).getBoundingClientRect();
        const m = (
          document.querySelector(`#article mark.hl[data-tid="${tid}"]`) as HTMLElement
        ).getBoundingClientRect();
        return Math.abs(m.top + m.height / 2 - (sc.top + sc.height / 2));
      }, tid);
    const inView = (tid: string) =>
      page.evaluate((tid) => {
        const sc = (document.querySelector('#docscroll') as HTMLElement).getBoundingClientRect();
        const m = (
          document.querySelector(`#article mark.hl[data-tid="${tid}"]`) as HTMLElement
        ).getBoundingClientRect();
        return m.top >= sc.top && m.bottom <= sc.bottom;
      }, tid);
    await scrollTo(page, 0);
    await tick(page, ids.mine).click();
    await expect.poll(() => centered(ids.mine)).toBeLessThan(40); // 段落 20 が、中央へ
    await expect(page.locator(`#threads .thread.active[data-tid="${ids.mine}"]`)).toBeVisible();
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.mine);
    await expect(page.locator('#article mark.hl.active')).toHaveAttribute('data-tid', ids.mine);
    await expect(tick(page, ids.mine)).toHaveAttribute('aria-current', 'true');
    await expect(tick(page, ids.open)).not.toHaveAttribute('aria-current', 'true');
    // 本文の強調を押したときと、同じ選び方：別の目盛りを押すと、選びが移る
    await tick(page, ids.open).click();
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.open);
    await expect.poll(() => inView(ids.open)).toBe(true); // 先頭の近く：中央までは、動けないが、見える
    // 解決済みも、押せる：そのカードを選ぶ（解決済みの一覧の中で、開く）
    await tick(page, ids.resolved).click();
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.resolved);
    await expect.poll(() => inView(ids.resolved)).toBe(true);
    // 番号の丸を押す（1 枚だけ見る）→ 目盛りを押すと、一覧へ戻る
    await page.locator('#threads .tab', { hasText: '未解決' }).click();
    await scrollTo(page, 0);
    await page.locator(`#badges .bno[data-tid="${ids.open}"]`).click();
    await expect(u.threads).toHaveCount(1);
    await tick(page, ids.mine).click();
    await expect(u.threads).toHaveCount(3);
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.mine);
  });

  test('未解決の目盛りを、「解決済み」のタブから押すと、「未解決」へ戻って、そのカードが見える（押したのに、何も起きないように見えない）', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    await page.locator('#threads .tab', { hasText: '解決済み' }).click();
    await expect(page.locator('#threads .tab.on')).toContainText('解決済み');
    await expect(ui(page).threads).toHaveCount(0); // 解決済みは 1 行（.donerow）。未解決のカードは、一覧にない
    await tick(page, ids.open).click();
    await expect(page.locator('#threads .tab.on')).toContainText('未解決');
    await expect(page.locator(`#threads .thread.active[data-tid="${ids.open}"]`)).toBeVisible();
  });

  test('近い目盛り（同じ節の、隣どうしの段落）も、どれも、本物のマウスで押せる（後ろの目盛りに隠れた目盛りがない）', async ({
    page,
    app,
  }) => {
    const dense = `# 密度の確認\n\n${Array.from({ length: 160 }, (_, i) => `段落${i + 1}です。猫は朝によく鳴きます。夜は静かに過ごします。`).join('\n\n')}\n`;
    await open(page, app, 1360, 900, dense);
    for (const n of [80, 81, 82, 83])
      await post(page, app, `段落${n}です`, `近いコメント ${n}`, { quote: `段落${n}です` });
    await expect(ticks(page)).toHaveCount(4);
    // 目盛りの見える線の位置（押せる範囲の上端＋--up）を、実際のマウスで押す
    const pos = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#density .ds-tick')].map((t) => {
        const r = t.getBoundingClientRect();
        return {
          tid: t.dataset.tid as string,
          x: r.left + r.width / 2,
          y: r.top + Number.parseFloat(t.style.getPropertyValue('--up')),
        };
      }),
    );
    expect(Math.max(...pos.map((p) => p.y)) - Math.min(...pos.map((p) => p.y))).toBeLessThan(30); // 近い：9px 高の箱では、重なる
    for (const p of pos) {
      await page.mouse.click(p.x, p.y);
      await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', p.tid);
    }
  });

  test('キーボード：Tab の止まりは 1 つ（目盛りの数だけ、増やさない）。矢印・Home・End で目盛りの間を動き、Enter で選ぶ。Tab で帯を出る', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    const order = [ids.open, ids.mine, ids.region, ids.resolved];
    await expect(strip(page)).toHaveAttribute('role', 'toolbar');
    await expect(strip(page)).toHaveAccessibleName(/コメントの位置/);
    await expect(page.locator('#density .ds-tick[tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#density .ds-tick[tabindex="-1"]')).toHaveCount(3);
    await expect(page.locator('#density .ds-tick[tabindex="0"]')).toHaveAttribute('data-tid', ids.mine); // 最初は、あなたの番
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.tid);
    await page.locator('#density .ds-tick[tabindex="0"]').focus();
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe(order[2]);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown'); // 端で止まる
    expect(await focused()).toBe(order[3]);
    await page.keyboard.press('Home');
    expect(await focused()).toBe(order[0]);
    await page.keyboard.press('ArrowUp'); // 端で止まる
    expect(await focused()).toBe(order[0]);
    await page.keyboard.press('End');
    expect(await focused()).toBe(order[3]);
    // 止まりは、直前にフォーカスした 1 つに移る
    await expect(page.locator('#density .ds-tick[tabindex="0"]')).toHaveAttribute('data-tid', ids.resolved);
    // Enter：選ぶ（カードを選び、対象へスクロール）
    await scrollTo(page, 0);
    await page.keyboard.press('Enter');
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.resolved);
    // Tab：帯を出る（帯の中の、ほかの目盛りへは、動かない）。Shift+Tab：同じ目盛りへ戻る
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#density'))).toBe(false);
    await page.keyboard.press('Shift+Tab');
    expect(await focused()).toBe(ids.resolved);
  });

  test('選択中の輪と、キーボードの焦点の輪は、見分けられる：選択中は、目盛りが太く、ぴったり貼りついた塗りの輪／焦点は、隙間を空けた別の色の輪（色だけにしない）。ライト・ダークで、帯から 3:1 以上', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    await scrollTo(page, 0);
    const ring = (tid: string) =>
      page.evaluate((tid) => {
        const t = document.querySelector(`#density .ds-tick[data-tid="${tid}"]`) as HTMLElement;
        const cs = getComputedStyle(t, '::before');
        const shadow = cs.boxShadow;
        return {
          selected: t.getAttribute('aria-current') === 'true',
          focus: t.matches(':focus-visible'),
          h: Number.parseFloat(cs.height),
          shadow:
            shadow === 'none'
              ? null
              : {
                  color: shadow.match(/rgba?\([^)]*\)/)?.[0] ?? '',
                  spread: Number.parseFloat(shadow.split(') ')[1]?.split(' ')[3] ?? '0'),
                },
          outline:
            cs.outlineStyle === 'none'
              ? null
              : {
                  color: cs.outlineColor,
                  width: Number.parseFloat(cs.outlineWidth),
                  offset: Number.parseFloat(cs.outlineOffset),
                },
          track: getComputedStyle(document.querySelector('#density .ds-track') as HTMLElement).backgroundColor,
        };
      }, tid);
    const plain = await ring(ids.mine);
    expect(plain.selected || plain.focus).toBe(false);
    // 選ぶ（マウス）：焦点の輪は、出ない。選択中の輪だけ
    await tick(page, ids.mine).click();
    await expect(tick(page, ids.mine)).toHaveAttribute('aria-current', 'true');
    await page.mouse.move(5, 5);
    const sel = await ring(ids.mine);
    expect(sel.focus).toBe(false);
    expect(sel.shadow?.spread, '選択中：塗りの輪').toBeGreaterThanOrEqual(2);
    expect(sel.outline, '選択中：焦点の輪は、出ない').toBeNull();
    expect(sel.h - plain.h, '選択中：目盛りが、太い').toBe(2);
    // キーボードで、ほかの目盛りへ焦点を動かす：焦点の輪だけ（塗りの輪は、選んだ目盛りに残る）
    await page.keyboard.press('ArrowDown');
    const other = await ring(ids.region);
    expect(other.focus).toBe(true);
    expect(other.selected).toBe(false);
    expect(other.shadow, '焦点だけ：塗りの輪は、ない').toBeNull();
    expect(other.outline?.width).toBeGreaterThanOrEqual(2);
    expect(other.outline?.offset, '焦点：隙間を空けた輪').toBeGreaterThanOrEqual(3);
    expect((await ring(ids.mine)).shadow, '選択中の輪は、焦点が離れても残る').not.toBeNull();
    // 選択中の目盛りに焦点が戻る：両方。焦点の輪は、塗りの輪の外側（隙間つき）で、色も違う
    await page.keyboard.press('ArrowUp');
    const both = await ring(ids.mine);
    expect(both.focus && both.selected).toBe(true);
    expect(both.shadow).not.toBeNull();
    expect(both.outline).not.toBeNull();
    expect(both.outline?.offset ?? 0, '焦点の輪は、塗りの輪の外側').toBeGreaterThan(both.shadow?.spread ?? 0);
    expect(both.outline?.color).not.toBe(both.shadow?.color);
    // ライト・ダーク：どちらの輪も、帯の背景から 3:1 以上
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
        .toBe(scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(9, 9, 11)');
      const r = await ring(ids.mine);
      expect(contrast(r.shadow?.color ?? '', r.track), `${scheme} 選択中の輪`).toBeGreaterThanOrEqual(3);
      expect(contrast(r.outline?.color ?? '', r.track), `${scheme} 焦点の輪`).toBeGreaterThanOrEqual(3);
    }
  });
});

test.describe('密度ストリップ：出す・出さない', () => {
  test('コメントの印を隠すと消える。出すと戻る。リロードしても、隠したまま（F56）', async ({ page, app }) => {
    await open(page, app);
    await seed(page, app);
    await expect(ticks(page)).toHaveCount(4);
    await page.locator('#marks-toggle').click();
    await expect(page.locator('body.hide-marks')).toHaveCount(1);
    await expect(strip(page)).toHaveCount(0);
    expect(await ticks(page).count()).toBe(0);
    await page.reload();
    await page.locator('#article .blk').first().waitFor();
    await expect(page.locator('body.hide-marks')).toHaveCount(1);
    await page.waitForTimeout(600);
    await expect(strip(page)).toHaveCount(0);
    await page.locator('#marks-toggle').click();
    await expect(ticks(page)).toHaveCount(4);
    await expect(strip(page)).toBeVisible();
  });

  test('1 画面に収まる資料・コメントのない資料では、出ない', async ({ page, app }) => {
    const short = '# 短い資料\n\n段落1です。猫は朝によく鳴きます。\n\n段落2です。夜は静かです。\n';
    await open(page, app, 1360, 900, short);
    await post(page, app, '段落1です', 'コメント', { quote: '段落1です' });
    await expect(ui(page).threads).toHaveCount(1);
    await expect(ui(page).bno).toHaveCount(1);
    await page.waitForTimeout(600);
    await expect(strip(page)).toHaveCount(0); // 概観が要らない（番号の丸で、見えている）
    // 窓を低くして、スクロールが要るようになると、出る
    await page.setViewportSize({ width: 1360, height: 300 });
    await expect
      .poll(() => page.locator('#docscroll').evaluate((e) => e.scrollHeight - e.clientHeight))
      .toBeGreaterThan(1);
    await expect(strip(page)).toBeVisible();
    await expect(ticks(page)).toHaveCount(1);
  });

  test('終了したトピック（F54）では出て、押せる（読む操作）。版を並べて比べる画面（F44）では、出ない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    await app.apply(
      { revisions: [{ page: 'root', markdown: DOC.replace('段落3です。', '段落3です。追記です。') }] },
      { topic: SLUG },
    );
    await expect(page.locator('#docbar select option')).toHaveCount(2);
    await page.locator('#btn-compare').click();
    await expect(page.locator('#compare')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#compare')).toHaveCount(0);
    await page.locator('#docbar select').selectOption('1');
    await expect(tick(page, ids.mine)).toBeVisible();
    // 終了
    const u = ui(page);
    await u.end.click();
    await u.enddlg.getByRole('button', { name: '終了する' }).click();
    await expect(u.closedbar).toBeVisible();
    await expect(strip(page)).toBeVisible();
    await expect(ticks(page)).toHaveCount(4);
    await scrollTo(page, 0);
    await tick(page, ids.mine).click();
    await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.mine);
  });
});

test.describe('密度ストリップ：窓の大きさ・本文を動かさない', () => {
  test('1360・1100・960：本文の右の余白に収まり（本文・スクロールバー・「範囲を選ぶ」に重ならない）、はみ出さない。900・760 以下は、本文に重なるので出さない', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    for (const w of [1360, 1100, 960]) {
      await page.setViewportSize({ width: w, height: 900 });
      await expect(tick(page, ids.mine)).toBeVisible();
      for (const classic of [false, true]) {
        // 従来型のスクロールバー（15px）を、足す：帯は、その内側
        await page.evaluate((on) => {
          document.querySelector('#density-probe')?.remove();
          if (!on) return;
          const s = document.createElement('style');
          s.id = 'density-probe';
          s.textContent =
            '#docscroll::-webkit-scrollbar { width: 15px; } #docscroll::-webkit-scrollbar-thumb { background: #888; }';
          document.head.append(s);
        }, classic);
        await expect
          .poll(
            async () => {
              const g = await page.evaluate(() => {
                const r = (s: string) => (document.querySelector(s) as HTMLElement | null)?.getBoundingClientRect();
                const sc = document.querySelector('#docscroll') as HTMLElement;
                return {
                  strip: r('#density'),
                  article: r('#article'),
                  doc: r('#docscroll'),
                  reg: r('#regbtn'),
                  sb: sc.offsetWidth - sc.clientWidth,
                  overflowX: sc.scrollWidth - sc.clientWidth,
                  pageX: document.documentElement.scrollWidth - window.innerWidth,
                };
              });
              if (!g.strip || !g.article || !g.doc || !g.reg) return 'missing';
              const bad: string[] = [];
              if (g.strip.left < g.article.right) bad.push('本文に重なる');
              if (g.strip.right > g.doc.right - g.sb) bad.push('スクロールバーに重なる');
              if (classic && g.sb < 10) bad.push('従来型のスクロールバーが出ていない');
              if (g.strip.top < g.doc.top || g.strip.bottom > g.doc.bottom) bad.push('本文の上下の外');
              const overlap =
                g.strip.left < g.reg.right &&
                g.strip.right > g.reg.left &&
                g.strip.top < g.reg.bottom &&
                g.strip.bottom > g.reg.top;
              if (overlap) bad.push('「範囲を選ぶ」に重なる');
              if (g.overflowX !== 0 || g.pageX !== 0) bad.push('横にはみ出す');
              return bad.join('・');
            },
            { message: `${w}px${classic ? '・従来型のスクロールバー' : ''}` },
          )
          .toBe('');
      }
      await page.evaluate(() => document.querySelector('#density-probe')?.remove());
    }
    for (const w of [900, 760]) {
      await page.setViewportSize({ width: w, height: 900 });
      await expect(strip(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    }
    await page.setViewportSize({ width: 1360, height: 900 });
    await expect(strip(page)).toBeVisible(); // 戻すと、出る
  });

  test('帯の寸法：幅 20px・目盛りの線 20×5・14×4・8×3（あなたの番・未解決・解決済み）・押せる範囲は帯の幅いっぱい・離れた目盛りの押せる高さ 24px・本文との隙間 8〜24px・右端から 6px（1600・1360・1100・960・901）。帯の左右の端の、どこを押しても選べる', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    for (const w of [1600, 1360, 1100, 960, 901]) {
      await page.setViewportSize({ width: w, height: 900 });
      await expect(tick(page, ids.mine)).toBeVisible();
      await frames(page);
      const g = await page.evaluate(() => {
        const sc = document.querySelector('#docscroll') as HTMLElement;
        const s = (document.querySelector('#density') as HTMLElement).getBoundingClientRect();
        return {
          strip: { left: s.left, right: s.right, width: s.width },
          article: (document.querySelector('#article') as HTMLElement).getBoundingClientRect().right,
          contentRight: sc.getBoundingClientRect().left + sc.clientLeft + sc.clientWidth,
          ticks: [...document.querySelectorAll<HTMLElement>('#density .ds-tick')].map((t) => {
            const r = t.getBoundingClientRect();
            return { left: r.left, width: r.width, height: r.height };
          }),
        };
      });
      const label = `${w}px`;
      expect(g.strip.width, label).toBe(20);
      expect(g.contentRight - g.strip.right, `${label}：本文の領域の右端から`).toBeCloseTo(6, 0);
      if (w <= 1360) {
        const gap = g.strip.left - g.article;
        expect(gap, `${label}：本文との隙間`).toBeGreaterThanOrEqual(8);
        expect(gap, `${label}：本文との隙間`).toBeLessThanOrEqual(24);
      }
      expect(g.ticks, label).toHaveLength(4);
      for (const t of g.ticks) {
        expect(t.left, `${label}：押せる範囲の左端`).toBeCloseTo(g.strip.left, 0);
        expect(t.width, `${label}：押せる範囲の幅（帯の幅いっぱい）`).toBeCloseTo(20, 0);
        expect(t.height, `${label}：離れた目盛りの押せる高さ`).toBeCloseTo(24, 0);
      }
      const l = await looks(page);
      expect([l.mine?.w, l.mine?.h], `${label}：あなたの番`).toEqual([20, 5]);
      expect([l.open?.w, l.open?.h], `${label}：未解決`).toEqual([14, 4]);
      expect([l.resolved?.w, l.resolved?.h], `${label}：解決済み`).toEqual([8, 3]);
    }
    // 帯の左右の端（本物のマウス）：押せる範囲は、帯の幅いっぱい
    await page.setViewportSize({ width: 1360, height: 900 });
    await expect(tick(page, ids.mine)).toBeVisible();
    await frames(page);
    const at = await page.evaluate((tid) => {
      const t = document.querySelector(`#density .ds-tick[data-tid="${tid}"]`) as HTMLElement;
      const r = t.getBoundingClientRect();
      return { left: r.left, right: r.right, y: r.top + Number.parseFloat(t.style.getPropertyValue('--up')) };
    }, ids.mine);
    for (const x of [at.left + 1, at.right - 1]) {
      await page.mouse.click(x, at.y);
      await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.mine);
      await tick(page, ids.open).click();
      await expect(page.locator('#threads .thread.active')).toHaveAttribute('data-tid', ids.open);
    }
  });

  test('帯の有無で、本文の幅・行の折り返し・範囲コメントの枠・番号の丸・関連の線の、位置と描画が変わらない（あり・なしで実測して比べる）', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    // 範囲のコメントを選ぶ：枠（.regionbox）・関連の線が出る
    await scrollTo(page, 0);
    await page.locator(`#threads .thread[data-tid="${ids.region}"] .th-head`).click();
    await expect(page.locator(`#badges .regionbox[data-tid="${ids.region}"]`)).toBeVisible();
    await expect(page.locator('#links path[data-tid]')).not.toHaveCount(0);
    await scrollIdle(page); // 選んだカードへの、滑らかなスクロールが、終わるまで
    await frames(page);
    const measure = () =>
      page.evaluate(() => {
        const r = (e: Element) => {
          const b = e.getBoundingClientRect();
          return [b.left, b.top, b.width, b.height];
        };
        const sc = document.querySelector('#docscroll') as HTMLElement;
        return {
          article: r(document.querySelector('#article') as Element),
          scrollbox: [sc.clientWidth, sc.clientHeight, sc.scrollWidth, sc.scrollHeight],
          paragraphs: [...document.querySelectorAll('#article > p')].map((p) => r(p)), // 行の折り返しは、高さに出る
          regionboxes: [...document.querySelectorAll('#badges .regionbox')].map((e) => [
            (e as HTMLElement).dataset.tid,
            r(e),
          ]),
          badges: [...document.querySelectorAll('#badges .bno')].map((e) => [(e as HTMLElement).dataset.tid, r(e)]),
          links: [...document.querySelectorAll('#links path')].map((p) => [
            p.getAttribute('data-tid'),
            p.getAttribute('d'),
          ]),
          marks: [...document.querySelectorAll('#article mark.hl')].map((m) => r(m)),
        };
      });
    await expect(strip(page)).toBeVisible();
    const withStrip = await measure();
    expect(withStrip.regionboxes.length).toBeGreaterThan(0);
    expect(withStrip.links.length).toBeGreaterThan(0);
    await page.addStyleTag({ content: '#density { display: none !important; }' }); // 帯だけを消す（測るだけ）
    await expect(strip(page)).toBeHidden();
    await scrollIdle(page);
    await frames(page);
    const without = await measure();
    expect(without).toEqual(withStrip);
    // 帯は、本文の列を増やさない：帯は、本文（#docscroll）の外
    expect(
      await page.evaluate(() => !!document.querySelector('#docscroll')?.contains(document.querySelector('#density'))),
    ).toBe(false);
  });

  test('位置の再計算：本文の高さが後から変わる（図・数式・画像の遅延描画の代わり）・窓の高さを変える・版を切り替えるとき、目盛りが対象に合う', async ({
    page,
    app,
  }) => {
    await open(page, app);
    const ids = await seed(page, app);
    await expectAligned(page, ids, '最初');
    const before = await tickRatio(page, ids.mine);
    // 先頭の段落が、後から高くなる（遅れて描かれる図・数式・画像の高さ）
    await page.evaluate(() => {
      (document.querySelector('#article > p') as HTMLElement).style.paddingBottom = '700px';
    });
    await expectAligned(page, ids, '本文が高くなった');
    expect(Math.abs((await tickRatio(page, ids.mine)) - before)).toBeGreaterThan(0.02); // 実際に、動いた
    // 窓の高さ
    await page.setViewportSize({ width: 1360, height: 600 });
    await expectAligned(page, ids, '窓が低くなった');
    await page.setViewportSize({ width: 1360, height: 1000 });
    await expectAligned(page, ids, '窓が高くなった');
    // 右のパネルの幅を広げる：本文の右端が左へ動く。帯は、付いてくる
    const x0 = (await box(strip(page))).x;
    const h = await box(page.locator('#panel-resizer'));
    await page.mouse.move(h.x + h.width / 2, h.y + 200);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 - 120, h.y + 200, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => x0 - (await box(strip(page))).x).toBeGreaterThan(100);
    await expectAligned(page, ids, 'パネルを広げた');
    // 版を切り替える（v2：先頭に、段落が足される）
    await page.evaluate(() => {
      (document.querySelector('#article > p') as HTMLElement).style.paddingBottom = '';
    });
    const intro = Array.from({ length: 12 }, (_, i) => `追加の段落${i + 1}です。`).join('\n\n');
    await app.apply(
      { revisions: [{ page: 'root', markdown: DOC.replace('# 密度の確認\n\n', `# 密度の確認\n\n${intro}\n\n`) }] },
      { topic: SLUG },
    );
    await expect(page.locator('#docbar select option')).toHaveCount(2);
    await page.locator('#docbar select').selectOption('2');
    await expect(page.locator('#article')).toContainText('追加の段落12です');
    await expect(ticks(page)).toHaveCount(4);
    await expectAligned(page, ids, 'v2');
    await page.locator('#docbar select').selectOption('1');
    await expect(page.locator('#article')).not.toContainText('追加の段落12です');
    await expectAligned(page, ids, 'v1 へ戻した');
  });
});

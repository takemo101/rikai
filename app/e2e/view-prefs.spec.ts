// 本文の見え方（F66）：上のバーの「表示」ボタン → ポップオーバーで、本文の幅・書体・文字サイズを選ぶ。実際の Chrome・本物のマウス・キー。資料・コメントは、作り物。
// 確かめること：選ぶと、本文の幅・書体・サイズが変わる（実測）／リロードしても残る／「既定に戻す」／保存が壊れている・知らない値は、その項目だけ既定／
// 範囲コメントの枠・番号の丸・関連の線・密度ストリップが、3 つの設定の組み合わせ・窓の幅（1360・1100・760）でも、対象に追従する・本文に重ならない／画像・表・コードが、はみ出さない／
// キーボードだけで操作できる（Esc で閉じて、焦点がボタンへ戻る・外を押す・Tab で外へ）／ライト・ダークで読める。
import type { Page } from '@playwright/test';
import { CHROME } from './env';
import { expect, type RikaiApp, test } from './fixtures';
import { makePng } from './samples';
import { box, ui } from './ui';

// 従来型のスクロールバーでも、帯が本文に重ならないことを測るため、`--hide-scrollbars` を外す（density.spec と同じ）
test.use({
  launchOptions: { executablePath: CHROME, args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] },
});

const SLUG = 'vp';
const BT = '```';
const LONG = '猫は朝によく鳴きます。夜は静かに過ごします。日向でよく丸くなり、水もたくさん飲みます。'.repeat(3);
const paras = Array.from({ length: 40 }, (_, i) => `段落${i + 1}です。${LONG}`);
paras.splice(3, 0, '![色見本](assets/p.png)');
paras.splice(
  6,
  0,
  `| 列1 | 列2 | 列3 | 列4 | 列5 | 列6 | 列7 | 列8 |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| ${Array.from({ length: 8 }, () => 'x'.repeat(30)).join(' | ')} |`,
);
paras.splice(8, 0, `${BT}js\nconst longLine = "${'x'.repeat(160)}";\n${BT}`);
const DOC = `# 表示の確認\n\n${paras.join('\n\n')}\n`;
const R = { x: 0.1, y: 0.2, w: 0.4, h: 0.4 };

const btn = (page: Page) => page.locator('#btn-view');
const pop = (page: Page) => page.locator('#view-menu .viewpop');
const radio = (page: Page, key: 'width' | 'font' | 'size', label: string) =>
  pop(page).locator(`fieldset[data-key="${key}"] label.viewopt`, { hasText: new RegExp(`^${label}$`) });

async function open(page: Page, app: RikaiApp, width = 1360, height = 900) {
  await page.setViewportSize({ width, height });
  await app.switchTopic(page, SLUG, '表示の確認', DOC, { 'p.png': makePng(600, 300) });
  await expect(page.locator('#article h1')).toHaveText(/^(表示の確認|短い資料)$/);
  await expect.poll(() => page.locator('#article img').evaluate((i) => (i as HTMLImageElement).complete)).toBe(true);
}

/** 本文のブロック（含む文字）に、利用者のコメントを付ける（HTTP の /api/comment） */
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
        label: anchor.rect ? '範囲' : anchor.quote ? '' : '対象全体',
        ...(anchor.rect ? { rect: anchor.rect } : {}),
      },
      text,
      images: [],
    },
  });
  expect(r.status()).toBe(200);
}

/** 文（段落 5 の、2 行以上にまたがる引用）・画像の範囲・コードのブロック全体の、3 つ */
const QUOTE =
  '段落5です。猫は朝によく鳴きます。夜は静かに過ごします。日向でよく丸くなり、水もたくさん飲みます。猫は朝に';
async function seed(page: Page, app: RikaiApp) {
  await post(page, app, '段落5です', '文のコメント', { quote: QUOTE });
  await post(page, app, 'img', '範囲のコメント', { rect: R });
  await post(page, app, 'longLine', 'コードのコメント');
  await expect(ui(page).threads).toHaveCount(3);
  const t = JSON.parse((await app.http(`/api/topic/${SLUG}`, { auth: true })).body);
  const idOf = (text: string): string =>
    t.threads.find((x: { messages: { text: string }[] }) => x.messages[0]?.text === text)?.id;
  return { text: idOf('文のコメント'), region: idOf('範囲のコメント'), code: idOf('コードのコメント') };
}

const frames = (page: Page) =>
  page.evaluate(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    return promise;
  });

/** リロードのあと：本文（表・コードまで）が描かれるまで待つ */
const ready = async (page: Page) => {
  await expect(page.locator('#article h1')).toBeVisible();
  await expect(page.locator('#article pre')).toBeVisible();
  await expect(page.locator('#article table')).toBeVisible();
};

const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('rikai-ui') ?? '{}').view);

/** 本文（#article）の、幅・書体・段落の文字サイズ・見出し・表・コードの文字サイズ */
const look = (page: Page) =>
  page.evaluate(() => {
    const a = document.querySelector('#article') as HTMLElement;
    const px = (sel: string): number =>
      Number.parseFloat(getComputedStyle(a.querySelector(sel) as HTMLElement).fontSize);
    return {
      width: a.getBoundingClientRect().width,
      family: getComputedStyle(a).fontFamily,
      p: px('p'),
      h1: px('h1'),
      h2: a.querySelector('h2') ? px('h2') : 0,
      table: px('table'),
      pre: px('pre'),
      attrs: ['width', 'font', 'size'].map((k) => document.documentElement.getAttribute(`data-view-${k}`)),
    };
  });

/** 左の一覧が開いた窓（1101px〜）の、本文の上限（CSS の --article-w。実測値で言う）と、本文の列の中身の幅 */
const widths = (page: Page) =>
  page.evaluate(() => {
    const sc = document.querySelector('#docscroll') as HTMLElement;
    const cs = getComputedStyle(sc);
    const avail = sc.clientWidth - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight);
    const cap = Number.parseFloat(getComputedStyle(document.querySelector('#article') as HTMLElement).maxWidth);
    return { cap, avail, article: (document.querySelector('#article') as HTMLElement).getBoundingClientRect().width };
  });

test.describe('表示の設定：ボタン・ポップオーバー・本文への効き方・保存', () => {
  test('既定は従来のまま。選ぶと、幅・書体・文字サイズが、本文に（実測）。リロードしても残る。「既定に戻す」で戻る', async ({
    page,
    app,
  }) => {
    await open(page, app, 1800, 900); // 広い窓：本文の上限が、列の幅より小さく、幅の差が、そのまま見える
    await expect(btn(page)).toBeVisible();
    await expect(btn(page)).toHaveAttribute('aria-label', /表示/);
    await expect(btn(page)).toHaveAttribute('title', /表示/);
    await expect(btn(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(pop(page)).toHaveCount(0);
    const base = await look(page);
    expect(base.attrs).toEqual([null, null, null]); // 既定は、属性なし＝従来の見た目
    expect(base.p).toBe(15);
    expect(base.h1).toBe(24);
    expect(base.table).toBe(14);
    expect(base.pre).toBe(13);
    const w0 = await widths(page);
    expect(w0.cap).toBe(760);
    expect(w0.article).toBeCloseTo(760, 0);

    // 開く：ボタンの状態（aria-expanded）・選んでいるラジオに焦点
    await btn(page).click();
    await expect(btn(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(pop(page)).toBeVisible();
    await expect(pop(page).locator('input:checked')).toHaveCount(3);
    for (const [key, label] of [
      ['width', 'ふつう'],
      ['font', 'ゴシック'],
      ['size', 'ふつう'],
    ] as const)
      await expect(radio(page, key, label).locator('input')).toBeChecked();

    // 幅：広い／狭い
    await radio(page, 'width', '広い').click();
    await expect.poll(async () => (await widths(page)).article).toBeCloseTo(912, 0);
    await radio(page, 'width', '狭い').click();
    await expect.poll(async () => (await widths(page)).article).toBeCloseTo(646, 0);
    // 書体：明朝（システムのフォントだけ）
    await radio(page, 'font', '明朝').click();
    const m = await look(page);
    expect(m.family).toMatch(/Mincho|Serif|serif/);
    expect(base.family).not.toMatch(/Mincho/);
    // 文字サイズ：大・小（本文の文字・見出し・表・コードが、同じ倍率で。UI は変わらない）
    const uiSize = await page.locator('#top-title').evaluate((e) => getComputedStyle(e).fontSize);
    await radio(page, 'size', '大').click();
    await expect.poll(async () => (await look(page)).p).toBeCloseTo(15 * 1.15, 1);
    const big = await look(page);
    expect(big.h1).toBeCloseTo(24 * 1.15, 1);
    expect(big.table).toBeCloseTo(14 * 1.15, 1);
    expect(big.pre).toBeCloseTo(13 * 1.15, 1);
    await radio(page, 'size', '小').click();
    await expect.poll(async () => (await look(page)).p).toBeCloseTo(15 * 0.9, 1);
    expect(await page.locator('#top-title').evaluate((e) => getComputedStyle(e).fontSize)).toBe(uiSize);
    // 右のパネルの文字は、変えない
    expect(await page.locator('#threads').evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px');

    expect(await stored(page)).toEqual({ width: 'narrow', font: 'mincho', size: 'small' });
    await page.reload();
    await ready(page);
    const after = await look(page);
    expect(after.attrs).toEqual(['narrow', 'mincho', 'small']);
    expect(after.width).toBeCloseTo(646, 0);
    expect(after.p).toBeCloseTo(15 * 0.9, 1);
    expect(after.family).toBe(m.family);
    await btn(page).click();
    await expect(radio(page, 'width', '狭い').locator('input')).toBeChecked();
    await expect(radio(page, 'font', '明朝').locator('input')).toBeChecked();
    await expect(radio(page, 'size', '小').locator('input')).toBeChecked();

    // 既定に戻す：3 つとも、従来の見た目（実測が、最初と同じ）
    await pop(page).getByRole('button', { name: '既定に戻す' }).click();
    await expect.poll(async () => (await widths(page)).article).toBeCloseTo(760, 0);
    expect(await look(page)).toEqual(base);
    expect(await stored(page)).toEqual({ width: 'normal', font: 'gothic', size: 'normal' });
    await page.reload();
    await ready(page);
    expect((await look(page)).attrs).toEqual([null, null, null]);
  });

  test('保存が壊れている・知らない値：その項目だけ既定。ほかの項目・ほかの設定は保たれる', async ({ page, app }) => {
    await open(page, app, 1800, 900);
    await page.evaluate(() =>
      localStorage.setItem(
        'rikai-ui',
        JSON.stringify({ links: false, view: { width: 'huge', font: 'mincho', size: 3 } }),
      ),
    );
    await page.reload();
    await ready(page);
    const l = await look(page);
    expect(l.attrs).toEqual([null, 'mincho', null]);
    expect(l.width).toBeCloseTo(760, 0);
    expect(l.p).toBe(15);
    await expect(page.locator('#links-toggle')).toHaveAttribute('aria-pressed', 'false'); // 関連の線の設定は、保たれる
    for (const bad of ['{oops', JSON.stringify({ view: 'wide' }), JSON.stringify({ view: [1] }), '{}']) {
      await page.evaluate((v) => localStorage.setItem('rikai-ui', v), bad);
      await page.reload();
      await ready(page);
      expect((await look(page)).attrs, bad).toEqual([null, null, null]);
      await expect(page.locator('#btn-view')).toBeVisible(); // 壊れていても、使える
    }
  });

  test('キーボードだけ：Enter で開く（焦点は選んでいるラジオ）→ 矢印で選ぶ → Tab で次の項目 → Esc で閉じて、焦点がボタンへ戻る', async ({
    page,
    app,
  }) => {
    await open(page, app, 1800, 900);
    await btn(page).focus();
    await page.keyboard.press('Enter');
    await expect(pop(page)).toBeVisible();
    await expect(radio(page, 'width', 'ふつう').locator('input')).toBeFocused();
    await page.keyboard.press('ArrowRight'); // 広い
    await expect.poll(async () => (await widths(page)).article).toBeCloseTo(912, 0);
    await expect(radio(page, 'width', '広い').locator('input')).toBeChecked();
    await page.keyboard.press('Tab'); // 書体へ
    await expect(radio(page, 'font', 'ゴシック').locator('input')).toBeFocused();
    await page.keyboard.press('ArrowRight'); // 明朝
    await expect(radio(page, 'font', '明朝').locator('input')).toBeChecked();
    expect((await look(page)).family).toMatch(/Mincho|Serif|serif/);
    await page.keyboard.press('Tab'); // 文字サイズへ
    await page.keyboard.press('ArrowLeft'); // 小
    await expect.poll(async () => (await look(page)).p).toBeCloseTo(13.5, 1);
    await page.keyboard.press('Tab'); // 既定に戻す
    await expect(pop(page).getByRole('button', { name: '既定に戻す' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await look(page)).attrs).toEqual([null, null, null]);
    await expect(pop(page).getByRole('button', { name: '既定に戻す' })).toBeFocused(); // 押したあとも、焦点は、そのまま

    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
    await expect(btn(page)).toBeFocused();
    await expect(btn(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('閉じ方：外を押す・もう一度ボタン・Tab で外へ。選んだ設定は、閉じても保たれる', async ({ page, app }) => {
    await open(page, app, 1800, 900);
    await btn(page).click();
    await radio(page, 'width', '広い').click();
    await page.mouse.click(900, 400); // 本文
    await expect(pop(page)).toHaveCount(0);
    expect((await widths(page)).cap).toBeCloseTo(912, 0);
    await btn(page).click();
    await expect(pop(page)).toBeVisible();
    await btn(page).click();
    await expect(pop(page)).toHaveCount(0);
    await btn(page).click();
    await expect(pop(page)).toBeVisible();
    await page.keyboard.press('Tab'); // 書体
    await page.keyboard.press('Tab'); // 文字サイズ
    await page.keyboard.press('Tab'); // 既定に戻す
    await page.keyboard.press('Tab'); // 外へ
    await expect(pop(page)).toHaveCount(0);
    expect((await widths(page)).cap).toBeCloseTo(912, 0);
    // Esc は、開いている間だけ、ここで受ける（閉じているとき、ほかの Esc を奪わない）：開いていない状態の Esc で、何も起きない
    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
  });

  test('押せる大きさ（24×24 以上）・選んでいる印が、色だけでなく枠と ✓ で分かる・ポップオーバーが窓からはみ出さない（1360・760・360）', async ({
    page,
    app,
  }) => {
    await open(page, app);
    for (const w of [1360, 760, 360]) {
      await page.setViewportSize({ width: w, height: 900 });
      await btn(page).click();
      const pb = await box(pop(page));
      expect(pb.x, `${w}`).toBeGreaterThanOrEqual(0);
      expect(pb.x + pb.width, `${w}`).toBeLessThanOrEqual(w);
      const bb = await box(btn(page));
      expect(bb.width).toBeGreaterThanOrEqual(24);
      expect(bb.height).toBeGreaterThanOrEqual(24);
      for (const l of await pop(page).locator('label.viewopt').all()) {
        const b = await box(l);
        expect(b.height, `${w}`).toBeGreaterThanOrEqual(24);
        expect(b.width, `${w}`).toBeGreaterThanOrEqual(24);
      }
      const reset = await box(pop(page).getByRole('button', { name: '既定に戻す' }));
      expect(reset.height).toBeGreaterThanOrEqual(24);
      // 選んでいる印：太い枠（2px 相当：枠＋内側の影）・✓。選んでいないものには、ない
      const mark = (label: string) =>
        radio(page, 'width', label)
          .locator('span')
          .evaluate((e) => {
            const cs = getComputedStyle(e);
            return { shadow: cs.boxShadow, check: getComputedStyle(e, '::before').content, border: cs.borderColor };
          });
      const on = await mark('ふつう');
      const off = await mark('広い');
      expect(on.check).toContain('✓');
      expect(off.check).not.toContain('✓');
      expect(on.shadow).not.toBe('none');
      expect(off.shadow).toBe('none');
      expect(on.border).not.toBe(off.border);
      await page.keyboard.press('Escape');
    }
  });
});

type Combo = { width: '狭い' | 'ふつう' | '広い'; font: 'ゴシック' | '明朝'; size: '小' | 'ふつう' | '大' };
const COMBOS: Combo[] = [
  { width: 'ふつう', font: 'ゴシック', size: 'ふつう' },
  { width: '広い', font: '明朝', size: '大' },
  { width: '狭い', font: 'ゴシック', size: '小' },
  { width: '広い', font: 'ゴシック', size: '大' },
  { width: '狭い', font: '明朝', size: 'ふつう' },
];

async function choose(page: Page, c: Combo) {
  await btn(page).click();
  await radio(page, 'width', c.width).click();
  await radio(page, 'font', c.font).click();
  await radio(page, 'size', c.size).click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) await frames(page);
}

/**
 * 印が、対象に追従していることを、描画から測る：範囲の枠＝画像の範囲（2px 以内）／番号の丸＝対象の上端（既定との差が 2px 以内：文・範囲・ブロック）／関連の線の本文側の端点＝対象の右端（最後の行・範囲の右端）。
 * 値が落ち着くまで待つ（枠・丸は、置き直しの間、一瞬、消える）
 */
async function measureMarks(page: Page, ids: { text: string; region: string; code: string }) {
  await ui(page).docscroll.evaluate((e) => {
    e.scrollTop = 0;
  });
  for (let i = 0; i < 3; i++) await frames(page);
  // 3 つのカードを順に選び、線を出す（選んだスレッドの線は、手前・1.5px）
  return page.evaluate((ids) => {
    const sc = document.querySelector('#docscroll') as HTMLElement;
    const img = document.querySelector('#article img') as HTMLElement;
    const ir = img.getBoundingClientRect();
    const reg = document.querySelector(`#badges .regionbox[data-tid="${ids.region}"]`)?.getBoundingClientRect();
    const mark = document.querySelector(`#article mark.hl[data-tid="${ids.text}"]`) as HTMLElement | null;
    const mrs = mark ? [...mark.getClientRects()] : [];
    const code = document.querySelector(`#article [data-tid="${ids.code}"]`) as HTMLElement | null;
    const bnoTop = (tid: string, target: number | undefined) => {
      const t = document.querySelector(`#badges .bno[data-tid="${tid}"]`)?.getBoundingClientRect().top;
      return t === undefined || target === undefined ? null : t - target;
    };
    const start = (tid: string) => {
      const d = document.querySelector(`#links path.cn[data-tid="${tid}"]`)?.getAttribute('d') ?? '';
      const m = d.match(/^M\s*([-\d.]+)[ ,]+([-\d.]+)/);
      return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
    };
    const first = mrs[0];
    const last = mrs[mrs.length - 1];
    return {
      scrollTop: sc.scrollTop,
      regionBox: reg ? { x: reg.left, y: reg.top, w: reg.width, h: reg.height } : null,
      regionWant: { x: ir.left + 0.1 * ir.width, y: ir.top + 0.2 * ir.height, w: 0.4 * ir.width, h: 0.4 * ir.height },
      textLines: mrs.length,
      bnoText: bnoTop(ids.text, first?.top),
      bnoRegion: bnoTop(ids.region, reg?.top),
      bnoCode: bnoTop(ids.code, code?.getBoundingClientRect().top),
      linkText: start(ids.text),
      textEnd: last ? { right: last.right, top: last.top, bottom: last.bottom } : null,
      linkRegion: start(ids.region),
      regionRight: reg ? { right: reg.right, top: reg.top, bottom: reg.bottom } : null,
      linkCode: start(ids.code),
      codeRight: code
        ? {
            right: code.getBoundingClientRect().right,
            top: code.getBoundingClientRect().top,
            bottom: code.getBoundingClientRect().bottom,
          }
        : null,
    };
  }, ids);
}

test.describe('表示の設定：印・線・帯が、幅・書体・文字サイズに追従する', () => {
  test('範囲の枠は画像の範囲に重なる（2px 以内）・番号の丸は対象の上端にそろう・関連の線は対象の端に着く：5 つの組み合わせ × 窓 1800・1360', async ({
    page,
    app,
  }) => {
    await open(page, app, 1800, 1600); // 3 つの対象が、1 画面に入る高さ（画面の外の対象は、線が縁に寄る）
    const ids = await seed(page, app);
    await expect(page.locator('#badges .regionbox')).toHaveCount(1);
    let base: Awaited<ReturnType<typeof measureMarks>> | null = null;
    for (const w of [1800, 1360]) {
      await page.setViewportSize({ width: w, height: 1600 });
      for (const c of COMBOS) {
        await choose(page, c);
        // 3 つのスレッドを順に選ぶ：選んだ線が、描かれる
        for (const tid of [ids.text, ids.region, ids.code]) {
          await page.locator(`#threads .thread[data-tid="${tid}"]`).click({ position: { x: 20, y: 8 } });
          await expect(page.locator(`#links path.cn[data-tid="${tid}"]`)).toHaveCount(1);
        }
        let m = await measureMarks(page, ids);
        const label = `${w} ${JSON.stringify(c)}`;
        // 落ち着くまで（置き直しの遅れ）
        await expect
          .poll(
            async () => {
              m = await measureMarks(page, ids);
              if (!m.regionBox) return 'no region box';
              const want = m.regionWant;
              const d = Math.max(
                Math.abs(m.regionBox.x - want.x),
                Math.abs(m.regionBox.y - want.y),
                Math.abs(m.regionBox.w - want.w),
                Math.abs(m.regionBox.h - want.h),
              );
              return d <= 2 ? 'ok' : `差 ${d.toFixed(1)}px`;
            },
            { message: `範囲の枠 ${label}` },
          )
          .toBe('ok');
        expect(m.textLines, label).toBeGreaterThan(0);
        if (!base) base = m;
        // 丸の上端：対象の上端との差が、既定のときと同じ（2px 以内）
        for (const k of ['bnoText', 'bnoRegion', 'bnoCode'] as const) {
          expect(m[k], `${k} ${label}`).not.toBeNull();
          expect(Math.abs((m[k] as number) - (base[k] as number)), `${k} ${label}`).toBeLessThanOrEqual(2);
        }
        // 関連の線の本文側の端点：対象の右端（最後の行・範囲・ブロック）の近く
        const near = (
          p: { x: number; y: number } | null,
          t: { right: number; top: number; bottom: number } | null,
          what: string,
        ) => {
          expect(p, `${what} ${label}`).not.toBeNull();
          expect(t, `${what} ${label}`).not.toBeNull();
          expect(
            Math.abs((p as { x: number }).x - (t as { right: number }).right),
            `${what} x ${label}`,
          ).toBeLessThanOrEqual(8);
          expect((p as { y: number }).y, `${what} y ${label}`).toBeGreaterThanOrEqual((t as { top: number }).top - 2);
          expect((p as { y: number }).y, `${what} y ${label}`).toBeLessThanOrEqual(
            (t as { bottom: number }).bottom + 2,
          );
        };
        near(m.linkText, m.textEnd, '文の線');
        near(m.linkRegion, m.regionRight, '範囲の線');
        near(m.linkCode, m.codeRight, 'コードの線');
      }
    }
  });

  test('密度ストリップは、本文に重ならない・目盛りは対象の高さと対応する：幅 3 通り × 窓 1360・1100・760（左の一覧：開／閉）', async ({
    page,
    app,
  }) => {
    await open(page, app, 1800, 1000);
    const ids = await seed(page, app);
    for (const w of [1360, 1100, 760]) {
      await page.setViewportSize({ width: w, height: 900 });
      for (const width of ['狭い', 'ふつう', '広い'] as const) {
        await choose(page, { width, font: 'ゴシック', size: 'ふつう' });
        for (const side of [true, false]) {
          // 左の一覧の開閉（1100px 以下では、自動で隠れる：ボタンは、☰ のドロワー）。広い窓だけ、保存した開閉を切り替える
          if (
            w > 1100 &&
            (await page.locator('#app').evaluate((e) => !e.classList.contains('side-collapsed'))) !== side
          )
            await page.locator('#btn-side').click();
          for (let i = 0; i < 3; i++) await frames(page);
          const label = `${w}px ${width} 左の一覧 ${side ? '開' : '閉'}`;
          const r = await page.evaluate((ids) => {
            const d = document.querySelector('#density') as HTMLElement | null;
            const a = (document.querySelector('#article') as HTMLElement).getBoundingClientRect();
            const sc = document.querySelector('#docscroll') as HTMLElement;
            const s = sc.getBoundingClientRect();
            let overlap = 0;
            const ticks = d ? [...d.querySelectorAll<HTMLElement>('.ds-tick')] : [];
            const dr = d?.getBoundingClientRect();
            if (dr) {
              // 帯（外側の箱）が、本文に重ならない：帯の左端は、本文の右端より右
              overlap = a.right - dr.left;
            }
            // 目盛りと対象の高さ
            const want = (tid: string) => {
              const m = document.querySelector(`#article mark.hl[data-tid="${tid}"]`);
              const top = m
                ? (m.getClientRects()[0] as DOMRect).top
                : tid === ids.region
                  ? (() => {
                      const r = (document.querySelector('#article img') as HTMLElement).getBoundingClientRect();
                      return r.top + 0.2 * r.height;
                    })()
                  : (document.querySelector(`#article [data-tid="${tid}"]`) as HTMLElement).getBoundingClientRect().top;
              return (top - s.top + sc.scrollTop) / sc.scrollHeight;
            };
            const got = (tid: string) => {
              const el = ticks.find((t) => t.dataset.tid === tid);
              if (!el || !dr) return null;
              const t = el.getBoundingClientRect();
              return (t.top + Number.parseFloat(el.style.getPropertyValue('--up')) - dr.top) / dr.height;
            };
            return {
              shown: !!d,
              overlap,
              inWindow: dr ? dr.right <= window.innerWidth && dr.left >= a.right : true,
              err: [ids.text, ids.region, ids.code].map((t) =>
                got(t) === null ? null : Math.abs((got(t) as number) - want(t)),
              ),
              overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
          }, ids);
          expect(r.overflowX, `${label}：ページの横スクロール`).toBeLessThanOrEqual(0);
          if (r.shown) {
            expect(r.overlap, `${label}：帯が本文に重なる`).toBeLessThanOrEqual(0);
            expect(r.inWindow, label).toBe(true);
            for (const e of r.err) expect(e, `${label}：目盛りの位置`).toBeLessThan(0.004);
          } else {
            // 出さないのは、本文の右の空きが足りない（重なるから）とき：帯が出ていないこと自体が、重ならないことの保証
            expect(w, `${label}：広い窓で、帯が消えた`).toBeLessThanOrEqual(900);
          }
        }
      }
    }
  });

  test('画像・表・コードは、幅を変えても、本文からはみ出さない（広い・狭い・大）。表とコードは、狭いとき横にスクロールする（現状と同じ）', async ({
    page,
    app,
  }) => {
    await open(page, app, 1800, 1000);
    for (const c of [COMBOS[0], COMBOS[1], COMBOS[2]] as Combo[]) {
      await choose(page, c);
      const r = await page.evaluate(() => {
        const a = document.querySelector('#article') as HTMLElement;
        const ar = a.getBoundingClientRect();
        const out: Record<string, number> = {};
        for (const [k, sel] of [
          ['img', 'img'],
          ['table', 'table'],
          ['pre', 'pre'],
        ] as const) {
          const e = a.querySelector(sel) as HTMLElement;
          out[k] = e.getBoundingClientRect().right - ar.right;
        }
        const t = a.querySelector('table') as HTMLElement;
        const p = a.querySelector('pre') as HTMLElement;
        return {
          out,
          tableScrolls: t.scrollWidth > t.clientWidth,
          preScrolls: p.scrollWidth > p.clientWidth,
          docScrollX:
            (document.querySelector('#docscroll') as HTMLElement).scrollWidth -
            (document.querySelector('#docscroll') as HTMLElement).clientWidth,
        };
      });
      for (const [k, v] of Object.entries(r.out)) expect(v, `${JSON.stringify(c)} ${k}`).toBeLessThanOrEqual(1);
      expect(r.docScrollX, JSON.stringify(c)).toBeLessThanOrEqual(1);
      expect(r.tableScrolls).toBe(true); // 表・コードは、枠の中でスクロール
      expect(r.preScrolls).toBe(true);
    }
  });
});

test.describe('表示の設定：ライト・ダーク', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：ポップオーバーの文字が読める（AA）。選んでいる項目・「既定に戻す」も`, async ({ page, app }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, app);
      await btn(page).click();
      await radio(page, 'width', '広い').click(); // 既定でなくなる
      const rows = await pop(page).evaluate(() => {
        type C = [number, number, number, number];
        const parse = (c: string): C => {
          const m = c.match(/rgba?\(([^)]+)\)/);
          const p = (m?.[1] ?? '')
            .split(/[ ,/]+/)
            .filter(Boolean)
            .map(Number);
          return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1];
        };
        const lin = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const lum = (r: C) => 0.2126 * lin(r[0]) + 0.7152 * lin(r[1]) + 0.0722 * lin(r[2]);
        const over = (f: C, b: C): C =>
          [0, 1, 2].map((i) => (f[i] as number) * f[3] + (b[i] as number) * (1 - f[3])).concat(1) as C;
        // 描かれる順に、背景を重ねた、実際の背景
        const bg = (e: Element): C => {
          const chain: Element[] = [];
          for (let n: Element | null = e; n; n = n.parentElement) chain.unshift(n);
          let acc: C = [255, 255, 255, 1];
          for (const n of chain) acc = over(parse(getComputedStyle(n).backgroundColor), acc);
          return acc;
        };
        const ratio = (e: Element): number => {
          const b = bg(e);
          const fg = over(parse(getComputedStyle(e).color), b);
          const opacity = Number(getComputedStyle(e).opacity);
          const f2: C = opacity < 1 ? (over([fg[0], fg[1], fg[2], opacity], b) as C) : fg;
          const [x, y] = [lum(f2), lum(b)];
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        const out: { what: string; ratio: number }[] = [];
        for (const e of document.querySelectorAll('.viewgrp legend'))
          out.push({ what: `legend ${e.textContent}`, ratio: ratio(e) });
        for (const e of document.querySelectorAll('.viewopt span')) {
          const on = (e.previousElementSibling as HTMLInputElement).checked;
          out.push({ what: `${on ? '選択中' : '未選択'} ${e.textContent}`, ratio: ratio(e) });
        }
        const reset = document.querySelector('.viewreset') as HTMLElement;
        out.push({ what: '既定に戻す', ratio: ratio(reset) });
        return out;
      });
      for (const r of rows) expect(r.ratio, `${scheme} ${r.what}`).toBeGreaterThanOrEqual(4.5);
      // 無効のときも、読める（3 以上）
      await pop(page).getByRole('button', { name: '既定に戻す' }).click();
      const dis = await pop(page)
        .locator('.viewreset')
        .evaluate((e) => getComputedStyle(e).opacity);
      expect(Number(dis)).toBeGreaterThan(0.4);
    });
  }
});

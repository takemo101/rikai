// AI の質問（ask。F10・F21・F30）：5 つの型 → 回答を保存・取り消し → AI に送る（pull に answer が届く）→ 固定 →「答えずに、会話が進みました」
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addTextComment, submitAll, ui } from './ui';

const ASKS = {
  single: {
    type: 'single_choice',
    question: '猫は何を食べますか',
    options: [
      { id: 'a', label: 'カリカリ' },
      { id: 'b', label: '魚', detail: '焼いたもの' },
      { id: 'c', label: '草' },
    ],
  },
  multi: {
    type: 'multi_choice',
    question: '好きな場所はどこですか',
    options: [
      { id: 'x', label: '日向' },
      { id: 'y', label: '箱' },
      { id: 'z', label: '机の上' },
    ],
    allowOther: true,
  },
  yesno: { type: 'yes_no', question: '猫は夜行性ですか' },
  scale: {
    type: 'scale',
    question: 'ここまでの理解度は',
    min: 1,
    max: 5,
    minLabel: 'ぜんぜん',
    maxLabel: 'よく分かった',
  },
  free: { type: 'free_text', question: '自分の言葉で説明してください', placeholder: '自分の言葉で' },
} as const;

const askCard = (page: Page, q: string) => ui(page).threads.filter({ hasText: q });

// AI 起点のスレッドを、5 つの型で 1 つずつ出す
async function seedAll(page: Page, app: { apply: (b: unknown) => Promise<unknown> }) {
  await app.apply({
    threads: Object.values(ASKS).map((ask, i) => ({ page: 'root', body: `確認の質問 ${i + 1} です。`, ask })),
  });
  await expect(ui(page).threads).toHaveCount(5);
}

test.describe('AI の質問と回答', () => {
  test('5 つの型：答えて「回答を保存」→ 未送信 → AI に送る で answer が pull に届く → 送信済みで固定（F10・F21）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await seedAll(page, app);
    await expect(u.side.locator('li.cur .chip.small').first()).toHaveAttribute('title', /回答 0\/5/); // 進み具合は、左のトピック行（上のバーには出さない：0.28.0）
    const save = (c: ReturnType<typeof askCard>) => c.getByRole('button', { name: '回答を保存' });

    // 単一選択
    const single = askCard(page, ASKS.single.question);
    await expect(single.locator('.ask')).toContainText('焼いたもの');
    await expect(save(single)).toBeDisabled(); // 選ぶまで保存できない
    await single.getByLabel('魚').check();
    await save(single).click();
    await expect(single.getByRole('button', { name: '保存済み（未送信）' })).toBeDisabled();
    await expect(single.getByRole('button', { name: '取り消す' })).toBeVisible();
    await expect(u.submit).toHaveText('AI に送る（1）');
    await expect(u.side.locator('li.cur .chip.small').first()).toHaveAttribute('title', /回答 0\/5/); // 進み具合は、左のトピック行（上のバーには出さない：0.28.0） // 保存しただけでは、数えない

    // 複数選択＋その他
    const multi = askCard(page, ASKS.multi.question);
    await multi.getByLabel('日向').check();
    await multi.getByLabel('机の上').check();
    await multi.locator('.opt.other input[type=text]').fill('窓辺');
    await multi.locator('.opt.other input[type=text]').press('Tab');
    await save(multi).click();
    await expect(multi.getByRole('button', { name: '保存済み（未送信）' })).toBeVisible();

    // はい／いいえ
    const yn = askCard(page, ASKS.yesno.question);
    await yn.getByRole('button', { name: 'いいえ', exact: true }).click();
    await save(yn).click();
    await expect(yn.getByRole('button', { name: '保存済み（未送信）' })).toBeVisible();

    // 尺度（両端のラベル）
    const scale = askCard(page, ASKS.scale.question);
    await expect(scale).toContainText('ぜんぜん');
    await expect(scale).toContainText('よく分かった');
    for (const n of ['1', '2', '3', '4', '5'])
      await expect(scale.getByRole('button', { name: n, exact: true })).toBeVisible();
    await scale.getByRole('button', { name: '4', exact: true }).click();
    await save(scale).click();
    await expect(scale.getByRole('button', { name: '保存済み（未送信）' })).toBeVisible();

    // 自由記述
    const free = askCard(page, ASKS.free.question);
    await free.getByPlaceholder('自分の言葉で').fill('猫は夜に活発です');
    await free.getByPlaceholder('自分の言葉で').press('Tab');
    await save(free).click();
    await expect(free.getByRole('button', { name: '保存済み（未送信）' })).toBeVisible();

    await expect(u.submit).toHaveText('AI に送る（5）');
    await submitAll(page);

    // pull：型ごとの回答の形
    const r = await app.nextRound();
    expect(r.items).toHaveLength(5);
    const answers: Record<string, unknown> = {};
    for (const it of r.items) {
      const m = it.new.find((x: { kind: string }) => x.kind === 'answer');
      expect(m, '回答の発言').toBeTruthy();
      answers[JSON.stringify(m.answer)] = m;
    }
    const all = Object.keys(answers).join('\n');
    expect(all).toContain('{"choice":"b"}');
    expect(all).toContain('{"choices":["x","z"],"other":"窓辺"}');
    expect(all).toContain('{"value":false}');
    expect(all).toContain('{"value":4}');
    expect(all).toContain('{"text":"猫は夜に活発です"}');

    // 送信済み：「回答を AI に送りました」・入力は固定・数に入る
    await expect(single).toContainText('回答を AI に送りました');
    await expect(single.getByLabel('魚')).toBeDisabled();
    await expect(single.getByLabel('魚')).toBeChecked();
    await expect(save(single)).toHaveCount(0);
    await expect(yn.getByRole('button', { name: 'はい', exact: true })).toBeDisabled();
    await expect(free.getByPlaceholder('自分の言葉で')).toBeDisabled();
    await expect(u.side.locator('li.cur .chip.small').first()).toHaveAttribute('title', /回答 5\/5/); // 進み具合は、左のトピック行（上のバーには出さない：0.28.0）
  });

  test('保存した回答は、選び直せる・取り消せる。取り消すと、送る変更でなくなる（F5・F10）', async ({ page, app }) => {
    const u = ui(page);
    await seedAll(page, app);
    const single = askCard(page, ASKS.single.question);
    await single.getByLabel('草').check();
    await single.getByRole('button', { name: '回答を保存' }).click();
    await expect(u.submit).toHaveText('AI に送る（1）');
    // 選び直して保存
    await single.getByLabel('カリカリ').check();
    await single.getByRole('button', { name: '回答を保存' }).click();
    await expect(single.getByRole('button', { name: '保存済み（未送信）' })).toBeVisible();
    // 取り消す
    await single.getByRole('button', { name: '取り消す' }).click();
    await expect(single.getByRole('button', { name: '取り消す' })).toHaveCount(0);
    await expect(u.submit).toBeDisabled();
    await expect(single.getByLabel('カリカリ')).not.toBeChecked();
    // もう一度答えて、送る：最後に保存した選択だけが届く
    await single.getByLabel('魚').check();
    await single.getByRole('button', { name: '回答を保存' }).click();
    await submitAll(page);
    const r = await app.nextRound();
    expect(r.items).toHaveLength(1);
    expect(r.items[0].new[0].answer).toEqual({ choice: 'b' });
    expect(JSON.stringify(r)).not.toContain('"choice":"c"');
  });

  test('送信済みの回答は、サーバーも、変更・取り消しを断る（F10）', async ({ page, app }) => {
    await seedAll(page, app);
    const single = askCard(page, ASKS.single.question);
    await single.getByLabel('魚').check();
    await single.getByRole('button', { name: '回答を保存' }).click();
    await submitAll(page);
    await app.nextRound();
    await expect(single).toContainText('回答を AI に送りました');
    const t = JSON.parse((await app.http(`/api/topic/${app.slug}`, { auth: true })).body);
    const th = t.threads.find((x: { messages: Array<{ ask?: { question: string } }> }) =>
      x.messages.some((m) => m.ask?.question === ASKS.single.question),
    );
    const q = th.messages.find((m: { ask?: unknown }) => m.ask);
    for (const answer of [{ choice: 'a' }, null]) {
      const res = await app.http('/api/answer', {
        method: 'POST',
        auth: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: app.slug, thread: th.id, msg: q.id, answer }),
      });
      expect(res.status, '送信済みの回答への操作').toBeGreaterThanOrEqual(400);
      expect(JSON.parse(res.body).ok).toBe(false);
    }
  });

  test('サーバーは、ask に照らして答えを検査する（存在しない選択肢・範囲外・空は受けない）（F10）', async ({
    page,
    app,
  }) => {
    await seedAll(page, app);
    const t = JSON.parse((await app.http(`/api/topic/${app.slug}`, { auth: true })).body);
    const ask = (q: string) => {
      const th = t.threads.find((x: { messages: Array<{ ask?: { question: string } }> }) =>
        x.messages.some((m) => m.ask?.question === q),
      );
      return { th, q: th.messages.find((m: { ask?: unknown }) => m.ask) };
    };
    const post = async (q: string, answer: unknown) => {
      const { th, q: m } = ask(q);
      const res = await app.http('/api/answer', {
        method: 'POST',
        auth: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: app.slug, thread: th.id, msg: m.id, answer }),
      });
      return JSON.parse(res.body).ok;
    };
    expect(await post(ASKS.single.question, { choice: 'zzz' })).toBe(false);
    expect(await post(ASKS.scale.question, { value: 9 })).toBe(false);
    expect(await post(ASKS.free.question, { text: '   ' })).toBe(false);
    expect(await post(ASKS.single.question, { choice: 'a' })).toBe(true);
  });

  test('AI が新しい質問を出したら、また答えられる（F10）', async ({ page, app }) => {
    const u = ui(page);
    await app.apply({ threads: [{ page: 'root', body: '最初の質問です。', ask: ASKS.single }] });
    const card = u.threads.first();
    await card.getByLabel('草').check();
    await card.getByRole('button', { name: '回答を保存' }).click();
    await submitAll(page);
    const r = await app.nextRound();
    await app.apply({
      round: r.round,
      replies: [
        { thread: r.items[0].thread, body: '惜しいです。', ask: { type: 'yes_no', question: '魚は好きですか' } },
      ],
    });
    await expect(card).toContainText('魚は好きですか');
    await expect(card.getByRole('button', { name: 'はい', exact: true })).toBeEnabled();
    // 前の質問は、送信済みのまま固定
    await expect(card.getByLabel('草')).toBeDisabled();
    await card.getByRole('button', { name: 'はい', exact: true }).click();
    await card.getByRole('button', { name: '回答を保存' }).last().click();
    await expect(u.submit).toHaveText('AI に送る（1）');
  });

  test('答えないまま会話が進んだ質問は、小さく見える。「答える」で、また答えられる（F30）', async ({ page, app }) => {
    const u = ui(page);
    await app.apply({ threads: [{ page: 'root', body: '確認です。', ask: ASKS.single }] });
    const card = u.threads.first();
    await expect(card.getByLabel('魚')).toBeVisible();
    // 未送信の発言は、会話が進んだことにならない
    await card.locator('textarea').fill('質問に答える前に、ひとつ聞きたいです');
    await card.getByRole('button', { name: '追加', exact: true }).click();
    await expect(card).toContainText('質問に答える前に');
    await expect(card.getByLabel('魚')).toBeVisible();
    await expect(card).not.toContainText('答えずに、会話が進みました');
    // 送ると、小さくなる
    await submitAll(page);
    await expect(card).toContainText('答えずに、会話が進みました');
    await expect(card.locator('.ask')).toContainText(ASKS.single.question);
    await expect(card.locator('input[type=radio]')).toHaveCount(0);
    await expect(card.getByRole('button', { name: '回答を保存' })).toHaveCount(0);
    // 「答える」で、ふつうの入力になる
    await card.getByRole('button', { name: '答える' }).click();
    await expect(card.getByLabel('魚')).toBeVisible();
    await card.getByLabel('魚').check();
    await card.getByRole('button', { name: '回答を保存' }).click();
    await expect(u.submit).toHaveText('AI に送る（1）');
  });

  test('ユーザーのコメントから始まるスレッドへの、質問つきの返信は、答えられる形で出る（F10・F30）', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await addTextComment(page, '猫は朝によく鳴きます', 'なぜ朝ですか');
    await submitAll(page);
    const tid = (await app.nextRound()).items[0].thread;
    await app.apply({
      round: 1,
      replies: [
        { thread: tid, body: '朝は活発です。', ask: { type: 'yes_no', question: '朝に鳴くのは分かりましたか' } },
      ],
    });
    const card = u.threads.first();
    await expect(card).toContainText('朝に鳴くのは分かりましたか');
    await expect(card).not.toContainText('答えずに、会話が進みました');
    await card.getByRole('button', { name: 'はい', exact: true }).click();
    await card.getByRole('button', { name: '回答を保存' }).click();
    await expect(u.submit).toHaveText('AI に送る（1）');
  });

  test('答えた質問・まだ会話が進んでいない質問は、小さくならない（F30）', async ({ page, app }) => {
    await app.apply({
      threads: [
        { page: 'root', body: '一つ目', ask: { type: 'yes_no', question: '質問その一' } },
        { page: 'root', body: '二つ目', ask: { type: 'yes_no', question: '質問その二' } },
      ],
    });
    const one = askCard(page, '質問その一');
    await one.getByRole('button', { name: 'はい', exact: true }).click();
    await one.getByRole('button', { name: '回答を保存' }).click();
    await one.locator('textarea').fill('追加の発言');
    await one.getByRole('button', { name: '追加', exact: true }).click();
    await submitAll(page);
    await expect(one).toContainText('回答を AI に送りました');
    await expect(one).not.toContainText('答えずに、会話が進みました'); // 答えたので
    await expect(askCard(page, '質問その二')).not.toContainText('答えずに、会話が進みました'); // 別のスレッドの発言では、進まない
    await expect(askCard(page, '質問その二').getByRole('button', { name: 'はい', exact: true })).toBeVisible();
  });
});

// F10 の任意項目：recommended・why・reversible・各選択肢の pros／cons。人の選択を誘導しない（既定で選ばない）。回答の形は変わらない
const RICH = {
  type: 'single_choice',
  question: 'どの方針で進めますか',
  options: [
    { id: 'a', label: '方針 A', detail: '手早い', pros: ['すぐ終わる', '直しやすい'], cons: ['雑になりやすい'] },
    { id: 'b', label: '方針 B', pros: ['丁寧'] },
    { id: 'c', label: '方針 C' },
  ],
  recommended: 'b',
  why: '後から直す手間が、いちばん少ないためです。',
  reversible: false,
} as const;
const PLAIN = {
  type: 'single_choice',
  question: '昼食はどれですか',
  options: [
    { id: 'x', label: '麺' },
    { id: 'y', label: '飯' },
  ],
};

test.describe('質問の任意項目（おすすめ・理由・札・良い点／懸念点）', () => {
  test('おすすめ（文字＋アイコン）・理由・札・折りたたみ。選択は誘導しない。回答の形は同じで、pull に届く。任意項目なしの質問は、いままでどおり', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.apply({
      threads: [
        { page: 'root', body: '方針の確認です。', ask: RICH },
        { page: 'root', body: '昼食の確認です。', ask: PLAIN },
      ],
    });
    const rich = askCard(page, RICH.question);
    const plain = askCard(page, PLAIN.question);
    await expect(rich.locator('.opt-rec')).toHaveCount(1);
    await expect(rich.locator('.opt-rec')).toHaveText('おすすめ');
    await expect(rich.locator('.opt-rec svg')).toHaveCount(1); // 色だけにしない：アイコンも
    await expect(rich.locator('.opt', { hasText: '方針 B' }).locator('.opt-rec')).toBeVisible();
    await expect(rich.locator('.opt-why')).toHaveText(`理由：${RICH.why}`);
    await expect(rich.locator('.ask-rev')).toHaveText('あとから変えにくい');
    // 誘導しない：どれも選ばれていない・保存できない
    await expect(rich.locator('input[type=radio]:checked')).toHaveCount(0);
    await expect(rich.getByRole('button', { name: '回答を保存' })).toBeDisabled();
    // 折りたたみ：pros／cons のある選択肢だけ・既定は閉じる
    const pcs = rich.locator('details.opt-pc');
    await expect(pcs).toHaveCount(2);
    await expect(rich.locator('details.opt-pc[open]')).toHaveCount(0);
    await expect(rich.getByText('すぐ終わる')).toBeHidden();
    // キーボードで開く（Enter）・押す場所は 24px 以上
    const sum = rich.getByRole('group').first().locator('summary').first();
    await sum.focus();
    expect((await sum.boundingBox())?.height).toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Enter');
    await expect(rich.getByText('すぐ終わる')).toBeVisible();
    await expect(rich.getByText('雑になりやすい')).toBeVisible();
    await expect(rich.locator('input[type=radio]:checked')).toHaveCount(0); // 開いても、選ばれない
    await page.keyboard.press('Space');
    await expect(rich.getByText('すぐ終わる')).toBeHidden();
    // おすすめでないものを選んで答えられる：回答の形は、いままでどおり
    await rich.getByLabel('方針 C').check();
    await rich.getByRole('button', { name: '回答を保存' }).click();
    await expect(u.submit).toHaveText('AI に送る（1）');
    // 任意項目なしの質問：何も増えない
    await expect(plain.locator('.opt-rec, .opt-why, .ask-rev, details')).toHaveCount(0);
    await expect(plain.getByLabel('麺')).toBeVisible();
    await submitAll(page);
    const r = await app.nextRound();
    const a = r.items
      .flatMap((it: { new: Array<{ kind: string }> }) => it.new)
      .find((m: { kind: string }) => m.kind === 'answer');
    expect(a.answer).toEqual({ choice: 'c' });
    // pull：history の ask に、任意項目が、そのまま残る（回答は、{choice} だけ）
    const hist = r.items
      .flatMap((it: { history: Array<{ ask?: { question: string } }> }) => it.history)
      .find((m: { ask?: { question: string } }) => m.ask?.question === RICH.question);
    expect(hist.ask).toMatchObject({ recommended: 'b', why: RICH.why, reversible: false });
    expect(hist.ask.options[0]).toMatchObject({ pros: ['すぐ終わる', '直しやすい'], cons: ['雑になりやすい'] });
    expect(JSON.stringify(await app.status())).not.toContain('recommended'); // status は、質問の中身を出さない
  });

  test('誤り（options にない recommended・上限超え・型違い）は、apply が断り、何も書かない。選択肢の型でない質問に付けても断る', async ({
    page,
    app,
  }) => {
    for (const ask of [
      { ...RICH, recommended: 'zzz' },
      { ...RICH, why: 'あ'.repeat(201) },
      { ...RICH, reversible: 'いいえ' },
      {
        ...RICH,
        options: [
          { id: 'a', label: 'A', pros: ['1', '2', '3', '4', '5', '6'] },
          { id: 'b', label: 'B' },
        ],
      },
      { type: 'yes_no', question: 'いいですか', recommended: 'a' },
    ]) {
      const r = await app.apply({ threads: [{ page: 'root', body: '確認です。', ask }] }, { expectFail: true });
      expect(r.ok).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
    }
    await page.waitForTimeout(200); // 起きないことの確認：断られた apply のあと、カードが出ない
    await expect(ui(page).threads).toHaveCount(0);
  });

  test('狭い窓（760px）・ダークでも、はみ出さず、最大の長さ（why 200 字・pros／cons 5 個×80 字）でも、収まる', async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 760, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    const long = 'あ'.repeat(80);
    await app.apply({
      threads: [
        {
          page: 'root',
          body: '長い質問です。',
          ask: {
            ...RICH,
            why: 'い'.repeat(200),
            options: [
              { id: 'a', label: '方針 A', pros: [long, long, long, long, long], cons: [long, long, long, long, long] },
              { id: 'b', label: '方針 B' },
            ],
          },
        },
      ],
    });
    const card = askCard(page, RICH.question);
    await card.locator('details.opt-pc > summary').click();
    await expect(card.locator('.pc li')).toHaveCount(10);
    const fits = await ui(page).panel.evaluate((p) => {
      const r = p.getBoundingClientRect();
      const bad: string[] = [];
      for (const e of p.querySelectorAll('.ask *')) {
        const b = e.getBoundingClientRect();
        if (b.width && (b.right > r.right + 1 || b.left < r.left - 1)) bad.push(`${e.tagName}.${String(e.className)}`);
      }
      return { bad, scroll: p.scrollWidth <= p.clientWidth + 1 };
    });
    expect(fits.bad).toEqual([]);
    expect(fits.scroll).toBe(true);
  });

  test('終了したトピックの閲覧（F54）でも、おすすめ・理由・札は見え、折りたたみも開ける。選べない', async ({
    page,
    app,
  }) => {
    const u = ui(page);
    await app.apply({ threads: [{ page: 'root', body: '方針の確認です。', ask: RICH }] });
    const card = askCard(page, RICH.question);
    await expect(card.locator('.opt-rec')).toBeVisible();
    await u.end.click();
    await u.enddlg.getByRole('button', { name: '終了する' }).click();
    await expect(u.closedbar).toBeVisible();
    await expect(card.locator('.opt-rec')).toBeVisible();
    await expect(card.locator('.opt-why')).toBeVisible();
    await expect(card.getByLabel('方針 A')).toBeDisabled();
    await card.locator('details.opt-pc > summary').first().click();
    await expect(card.getByText('すぐ終わる')).toBeVisible();
  });
});

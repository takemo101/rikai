import assert from 'node:assert/strict';
import { test } from 'vitest';
import { normAnswer, normAsk } from '../../src/server/ask';
import type { Ask, Message } from '../../src/shared/types';
import {
  addComment,
  httpError,
  makeTopic,
  readThreads,
  removeProject,
  singleAsk,
  submit as submitRound,
  tempProject,
} from './helpers';

// 検査に通った質問として読む（形が不正なら、テストの前提が崩れている）
const mk = (a: unknown): Ask => normAsk(a, 'x', []) as Ask;

const check = (ask: unknown) => {
  const errs: string[] = [];
  const out = normAsk(ask, 'x', errs);
  return { out, errs };
};

test('ask：型ごとの必須項目を検査する', () => {
  assert.deepEqual(check(singleAsk).errs, []);
  assert.deepEqual(check({ type: 'yes_no', question: '合ってる？' }).errs, []);
  assert.deepEqual(check({ type: 'free_text', question: '言い直して' }).errs, []);
  assert.deepEqual(
    check({ type: 'scale', question: '腑に落ちた？', min: 1, max: 5, minLabel: '全く', maxLabel: '十分' }).errs,
    [],
  );

  assert.ok(
    check({ type: 'single_choice', question: 'q', options: [{ id: 'a', label: 'A' }] }).errs.length,
    '選択肢が1つ',
  );
  assert.ok(
    check({
      type: 'single_choice',
      question: 'q',
      options: [
        { id: 'a', label: 'A' },
        { id: 'a', label: 'B' },
      ],
    }).errs.length,
    'ID の重複',
  );
  assert.ok(
    check({ type: 'multi_choice', question: 'q', options: [{ id: 'a', label: 'A' }, { id: 'b' }] }).errs.length,
    'label がない',
  );
  assert.ok(check({ type: 'yes_no', question: '' }).errs.length, '質問が空');
  assert.ok(check({ type: 'scale', question: 'q', min: 5, max: 1 }).errs.length, '範囲が逆');
  assert.ok(check({ type: 'scale', question: 'q', min: 0, max: 20 }).errs.length, '幅が大きすぎる');
  assert.ok(check({ type: 'pick_one', question: 'q' }).errs.length, '知らない型');
  assert.equal(check(null).out, null, 'ask なしは null');
});

test('ask：保存する形に正規化し、余計なキーを持ち込まない', () => {
  const { out } = check({
    ...singleAsk,
    evil: '<script>',
    options: [
      { id: 'a', label: 'A', extra: 1 },
      { id: 'b', label: 'B', detail: '説明' },
    ],
  });
  assert.deepEqual(out, {
    type: 'single_choice',
    question: '冪等なのは？',
    options: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B', detail: '説明' },
    ],
    allowOther: false,
  });
});

test('回答：質問に照らして検査する', () => {
  const single = mk({ ...singleAsk, allowOther: true });
  assert.deepEqual(normAnswer(single, { choice: 'a' }), { choice: 'a' });
  assert.deepEqual(normAnswer(single, { other: ' その他の答え ' }), { other: 'その他の答え' });
  assert.throws(() => normAnswer(single, { choice: 'zzz' }), httpError(400));
  assert.throws(() => normAnswer(single, {}), httpError(400));
  const noOther = mk(singleAsk);
  assert.throws(
    () => normAnswer(noOther, { other: '自由入力' }),
    httpError(400),
    'allowOther でなければ、自由入力は受けない',
  );

  const multi = mk({ ...singleAsk, type: 'multi_choice' });
  assert.deepEqual(normAnswer(multi, { choices: ['a', 'zzz', 'b'] }), { choices: ['a', 'b'] });
  assert.throws(() => normAnswer(multi, { choices: ['zzz'] }), httpError(400));

  const yn = mk({ type: 'yes_no', question: 'q' });
  assert.deepEqual(normAnswer(yn, { value: false }), { value: false });
  assert.throws(() => normAnswer(yn, { value: 'yes' }), httpError(400));

  const scale = mk({ type: 'scale', question: 'q' });
  assert.deepEqual(normAnswer(scale, { value: 5 }), { value: 5 });
  assert.throws(() => normAnswer(scale, { value: 6 }), httpError(400));
  assert.throws(() => normAnswer(scale, { value: 2.5 }), httpError(400));

  const free = mk({ type: 'free_text', question: 'q' });
  assert.deepEqual(normAnswer(free, { text: ' 自分の言葉 ' }), { text: '自分の言葉' });
  assert.throws(() => normAnswer(free, { text: '   ' }), httpError(400));
});

test('回答：複数選択は、allowOther でなければ自由入力を持たず、allowOther なら自由入力だけでも受ける', () => {
  const multi = mk({ ...singleAsk, type: 'multi_choice' });
  assert.throws(() => normAnswer(multi, { choices: [], other: '自由入力' }), httpError(400, /1つ以上/));
  assert.deepEqual(normAnswer(multi, { choices: ['a'], other: '自由入力' }), { choices: ['a'] });
  const multiOther = mk({ ...singleAsk, type: 'multi_choice', allowOther: true });
  assert.deepEqual(normAnswer(multiOther, { choices: [], other: ' 自由入力 ' }), { choices: [], other: '自由入力' });
});

test('回答の流れ：保存 → 選び直し → 取り消し → Submit のあとは変えられない', () => {
  const p = tempProject();
  try {
    makeTopic(p);
    const id = addComment(p);
    submitRound(p);
    p.agent.cmdApply('demo', { replies: [{ thread: id, body: '質問です', ask: singleAsk }] });
    const q = readThreads(p).threads[0]?.messages.find((m) => m.ask) as Message;
    const answers = () => (readThreads(p).threads[0]?.messages ?? []).filter((m) => m.kind === 'answer');
    const answer = (a: unknown) => p.actions.answer({ topic: 'demo', thread: id, msg: q.id, answer: a });

    answer({ choice: 'a' });
    answer({ choice: 'b' });
    assert.equal(answers().length, 1, '未送信の回答は、置き換わる');
    assert.deepEqual(answers()[0]?.answer, { choice: 'b' });
    assert.throws(() => answer({ choice: 'zzz' }), httpError(400));
    assert.deepEqual(answers()[0]?.answer, { choice: 'b' }, '不正な回答で、保存済みの回答が壊れない');

    answer(null);
    assert.equal(answers().length, 0);

    answer({ choice: 'a' });
    submitRound(p);
    assert.equal(answers()[0]?.sent, true);
    assert.throws(() => answer({ choice: 'b' }), httpError(400, /送信済みの回答/));
    assert.throws(() => answer(null), httpError(400, /送信済みの回答/));
    assert.deepEqual(answers()[0]?.answer, { choice: 'a' });
    assert.throws(
      () => p.actions.answer({ topic: 'demo', thread: id, msg: 'm99', answer: { choice: 'a' } }),
      httpError(404),
    );
  } finally {
    removeProject(p);
  }
});

// ---- 任意項目：推奨（recommended・why）・取り消せるか（reversible）・選択肢の pros・cons ----
const choice = {
  type: 'single_choice',
  question: 'どちらにしますか',
  options: [
    { id: 'a', label: '案 A' },
    { id: 'b', label: '案 B' },
  ],
};

test('ask（任意項目）：なしの質問は、いままでと同じ形（任意項目のキーを持ち込まない）', () => {
  const { out, errs } = check(choice);
  assert.deepEqual(errs, []);
  assert.deepEqual(out, { ...choice, allowOther: false });
  assert.deepEqual(Object.keys(out as object).sort(), ['allowOther', 'options', 'question', 'type']);
});

test('ask（任意項目）：recommended・why・reversible・pros・cons を、検査して、そのまま持つ（文は前後の空白を除く）', () => {
  for (const type of ['single_choice', 'multi_choice']) {
    const { out, errs } = check({
      ...choice,
      type,
      recommended: ' b ',
      why: ' 戻しやすいから ',
      reversible: false,
      options: [
        { id: 'a', label: '案 A', pros: [' 速い '], cons: ['雑になる', ' 重い '] },
        { id: 'b', label: '案 B', detail: '説明', pros: [], cons: ['手間'] },
      ],
    });
    assert.deepEqual(errs, []);
    assert.deepEqual(out, {
      type,
      question: 'どちらにしますか',
      options: [
        { id: 'a', label: '案 A', pros: ['速い'], cons: ['雑になる', '重い'] },
        { id: 'b', label: '案 B', detail: '説明', cons: ['手間'] }, // 空の配列は、なしと同じ
      ],
      allowOther: false,
      recommended: 'b',
      why: '戻しやすいから',
      reversible: false,
    });
  }
  assert.equal((check({ ...choice, reversible: true }).out as { reversible?: boolean }).reversible, true);
});

test('ask（任意項目）：recommended は options の id のどれか。why は recommended と一緒だけ（断って、errs に積む）', () => {
  assert.ok(
    check({ ...choice, recommended: 'zzz' }).errs.some((e) => e.includes('recommended')),
    'options にない id',
  );
  assert.ok(
    check({ ...choice, recommended: 7 }).errs.some((e) => e.includes('recommended')),
    '文字列でない',
  );
  assert.ok(
    check({ ...choice, recommended: '' }).errs.some((e) => e.includes('recommended')),
    '空',
  );
  assert.ok(
    check({ ...choice, why: '理由だけ' }).errs.some((e) => e.includes('why')),
    'recommended なしの why',
  );
  assert.deepEqual(check({ ...choice, recommended: 'a' }).errs, [], 'why なしの recommended は可');
  assert.equal(
    (check({ ...choice, recommended: 'zzz', why: 'x' }).out as { recommended?: string }).recommended,
    undefined,
    '検査に通らない推奨は、保存する形に入れない',
  );
});

test('ask（任意項目）：上限・型違いは断る（why 200 字・pros／cons 各 5 個・各 80 字・reversible は真偽値）', () => {
  const ok = { ...choice, recommended: 'a' };
  assert.deepEqual(check({ ...ok, why: 'あ'.repeat(200) }).errs, [], 'why は 200 字まで');
  assert.ok(
    check({ ...ok, why: 'あ'.repeat(201) }).errs.some((e) => e.includes('why')),
    '201 字',
  );
  assert.ok(
    check({ ...ok, why: '   ' }).errs.some((e) => e.includes('why')),
    '空白だけ',
  );
  assert.ok(
    check({ ...ok, why: 5 }).errs.some((e) => e.includes('why')),
    '文字列でない',
  );
  assert.ok(
    check({ ...choice, reversible: 'true' }).errs.some((e) => e.includes('reversible')),
    '真偽値でない',
  );
  assert.ok(
    check({ ...choice, reversible: 1 }).errs.some((e) => e.includes('reversible')),
    '数',
  );

  const withPros = (pros: unknown) =>
    check({
      ...choice,
      options: [
        { id: 'a', label: 'A', pros },
        { id: 'b', label: 'B' },
      ],
    });
  assert.deepEqual(withPros(['い'.repeat(80), 'b', 'c', 'd', 'e']).errs, [], '5 個・80 字');
  assert.ok(
    withPros(['1', '2', '3', '4', '5', '6']).errs.some((e) => e.includes('pros')),
    '6 個',
  );
  assert.ok(
    withPros(['い'.repeat(81)]).errs.some((e) => e.includes('pros')),
    '81 字',
  );
  assert.ok(
    withPros('一文字列').errs.some((e) => e.includes('pros')),
    '配列でない',
  );
  assert.ok(
    withPros([1]).errs.some((e) => e.includes('pros')),
    '要素が文字列でない',
  );
  assert.ok(
    withPros(['']).errs.some((e) => e.includes('pros')),
    '空の要素',
  );
  assert.ok(
    check({
      ...choice,
      options: [
        { id: 'a', label: 'A', cons: { x: 1 } },
        { id: 'b', label: 'B' },
      ],
    }).errs.some((e) => e.includes('cons')),
    'cons も同じ',
  );
});

test('ask（任意項目）：選択肢の型でない質問に付けたら、断る（黙って捨てない）', () => {
  for (const ask of [
    { type: 'yes_no', question: 'q' },
    { type: 'scale', question: 'q' },
    { type: 'free_text', question: 'q' },
  ]) {
    for (const extra of [{ recommended: 'a' }, { why: '理由' }, { reversible: true }]) {
      const { errs } = check({ ...ask, ...extra });
      assert.ok(
        errs.some((e) => e.includes('single_choice / multi_choice')),
        `${ask.type} ${JSON.stringify(extra)}`,
      );
    }
    assert.deepEqual(check(ask).errs, [], '付けなければ、いままでどおり');
  }
});

test('apply：任意項目つきの質問は、そのまま保存される。誤りがあれば、何も書かれず、すべての誤りが返る', () => {
  const p = tempProject();
  try {
    makeTopic(p);
    const id = addComment(p);
    submitRound(p);
    const rich = {
      ...choice,
      recommended: 'a',
      why: '理由です',
      reversible: true,
      options: [
        { id: 'a', label: '案 A', pros: ['良い'], cons: ['悪い'] },
        { id: 'b', label: '案 B' },
      ],
    };
    const before = JSON.stringify(readThreads(p));
    assert.throws(
      () =>
        p.agent.cmdApply('demo', {
          replies: [{ thread: id, body: '質問です', ask: { ...rich, recommended: 'zzz', reversible: 'no' } }],
        }),
      httpError(400, /recommended[\s\S]*reversible/),
    );
    assert.equal(JSON.stringify(readThreads(p)), before, '誤りがあれば、何も書かない');

    p.agent.cmdApply('demo', { replies: [{ thread: id, body: '質問です', ask: rich }] });
    const q = readThreads(p).threads[0]?.messages.find((m) => m.ask) as Message;
    assert.deepEqual(q.ask, { ...rich, allowOther: false });
    // 回答の形は、変わらない
    p.actions.answer({ topic: 'demo', thread: id, msg: q.id, answer: { choice: 'b' } });
    assert.deepEqual(readThreads(p).threads[0]?.messages.find((m) => m.kind === 'answer')?.answer, { choice: 'b' });
  } finally {
    removeProject(p);
  }
});

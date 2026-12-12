// スライドごとのコメントの要約（`layout/slideSummary.ts`）：状態・未解決の数・確認問題と、読み上げ・`title` の文。左の一覧・進み具合の線・概観が、同じものを使う。
import { expect, test } from 'vitest';
import { STATUS_TEXT, summaryNote, summaryOf } from '../../../src/web/layout/slideSummary';
import { msg, thread } from '../helpers';

test('summaryNote：状態の語・未解決の件数・確認問題を「、」でつなぐ。何もなければ空。要約がなければ空', () => {
  expect(summaryNote(undefined)).toBe('');
  expect(summaryNote({ status: 'none', open: 0, quiz: false })).toBe('');
  expect(summaryNote({ status: 'confused', open: 2, quiz: true })).toBe(
    `${STATUS_TEXT.confused}、未解決 2 件、確認問題あり`,
  );
  expect(summaryNote({ status: 'done', open: 0, quiz: false })).toBe(STATUS_TEXT.done);
  expect(summaryNote({ status: 'open', open: 1, quiz: false })).toBe(`${STATUS_TEXT.open}、未解決 1 件`);
});

test('summaryOf：位置から導いたスライドごとに数える（位置のないスレッドは、どこにも入らない）', () => {
  const quiz = thread({
    id: 'q',
    origin: 'ai',
    messages: [msg({ id: 'm', author: 'ai', kind: 'ask', ask: { type: 'text', question: '？' } } as never)],
  });
  const open = thread({ id: 'o' });
  const done = thread({ id: 'd', resolved: true });
  const slideOf = new Map([
    ['q', 1],
    ['o', 1],
    ['d', 0],
  ]);
  const sums = summaryOf([quiz, open, done, thread({ id: 'lost' })], slideOf, 3);
  expect(sums.map((s) => [s.status, s.open, s.quiz])).toEqual([
    ['done', 0, false],
    ['open', 2, true],
    ['none', 0, false],
  ]);
  expect(summaryOf([open], undefined, 2).every((s) => s.status === 'none' && s.open === 0)).toBe(true);
});

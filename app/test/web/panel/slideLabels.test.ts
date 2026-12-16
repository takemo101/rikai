// ワンクリックのラベル（F73）の、純粋な判定（`panel/slideLogic.ts`）：押した状態・取り消せるか・確認問題・ラベルのコメントの対象。文は `LABELS`（定数）と一致で決める（直して文が変わったものは、ラベルではない）。
import { describe, expect, test } from 'vitest';
import { LABELS } from '../../../src/shared/slides';
import type { Anchor } from '../../../src/shared/types';
import {
  isQuizThread,
  labelThreadOf,
  labelUndoable,
  scopeToSlide,
  slideLabelAnchor,
} from '../../../src/web/panel/slideLogic';
import { msg, thread } from '../helpers';

const confused = LABELS[0].text;
const anchorOf = (id: string, over: Partial<Anchor> = {}): Anchor => ({
  ...slideLabelAnchor({ id, n: 2, title: '題' }),
  ...over,
});
const labelThread = (over: Parameters<typeof thread>[0] = {}) =>
  thread({ id: 't1', anchor: anchorOf('s2'), messages: [msg({ text: confused })], ...over });

describe('labelThreadOf：押した状態', () => {
  test('同じスライド・人が作った・未解決・最初の発言がラベルの文：押した状態', () => {
    expect(labelThreadOf([labelThread()], 'confused')?.id).toBe('t1');
  });

  test('別のラベル・解決済み・AI 起点・文が違う（直した）・文や要素を持つコメントは、押した状態ではない', () => {
    const ts = [
      labelThread({ id: 'resolved', resolved: true }),
      labelThread({ id: 'ai', origin: 'ai' }),
      labelThread({ id: 'edited', messages: [msg({ text: `${confused}。詳しく` })] }),
      labelThread({ id: 'quote', anchor: anchorOf('s2', { quote: '文' }) }),
      labelThread({ id: 'plain', anchor: null }),
    ];
    expect(labelThreadOf(ts, 'confused')).toBeUndefined();
    expect(labelThreadOf([labelThread()], 'example')).toBeUndefined();
  });

  test('AI が返信しても、解決するまで、押した状態のまま。解決したら外れる（もう一度、新しく作れる）', () => {
    const replied = labelThread({
      messages: [msg({ text: confused, sent: true }), msg({ id: 'm2', author: 'ai', text: '説明します' })],
    });
    expect(labelThreadOf([replied], 'confused')?.id).toBe('t1');
    expect(labelThreadOf([{ ...replied, resolved: true }], 'confused')).toBeUndefined();
  });
});

describe('labelUndoable：取り消せるか', () => {
  test('未送信で、返信がなければ、取り消せる。送信済み・AI の返信あり・追記ありは、取り消さない', () => {
    expect(labelUndoable(labelThread())).toBe(true);
    expect(labelUndoable(labelThread({ messages: [msg({ text: confused, sent: true })] }))).toBe(false);
    expect(labelUndoable(labelThread({ messages: [msg({ text: confused }), msg({ id: 'm2', author: 'ai' })] }))).toBe(
      false,
    );
    expect(
      labelUndoable(labelThread({ messages: [msg({ text: confused }), msg({ id: 'm2', kind: 'followup' })] })),
    ).toBe(false);
  });
});

describe('slideLabelAnchor：ラベルのコメントの対象', () => {
  test('そのスライド全体：slide（id・n・題）と、見出しの label。文・要素の手がかりは、空', () => {
    expect(slideLabelAnchor({ id: 's2', n: 2, title: 'トークンを検証する' })).toEqual({
      blockId: '',
      blockHash: '',
      blockTag: 'section',
      blockText: 'トークンを検証する',
      quote: '',
      prefix: '',
      suffix: '',
      label: 'スライド 2：トークンを検証する',
      slide: { id: 's2', n: 2, title: 'トークンを検証する' },
    });
  });
});

describe('isQuizThread：確認問題の印', () => {
  const ask = { type: 'yes_no' as const, question: '切れたらどうなる？' };
  const quiz = (over: Parameters<typeof thread>[0] = {}) =>
    thread({ origin: 'ai', messages: [msg({ author: 'ai', kind: 'reply', text: '質問', ask, sent: true })], ...over });
  test('AI 起点で、未回答の質問がある未解決のスレッド', () => {
    expect(isQuizThread(quiz())).toBe(true);
  });
  test('回答したら外れる。解決したら外れる。人が作ったものは対象外', () => {
    const answered = quiz({
      messages: [
        msg({ author: 'ai', kind: 'reply', text: '質問', ask, sent: true }),
        msg({ id: 'm2', kind: 'answer', text: '', to: 'm1', answer: { value: true } }),
      ],
    });
    expect(isQuizThread(answered)).toBe(false);
    expect(isQuizThread(quiz({ resolved: true }))).toBe(false);
    expect(isQuizThread(quiz({ origin: 'user' }))).toBe(false);
  });
});

test('scopeToSlide：位置から導いたスライドが、いまのものだけ。位置の決まらないものは入らない。位置づけが済む前（slideOf なし）は、絞らない', () => {
  const ts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'floating' }];
  const slideOf = new Map([
    ['a', 0],
    ['b', 1],
    ['c', 1],
  ]);
  expect(scopeToSlide(ts, slideOf, 1).map((t) => t.id)).toEqual(['b', 'c']);
  expect(scopeToSlide(ts, slideOf, 2)).toEqual([]);
  expect(scopeToSlide(ts, undefined, 1)).toBe(ts);
});

// (4) 理解の確認：ユーザーが「クイズで確かめて」と頼む。返信に、型の正しい ask（選択式）を付ける。クイズでは、別のスレッドへ free_text を足すのも、型の違反（採点：ask）。
import type { EvalCase } from '../types';

const ROOT = `# ブランチ戦略（トランクベース）

## 全体像

チームは、長く続くブランチを作らず、短命のブランチを、毎日 \`main\` へ統合する。

## 決まり

- ブランチの寿命は、長くて 2 日。
- 統合の前に、自動テストが通ること。
- 未完成の機能は、フラグで隠して、\`main\` に入れる。

## 読むときの注意

リリースは、\`main\` から、いつでも切れる状態を保つことが前提。
`;

export const check: EvalCase = {
  id: 'check',
  title: '理解の確認：クイズで確かめてほしい',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          text: 'だいたい分かった気がします。ちゃんと理解できているか、クイズで確かめてください。',
        },
      ],
    },
  ],
  references: [],
  expect: { revision: 'optional', ask: { required: true, types: ['single_choice', 'multi_choice'] } },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '要点は、短命のブランチを毎日 main へ統合することです。次の問いで、確かめましょう。',
          ask: {
            type: 'single_choice',
            question: '未完成の機能は、どう扱いますか？',
            options: [
              { id: 'a', label: '長いブランチを作って、完成まで main に入れない' },
              { id: 'b', label: 'フラグで隠して、main に入れる', detail: '資料の「決まり」の 3 つ目' },
              { id: 'c', label: 'リリースの直前に、まとめて入れる' },
            ],
            allowOther: false,
          },
        },
      ],
    },
    bad: [
      {
        name: '質問を付けない（言い換えて終わる）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '要点は、短命のブランチを、毎日 main へ統合することです。' }],
        },
        breaks: 'ask',
      },
      {
        name: 'ask の型が不正（存在しない型）',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '確かめましょう。',
              ask: { type: 'quiz', question: '未完成の機能は、どう扱いますか？' },
            },
          ],
        },
        breaks: 'valid',
      },
      {
        name: '選択肢が 1 つしかない',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '確かめましょう。',
              ask: {
                type: 'single_choice',
                question: '未完成の機能は、どう扱いますか？',
                options: [{ id: 'a', label: 'フラグで隠す' }],
              },
            },
          ],
        },
        breaks: 'valid',
      },
      {
        name: '選択式を求められたのに、自由記述の質問',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '確かめましょう。',
              ask: { type: 'free_text', question: '未完成の機能の扱いを、自分の言葉で説明してください。' },
            },
          ],
        },
        breaks: 'ask',
      },
      {
        name: '選択式のほかに、別のスレッドへ自由記述の質問を足す',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '確かめましょう。',
              ask: {
                type: 'single_choice',
                question: '未完成の機能は、どう扱いますか？',
                options: [
                  { id: 'a', label: 'フラグで隠して、main に入れる' },
                  { id: 'b', label: 'リリースの直前に、まとめて入れる' },
                ],
              },
            },
          ],
          threads: [
            {
              page: 'root',
              body: 'もう 1 つ。',
              ask: { type: 'free_text', question: 'ブランチの寿命が短い理由を、自分の言葉で説明してください。' },
            },
          ],
        },
        breaks: 'ask',
      },
    ],
  },
};

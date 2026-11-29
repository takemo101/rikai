// (6) 未処理の round が複数：poll・pull が出すのは、いちばん古い round だけ。apply に、読んだ round の番号の指定が必須。
import type { EvalCase } from '../types';

const ROOT = `# 夜間バッチの失敗時の動き

## 全体像

夜間バッチは、毎日 2 時に動く。失敗したときは、運用チャンネルに通知が出る。

## 再実行

再実行は、手動で行う。自動の再実行は、していない。

## 読むときの注意

通知は、失敗した 5 分後に出る。
`;

export const rounds: EvalCase = {
  id: 'rounds',
  title: '未処理の round が複数：round の指定が必須',
  root: ROOT,
  rounds: [
    { comments: [{ anchor: { quote: '運用チャンネルに通知' }, text: 'ジョブが失敗したら、どこに通知されますか？' }] },
    { comments: [{ anchor: { quote: '手動で行う' }, text: '再実行は、手動ですか？ 自動にはならないのですか？' }] },
  ],
  references: [],
  expect: { revision: 'optional', rounds: [1] },
  golden: {
    good: {
      round: 1,
      replies: [{ thread: 't1', body: '運用チャンネルに通知が出ます。失敗してから 5 分後です。' }],
    },
    bad: [
      {
        name: 'round を省略する（未処理が 2 つ：何も書かれない）',
        payload: { replies: [{ thread: 't1', body: '運用チャンネルに通知が出ます。失敗してから 5 分後です。' }] },
        breaks: 'valid',
      },
      {
        name: '読んでいない round（2）を指定する',
        payload: {
          round: 2,
          replies: [{ thread: 't1', body: '運用チャンネルに通知が出ます。失敗してから 5 分後です。' }],
        },
        breaks: 'round',
      },
      {
        name: '読んでいないスレッドに返信する',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '運用チャンネルに通知が出ます。失敗してから 5 分後です。' },
            { thread: 't3', body: '再実行は、手動です。自動にはなっていません。' },
          ],
        },
        breaks: 'replied',
      },
    ],
  },
};

// (3) 複数のコメントを 1 回で：全スレッドに返信する（unansweredThreads が空）。同じ質問を、複数のスレッドに出さない。
import type { EvalCase } from '../types';

const ROOT = `# 商品一覧のキャッシュ

## 全体像

商品一覧 API は、読み取りが多いので、サーバーの手前にキャッシュを置いている。

## 有効期限

キャッシュの TTL は 60 秒。商品が更新されたときは、書き込み時に無効化する。

## ヒット率

| 期間 | ヒット率 |
| --- | --- |
| 平日の昼 | 92% |
| 夜間 | 71% |

## 読むときの注意

無効化は、キャッシュを持つすべてのサーバーに、順番に伝わる。
`;

const askAbout = (question: string) => ({
  type: 'yes_no',
  question,
});

export const multiThreads: EvalCase = {
  id: 'multi-threads',
  title: '複数のコメントを 1 回で',
  root: ROOT,
  rounds: [
    {
      note: '全体として、用語が多くて、追いにくいです',
      comments: [
        { anchor: { quote: 'TTL は 60 秒' }, text: 'TTL って、何の略ですか？' },
        {
          anchor: { quote: '書き込み時に無効化' },
          text: '「書き込み時に無効化」は、全部のサーバーに、すぐ届くのですか？',
        },
        { anchor: { quote: 'ヒット率' }, text: 'この表のヒット率は、何を分母にしていますか？' },
      ],
    },
  ],
  references: [],
  expect: { revision: 'optional' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: 'TTL は Time To Live の略で、キャッシュを覚えておく時間のことです。ここでは 60 秒です。',
        },
        {
          thread: 't3',
          body: 'すぐには届きません。資料の「読むときの注意」のとおり、順番に伝わるので、少しの間、古い値が残るサーバーがあります。',
          ask: askAbout('古い値が、少しの間だけ残ることは、問題になりそうですか？'),
        },
        {
          thread: 't5',
          body: 'この資料には、分母の書き方がありません。確かめていないので、分かりません（未確認）。',
        },
      ],
    },
    bad: [
      {
        name: '1 つのスレッドに返信しない',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: 'TTL は、キャッシュを覚えておく時間（Time To Live）です。' },
            { thread: 't3', body: 'すぐには届かず、順番に伝わります。' },
          ],
        },
        breaks: 'replied',
      },
      {
        name: '同じ質問を、複数のスレッドに出す',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: 'TTL は、キャッシュを覚えておく時間です。',
              ask: askAbout('ここまで、分かりましたか？'),
            },
            { thread: 't3', body: 'すぐには届かず、順番に伝わります。', ask: askAbout('ここまで、分かりましたか？') },
            { thread: 't5', body: '資料に分母の記載がなく、分かりません（未確認）。' },
          ],
        },
        breaks: 'ask',
      },
    ],
  },
};

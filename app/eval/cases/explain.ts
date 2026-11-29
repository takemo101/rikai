// (1) 質問（意味を尋ねる）：返信だけで答える。資料は直さない（版を進めない）。
import type { EvalCase } from '../types';

const ROOT = `# 注文 API のリトライ設計

## 全体像

注文 API は、通信の失敗に備えて、クライアントが同じリクエストを再送できるようにしている。
再送しても注文が 2 件にならないよう、サーバーは冪等性キーを使う。

## 冪等性キー

- クライアントは、注文ごとに \`Idempotency-Key\` ヘッダーを付ける。
- サーバーは、同じキーのリクエストを 24 時間覚え、2 回目以降は、最初の結果をそのまま返す。

## 読むときの注意

キーの保存期間が切れたあとの再送は、新しい注文として扱われる。
`;

export const explain: EvalCase = {
  id: 'explain',
  title: '質問：意味を尋ねる',
  root: ROOT,
  rounds: [{ comments: [{ anchor: { quote: '冪等性キー' }, text: '「冪等」って、どういう意味ですか？' }] }],
  references: [],
  expect: { revision: 'none' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '「冪等」は、同じ操作を何回やっても、結果が 1 回やったときと同じになる、という意味です。\n\nこの資料では、同じ注文を再送しても、注文が 2 件にならないことを指します。',
        },
      ],
    },
    bad: [
      {
        name: '質問なのに、資料の新版を作る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '冪等は、何回やっても結果が同じ、という意味です。資料も直しました。' }],
          revisions: [{ page: 'root', markdown: `${ROOT}\n## 用語\n\n冪等：何回やっても結果が同じこと。\n` }],
        },
        breaks: 'revision',
      },
      { name: '返信しない', payload: { round: 1, replies: [] }, breaks: 'replied' },
      {
        name: 'ask の型が不正',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '何回やっても結果が同じ、という意味です。',
              ask: { type: 'quiz', question: '分かりましたか？' },
            },
          ],
        },
        breaks: 'valid',
      },
    ],
  },
};

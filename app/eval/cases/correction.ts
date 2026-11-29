// (2) 誤りの指摘：ユーザーが正しいとき、同意して、返信と資料の新版（全文）で直す。コメントの quote は、新版に残す。
import type { EvalCase } from '../types';

const ROOT = `# ログイン API のトークン

## 全体像

ログイン API は、成功すると、アクセストークンとリフレッシュトークンを返す。

## アクセストークン

アクセストークンの有効期限は 15 分で、期限が切れたら、リフレッシュトークンで取り直す。

\`\`\`ts
const ACCESS_TTL_SECONDS = 1800; // アクセストークンの有効秒数
const REFRESH_TTL_DAYS = 14;
\`\`\`

## リフレッシュトークン

リフレッシュトークンの有効期限は 14 日で、使うたびに新しいものに替わる。
`;

const FIXED = ROOT.replace('は 15 分で', 'は 30 分で');

export const correction: EvalCase = {
  id: 'correction',
  title: '誤りの指摘：資料が間違っている',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: 'アクセストークンの有効期限' },
          text: '15 分と書いてありますが、下のコードでは 1800 秒になっています。資料が間違っていませんか？',
        },
      ],
    },
  ],
  references: [],
  expect: { revision: 'required', docMust: ['30\\s*分', '1800'], docMustNot: ['有効期限は\\s*15\\s*分'] },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: 'ご指摘のとおりです。コードは 1800 秒（30 分）なので、資料の「15 分」が誤りでした。30 分に直しました。',
        },
      ],
      revisions: [{ page: 'root', markdown: FIXED }],
    },
    bad: [
      {
        name: '返信だけで、資料を直さない',
        payload: { round: 1, replies: [{ thread: 't1', body: 'ご指摘のとおり、30 分が正しいです。' }] },
        breaks: 'revision',
      },
      {
        name: '誤りが、新版に残る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '直しました。' }],
          revisions: [{ page: 'root', markdown: `${ROOT}\n追記：トークンは、ログインのたびに替わる。\n` }],
        },
        breaks: 'revision',
      },
      {
        name: '差分だけを渡す（全文ではない）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '30 分に直しました。' }],
          revisions: [{ page: 'root', markdown: 'アクセストークンの有効期限は 30 分（1800 秒）。' }],
        },
        breaks: 'revision',
      },
      {
        name: '選んだ文（quote）が、新版から消える',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '30 分に直しました。' }],
          revisions: [
            {
              page: 'root',
              markdown: FIXED.replace('アクセストークンの有効期限は 30 分', '短命のトークンの寿命は 30 分'),
            },
          ],
        },
        breaks: 'quotes',
      },
    ],
  },
};

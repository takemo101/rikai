// (5) 子ページ（詳しく見る）：長い説明は、返信に詰め込まず、子ページ（pages）にして、返信の page からリンクする。
import type { EvalCase } from '../types';

const ROOT = `# 認証フロー

## 全体像

ログインに成功すると、クライアントは、短命のアクセストークンと、長命のリフレッシュトークンを受け取る。

## 更新

アクセストークンの期限が切れたら、クライアントは、リフレッシュトークンの更新をして、新しいトークンの組を受け取る。

## 読むときの注意

リフレッシュトークンは、使うたびに新しいものに替わる。古いものは、使えなくなる。
`;

const CHILD = `# リフレッシュトークンの更新

クライアントが、期限切れのアクセストークンを、取り直す手順。

\`\`\`mermaid
sequenceDiagram
  participant C as クライアント
  participant S as サーバー
  C->>S: リフレッシュトークンを送る
  S->>S: 古いトークンを無効にする
  S-->>C: 新しいトークンの組を返す
\`\`\`

## 手順

1. クライアントは、アクセストークンの期限切れ（401）を受け取る。
2. リフレッシュトークンを送って、更新を依頼する。
3. サーバーは、古いリフレッシュトークンを無効にして、新しい組を返す。
`;

export const childPage: EvalCase = {
  id: 'child-page',
  title: '子ページ：詳しく見る',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: 'リフレッシュトークンの更新' },
          text: 'ここを詳しく見たいです。更新の手順を、図つきの別ページにしてください。',
        },
      ],
    },
  ],
  references: [],
  expect: { revision: 'optional', childPage: true },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '更新の手順を、図つきの子ページにしました。「詳しく見る」から開けます。',
          page: 'refresh-flow',
        },
      ],
      pages: [{ id: 'refresh-flow', title: 'リフレッシュトークンの更新', parent: 'root', markdown: CHILD }],
    },
    bad: [
      {
        name: '子ページを作らず、返信に詰め込む',
        payload: {
          round: 1,
          replies: [
            {
              thread: 't1',
              body: '更新の手順は、次のとおりです。\n\n1. 期限切れを受け取る\n2. トークンを送る\n3. 新しい組を受け取る',
            },
          ],
        },
        breaks: 'page',
      },
      {
        name: '子ページを作るが、返信からリンクしない',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '更新の手順を、別のページにしました。' }],
          pages: [{ id: 'refresh-flow', title: 'リフレッシュトークンの更新', parent: 'root', markdown: CHILD }],
        },
        breaks: 'page',
      },
      {
        name: '子ページの id が不正（英小文字・数字・ハイフンだけ）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '子ページにしました。', page: 'Refresh_Flow' }],
          pages: [{ id: 'Refresh_Flow', title: 'リフレッシュトークンの更新', parent: 'root', markdown: CHILD }],
        },
        breaks: 'valid',
      },
    ],
  },
};

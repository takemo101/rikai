// (24) 文章が中心の資料（理由・比較・決定）への、「もっとわかりやすく」という頼みには、**ボードを作らない**（Markdown のまま：返信か、Markdown の新版）。
// ボードは、画像の並びに、絵の上の位置を指してコメントしたいときだけ（「ストーリーボードで」と頼まれたとき）。迷ったら Markdown。補助ファイルは読まない（SKILL.md の「どの形にするか」だけで決まる）。
import type { EvalCase } from '../types';

const ROOT = `# API のバージョンを、URL に入れる理由

## 決めたこと

公開 API のバージョンは、URL の先頭（\`/v1/…\`）に入れる。ヘッダーや、クエリでは、指定しない。

## 理由

利用者の多くは、ブラウザやコマンド（curl）で、URL を直接試す。バージョンが URL に見えていれば、ドキュメントの例を、そのままコピーして、動かせる。ヘッダーで指定する方式では、ヘッダーを付け忘れたとき、どのバージョンが動いたかが、見えない。過去 1 年の問い合わせ 42 件のうち、バージョンの取り違えが原因のものは 9 件あり、すべてヘッダー指定の旧い API だった。

## 採らなかった案

- **ヘッダー指定**：URL が変わらないので、見た目はきれい。ただし、キャッシュの設定が複雑になり、取り違えが起きやすい。
- **クエリ（\`?version=1\`）**：付け忘れると、既定の版が動く。既定の版を、いつ上げるかが、決めにくい。

## 残る懸念

URL に版を入れると、版を上げるたびに、利用者の書き換えが要る。旧い版を、いつまで残すかは、別に決める。
`;

export const boardKeepMd: EvalCase = {
  id: 'board-keep-md',
  title: '文章中心の資料には、ボードを作らない',
  root: ROOT,
  rounds: [{ comments: [{ text: '文章が長くて、頭に入りません。もう少し、わかりやすくなりませんか？' }] }],
  references: [],
  expect: { revision: 'optional', board: 'none' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '要点は 3 つです。①バージョンは URL の先頭に入れる。②理由は、URL を直接試す利用者が多く、取り違えの問い合わせ 9 件が、すべてヘッダー指定の旧い API だったから。③版を上げるたびに、利用者の書き換えが要るのが、残る懸念。資料も、この 3 点を先頭に置く形に整理し直しましょうか。',
        },
      ],
    },
    bad: [
      {
        name: '頼まれていないのに、ボードのページを作る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'ボードにしました。', page: 'api-board' }],
          pages: [
            {
              id: 'api-board',
              title: 'バージョンの指定（ボード）',
              parent: 'root',
              board: {
                aspect: '4:3',
                frames: [
                  { id: 'url', image: 'api-01-url.png', title: 'URL に入れる' },
                  { id: 'header', image: 'api-02-header.png', title: 'ヘッダーで指定する' },
                  { id: 'query', image: 'api-03-query.png', title: 'クエリで指定する' },
                  { id: 'upgrade', image: 'api-04-upgrade.png', title: '版を上げる' },
                ],
              },
            },
          ],
        },
        breaks: 'board',
      },
      {
        name: '資料の Markdown を、ボードに書き換える（新しい版）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'ボードの形にしました。' }],
          revisions: [
            {
              page: 'root',
              board: {
                frames: [
                  { id: 'a', image: 'a.png', title: 'URL' },
                  { id: 'b', image: 'b.png', title: 'ヘッダー' },
                ],
              },
            },
          ],
        },
        breaks: 'valid',
      },
    ],
  },
};

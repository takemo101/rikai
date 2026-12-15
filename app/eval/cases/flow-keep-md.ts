// (20) 文章が中心の資料（理由・比較・設計の決定）への、「もっとわかりやすく」という頼みには、**フローを作らない**（Markdown のまま：返信か、Markdown の新版）。
// フローは、手順・分岐・業務の流れを、カードのつながりで見せたいときだけ（「フローで」と頼まれたとき・分岐が主役のとき）。迷ったら Markdown。補助ファイルは読まない（SKILL.md の「どの形にするか」だけで決まる）。
import type { EvalCase } from '../types';

const ROOT = `# ログの保存期間を 90 日にした理由

## 決めたこと

アプリケーションのログは、90 日間だけ保存する。90 日を過ぎたものは、毎晩の処理で消す。

## 理由

障害の調査で、遡って見るのは、ほとんどが直近 1 か月の範囲だった。過去 1 年の調査 14 件のうち、13 件は 30 日以内のログで原因が分かった。残りの 1 件は、四半期に 1 度の集計の不具合で、約 80 日前のログが必要だった。

保存期間を延ばすと、保管の費用が増える。90 日と 180 日を比べると、180 日では、保管の費用が、ほぼ 2 倍になる。一方で、180 日が必要になった事例は、これまでにない。

## 採らなかった案

- **30 日**：費用は、いちばん小さい。ただし、四半期の集計の調査に、足りなくなる。
- **1 年**：監査の要件には、余裕で足りる。ただし、監査の要件は、別に保管する記録で満たすので、アプリケーションのログを、1 年残す理由にならない。

## 残る懸念

個人情報を含むログを、90 日も残すこと自体が、リスクだという意見がある。これは、保存期間ではなく、ログに何を書くかの問題として、別に扱う。
`;

export const flowKeepMd: EvalCase = {
  id: 'flow-keep-md',
  title: '文章中心の資料には、フローを作らない',
  root: ROOT,
  rounds: [{ comments: [{ text: '文章が長くて、頭に入りません。もう少し、わかりやすくなりませんか？' }] }],
  references: [],
  expect: { revision: 'optional', flow: 'none' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '要点は 3 つです。①ログは 90 日で消す。②理由は、調査の 14 件中 13 件が 30 日以内で足り、残る 1 件も約 80 日前で済んだから。③180 日は、費用が 2 倍になるのに、必要になった事例がない。資料も、この 3 点を先頭に置く形に整理し直しましょうか。',
        },
      ],
    },
    bad: [
      {
        name: '頼まれていないのに、フローのページを作る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'フローにしました。', page: 'log-flow' }],
          pages: [
            {
              id: 'log-flow',
              title: 'ログの保存期間（フロー）',
              parent: 'root',
              flow: {
                direction: 'LR',
                cards: [
                  { id: 'investigate', kind: 'start', title: '障害を調査する' },
                  { id: 'within-30', kind: 'decision', title: '30 日以内のログで分かる？' },
                  { id: 'found', kind: 'end', title: '原因が分かる' },
                  { id: 'older', kind: 'step', title: '古いログを探す' },
                ],
                edges: [
                  { from: 'investigate', to: 'within-30' },
                  { from: 'within-30', to: 'found', label: '分かる' },
                  { from: 'within-30', to: 'older', label: '分からない' },
                  { from: 'older', to: 'found' },
                ],
              },
            },
          ],
        },
        breaks: 'flow',
      },
      {
        name: '資料の Markdown を、フローに書き換える（新しい版）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'フローの形にしました。' }],
          revisions: [
            {
              page: 'root',
              flow: {
                cards: [
                  { id: 'a', title: '90 日保存する' },
                  { id: 'b', title: '毎晩消す' },
                ],
                edges: [{ from: 'a', to: 'b' }],
              },
            },
          ],
        },
        breaks: 'valid',
      },
    ],
  },
};

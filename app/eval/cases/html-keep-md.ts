// (12) 文章が中心の資料への質問は、Markdown のまま・返信だけで答える。**HTML のページを作らない**（SKILL.md の「どの形にするか」だけで決まる：補助ファイルは読まない）。
import type { EvalCase } from '../types';

const ROOT = `# リトライの考え方

## 回数

ジョブが失敗したら、最大 3 回まで再試行する。3 回目も失敗したら、失敗として記録し、人に知らせる。

## 待ち時間

1 回目は 1 秒、2 回目は 2 秒、3 回目は 4 秒と、待ち時間を倍にする。同時に失敗した多数のジョブが、同じ瞬間に再試行して、相手を押し潰すのを避けるため。
`;

export const htmlKeepMd: EvalCase = {
  id: 'html-keep-md',
  title: '文章中心の質問には、HTML のページを作らない',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: '最大 3 回まで再試行する' },
          text: 'なぜ、最大 3 回なのですか？ 5 回ではだめですか？',
        },
      ],
    },
  ],
  references: [],
  expect: { revision: 'none', htmlPage: 'none' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '資料に、3 回にした理由は書かれていません（未確認）。資料から言えるのは、3 回目も失敗したら、失敗として記録して人に知らせる、という扱いだけです。5 回にできるかは、設定を読まないと分かりません。',
        },
      ],
    },
    bad: [
      {
        name: '質問に、HTML の図解ページを作って答える',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図解のページを作りました。', page: 'retry-visual' }],
          pages: [
            {
              id: 'retry-visual',
              title: '再試行の図解',
              parent: 'root',
              html: '<!doctype html>\n<html lang="ja"><head><meta charset="utf-8"><title>再試行</title></head><body><main><h1 id="a">再試行</h1><section id="b"><h2>回数</h2><p id="c">最大 3 回まで再試行する。3 回目も失敗したら、人に知らせる。</p></section></main></body></html>\n',
            },
          ],
        },
        breaks: 'htmlPage',
      },
      {
        name: '質問なのに、資料の新しい版を作る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '資料を作り直しました。' }],
          revisions: [{ page: 'root', markdown: `${ROOT}\n## 補足\n\n3 回は、経験的な値。\n` }],
        },
        breaks: 'revision',
      },
    ],
  },
};

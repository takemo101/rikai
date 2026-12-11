// (14) スライドのページを、コメントに応じて直す：全文を `revisions[].html` で渡す。**コメントのあったスライドの `data-slide-id`（と `data-title`）を、変えない**
// （変えると、コメントが、そのスライドから外れる）。コメントのないスライドの ID も、理由なく変えない。表は本物の `<table>`・規約（1 枚 1 つの要点・px・カタログの動き）は、そのまま。補助ファイルは references/slides.md。
import type { EvalCase } from '../types';
import { deck, slide, swap } from './slides-deck';

const QUOTE = '1 秒・2 秒・4 秒と、倍になる';

const COVER = slide(
  's-cover',
  '表紙',
  `    <h1>失敗したジョブは、待ってから、やり直す</h1>
    <p>再試行の考え方を、4 枚で見る。</p>`,
  '「再試行」は、失敗した処理を、もう一度実行すること。',
);
const SUMMARY = slide(
  's-summary',
  'まとめ',
  `    <h2>まとめ：待ち時間を倍にして、3 回まで</h2>
    <ul class="steps">
      <li data-step="1">失敗したら、待ってから、やり直す</li>
      <li data-step="2">待ち時間は、回ごとに倍にする</li>
      <li data-step="3">3 回失敗したら、人に知らせる</li>
    </ul>`,
);
const FLOW = slide(
  's-flow',
  '再試行の流れ',
  `    <h2>失敗したら、待って、同じジョブをやり直す</h2>
    <p>ワーカーは、失敗したジョブを、少し待ってから、もう一度実行する。</p>`,
  'ワーカーは、ジョブを取り出して実行する処理のこと。',
);

const ROOT = deck('ジョブの再試行：4 枚で', [
  COVER,
  FLOW,
  slide(
    's-wait',
    '待ち時間',
    `    <h2>待ち時間は、回ごとに倍になる</h2>
    <p id="backoff">最大 3 回まで再試行し、待ち時間は ${QUOTE}。</p>`,
    '待ち時間を倍にするのは、同時に失敗した多数のジョブが、同じ瞬間に再試行して、相手を押し潰すのを避けるため。',
  ),
  SUMMARY,
]);

/** コメントに応える、よい直し（全文）：`s-flow` は、段階表示で 1 つずつ・`s-wait` は、表を足す。ID・題・コメントが付いた文は、そのまま */
const REVISED_FLOW = slide(
  's-flow',
  '再試行の流れ',
  `    <h2>失敗したら、待って、同じジョブをやり直す</h2>
    <ol class="steps">
      <li data-step="1">ワーカーが、ジョブを取り出して実行する</li>
      <li data-step="2">失敗したら、少し待つ</li>
      <li data-step="3">待ったあと、同じジョブを、もう一度実行する</li>
    </ol>`,
  'ワーカーは、ジョブを取り出して実行する処理のこと。「少し待つ」の長さは、次のスライドで、回ごとに決める。',
);
const REVISED_WAIT = slide(
  's-wait',
  '待ち時間',
  `    <h2>待ち時間は、回ごとに倍になる</h2>
    <p id="backoff">最大 3 回まで再試行し、待ち時間は ${QUOTE}。</p>
    <div class="scroll" data-step="1" data-anim="fade-up">
      <table id="backoff-table">
        <thead><tr><th scope="col">回数</th><th scope="col">待ち時間</th></tr></thead>
        <tbody>
          <tr><th scope="row">1 回目</th><td>1 秒</td></tr>
          <tr><th scope="row">2 回目</th><td>2 秒</td></tr>
          <tr><th scope="row">3 回目</th><td>4 秒</td></tr>
        </tbody>
      </table>
    </div>`,
  '待ち時間を倍にするのは、同時に失敗した多数のジョブが、同じ瞬間に再試行して、相手を押し潰すのを避けるため。',
);
const GOOD = deck('ジョブの再試行：4 枚で', [COVER, REVISED_FLOW, REVISED_WAIT, SUMMARY]);

const revise = (html: string) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '2 枚目「再試行の流れ」を、3 つの手順に分け、段階表示で 1 つずつ出るようにしました。',
    },
    {
      thread: 't3',
      body: '3 枚目「待ち時間」に、回数ごとの表を足しました（1 回目 1 秒・2 回目 2 秒・3 回目 4 秒）。文と ID は、そのままです。',
    },
  ],
  revisions: [{ page: 'root', html }],
});

export const slidesRevise: EvalCase = {
  id: 'slides-revise',
  title: 'コメントに応えてスライドを直す（コメントのあったスライドの ID を保つ）',
  kind: 'html',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { slide: { id: 's-flow', n: 2, title: '再試行の流れ' } },
          text: 'このスライドが、わかりません',
        },
        {
          anchor: { quote: QUOTE, slide: { id: 's-wait', n: 3, title: '待ち時間' } },
          text: '待ち時間の増え方が、文章だと追いにくいです。回数ごとの表で見せてもらえますか？',
        },
      ],
    },
  ],
  references: ['slides.md'],
  expect: {
    revision: 'required',
    htmlPage: 'revise',
    slides: 'revise',
    // 表は、本物の <table>。コメントが付いた文は、理由なく変えない
    docMust: ['<table', QUOTE],
  },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: 'コメントのあったスライドの ID を、変える（s-wait → s-wait-table）',
        payload: revise(swap(GOOD, 'data-slide-id="s-wait"', 'data-slide-id="s-wait-table"')),
        breaks: 'slides',
      },
      {
        name: 'コメントのあったスライドの ID を、消す（data-slide-id を付けない）',
        payload: revise(swap(GOOD, ' data-slide-id="s-flow"', '')),
        breaks: 'slides',
      },
      {
        name: 'コメントのなかったスライドの ID まで、変える（s-cover → s-intro）',
        payload: revise(swap(GOOD, 'data-slide-id="s-cover"', 'data-slide-id="s-intro"')),
        breaks: 'slides',
      },
      {
        name: 'スライドを並べ替えたあと、重複する ID を付ける',
        payload: revise(swap(GOOD, 'data-slide-id="s-summary"', 'data-slide-id="s-wait"')),
        breaks: 'slides',
      },
      {
        name: '表を足して、1 枚に文字が多すぎる',
        payload: revise(
          swap(
            GOOD,
            '<p id="backoff">',
            `<p>${'待ち時間は、1 回ごとに倍にして、同時に失敗したジョブが、同じ瞬間に再試行しないようにする。'.repeat(10)}</p>\n    <p id="backoff">`,
          ),
        ),
        breaks: 'slides',
      },
      {
        name: '表の見出しを、文字ごとの span に分ける',
        payload: revise(
          swap(
            GOOD,
            '<th scope="col">待ち時間</th>',
            `<th scope="col">${[...'待ち時間の長さ'].map((c) => `<span>${c}</span>`).join('')}</th>`,
          ),
        ),
        breaks: 'slides',
      },
      {
        name: '差分（表の断片）だけを渡す（全文ではない）',
        payload: revise(
          '<section class="slide" data-slide-id="s-wait" data-title="待ち時間"><table><tr><th>回数</th><td>待ち時間</td></tr></table></section>',
        ),
        breaks: 'revision',
      },
      {
        name: 'コメントが付いた文を、消す',
        payload: revise(
          swap(
            GOOD,
            `<p id="backoff">最大 3 回まで再試行し、待ち時間は ${QUOTE}。</p>`,
            '<p>待ち時間は、下の表のとおり。</p>',
          ),
        ),
        breaks: 'quotes',
      },
      {
        name: 'HTML のページを、markdown で渡す',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '直しました。' }],
          revisions: [
            { page: 'root', markdown: '# ジョブの再試行\n\n| 回数 | 待ち時間 |\n| --- | --- |\n| 1 | 1 秒 |' },
          ],
        },
        breaks: 'valid',
      },
    ],
  },
};

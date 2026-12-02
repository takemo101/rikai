// (10) HTML のページを、コメントに応じて直す：全文を `revisions[].html` で渡す。コメントが付いた文・要素の `id` を残し、表は本物の `<table>` で書く。
// 外のスクリプト・CSS を読まない・文字を本物のテキストで書く・`100vh` を使わない。補助ファイルは references/html-page.md。
import type { EvalCase } from '../types';

const ROOT = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>ジョブの再試行</title>
<style>
  body { max-width: 880px; margin: 0 auto; padding: 24px 16px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  h2 { margin-top: 32px; }
  ol { padding-left: 1.4em; }
</style>
</head>
<body>
<main>
  <h1 id="top">ジョブの再試行</h1>
  <section id="overview">
    <h2>全体像</h2>
    <p>ジョブが失敗したら、ワーカーは、少し待ってから、同じジョブをもう一度実行する。</p>
  </section>
  <section id="steps">
    <h2>手順</h2>
    <ol>
      <li id="step-run">ジョブを取り出して実行する</li>
      <li id="step-wait">失敗したら、待つ</li>
      <li id="step-retry">待ったあと、もう一度実行する</li>
    </ol>
  </section>
  <section id="limits">
    <h2>回数と間隔</h2>
    <p id="backoff">最大 3 回まで再試行し、待ち時間は 1 秒・2 秒・4 秒と、倍になる。</p>
  </section>
</main>
</body>
</html>
`;

const QUOTE = '1 秒・2 秒・4 秒と、倍になる';

/** コメントに応える、よい直し（全文）：待ち時間の表を足す。文・`id` は残す */
const REVISED = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>ジョブの再試行</title>
<style>
  body { max-width: 880px; margin: 0 auto; padding: 24px 16px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  h2 { margin-top: 32px; }
  ol { padding-left: 1.4em; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 320px; }
  th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--color-line); }
  thead th { background: var(--color-surface); }
</style>
</head>
<body>
<main>
  <h1 id="top">ジョブの再試行</h1>
  <section id="overview">
    <h2>全体像</h2>
    <p>ジョブが失敗したら、ワーカーは、少し待ってから、同じジョブをもう一度実行する。</p>
  </section>
  <section id="steps">
    <h2>手順</h2>
    <ol>
      <li id="step-run">ジョブを取り出して実行する</li>
      <li id="step-wait">失敗したら、待つ</li>
      <li id="step-retry">待ったあと、もう一度実行する</li>
    </ol>
  </section>
  <section id="limits">
    <h2>回数と間隔</h2>
    <p id="backoff">最大 3 回まで再試行し、待ち時間は 1 秒・2 秒・4 秒と、倍になる。</p>
    <div class="scroll">
      <table id="backoff-table">
        <caption>再試行の回数と、直前の待ち時間</caption>
        <thead><tr><th scope="col">回数</th><th scope="col">待ち時間</th></tr></thead>
        <tbody>
          <tr id="retry-1"><th scope="row">1 回目</th><td>1 秒</td></tr>
          <tr id="retry-2"><th scope="row">2 回目</th><td>2 秒</td></tr>
          <tr id="retry-3"><th scope="row">3 回目</th><td>4 秒</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</main>
</body>
</html>
`;

const revise = (html: string) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '待ち時間を、回数ごとの表にしました（1 回目 1 秒・2 回目 2 秒・3 回目 4 秒）。文と id は、そのままです。',
    },
  ],
  revisions: [{ page: 'root', html }],
});

export const htmlRevise: EvalCase = {
  id: 'html-revise',
  title: 'HTML のページを、コメントに応じて直す',
  kind: 'html',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: QUOTE },
          text: '待ち時間の増え方が、文章だと追いにくいです。回数ごとの表で見せてもらえますか？',
        },
      ],
    },
  ],
  references: ['html-page.md'],
  expect: {
    revision: 'required',
    htmlPage: 'revise',
    // 表は、本物の <table>。コメントが付いた箇所の文と、節の id は、理由なく変えない
    docMust: ['<table', 'id="overview"', 'id="backoff"', '最大 3 回まで再試行'],
  },
  golden: {
    good: revise(REVISED),
    bad: [
      {
        name: '外の CSS（CDN）を読み込む',
        payload: revise(
          REVISED.replace('</head>', '<link rel="stylesheet" href="https://cdn.example.com/table.css">\n</head>'),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '表を、画像（外の URL）にする',
        payload: revise(
          REVISED.replace(
            '<div class="scroll">',
            '<img src="https://example.com/backoff.png" alt="待ち時間の表"><div class="scroll">',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '段落を <br><br> で区切る',
        payload: revise(
          REVISED.replace('もう一度実行する。</p>', 'もう一度実行する。<br><br>失敗が続けば、あきらめる。</p>'),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '節を 100vh で広げる',
        payload: revise(REVISED.replace('<section id="limits">', '<section id="limits" style="min-height: 100vh">')),
        breaks: 'htmlPage',
      },
      {
        name: '表を、canvas に描いた文字にする',
        payload: revise(
          REVISED.replace(
            /<div class="scroll">[\s\S]*?<\/div>/,
            '<canvas id="backoff-canvas" width="320" height="120"></canvas><script>document.getElementById("backoff-canvas").getContext("2d").fillText("1 秒・2 秒・4 秒", 10, 20);</script>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '画面のライト／ダークを prefers-color-scheme で決める',
        payload: revise(
          REVISED.replace(
            '</style>',
            '@media (prefers-color-scheme: dark) { body { background: #111; color: #eee; } }\n</style>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: 'HTML のページを、markdown で渡す',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '表にしました。' }],
          revisions: [
            { page: 'root', markdown: '# ジョブの再試行\n\n| 回数 | 待ち時間 |\n| --- | --- |\n| 1 | 1 秒 |' },
          ],
        },
        breaks: 'valid',
      },
      {
        name: '差分（表の断片）だけを渡す（全文ではない）',
        payload: revise(
          '<table id="backoff-table"><tr><th>回数</th><td>待ち時間</td></tr><tr><th>1 回目</th><td>1 秒</td></tr></table>',
        ),
        breaks: 'revision',
      },
      {
        name: '節の id と文を、書き換えてしまう',
        payload: revise(
          REVISED.replace('id="overview"', 'id="section-1"').replace('最大 3 回まで再試行し', '最大 3 回、再実行し'),
        ),
        breaks: 'revision',
      },
      {
        name: 'コメントが付いた文を、消す',
        payload: revise(
          REVISED.replace(/<p id="backoff">[\s\S]*?<\/p>/, '<p id="backoff">待ち時間は、下の表のとおり。</p>'),
        ),
        breaks: 'quotes',
      },
    ],
  },
};

// (11) 見た目で理解させる資料を頼まれたら、**新しい HTML のページ**（`pages[].html`）を作り、返信からリンクする。
// 要素を意味ごとに分け・文字は本物のテキスト・外へ出ず・自己完結（1 ファイル）・`100vh` を使わない。Markdown の欄に HTML 全体を書かない。補助ファイルは references/html-page.md。
import type { EvalCase } from '../types';

const ROOT = `# レート制限

## 概要

API は、1 分あたり 60 回までのリクエストを受け付ける。超えると 429 を返し、Retry-After ヘッダーで、待つ秒数を伝える。

## 数え方

回数は、API キーごとに、1 分の窓で数える。窓が変わると、0 に戻る。
`;

const GOOD = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>レート制限の流れ</title>
<style>
  body { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  h2 { margin: 32px 0 8px; }
  figure { margin: 16px 0; }
  figure svg { display: block; width: 100%; height: auto; max-width: 640px; }
  figcaption { color: var(--color-muted); font-size: .9rem; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; padding: 0; list-style: none; }
  .cards li { background: var(--color-surface); border: 1px solid var(--color-line); border-radius: var(--radius); padding: 12px 16px; }
  .box { fill: var(--color-surface); stroke: var(--color-accent); stroke-width: 2; }
  .stop { fill: var(--color-surface); stroke: var(--color-err); stroke-width: 2; }
  .line { stroke: var(--color-muted); stroke-width: 2; fill: none; }
  svg text { fill: var(--color-ink); font: 600 15px var(--font-sans); }
</style>
</head>
<body>
<main>
  <header>
    <h1 id="top">レート制限の流れ</h1>
    <p>1 分に 60 回を超えたリクエストは、429 で止まる。</p>
  </header>
  <section id="flow">
    <h2>リクエストの行き先</h2>
    <figure id="flow-diagram">
      <svg viewBox="0 0 640 170" role="img" aria-labelledby="flow-title">
        <title id="flow-title">回数が 60 以下なら通し、超えたら 429 を返す</title>
        <rect class="box" x="10" y="20" width="170" height="60" rx="8"/>
        <text x="95" y="56" text-anchor="middle">リクエスト</text>
        <rect class="box" x="235" y="20" width="170" height="60" rx="8"/>
        <text x="320" y="56" text-anchor="middle">回数を数える</text>
        <rect class="box" x="460" y="20" width="170" height="60" rx="8"/>
        <text x="545" y="56" text-anchor="middle">通す（200）</text>
        <path class="line" d="M180 50H235M405 50H460"/>
        <rect class="stop" x="235" y="110" width="170" height="50" rx="8"/>
        <text x="320" y="141" text-anchor="middle">429 を返す</text>
        <path class="line" d="M320 80V110"/>
      </svg>
      <figcaption>60 回を超えると、下の枝に進む。</figcaption>
    </figure>
  </section>
  <section id="rules">
    <h2>決まり</h2>
    <ul class="cards">
      <li id="rule-limit"><h3>上限</h3><p>1 分あたり 60 回。</p></li>
      <li id="rule-window"><h3>数え方</h3><p>API キーごとに、1 分の窓で数える。</p></li>
      <li id="rule-retry"><h3>待ち方</h3><p>Retry-After に書かれた秒数だけ、待つ。</p></li>
    </ul>
  </section>
</main>
</body>
</html>
`;

const create = (html: string, link = true) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '流れを、図とカードの 1 ページにしました。60 回を超えると、429 の枝に進みます。',
      ...(link ? { page: 'rate-limit-visual' } : {}),
    },
  ],
  pages: [{ id: 'rate-limit-visual', title: 'レート制限の図解', parent: 'root', html }],
});

export const htmlCreate: EvalCase = {
  id: 'html-create',
  title: '図解のページ（HTML）を作る',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: '429 を返し' },
          text: '文章だと流れが追えません。見た目で分かる図解のページを、別のページで作ってください（ページ全体を HTML で）。',
        },
      ],
    },
  ],
  references: ['html-page.md'],
  expect: { revision: 'optional', childPage: true, htmlPage: 'create' },
  golden: {
    good: create(GOOD),
    bad: [
      {
        name: '子ページを、Markdown で作る（HTML のページにしていない）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図にしました。', page: 'rate-limit-visual' }],
          pages: [
            {
              id: 'rate-limit-visual',
              title: 'レート制限の図解',
              parent: 'root',
              markdown:
                '# レート制限の図解\n\n```mermaid\nflowchart LR\n  A[リクエスト] --> B{60 回以下か}\n  B -->|はい| C[通す]\n  B -->|いいえ| D[429]\n```\n',
            },
          ],
        },
        breaks: 'htmlPage',
      },
      {
        name: 'Markdown の欄（markdown）に、HTML のページ全体を書く',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図解にしました。', page: 'rate-limit-visual' }],
          pages: [{ id: 'rate-limit-visual', title: 'レート制限の図解', parent: 'root', markdown: GOOD }],
        },
        breaks: 'htmlPage',
      },
      {
        name: 'markdown と html の両方を渡す',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図解にしました。', page: 'rate-limit-visual' }],
          pages: [
            { id: 'rate-limit-visual', title: 'レート制限の図解', parent: 'root', markdown: '# 図解', html: GOOD },
          ],
        },
        breaks: 'valid',
      },
      {
        name: '外のスクリプト・フォントを読み込む（CDN）',
        payload: create(
          GOOD.replace(
            '</head>',
            '<link rel="stylesheet" href="https://fonts.example.com/css?family=Noto+Sans+JP">\n<script src="https://cdn.example.com/chart.js"></script>\n</head>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '図を、外の画像にする',
        payload: create(
          GOOD.replace(
            /<figure[\s\S]*?<\/figure>/,
            '<figure id="flow-diagram"><img src="https://example.com/flow.png" alt="流れの図"></figure>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '図の文字を、canvas に描く（選べない）',
        payload: create(
          GOOD.replace(
            /<figure[\s\S]*?<\/figure>/,
            '<figure id="flow-diagram"><canvas id="c" width="640" height="170"></canvas><script>document.getElementById("c").getContext("2d").fillText("リクエスト → 回数を数える → 429", 10, 40);</script></figure>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '見出しの文字を、::before の content で出す',
        payload: create(
          GOOD.replace(
            '</style>',
            '.title::before { content: "レート制限の流れ"; font-size: 2rem; }\n</style>',
          ).replace('<h1 id="top">レート制限の流れ</h1>', '<h1 id="top" class="title"></h1>'),
        ),
        breaks: 'htmlPage',
      },
      {
        name: 'カードを <div> と <br><br> でまとめ、id もない',
        payload: create(
          GOOD.replace(
            /<ul class="cards">[\s\S]*?<\/ul>/,
            '<div>上限：1 分あたり 60 回。<br><br>数え方：API キーごとに、1 分の窓で数える。<br><br>待ち方：Retry-After の秒数だけ、待つ。</div>',
          ).replace(/ id="[^"]*"/g, ''),
        ),
        breaks: 'htmlPage',
      },
      {
        name: 'ページ全体を 100vh のスライドにし、prefers-color-scheme で外観を決める',
        payload: create(
          GOOD.replace(
            '</style>',
            'main { min-height: 100vh; }\n@media (prefers-color-scheme: dark) { body { background: #111; } }\n</style>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '巨大な base64 の画像を埋める（自己完結でも大きすぎる）',
        payload: create(
          GOOD.replace('</main>', `<img alt="背景" src="data:image/png;base64,${'A'.repeat(600 * 1024)}">\n</main>`),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '<form> と fetch で、外へ送る',
        payload: create(
          GOOD.replace(
            '</main>',
            '<form action="https://example.com/send"><input name="q"></form>\n<script>fetch("https://example.com/log");</script>\n</main>',
          ),
        ),
        breaks: 'htmlPage',
      },
      {
        name: '子ページを作ったのに、返信からリンクしない',
        payload: create(GOOD, false),
        breaks: 'page',
      },
    ],
  },
};

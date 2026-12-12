// (13) 「スライドで 1 枚ずつ説明して」と頼まれたら、**新しい HTML のページ**（`pages[].html`）に、規約どおりのスライドを作り、返信からリンクする。
// 全部のスライドに `data-slide-id`・`data-title`（一意）・`aside.notes` は文字だけ・1 枚 1 つの要点（文字が多すぎない）・動き・段階表示の属性（`data-step`・`data-anim`）を書かない・
// 文字ごとの `span`・`@import`・外のフォント・`prefers-color-scheme`・自前の `@keyframes` を書かない・px で書く。補助ファイルは references/slides.md（例は slides-examples.md）。
import type { EvalCase } from '../types';
import { deck, slide, swap } from './slides-deck';

const ROOT = `# キャッシュの無効化

## 考え方

データを書き換えたら、同じキーのキャッシュを消す。次の読み取りで、新しい値を入れ直す。

## 消し忘れ

消し忘れても、有効期限（60 秒）が来れば、古い値は消える。
`;

const SLIDES = [
  slide(
    's-cover',
    '表紙',
    `    <h1>キャッシュは、書き換えたときに、消す</h1>
    <p>無効化の考え方を、5 枚で見る。</p>`,
    '「無効化」は、古くなったキャッシュを、使わないようにすること。前提知識は、キャッシュが「同じ問い合わせの答えを、覚えておく仕組み」であることだけ。',
  ),
  slide(
    's-steps',
    '消し忘れを防ぐ手順',
    `    <h2>消し忘れは、3 つの手順で防ぐ</h2>
    <ol class="steps">
      <li>データを書き換える</li>
      <li>同じキーのキャッシュを消す</li>
      <li>次の読み取りで、新しい値を入れ直す</li>
    </ol>`,
    '「キー」は、キャッシュの中で、値を探す名前のこと。2 番目を忘れると、書き換えたあとも、古い値が返り続ける。',
  ),
  slide(
    's-flow',
    '読み取りの流れ',
    `    <h2>消したあとの読み取りは、元のデータを読む</h2>
    <figure>
      <svg viewBox="0 0 1600 240" width="1600" height="240" role="img" aria-labelledby="flow-title">
        <title id="flow-title">読み取りは、キャッシュにないとき、元のデータを読んで、キャッシュに入れる</title>
        <rect x="0" y="40" width="400" height="140" rx="16" fill="none" stroke="currentColor" stroke-width="4"/>
        <text x="200" y="125" text-anchor="middle" font-size="40" fill="currentColor">読み取り</text>
        <rect x="600" y="40" width="400" height="140" rx="16" fill="none" stroke="currentColor" stroke-width="4"/>
        <text x="800" y="125" text-anchor="middle" font-size="40" fill="currentColor">キャッシュ</text>
        <rect x="1200" y="40" width="400" height="140" rx="16" fill="none" stroke="currentColor" stroke-width="4"/>
        <text x="1400" y="125" text-anchor="middle" font-size="40" fill="currentColor">元のデータ</text>
        <path d="M400 110H600" stroke="currentColor" stroke-width="5" fill="none"/>
        <path d="M1000 110H1200" stroke="currentColor" stroke-width="5" stroke-dasharray="14 10" fill="none"/>
      </svg>
    </figure>`,
    'キャッシュが空のときだけ、元のデータを読む。2 本目の線は、「ないときだけ」進む。',
  ),
  slide(
    's-ttl',
    '有効期限',
    `    <h2>有効期限が、消し忘れの保険になる</h2>
    <p class="big">60</p>
    <p>期限を付けておけば、消し忘れても、60 秒で、古い値は消える。</p>`,
    '60 秒は、この例の値。短いほど、古い値が残る時間は短いが、キャッシュが効く時間も短くなる。',
  ),
  slide(
    's-summary',
    'まとめ',
    `    <h2>まとめ：書き換えたら消す。保険に期限を付ける</h2>
    <ul class="steps">
      <li>書き換えたら、同じキーのキャッシュを消す</li>
      <li>消し忘れの保険に、有効期限を付ける</li>
    </ul>`,
    '次に読むなら、「どのキーを消すか」の決め方。',
  ),
];

const GOOD = deck('キャッシュの無効化：5 枚で', SLIDES);

const create = (html: string, link = true) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '5 枚のスライドにしました。書き換え → 消す → 入れ直す、の順に、1 枚ずつ進みます。',
      ...(link ? { page: 'cache-slides' } : {}),
    },
  ],
  pages: [{ id: 'cache-slides', title: 'キャッシュの無効化（スライド）', parent: 'root', html }],
});

export const slidesCreate: EvalCase = {
  id: 'slides-create',
  title: 'スライドを頼まれたら、規約どおりに作る',
  root: ROOT,
  rounds: [{ comments: [{ text: 'この仕組みを、スライドで 1 枚ずつ、順に説明してもらえますか？' }] }],
  references: ['slides.md', 'slides-examples.md'],
  expect: { revision: 'optional', childPage: true, htmlPage: 'create', slides: 'create' },
  golden: {
    good: create(GOOD),
    bad: [
      {
        name: '見出しを、文字ごとの span に分ける',
        payload: create(
          swap(
            GOOD,
            '<h1>キャッシュは、書き換えたときに、消す</h1>',
            `<h1>${[...'キャッシュは書き換えたとき'].map((c) => `<span>${c}</span>`).join('')}</h1>`,
          ),
        ),
        breaks: 'slides',
      },
      {
        name: '@import で、外のフォントを読む',
        payload: create(
          swap(GOOD, '<style>\n', '<style>\n@import url("https://fonts.googleapis.com/css2?family=Noto+Sans+JP");\n'),
        ),
        breaks: 'slides',
      },
      {
        name: '背景に、外の画像（url(http…)）を使う',
        payload: create(
          swap(GOOD, '</style>', '  .slide { background: url(https://cdn.example.com/bg.png); }\n</style>'),
        ),
        breaks: 'slides',
      },
      {
        name: 'data-slide-id が重複している',
        payload: create(swap(GOOD, 'data-slide-id="s-ttl"', 'data-slide-id="s-steps"')),
        breaks: 'slides',
      },
      {
        name: 'data-slide-id を付けない',
        payload: create(swap(GOOD, ' data-slide-id="s-flow"', '')),
        breaks: 'slides',
      },
      {
        name: 'data-title を付けない',
        payload: create(swap(GOOD, ' data-title="有効期限"', '')),
        breaks: 'slides',
      },
      {
        name: '段階表示（data-step）を書く（スライドは、静止した 1 枚の絵）',
        payload: create(swap(GOOD, '<li>データを書き換える</li>', '<li data-step="1">データを書き換える</li>')),
        breaks: 'slides',
      },
      {
        name: '動き（data-anim・count-up）を書く',
        payload: create(
          swap(GOOD, '<p class="big">60</p>', '<p class="big" data-step="2" data-anim="count-up" data-to="60">60</p>'),
        ),
        breaks: 'slides',
      },
      {
        name: '動きを消す属性（data-no-anim）を書く',
        payload: create(swap(GOOD, '<li>書き換えたら、同じキー', '<li data-no-anim>書き換えたら、同じキー')),
        breaks: 'slides',
      },
      {
        name: '1 枚に、文字が多すぎる（要点が 1 つでない）',
        payload: create(
          swap(
            GOOD,
            '<p>無効化の考え方を、5 枚で見る。</p>',
            `<p>${'キャッシュは、読み取りを速くするために、同じ問い合わせの答えを、覚えておく仕組みである。'.repeat(10)}</p>`,
          ),
        ),
        breaks: 'slides',
      },
      {
        name: '解説（aside.notes）に、タグを書く',
        payload: create(swap(GOOD, '「キー」は、キャッシュの中で、', '<b>「キー」</b>は、キャッシュの中で、')),
        breaks: 'slides',
      },
      {
        name: '解説（aside.notes）が、スライドの外にある',
        payload: create(
          swap(GOOD, '</main>', '  <aside class="notes">全体の補足。スライドの外に書いている。</aside>\n</main>'),
        ),
        breaks: 'slides',
      },
      {
        name: '自前の @keyframes で、動きを書く',
        payload: create(
          swap(
            GOOD,
            '</style>',
            '  @keyframes pop { from { opacity: 0; } to { opacity: 1; } }\n  .big { animation: pop 1s; }\n</style>',
          ),
        ),
        breaks: 'slides',
      },
      {
        name: '大きさを、vw と clamp() で決める（1920 の px で書かない）',
        payload: create(swap(GOOD, '.slide h2 { font-size: 96px;', '.slide h2 { font-size: clamp(24px, 5vw, 96px);')),
        breaks: 'slides',
      },
      {
        name: '「通常」の表示のために、zoom: calc(100vw / 1920px) で縮める（書き出しで二重に縮む）',
        payload: create(
          swap(GOOD, '</style>', '  @media (max-width: 1919px) { .slide { zoom: calc(100vw / 1920px); } }\n</style>'),
        ),
        breaks: 'slides',
      },
      {
        name: '文字が小さすぎる（図の文字 20px）',
        payload: create(
          swap(GOOD, 'font-size="40" fill="currentColor">読み取り', 'font-size="20" fill="currentColor">読み取り'),
        ),
        breaks: 'slides',
      },
      {
        name: 'prefers-color-scheme で、ダークを決める',
        payload: create(
          swap(GOOD, '</style>', '  @media (prefers-color-scheme: dark) { body { background: #000; } }\n</style>'),
        ),
        breaks: 'slides',
      },
      {
        name: 'スライドが 1 枚だけ（スライドのページにならない）',
        payload: create(deck('キャッシュの無効化', [SLIDES[0] as string])),
        breaks: 'slides',
      },
      {
        name: '返信から、新しいページへのリンクがない',
        payload: create(GOOD, false),
        breaks: 'page',
      },
    ],
  },
};

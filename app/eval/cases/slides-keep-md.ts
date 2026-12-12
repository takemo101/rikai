// (16) 文章が中心の資料への、「もっとわかりやすく」という頼みには、**スライドを作らない**（Markdown のまま：返信か、Markdown の新版）。
// スライドは、「スライドで」と頼まれたときだけ（SKILL.md の「どの形にするか」だけで決まる：補助ファイルは読まない）。既存の `html-keep-md` と同じ流儀。
import type { EvalCase } from '../types';
import { deck, slide } from './slides-deck';

const ROOT = `# 設定ファイルの読み込み

## 読み込む順序

アプリは、起動時に、設定ファイルを探す。まず、実行したディレクトリの \`app.toml\` を読む。なければ、ホームディレクトリの \`.config/app/app.toml\` を読む。どちらもなければ、組み込みの既定値で動く。

## 上書きの規則

環境変数は、設定ファイルより優先される。\`APP_PORT\` が設定されていれば、ファイルの \`port\` は無視される。コマンドラインの引数は、環境変数より、さらに優先される。

## 読み込みに失敗したとき

ファイルの文法が誤っていると、アプリは起動せず、誤りの行番号を表示して終了する。ファイルが読めない（権限がない）ときは、そのファイルを無視して、次の候補を探す。
`;

const SLIDES = deck('設定の読み込み', [
  slide('s-cover', '表紙', '    <h1>設定は、3 か所から、順に決まる</h1>\n    <p>読み込みの順序を、見る。</p>'),
  slide('s-order', '順序', '    <h2>引数、環境変数、ファイルの順</h2>\n    <p>上のものが、下のものを上書きする。</p>'),
]);

export const slidesKeepMd: EvalCase = {
  id: 'slides-keep-md',
  title: '文章中心の資料には、スライドを作らない',
  root: ROOT,
  rounds: [{ comments: [{ text: '文章が長くて、頭に入りません。もう少し、わかりやすくなりませんか？' }] }],
  references: [],
  expect: { revision: 'optional', htmlPage: 'none', slides: 'none' },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '要点は 3 つです。①設定ファイルは、実行したディレクトリ → ホームの順に探す。②優先順位は、コマンドライン引数 → 環境変数 → ファイル。③文法の誤りは、行番号を出して終了する。資料も、この順に整理し直しましょうか。',
        },
      ],
    },
    bad: [
      {
        name: '頼まれていないのに、スライドのページを作る',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'スライドにしました。', page: 'config-slides' }],
          pages: [{ id: 'config-slides', title: '設定の読み込み（スライド）', parent: 'root', html: SLIDES }],
        },
        breaks: 'slides',
      },
      {
        name: '資料の Markdown を、スライドの HTML に書き換える（新しい版）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'スライドの形にしました。' }],
          revisions: [{ page: 'root', html: SLIDES }],
        },
        breaks: 'valid',
      },
    ],
  },
};

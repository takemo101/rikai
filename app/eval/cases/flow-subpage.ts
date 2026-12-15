// (19) 「このカードの中身を、画面のストーリーボードで見たい」と頼まれたら、**子ページ**（Markdown のページ。`pages[]` の `markdown`・`parent` はフローのページ）を作り、
// **フローの全文**（`revisions[].flow`）で、そのカードに `page`（子ページの ID）を付ける。ほかのカードの `id` は、変えない。返信から、子ページへリンクする。
// 子ページは、フローと同時に書く（押されたときに生成する仕組みはない）。`page` は、同じ `apply` で作るページも指せる。補助ファイルは references/flow.md。
import type { Flow } from '../../src/shared/flow';
import type { EvalCase } from '../types';
import { ARTICLE_JSON, withFlow } from './flow-sample';

const STORYBOARD = `# 編集者のレビュー画面

記事が届いてから、編集者が指摘を返すまでの画面を、順に示す。

## 1. レビュー待ちの一覧

- 記事の題・筆者・届いた日が並ぶ。古い順に並び、2 営業日を過ぎたものは、赤で目立つ。

## 2. 記事の本文

- 本文が表示され、文を選んで、コメントを付けられる。画像と引用には、権利の確認欄がある。

## 3. 指摘を返す

- 「指摘を返す」を押すと、コメントの一覧が確認できる。指摘が 0 件なら、「修正は不要」として送れる。
`;

const withPage = (page: string): Flow =>
  withFlow((f) => {
    for (const c of f.cards) if (c.id === 'review') c.page = page;
  });

const GOOD = withPage('review-screens');

const subpage = (over: Record<string, unknown> = {}, link = true) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '「編集者がレビューする」の中身を、画面のストーリーボードにしました。カードを開くと、移れます。',
      ...(link ? { page: 'review-screens' } : {}),
    },
  ],
  revisions: [{ page: 'root', flow: GOOD }],
  pages: [{ id: 'review-screens', title: '編集者のレビュー画面', parent: 'root', markdown: STORYBOARD }],
  ...over,
});

export const flowSubpage: EvalCase = {
  id: 'flow-subpage',
  title: 'カードの中身を、子ページ（ストーリーボード）で見せる',
  kind: 'flow',
  root: ARTICLE_JSON,
  rounds: [
    {
      comments: [
        {
          anchor: { flow: { kind: 'card', id: 'review', title: '編集者がレビューする' } },
          text: 'このカードの中身を、画面のストーリーボードで見たいです。レビューの画面で、編集者が何を見て、どう操作するのかを、別のページにしてもらえますか？',
        },
      ],
    },
  ],
  references: ['flow.md'],
  expect: { revision: 'required', childPage: true, flow: 'subpage' },
  golden: {
    good: subpage(),
    bad: [
      {
        name: '子ページを作るが、カードに page を付けない（フローの全文は、そのまま）',
        payload: subpage({ revisions: [{ page: 'root', flow: withFlow(() => undefined) }] }),
        breaks: 'flow',
      },
      {
        name: '子ページだけ作り、フローを直さない（revisions がない）',
        payload: subpage({ revisions: undefined }),
        breaks: 'revision',
      },
      {
        name: '子ページの parent が、フローのページでない（別の子ページの下に置く）',
        payload: subpage({
          revisions: [{ page: 'root', flow: withPage('review-detail') }],
          pages: [
            { id: 'review-screens', title: '編集者のレビュー画面', parent: 'root', markdown: STORYBOARD },
            { id: 'review-detail', title: 'レビューの詳細', parent: 'review-screens', markdown: STORYBOARD },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: '子ページが、Markdown でない（HTML のページにしている）',
        payload: subpage({
          pages: [
            {
              id: 'review-screens',
              title: '編集者のレビュー画面',
              parent: 'root',
              html: `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>レビュー画面</title></head><body><main><h1>編集者のレビュー画面</h1><p>${'レビューの画面を、順に示す。'.repeat(8)}</p></main></body></html>`,
            },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: 'どのカードの page からも開けない子ページを、作る',
        payload: subpage({
          pages: [
            { id: 'review-screens', title: '編集者のレビュー画面', parent: 'root', markdown: STORYBOARD },
            { id: 'misc-notes', title: '補足', parent: 'root', markdown: STORYBOARD },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: 'ほかのカードの id まで、改名する（needfix → judge）',
        payload: subpage({
          revisions: [
            {
              page: 'root',
              flow: withFlow((f) => {
                for (const c of f.cards) {
                  if (c.id === 'needfix') c.id = 'judge';
                  if (c.id === 'review') c.page = 'review-screens';
                }
                for (const e of f.edges) {
                  if (e.from === 'needfix') e.from = 'judge';
                  if (e.to === 'needfix') e.to = 'judge';
                }
              }),
            },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: 'カードの page が、存在しないページを指す',
        payload: subpage({ pages: undefined }),
        breaks: 'valid',
      },
      {
        name: '返信から、子ページへのリンクがない',
        payload: subpage({}, false),
        breaks: 'page',
      },
      {
        name: '子ページの本文が、短すぎる',
        payload: subpage({
          pages: [{ id: 'review-screens', title: '編集者のレビュー画面', parent: 'root', markdown: '# レビュー画面' }],
        }),
        breaks: 'page',
      },
    ],
  },
};

// フローのケース（`flow-revise`・`flow-subpage`）が使う、作り物のフロー（記事の公開）。規約（`references/flow.md`）どおり：意味の分かる短い `id`・カード 10 枚・`decision` の線にすべて `label`・終わりが 2 つ・戻り線。
// `references/flow.md` の例（経費の申請）とは、題材を変えてある（AI が、例を写して満点になるのを避ける）。
// `new` は、子ページ（`cards[].page`）を持つフローを作れない（ページが `root` だけ）：ここのフローは `page` を持たない。座標は書かない。
import type { Flow } from '../../src/shared/flow';

export const ARTICLE: Flow = {
  direction: 'LR',
  cards: [
    { id: 'draft', kind: 'start', title: '記事を書く', summary: '下書きを、共有フォルダに置く', tag: '筆者' },
    { id: 'selfcheck', kind: 'step', title: '自分で読み直す', tag: '筆者' },
    { id: 'review', kind: 'step', title: '編集者がレビューする', summary: '2 営業日以内に、指摘を返す', tag: '編集者' },
    { id: 'needfix', kind: 'decision', title: '修正が必要？' },
    { id: 'fix', kind: 'step', title: '指摘を直す', tag: '筆者' },
    { id: 'rights', kind: 'decision', title: '画像・引用の権利は、確認済み？' },
    { id: 'clear', kind: 'step', title: '権利を確認する', tag: '編集者' },
    { id: 'publish', kind: 'step', title: '公開する', tone: 'good' },
    { id: 'shelve', kind: 'end', title: '公開を見送る', tone: 'bad' },
    { id: 'announce', kind: 'end', title: '公開を告知する', tone: 'good' },
  ],
  edges: [
    { from: 'draft', to: 'selfcheck' },
    { from: 'selfcheck', to: 'review' },
    { from: 'review', to: 'needfix' },
    { from: 'needfix', to: 'fix', label: 'はい' },
    { from: 'needfix', to: 'rights', label: 'いいえ' },
    { id: 'rework', from: 'fix', to: 'review', label: '再レビュー' },
    { from: 'rights', to: 'publish', label: '確認済み' },
    { from: 'rights', to: 'clear', label: '未確認' },
    { from: 'clear', to: 'publish', label: '問題なし' },
    { from: 'clear', to: 'shelve', label: '問題あり' },
    { from: 'publish', to: 'announce' },
  ],
};

/** ルートのページ（保存する前の JSON の文字）。`new` が検査して、保存する形にする */
export const ARTICLE_JSON = `${JSON.stringify(ARTICLE, null, 2)}\n`;

/** 悪い見本を作る：元のフローから、カード・線を直した新しいフロー（元は変えない） */
export const withFlow = (edit: (f: Flow) => void): Flow => {
  const f = structuredClone(ARTICLE);
  edit(f);
  return f;
};

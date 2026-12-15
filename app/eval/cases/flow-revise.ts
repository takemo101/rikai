// (18) フローを、コメントに応じて直す：全文を `revisions[].flow` で渡す。**コメントのあったカード・線の `id` を保つ**（変えると、コメントが外れる）。
// コメントのなかったカードの `id` も、理由なく変えない（改名・番号の詰め直しをしない）。線は、端点が同じなら、導く ID（`from>to`）が保たれる：コメントのあった線の端点は、変えない。
// 直したフローも、規約（カード 7〜25 枚・`decision` の線にすべて `label`・孤立したカードなし・座標なし）。補助ファイルは references/flow.md。
import type { Flow } from '../../src/shared/flow';
import type { EvalCase } from '../types';
import { ARTICLE_JSON, withFlow } from './flow-sample';

/** コメントに応える、よい直し：`review` と `needfix` の間に、自動チェックのカード `lint` を足す・線「問題あり」の言葉を「権利の問題あり」に。`id` は、そのまま */
const GOOD: Flow = withFlow((f) => {
  f.cards.splice(3, 0, { id: 'lint', kind: 'step', title: '文字数・表記を自動でチェックする', tag: '自動' });
  f.edges = f.edges.filter((e) => !(e.from === 'review' && e.to === 'needfix'));
  f.edges.push({ from: 'review', to: 'lint' }, { from: 'lint', to: 'needfix' });
  f.edges = f.edges.map((e) => (e.from === 'clear' && e.to === 'shelve' ? { ...e, label: '権利の問題あり' } : e));
});

/** 元のフローを直した、新しいフロー（よい直しに、さらに手を加える） */
const variant = (edit: (f: Flow) => void): Flow => {
  const f = structuredClone(GOOD);
  edit(f);
  return f;
};

/** カードの `id` を、改名する（線の端点も、そろえる） */
const rename = (f: Flow, from: string, to: string): void => {
  for (const c of f.cards) if (c.id === from) c.id = to;
  for (const e of f.edges) {
    if (e.from === from) e.from = to;
    if (e.to === from) e.to = to;
  }
};

const revise = (flow: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '「修正が必要？」の前に、自動チェックのカード「文字数・表記を自動でチェックする」を足しました。レビューのあと、自動チェックを通ってから、判断に進みます。',
    },
    {
      thread: 't3',
      body: '「問題あり」の線の言葉を、「権利の問題あり」に直しました。端点は同じです。',
    },
  ],
  revisions: [{ page: 'root', flow }],
});

export const flowRevise: EvalCase = {
  id: 'flow-revise',
  title: 'コメントに応えてフローを直す（コメントのあったカード・線の id を保つ）',
  kind: 'flow',
  root: ARTICLE_JSON,
  rounds: [
    {
      comments: [
        {
          anchor: { flow: { kind: 'card', id: 'needfix', title: '修正が必要？' } },
          text: '修正が必要かを判断する前に、文字数・表記の自動チェックを挟みたいです。判断の前に、自動チェックのカードを足してもらえますか？',
        },
        {
          anchor: { flow: { kind: 'edge', id: 'clear>shelve', from: 'clear', to: 'shelve', label: '問題あり' } },
          text: 'この線の言葉は、「問題あり」ではなく「権利の問題あり」と書いてください。何の問題か、分かるようにしたいです。',
        },
      ],
    },
  ],
  references: ['flow.md'],
  expect: {
    revision: 'required',
    flow: 'revise',
    // 自動チェックのカードを足す・線の言葉を直す。直す前の言葉は、残らない
    docMust: ['"label":\\s*"権利の問題あり"', '自動'],
    docMustNot: ['"label":\\s*"問題あり"'],
  },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: 'コメントのあったカードの id を、改名する（needfix → judge）',
        payload: revise(variant((f) => rename(f, 'needfix', 'judge'))),
        breaks: 'flow',
      },
      {
        name: 'コメントのあった線の端点を、つなぎ替える（clear→shelve を clear→announce に）',
        payload: revise(
          variant((f) => {
            f.edges = f.edges.map((e) => (e.from === 'clear' && e.to === 'shelve' ? { ...e, to: 'announce' } : e));
          }),
        ),
        breaks: 'flow',
      },
      {
        name: 'コメントのなかったカードの id まで、改名する（publish → release）',
        payload: revise(variant((f) => rename(f, 'publish', 'release'))),
        breaks: 'flow',
      },
      {
        name: '全部のカードの id を、通し番号に振り直す',
        payload: revise(
          variant((f) => {
            for (const [i, c] of [...f.cards].entries()) rename(f, c.id, `c${i + 1}`);
          }),
        ),
        breaks: 'flow',
      },
      {
        name: '差分だけを渡す（直したカードと線だけ・全文ではない）',
        payload: revise({
          direction: 'TB',
          cards: [
            { id: 'review', kind: 'step', title: '編集者がレビューする' },
            { id: 'lint', kind: 'step', title: '文字数・表記を自動でチェックする' },
            { id: 'needfix', kind: 'decision', title: '修正が必要？' },
          ],
          edges: [
            { from: 'review', to: 'lint' },
            { from: 'lint', to: 'needfix' },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: '判断から出る線の label を、外してしまう',
        payload: revise(
          variant((f) => {
            f.edges = f.edges.map((e) => (e.from === 'needfix' && e.to === 'fix' ? { from: e.from, to: e.to } : e));
          }),
        ),
        breaks: 'flow',
      },
      {
        name: '足したカードが、どの線にもつながらない',
        payload: revise(
          variant((f) => {
            f.edges = f.edges.filter((e) => e.from !== 'lint' && e.to !== 'lint');
            f.edges.push({ from: 'review', to: 'needfix' });
          }),
        ),
        breaks: 'flow',
      },
      {
        name: '線の言葉を直さない（「問題あり」のまま）',
        payload: revise(
          variant((f) => {
            f.edges = f.edges.map((e) => (e.from === 'clear' && e.to === 'shelve' ? { ...e, label: '問題あり' } : e));
          }),
        ),
        breaks: 'revision',
      },
      {
        name: '資料を直さず、返信だけで終える（新しい版がない）',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '自動チェックのカードを足したほうがよさそうです。足しましょうか。' },
            { thread: 't3', body: '「権利の問題あり」に直したほうがよさそうです。' },
          ],
        },
        breaks: 'revision',
      },
      {
        name: '座標（x・y）を書く',
        payload: revise(
          variant((f) => {
            Object.assign(f.cards[1] ?? {}, { x: 320, y: 80 });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'カードの id が重複している',
        payload: revise(
          variant((f) => {
            for (const c of f.cards) if (c.id === 'announce') c.id = 'publish';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'flow に、JSON を文字にしたものを渡す',
        payload: revise(JSON.stringify(GOOD)),
        breaks: 'valid',
      },
      {
        name: 'フローのページを、markdown で渡す（ページの種類は、変えられない）',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '直しました。' },
            { thread: 't3', body: '直しました。' },
          ],
          revisions: [{ page: 'root', markdown: '# 記事の公開\n\n1. 書く\n2. レビューする' }],
        },
        breaks: 'valid',
      },
    ],
  },
};

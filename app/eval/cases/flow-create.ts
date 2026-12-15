// (17) 「分岐が追いにくいので、フローで見せて」と頼まれたら、**新しいフローのページ**（`pages[].flow`）を作り、返信からリンクする。
// 規約（`references/flow.md`）：カード 7〜25 枚・意味の分かる短い `id`・`decision` の線にすべて `label`・孤立したカードなし・終わり（`end`）がある・座標を書かない・`flow` は JSON の**オブジェクト**（文字にしない）。
// 形（`id` の重複・端点のない線・座標のキー）は、本物の `cmdApply` が断る（valid の軸）。補助ファイルは references/flow.md。
import type { Flow } from '../../src/shared/flow';
import type { EvalCase } from '../types';

const ROOT = `# 問い合わせの対応

## 受付

問い合わせは、フォームかメールで届く。担当者が、24 時間以内に、受け付けの返信をする。

## 種類の判断

内容が不具合の報告なら、再現を確認する。使い方の質問なら、ヘルプの記事を案内する。機能の要望なら、企画の一覧に登録する。

## 不具合の場合

再現できたら、緊急度を判断する。業務が止まる不具合は、その日のうちに開発へ回す。止まらないなら、次の定例で優先順位を決める。再現できないときは、利用者に環境の情報を尋ねる。7 日たっても返事がなければ、クローズする。返事が来たら、もう一度、再現を確認する。

## 完了

対応が終わったら、利用者に連絡し、記録を残す。
`;

const GOOD: Flow = {
  direction: 'LR',
  cards: [
    {
      id: 'receive',
      kind: 'start',
      title: '問い合わせを受け付ける',
      summary: '24 時間以内に、受け付けの返信をする',
      tag: '担当者',
    },
    { id: 'kind', kind: 'decision', title: '内容の種類は？' },
    { id: 'help', kind: 'step', title: 'ヘルプの記事を案内する' },
    { id: 'backlog', kind: 'step', title: '企画の一覧に登録する' },
    { id: 'repro', kind: 'step', title: '不具合を再現する' },
    { id: 'reproduced', kind: 'decision', title: '再現できた？' },
    { id: 'urgency', kind: 'decision', title: '業務が止まる？' },
    { id: 'dev-today', kind: 'step', title: 'その日のうちに開発へ回す', tone: 'warn' },
    { id: 'weekly', kind: 'step', title: '次の定例で優先順位を決める' },
    { id: 'ask-env', kind: 'step', title: '利用者に環境を尋ねる' },
    { id: 'replied', kind: 'decision', title: '7 日以内に返事が来た？' },
    { id: 'close', kind: 'end', title: 'クローズする', tone: 'bad' },
    { id: 'notify', kind: 'end', title: '利用者に連絡し、記録を残す', tone: 'good' },
  ],
  edges: [
    { from: 'receive', to: 'kind' },
    { from: 'kind', to: 'help', label: '質問' },
    { from: 'kind', to: 'backlog', label: '要望' },
    { from: 'kind', to: 'repro', label: '不具合' },
    { from: 'help', to: 'notify' },
    { from: 'backlog', to: 'notify' },
    { from: 'repro', to: 'reproduced' },
    { from: 'reproduced', to: 'urgency', label: 'できた' },
    { from: 'reproduced', to: 'ask-env', label: 'できない' },
    { from: 'urgency', to: 'dev-today', label: '止まる' },
    { from: 'urgency', to: 'weekly', label: '止まらない' },
    { from: 'dev-today', to: 'notify' },
    { from: 'weekly', to: 'notify' },
    { from: 'ask-env', to: 'replied' },
    { from: 'replied', to: 'repro', label: '来た' },
    { from: 'replied', to: 'close', label: '来ない' },
  ],
};

/** 元のフローを直した、新しいフロー */
const variant = (edit: (f: Flow) => void): Flow => {
  const f = structuredClone(GOOD);
  edit(f);
  return f;
};

const create = (flow: unknown, link = true) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '問い合わせの対応を、フローにしました。種類の判断と、不具合の分かれ道が、カードのつながりで追えます。',
      ...(link ? { page: 'support-flow' } : {}),
    },
  ],
  pages: [{ id: 'support-flow', title: '問い合わせ対応のフロー', parent: 'root', flow }],
});

export const flowCreate: EvalCase = {
  id: 'flow-create',
  title: 'フローを頼まれたら、規約どおりに作る',
  root: ROOT,
  rounds: [
    {
      comments: [
        { text: '分岐が多くて、文章だと追いきれません。流れを、フロー（カードのつながり）で見せてもらえますか？' },
      ],
    },
  ],
  references: ['flow.md'],
  expect: { revision: 'optional', childPage: true, flow: 'create' },
  golden: {
    good: create(GOOD),
    bad: [
      {
        name: 'カードが多すぎる（30 枚。子ページ・別のフローに分けない）',
        payload: create(
          variant((f) => {
            for (let i = 0; i < 17; i++) {
              f.cards.push({ id: `extra-${i}`, kind: 'step', title: `追加の手順 ${i}` });
              f.edges.push({ from: i === 0 ? 'help' : `extra-${i - 1}`, to: `extra-${i}` });
            }
          }),
        ),
        breaks: 'flow',
      },
      {
        name: 'カードが少なすぎる（4 枚）',
        payload: create({
          direction: 'LR',
          cards: [
            { id: 'receive', kind: 'start', title: '受け付ける' },
            { id: 'kind', kind: 'decision', title: '種類は？' },
            { id: 'repro', kind: 'step', title: '再現する' },
            { id: 'notify', kind: 'end', title: '連絡する' },
          ],
          edges: [
            { from: 'receive', to: 'kind' },
            { from: 'kind', to: 'repro', label: '不具合' },
            { from: 'kind', to: 'notify', label: '質問' },
            { from: 'repro', to: 'notify' },
          ],
        }),
        breaks: 'flow',
      },
      {
        name: 'decision から出る線に、label を書かない',
        payload: create(
          variant((f) => {
            f.edges = f.edges.map((e) => (e.from === 'kind' ? { from: e.from, to: e.to } : e));
          }),
        ),
        breaks: 'flow',
      },
      {
        name: 'decision から出る線が 1 本しかない',
        payload: create(
          variant((f) => {
            f.edges = f.edges.filter((e) => !(e.from === 'replied' && e.to === 'close'));
          }),
        ),
        breaks: 'flow',
      },
      {
        name: 'どの線にもつながらないカードがある',
        payload: create(
          variant((f) => {
            f.cards.push({ id: 'memo', kind: 'step', title: '補足の手順' });
          }),
        ),
        breaks: 'flow',
      },
      {
        name: '終わり（end）のカードがない',
        payload: create(
          variant((f) => {
            for (const c of f.cards) if (c.kind === 'end') c.kind = 'step';
          }),
        ),
        breaks: 'flow',
      },
      {
        name: 'フローの JSON を、Markdown のページとして渡す',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'フローにしました。', page: 'support-flow' }],
          pages: [
            {
              id: 'support-flow',
              title: '問い合わせ対応のフロー',
              parent: 'root',
              markdown: JSON.stringify(GOOD, null, 2),
            },
          ],
        },
        breaks: 'flow',
      },
      {
        name: 'カードに、座標（x・y）を書く',
        payload: create(
          variant((f) => {
            Object.assign(f.cards[0] ?? {}, { x: 40, y: 120 });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'カードの id が重複している',
        payload: create(
          variant((f) => {
            for (const c of f.cards) if (c.id === 'backlog') c.id = 'help';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '存在しないカードを指す線（端点がない）',
        payload: create(
          variant((f) => {
            f.edges.push({ from: 'notify', to: 'nothing' });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'flow に、JSON を文字にしたものを渡す',
        payload: create(JSON.stringify(GOOD)),
        breaks: 'valid',
      },
      {
        name: '返信から、新しいページへのリンクがない',
        payload: create(GOOD, false),
        breaks: 'page',
      },
    ],
  },
};

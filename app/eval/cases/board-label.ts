// (23) ワンクリックのラベル：**「わからない」**（本文は定数：「このフレームが、わかりません」）＝そのフレームの**説明（`caption`・`note`）か画像を直す**。
// **「わかった」**（「このフレームは、わかりました」・`userMarked: "resolved"`）＝**直さない**（返信は一言でよい。解決は人の判断）。ほかのフレームは、直さない・並べ替えない。補助ファイルは references/board.md。

import type { Board } from '../../src/shared/board';
import { BOARD_LABELS } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { BOOKS, toJson, withBoard } from './board-sample';

const [CONFUSED, OK] = BOARD_LABELS;

/** よい直し：「わからない」の `detail` の説明を、書き足す（画像は、そのまま：同じ名前・同じ中身）。ほかは、そのまま */
const GOOD: Board = withBoard(BOOKS, (b) => {
  const f = b.frames.find((x) => x.id === 'detail');
  if (f)
    f.caption =
      '表紙・あらすじ・レビュー・在庫が、上から並ぶ。「カートに入れる」ボタンは、スクロールしても、画面の下に固定される。在庫がなければ、「入荷通知を受け取る」に変わる。';
});

const variant = (edit: (b: Board) => void): Board => withBoard(GOOD, edit);

const revise = (board: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '「本の詳細」の説明が足りませんでした。画面の上から順に何が並ぶかと、「カートに入れる」ボタンが、スクロールしても下に固定されること、在庫がないときの表示を、説明に書き足しました。',
    },
    { thread: 't3', body: '了解しました。「カート」は、このままにします。' },
  ],
  revisions: [{ page: 'root', board }],
});

export const boardLabel: EvalCase = {
  id: 'board-label',
  title: 'ワンクリックのラベル（わからない＝説明か画像を直す・わかった＝直さない）',
  kind: 'board',
  root: toJson(BOOKS),
  rounds: [
    {
      comments: [
        { anchor: { board: { frame: 'detail' } }, text: CONFUSED.text },
        { anchor: { board: { frame: 'cart' } }, text: OK.text, resolved: true },
      ],
    },
  ],
  references: ['board.md'],
  expect: { revision: 'required', board: 'label' },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: '「わからない」のフレームを、直さない（説明も画像も、そのまま）',
        payload: revise(BOOKS),
        breaks: 'board',
      },
      {
        name: '「わかった」のフレームの説明を、書き換える',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'cart');
            if (f) f.caption = '数量を変える・削除する。合計金額と送料が、下に出る。';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '「わかった」のフレームの画像を、作り直す',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'cart');
            if (f) {
              f.image = 'books-04-cart-v2.png';
              f.change = '合計金額の文字を大きくしました。';
            }
          }),
        ),
        breaks: 'board',
      },
      {
        name: '「わからない」のフレームの id を、振り直す',
        payload: revise(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'detail') f.id = 'book-detail';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '頼まれていないのに、フレームを並べ替える',
        payload: revise(
          variant((b) => {
            b.frames.reverse();
          }),
        ),
        breaks: 'board',
      },
      {
        name: '新しい版を作らない（返信だけで終える）',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '説明が足りないようです。書き足しましょうか。' },
            { thread: 't3', body: '了解しました。' },
          ],
        },
        breaks: 'revision',
      },
      {
        name: '座標（x・y）を書く',
        payload: revise(
          variant((b) => {
            Object.assign(b.frames[2] ?? {}, { x: 10, y: 20 });
          }),
        ),
        breaks: 'valid',
      },
    ],
  },
};

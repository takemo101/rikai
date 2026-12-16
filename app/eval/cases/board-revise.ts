// (21) ボードを、コメントに応じて直す：全文を `revisions[].board` で渡す。**コメントのあったフレームの `id` を保つ**（変えると、コメントが外れる）。
// 画像を直すよう頼まれたフレームは、**画像を新しい名前で出し**（同じ名前の中身は、書き換えない）、`change` に理由を書く。質問だけのコメントには、返信だけ（画像・説明を直さない）。
// コメントのなかったフレームは、`id`・画像・題を変えず、並べ替えない。補助ファイルは references/board.md。
// AI は、1 回の応答（ツールなし）で答える：書いた画像の名前は、`assets/` に置いたものとして扱う（fixture が、作り物の画像を置く）。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { PET, toJson, withBoard } from './board-sample';

/** コメントに応える、よい直し：`share` の画像を、新しい名前（`-v2`）で出す・`change` を書く。`id` は、そのまま */
const GOOD: Board = withBoard(PET, (b) => {
  const f = b.frames.find((x) => x.id === 'share');
  if (!f) return;
  f.image = 'pet-04-share-v2.png';
  f.change = '共有先のアイコンを、約 2 倍の大きさにしました。指で押しやすくなります。';
});

/** よい直しに、さらに手を加えた、新しいボード */
const variant = (edit: (b: Board) => void): Board => withBoard(GOOD, edit);

const revise = (board: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '「共有」の画像を、作り直しました（`pet-04-share-v2.png`）。共有先のアイコンを、約 2 倍の大きさにして、押しやすくしています。',
    },
    {
      thread: 't3',
      body: '「保存」を右上に置いたのは、親指が届きにくい場所に置くことで、押し間違いを減らすためです。左手で持つ人には遠いので、下に移すこともできます。移しましょうか。',
    },
  ],
  revisions: [{ page: 'root', board }],
});

export const boardRevise: EvalCase = {
  id: 'board-revise',
  title: 'コメントに応えてボードを直す（画像は新しい名前・id を保つ・質問には返信だけ）',
  kind: 'board',
  root: toJson(PET),
  rounds: [
    {
      comments: [
        {
          anchor: { board: { frame: 'share' } },
          text: '共有先のアイコンが小さくて、押しにくそうです。アイコンを大きくした画面に、直してもらえますか？',
        },
        {
          anchor: { board: { frame: 'edit' } },
          text: '「保存」を右上に置いた理由を、教えてください。',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: {
    revision: 'required',
    board: 'revise',
    boardTouch: ['share'],
    boardKeep: ['edit'],
    docMust: ['"change":\\s*"[^"]*アイコン'],
  },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: 'コメントのあったフレームの id を、改名する（share → share-menu）',
        payload: revise(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'share') f.id = 'share-menu';
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'コメントのなかったフレームの id まで、改名する（done → finish）',
        payload: revise(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'done') f.id = 'finish';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '全部のフレームの id を、通し番号に振り直す',
        payload: revise(
          variant((b) => {
            b.frames.forEach((f, i) => {
              f.id = `f${i + 1}`;
            });
          }),
        ),
        breaks: 'board',
      },
      {
        name: '画像を、同じ名前のまま「変えた」ことにする（change だけ書く：同じ名前の中身は書き換えない）',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) f.image = 'pet-04-share.png';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '画像を新しい名前にしたのに、change を書かない',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) delete f.change;
          }),
        ),
        breaks: 'board',
      },
      {
        name: '別のフレームの画像の名前を、使う',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) f.image = 'pet-05-done.png';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '質問だけのコメントのフレームの画像まで、作り直す',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'edit');
            if (f) {
              f.image = 'pet-03-edit-v2.png';
              f.change = '保存ボタンの位置を変えました。';
            }
          }),
        ),
        breaks: 'board',
      },
      {
        name: '頼まれていない並べ替えをする（先頭の 2 枚を入れ替える）',
        payload: revise(
          variant((b) => {
            b.frames.splice(0, 2, ...(b.frames.slice(0, 2).reverse() as typeof b.frames));
          }),
        ),
        breaks: 'board',
      },
      {
        name: '差分だけを渡す（直したフレームだけ・全文ではない）',
        payload: revise({
          aspect: '4:3',
          frames: [
            {
              id: 'share',
              image: 'pet-04-share-v2.png',
              title: '共有',
              change: '共有先のアイコンを、約 2 倍の大きさにしました。',
            },
          ],
        }),
        breaks: 'board',
      },
      {
        name: '画像を直さない（アイコンを大きくしたとは書くが、画像は、そのまま）',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) {
              f.image = 'pet-04-share.png';
              delete f.change;
            }
          }),
        ),
        breaks: 'board',
      },
      {
        name: '資料を直さず、返信だけで終える（新しい版がない）',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: 'アイコンを大きくしたほうがよさそうです。作り直しましょうか。' },
            { thread: 't3', body: '押し間違いを減らすためです。' },
          ],
        },
        breaks: 'revision',
      },
      {
        name: '座標（x・y）を書く',
        payload: revise(
          variant((b) => {
            Object.assign(b.frames[1] ?? {}, { x: 40, y: 120 });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'フレームに、印（marks）を書く',
        payload: revise(
          variant((b) => {
            Object.assign(b.frames[3] ?? {}, { marks: [{ kind: 'rect', points: [[0.1, 0.1]] }] });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'SVG の画像を指す（assets/ に SVG は置けない）',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) f.image = 'pet-04-share-v2.svg';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '外部の画像の URL を指す',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'share');
            if (f) f.image = 'https://example.com/share.png';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'フレームの id が重複している',
        payload: revise(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'done') f.id = 'share';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'board に、JSON を文字にしたものを渡す',
        payload: revise(JSON.stringify(GOOD)),
        breaks: 'valid',
      },
      {
        name: 'ボードのページを、markdown で渡す（ページの種類は、変えられない）',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '直しました。' },
            { thread: 't3', body: '直しました。' },
          ],
          revisions: [{ page: 'root', markdown: '# ペット写真アプリ\n\n1. ギャラリー\n2. 共有' }],
        },
        breaks: 'valid',
      },
    ],
  },
};

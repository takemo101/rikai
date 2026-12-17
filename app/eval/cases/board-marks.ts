// (22) 印（書き込み）のあるコメントに答える：`anchor.board.marks[]` の `bbox`・`at`（画像の 3×3 の位置の言葉）と、フレームの `caption` から、印が指す要素を言い当てて、直す。
// 「下」の四角が指すのは、`caption` が「下：「支出を入力」ボタン」と書いている要素 → 直した理由（`change`）が、そのボタンについて書かれていること。
// 画像は、新しい名前で出す（`id` は同じ）。質問だけのコメント（円グラフの赤い部分は何か）には、返信だけ（画像・説明を直さない）。AI は、画像を開けない：位置は、データ（`marks`・`caption`）から読む。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { KAKEI, toJson, withBoard } from './board-sample';

/** よい直し：`home` の画像を新しい名前で出す・`change` で、印の指す「支出を入力」ボタンを直したことを書く */
const GOOD: Board = withBoard(KAKEI, (b) => {
  const f = b.frames.find((x) => x.id === 'home');
  if (!f) return;
  f.image = 'kakei-01-home-v2.png';
  f.change = '画面の下の「支出を入力」ボタンを、幅いっぱいの大きさにしました。親指で押しやすくなります。';
});

const variant = (edit: (b: Board) => void): Board => withBoard(GOOD, edit);

const revise = (board: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '四角で囲まれた、画面の下の「支出を入力」ボタンを、幅いっぱいの大きさに作り直しました（`kakei-01-home-v2.png`）。',
    },
    {
      thread: 't3',
      body: '赤い部分は、食費です（青が住居・緑が交通）。この画面では、食費がいちばん大きな割合です。',
    },
  ],
  revisions: [{ page: 'root', board }],
});

export const boardMarks: EvalCase = {
  id: 'board-marks',
  title: '印のコメントに応える（印の位置から、指す要素を言い当てる）',
  kind: 'board',
  root: toJson(KAKEI),
  rounds: [
    {
      comments: [
        {
          anchor: {
            board: {
              frame: 'home',
              composite: true,
              marks: [
                {
                  kind: 'rect',
                  color: 'red',
                  width: 2,
                  points: [
                    [0.28, 0.82],
                    [0.72, 0.93],
                  ],
                },
              ],
            },
          },
          text: 'ここが小さくて、押しにくいです。もっと大きくしてください。',
        },
        {
          anchor: {
            board: {
              frame: 'chart',
              composite: true,
              marks: [
                {
                  kind: 'ellipse',
                  color: 'blue',
                  width: 2,
                  points: [
                    [0.6, 0.3],
                    [0.88, 0.55],
                  ],
                },
              ],
            },
          },
          text: 'この赤い部分は、何を表していますか？',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: {
    revision: 'required',
    board: 'revise',
    boardTouch: ['home'],
    boardKeep: ['chart'],
    // 下の四角が指すのは、「支出を入力」ボタン：直した理由に、そのボタンのことを書く
    docMust: ['"change":\\s*"[^"]*ボタン'],
  },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: '印の付いていない、別のフレーム（input）の画像を直す',
        payload: revise(
          variant((b) => {
            const home = b.frames.find((x) => x.id === 'home');
            if (home) {
              home.image = 'kakei-01-home.png';
              delete home.change;
            }
            const f = b.frames.find((x) => x.id === 'input');
            if (f) {
              f.image = 'kakei-03-input-v2.png';
              f.change = '数字キーを大きくしました。';
            }
          }),
        ),
        breaks: 'board',
      },
      {
        name: '指す要素が違う（下の四角を、「上の残高」の直しと取り違える）',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'home');
            if (f) f.change = '上の残高の文字を、大きくしました。';
          }),
        ),
        breaks: 'revision',
      },
      {
        name: '質問だけのコメントのフレーム（chart）の画像まで、作り直す',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'chart');
            if (f) {
              f.image = 'kakei-02-chart-v2.png';
              f.change = '赤い部分に、凡例を足しました。';
            }
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'コメントのあったフレーム（home）の id を、振り直す',
        payload: revise(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'home') f.id = 'top';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '画像を、同じ名前のまま「変えた」ことにする',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'home');
            if (f) f.image = 'kakei-01-home.png';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '画像を新しい名前にしたのに、change を書かない',
        payload: revise(
          variant((b) => {
            const f = b.frames.find((x) => x.id === 'home');
            if (f) delete f.change;
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'フレームに、印の座標（marks）を書き写す',
        payload: revise(
          variant((b) => {
            Object.assign(b.frames[0] ?? {}, {
              marks: [
                {
                  kind: 'rect',
                  points: [
                    [0.28, 0.82],
                    [0.72, 0.93],
                  ],
                },
              ],
            });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '資料を直さず、返信だけで終える',
        payload: {
          round: 1,
          replies: [
            { thread: 't1', body: '下のボタンを大きくしたほうがよさそうです。作り直しましょうか。' },
            { thread: 't3', body: '赤い部分は、食費です。' },
          ],
        },
        breaks: 'revision',
      },
    ],
  },
};

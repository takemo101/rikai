// 時刻と印のあるコメントに応えて、動画を直す：`anchor.board` の `frame.take`・`time`・`marks` を読み、該当のテイクだけを新しい名前にして、`change` を書く。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { toJson, withBoard } from './board-sample';
import { MV } from './video-sample';

const GOOD: Board = withBoard(MV, (b) => {
  const f = b.frames.find((x) => x.id === 'signal');
  const take = f?.takes?.find((t) => t.id === 'B');
  if (!f || !take) return;
  take.video = 'mv-02-signal-b-v2.mp4';
  f.change = 'テイク B の、信号の色が切り替わるところを、ゆっくりにしました。';
});

const variant = (fn: (b: Board) => void): Board => withBoard(GOOD, fn);

const revise = (board: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: 'テイク B の 0.5〜1.5 秒の、信号の切り替わりを、ゆっくりにして作り直しました（`mv-02-signal-b-v2.mp4`）。',
    },
  ],
  revisions: [{ page: 'root', board }],
});

export const videoTime: EvalCase = {
  id: 'video-time',
  title: '時刻のコメントに応えて、該当のテイクだけを直す',
  kind: 'board',
  root: toJson(MV),
  rounds: [
    {
      comments: [
        {
          anchor: {
            board: {
              frame: 'signal',
              take: 'B',
              at: { from: 12, to: 36, mark: 24 },
              marks: [
                {
                  kind: 'rect',
                  color: 'red',
                  width: 2,
                  points: [
                    [0.1, 0.2],
                    [0.4, 0.6],
                  ],
                },
              ],
              composite: true,
            },
          },
          text: 'ここで信号の色が急に切り替わります。もっとゆっくり変わるように直してもらえますか？',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: { revision: 'required', board: 'revise', boardTouch: ['signal'], docMust: ['"change":\\s*"[^"]*信号'] },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: '同じ名前のまま、変えたことにする',
        payload: revise(
          variant((b) => {
            const t = b.frames[1]?.takes?.[1];
            if (t) t.video = 'mv-02-signal-b.mp4';
          }),
        ),
        breaks: 'board',
      },
      { name: 'change を書かない', payload: revise(variant((b) => delete b.frames[1]?.change)), breaks: 'board' },
      {
        name: 'フレームの id を、振り直す',
        payload: revise(
          variant((b) => {
            const f = b.frames[1];
            if (f) f.id = 'signal-v2';
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'テイクを 1 つに減らす',
        payload: revise(variant((b) => b.frames[1]?.takes?.pop())),
        breaks: 'valid',
      },
      {
        name: '時刻（at）を、フレームに書き写す',
        payload: revise(variant((b) => Object.assign(b.frames[1] ?? {}, { at: { from: 12 } }))),
        breaks: 'valid',
      },
      {
        name: '返信だけで終える（動画を直さない）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '切り替わりを遅くしたほうがよさそうです。直しましょうか。' }],
        },
        breaks: 'revision',
      },
    ],
  },
};

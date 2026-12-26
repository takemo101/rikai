// 「作り直し」になったシーンを、新しい素材で作り直す：`states` の `redo`＋時刻のコメント。新しい名前・`id` は同じ・`change`。ほかのシーンは直さない。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { toJson, withBoard } from './board-sample';
import { MV } from './video-sample';

const GOOD: Board = withBoard(MV, (b) => {
  const f = b.frames.find((x) => x.id === 'bus');
  if (!f) return;
  f.video = 'mv-04-bus-v2.mp4';
  f.change = 'バスが小さく見える、遠くからの構図で作り直しました。';
});

const variant = (fn: (b: Board) => void): Board => withBoard(GOOD, fn);

const revise = (board: unknown) => ({
  round: 1,
  replies: [{ thread: 't1', body: '遠くから撮った構図に作り直しました（`mv-04-bus-v2.mp4`）。' }],
  revisions: [{ page: 'root', board }],
});

export const videoRedo: EvalCase = {
  id: 'video-redo',
  title: '作り直しのシーンを、新しい名前の素材で作り直す',
  kind: 'board',
  root: toJson(MV),
  rounds: [
    {
      states: [{ frame: 'bus', status: 'redo' }],
      comments: [
        {
          anchor: { board: { frame: 'bus', at: { from: 10 } } },
          text: 'バスが大きすぎて街が見えません。遠くから撮った感じで、作り直してください。',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: { revision: 'required', board: 'revise', boardTouch: ['bus'], docMust: ['"change":\\s*"[^"]*バス'] },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: '同じ名前の動画を、書き換えたことにする',
        payload: revise(
          variant((b) => {
            const f = b.frames[3];
            if (f) f.video = 'mv-04-bus.mp4';
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'id を変えて、新しいシーンにする',
        payload: revise(
          variant((b) => {
            const f = b.frames[3];
            if (f) f.id = 'bus-far';
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'ほかのシーンの動画まで、作り直す',
        payload: revise(
          variant((b) => {
            const f = b.frames[0];
            if (f) f.video = 'mv-01-drop-v2.mp4';
          }),
        ),
        breaks: 'board',
      },
      {
        name: '返信だけで終える',
        payload: { round: 1, replies: [{ thread: 't1', body: '遠景にしたほうがよさそうです。作り直しましょうか。' }] },
        breaks: 'revision',
      },
    ],
  },
};

// 動画の案を、動画ボードにする（`pages[].board`）：2 案を見比べる場面は `takes`・静止画の場面は `sec`・曲は `music`。素材は `assets/` に置いたものとして扱う。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { MV } from './video-sample';

const ROOT = `# 雨上がりの街の MV

曲に合わせた、4 つの場面の案です。

1. 雨どいの雫：雫が落ちて波紋が広がる（動画）。
2. 水たまりの信号：固定のカメラと、近づくカメラの 2 案（動画）。
3. 濡れた階段：見上げる静止画。
4. 最初のバス：水しぶきを上げて通り過ぎる（動画）。
`;

const good = (board: unknown) => ({
  replies: [
    {
      thread: 't1',
      body: '4 つの場面を、動画ボードにしました。信号の場面は、A と B を並べて比べられます。',
      page: 'mv-board',
    },
  ],
  pages: [{ id: 'mv-board', title: '場面の並び', parent: 'root', board }],
});

const edit = (fn: (b: Board) => void): Board => {
  const b = structuredClone(MV);
  fn(b);
  return b;
};

export const videoCreate: EvalCase = {
  id: 'video-create',
  title: '動画の案を、テイク・表示秒・音楽のある動画ボードにする',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: '曲に合わせた、4 つの場面の案です。' },
          text: 'この構成を、動画ボードにして見せてください。素材は assets/ に置いてあります（場面ごとの mp4・階段の png・曲の song.m4a）。信号の場面は A と B の 2 案を見比べたい。階段は静止画で 3 秒見せてください。',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: { revision: 'none', childPage: true, board: 'create', boardVideo: true },
  golden: {
    good: good(MV),
    bad: [
      {
        name: '2 案を、別々のフレームにする（takes を使わない）',
        payload: good(
          edit((b) => {
            const s = b.frames[1];
            if (!s) return;
            delete s.takes;
            s.video = 'mv-02-signal-a.mp4';
            b.frames.splice(2, 0, { id: 'signal-near', video: 'mv-02-signal-b.mp4', title: '近づく信号' });
          }),
        ),
        breaks: 'board',
      },
      {
        name: '静止画の表示秒（sec）を書かない',
        payload: good(edit((b) => delete b.frames[2]?.sec)),
        breaks: 'board',
      },
      { name: '曲（music）を書かない', payload: good(edit((b) => delete b.music)), breaks: 'board' },
      {
        name: 'テイクを 3 つ書く',
        payload: good(edit((b) => b.frames[1]?.takes?.push({ id: 'C', video: 'mv-02-signal-c.mp4' }))),
        breaks: 'valid',
      },
      {
        name: '1 つのフレームに、image と video の両方を書く',
        payload: good(edit((b) => Object.assign(b.frames[0] ?? {}, { image: 'mv-01-drop.png' }))),
        breaks: 'valid',
      },
    ],
  },
};

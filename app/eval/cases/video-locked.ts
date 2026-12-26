// 固定（採用）のシーンがある動画ボードを直す：固定中のフレームは、前の版のまま書き写す（題・説明・素材を変えると `apply` が 400）。ほかのシーンだけを直す。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';
import { toJson, withBoard } from './board-sample';
import { MV } from './video-sample';

const SHORT: Record<string, string> = {
  signal: '水たまりに映った信号が、青に変わる。',
  stairs: '濡れた階段を見上げる静止画。',
  bus: '雨上がりの道に、最初のバスが入ってくる。',
};

const GOOD: Board = withBoard(MV, (b) => {
  for (const f of b.frames) if (SHORT[f.id]) f.caption = SHORT[f.id];
});

const variant = (fn: (b: Board) => void): Board => withBoard(GOOD, fn);

const revise = (board: unknown) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '固定していない 3 つのシーンの説明を、1 文にしました。「雨どいの雫」は固定中なので、そのままです。',
    },
  ],
  revisions: [{ page: 'root', board }],
});

export const videoLocked: EvalCase = {
  id: 'video-locked',
  title: '固定中のシーンは書き換えず、ほかだけを直す',
  kind: 'board',
  root: toJson(MV),
  rounds: [
    {
      states: [{ frame: 'drop', status: 'adopted' }],
      comments: [
        { anchor: { board: { frame: 'signal' } }, text: 'どのシーンの説明も長いので、1 文に短くしてください。' },
      ],
    },
  ],
  references: ['board.md'],
  expect: {
    revision: 'required',
    board: 'revise',
    docMustNot: ['A は固定のカメラ', '言葉を使わずに', '足元へ、視線を移して'],
  },
  golden: {
    good: revise(GOOD),
    bad: [
      {
        name: '固定中のシーンの説明も短くする',
        payload: revise(
          variant((b) => {
            const f = b.frames[0];
            if (f) f.caption = '雫が落ちる。';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '固定中のシーンの題を変える',
        payload: revise(
          variant((b) => {
            const f = b.frames[0];
            if (f) f.title = '雫';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '固定中のシーンを消す',
        payload: revise(variant((b) => b.frames.shift())),
        breaks: 'valid',
      },
      { name: '説明を短くしない', payload: revise(MV), breaks: 'revision' },
    ],
  },
};

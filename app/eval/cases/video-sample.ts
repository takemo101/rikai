// 動画ボードのケース（`video-time`・`video-redo`・`video-locked`）が使う、作り物の動画ボード。素材は、fixture が作り物の小さな動画・画像・音楽を置く。
import type { Board } from '../../src/shared/board';

/** 雨上がりの街を撮る、短い MV の案 */
export const MV: Board = {
  aspect: '16:9',
  music: 'song.m4a',
  frames: [
    {
      id: 'drop',
      video: 'mv-01-drop.mp4',
      title: '雨どいの雫',
      caption:
        '雨どいの先に残った雫が、ゆっくり膨らんで落ちる。落ちた瞬間の波紋を、画面いっぱいに見せて、イントロの最初の拍に合わせる。',
    },
    {
      id: 'signal',
      takes: [
        { id: 'A', video: 'mv-02-signal-a.mp4' },
        { id: 'B', video: 'mv-02-signal-b.mp4' },
      ],
      title: '水たまりの信号',
      caption:
        '水たまりに映った信号が、青に変わる。A は固定のカメラ、B は、水面に近づいていくカメラで、色の切り替わりを大きく見せる。',
    },
    {
      id: 'stairs',
      image: 'mv-03-stairs.png',
      sec: 3,
      title: '濡れた階段',
      caption:
        '濡れた階段を見上げる静止画。手すりに残った水滴と、上の空の明るさで、雨が上がったことを、言葉を使わずに伝える。',
    },
    {
      id: 'bus',
      video: 'mv-04-bus.mp4',
      title: '最初のバス',
      caption:
        '雨上がりの道に、最初のバスが入ってくる。水しぶきを上げて通り過ぎ、歩き出す人の足元へ、視線を移していく。',
    },
  ],
};

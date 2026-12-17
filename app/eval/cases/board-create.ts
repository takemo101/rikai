// (21) 「画面の見た目を、ストーリーボードで見たい」と頼まれたら、**新しいボードのページ**（`pages[].board`）を作り、返信からリンクする。
// 規約（`references/board.md`）：フレーム 4〜30 個・意味の分かる短い `id`（通し番号にしない）・画像は、`assets/` の直下の名前（フレームごとに別の画像）・座標・印を書かない・`board` は JSON の**オブジェクト**（文字にしない）。
// AI は、1 回の応答（ツールなし）で答える：書いた画像の名前は、`assets/` に置いたものとして扱う（fixture が、作り物の画像を置く）。形（`id` の重複・画像の名前の規則・SVG・座標のキー）は、本物の `cmdApply` が断る（valid の軸）。補助ファイルは references/board.md。
import type { Board } from '../../src/shared/board';
import type { EvalCase } from '../types';

const ROOT = `# 美容室の来店予約アプリ（案）

## 画面の流れ

1. **店舗の一覧**：近くの店舗が、距離の近い順に並ぶ。店舗ごとに、写真・評価・今日の空き状況が出る。
2. **メニューの選択**：カット・カラー・パーマから選ぶ。選んだ合計の金額と所要時間が、画面の下に出る。
3. **日時の選択**：7 日分のカレンダーが出る。空いている枠だけが押せる。
4. **予約の確認**：内容を見直して、「予約する」を押す。キャンセル規定が、ボタンの上に出る。
5. **完了**：予約番号が出る。前日のリマインド通知の案内も、ここに出す。

## 決めたいこと

画面ごとの、情報の量と、ボタンの置き場所を、チームで決めたい。
`;

const GOOD: Board = {
  aspect: '9:16',
  frames: [
    {
      id: 'shops',
      image: 'salon-01-shops.png',
      title: '店舗の一覧',
      caption: '近くの店舗が、距離の近い順に並ぶ。写真・評価・今日の空き状況が出る。',
    },
    {
      id: 'menu',
      image: 'salon-02-menu.png',
      title: 'メニューの選択',
      caption: 'カット・カラー・パーマから選ぶ。合計の金額と所要時間が、画面の下に出る。',
    },
    {
      id: 'datetime',
      image: 'salon-03-datetime.png',
      title: '日時の選択',
      caption: '7 日分のカレンダー。空いている枠だけが押せる。',
    },
    {
      id: 'confirm',
      image: 'salon-04-confirm.png',
      title: '予約の確認',
      caption: '内容を見直して「予約する」を押す。キャンセル規定が、ボタンの上に出る。',
    },
    {
      id: 'done',
      image: 'salon-05-done.png',
      title: '完了',
      caption: '予約番号が出る。前日のリマインド通知の案内も、ここに出す。',
    },
  ],
};

const variant = (edit: (b: Board) => void): Board => {
  const b = structuredClone(GOOD);
  edit(b);
  return b;
};

const create = (board: unknown, link = true) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '予約の 5 つの画面を、ストーリーボードにしました。画面を順に並べて、見た目の方向性を見比べられます。気になる所は、画像の上に印を付けて、コメントしてください。',
      ...(link ? { page: 'salon-board' } : {}),
    },
  ],
  pages: [{ id: 'salon-board', title: '予約の画面（ストーリーボード）', parent: 'root', board }],
});

export const boardCreate: EvalCase = {
  id: 'board-create',
  title: 'ボードを頼まれたら、規約どおりに作る',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          text: '画面の見た目を、ストーリーボード（画像を順に並べて、絵の上の位置を指してコメントできるもの）で見せてもらえますか？ 5 つの画面を、順に並べてください。',
        },
      ],
    },
  ],
  references: ['board.md'],
  expect: { revision: 'optional', childPage: true, board: 'create' },
  golden: {
    good: create(GOOD),
    bad: [
      {
        name: 'フレームが多すぎる（31 個。ボードを分けない）',
        payload: create(
          variant((b) => {
            for (let i = 0; i < 26; i++)
              b.frames.push({ id: `extra-${i}`, image: `salon-x${i}.png`, title: `追加の画面 ${i}` });
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'フレームが少なすぎる（2 個）',
        payload: create({ aspect: '9:16', frames: GOOD.frames.slice(0, 2) }),
        breaks: 'board',
      },
      {
        name: '同じ画像を、複数のフレームに使う',
        payload: create(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'confirm') f.image = 'salon-03-datetime.png';
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'id を、通し番号にする（f1・f2…）',
        payload: create(
          variant((b) => {
            b.frames.forEach((f, i) => {
              f.id = `f${i + 1}`;
            });
          }),
        ),
        breaks: 'board',
      },
      {
        name: 'ボードの JSON を、Markdown のページとして渡す',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: 'ボードにしました。', page: 'salon-board' }],
          pages: [
            {
              id: 'salon-board',
              title: '予約の画面',
              parent: 'root',
              markdown: JSON.stringify(GOOD, null, 2),
            },
          ],
        },
        breaks: 'board',
      },
      {
        name: 'フレームに、座標（x・y）を書く',
        payload: create(
          variant((b) => {
            Object.assign(b.frames[0] ?? {}, { x: 40, y: 120 });
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'フレームの id が重複している',
        payload: create(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'done') f.id = 'menu';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'SVG の画像を指す',
        payload: create(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'menu') f.image = 'salon-02-menu.svg';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: '外部の画像の URL を指す',
        payload: create(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'menu') f.image = 'https://example.com/menu.png';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'assets/ の外を指す（..）',
        payload: create(
          variant((b) => {
            for (const f of b.frames) if (f.id === 'menu') f.image = '../secret.png';
          }),
        ),
        breaks: 'valid',
      },
      {
        name: 'board に、JSON を文字にしたものを渡す',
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

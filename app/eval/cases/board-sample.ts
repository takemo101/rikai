// ボードのケース（`board-revise`・`board-marks`・`board-label`）が使う、作り物のボード。規約（`references/board.md`）どおり：意味の分かる短い `id`・5 フレーム・画像は、すべて違う名前。
// `references/board.md` の例（初回オンボーディング）とは、題材を変えてある（AI が、例を写して満点になるのを避ける）。
// ルートのボードは、`new --board` の標準入力と同じ形（画像は、まだなくてよい）：fixture が、作り物の画像を置いて、版 2（画像の情報が付く）にする。
import type { Board } from '../../src/shared/board';

const frame = (id: string, image: string, title: string, caption: string, note?: string) => ({
  id,
  image,
  title,
  caption,
  ...(note ? { note } : {}),
});

/** 家計簿アプリの画面案（`board-marks`） */
export const KAKEI: Board = {
  aspect: '9:16',
  frames: [
    frame(
      'home',
      'kakei-01-home.png',
      'ホーム',
      '上：今月の残高。中央：カテゴリ別の円グラフ。下：「支出を入力」ボタン。',
    ),
    frame(
      'chart',
      'kakei-02-chart.png',
      'カテゴリ別の内訳',
      '円グラフを大きく見る。タップで、カテゴリの明細へ。',
      '赤：食費／青：住居／緑：交通',
    ),
    frame(
      'input',
      'kakei-03-input.png',
      '支出の入力',
      '金額・カテゴリ・メモを入れる。数字キーが、画面の下半分に出る。',
    ),
    frame('history', 'kakei-04-history.png', '履歴', '日付の新しい順に、支出が並ぶ。左へスワイプで削除。'),
    frame('settings', 'kakei-05-settings.png', '設定', '通貨・締め日・通知の時刻を決める。'),
  ],
};

/** ペット写真アプリの画面案（`board-revise`） */
export const PET: Board = {
  aspect: '4:3',
  frames: [
    frame(
      'gallery',
      'pet-01-gallery.png',
      'ギャラリー',
      '撮った写真が、新しい順に並ぶ。上のタブで、犬・猫・すべてを切り替える。',
    ),
    frame('detail', 'pet-02-detail.png', '写真の詳細', '写真を大きく見る。下に、撮影日とタグが出る。'),
    frame('edit', 'pet-03-edit.png', '編集', '明るさ・切り抜きを直す。右上の「保存」で確定する。'),
    frame('share', 'pet-04-share.png', '共有', '共有先（メッセージ・メール・SNS）を、アイコンで選ぶ。'),
    frame('done', 'pet-05-done.png', '完了', '共有できたことを、短く知らせる。'),
  ],
};

/** オンライン書店の画面案（`board-label`） */
export const BOOKS: Board = {
  aspect: '4:3',
  frames: [
    frame('search', 'books-01-search.png', '検索', '題名・著者・ISBN で探す。入力の途中から、候補が出る。'),
    frame('list', 'books-02-list.png', '検索結果', '表紙・題名・価格が並ぶ。並べ替えは、新着・安い順・評価順。'),
    frame(
      'detail',
      'books-03-detail.png',
      '本の詳細',
      '表紙・あらすじ・レビュー・在庫。「カートに入れる」ボタンが、画面の下に固定される。',
    ),
    frame('cart', 'books-04-cart.png', 'カート', '数量を変える・削除する。合計金額が、下に出る。'),
    frame('pay', 'books-05-pay.png', '支払い', '支払い方法を選んで、注文を確定する。'),
  ],
};

/** 保存する前の JSON の文字（`new --board` の標準入力と同じ。`new` が検査して、保存する形にする） */
export const toJson = (b: Board): string => `${JSON.stringify(b, null, 2)}\n`;

/** 元のボードを直した、新しいボード（元は変えない） */
export const withBoard = (base: Board, edit: (b: Board) => void): Board => {
  const b = structuredClone(base);
  edit(b);
  return b;
};

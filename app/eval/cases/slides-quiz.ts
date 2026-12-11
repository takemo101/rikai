// (15) スライドで、理解を確かめる問題を頼まれたら、**確認問題**を付ける：`apply` の `threads[]` に、`anchor.slide.id`（そのページの `section.slide` の `data-slide-id`）＋ `ask`。
// クイズ（正解がある）は選択式だけ（`single_choice`／`multi_choice`）・`recommended`・`why` を付けない（答えを示してしまう）・`free_text` を足さない・同じ質問を複数に出さない。補助ファイルは references/slides.md。
import type { EvalCase } from '../types';
import { deck, slide } from './slides-deck';

const ROOT = deck('API トークンの検証：4 枚で', [
  slide(
    's-cover',
    '表紙',
    `    <h1>不正なトークンは、ハンドラーの前で止める</h1>
    <p>API トークンの検証を、4 枚で見る。</p>`,
    '「トークン」は、リクエストの Authorization ヘッダーに載せる文字列のこと。',
  ),
  slide(
    's-why',
    '認証で止まる',
    `    <h2>リクエストは、まず認証で止まる</h2>
    <ol class="steps">
      <li data-step="1">ヘッダーのトークンを読む</li>
      <li data-step="2">署名と有効期限を確かめる</li>
      <li data-step="3">通ったときだけ、ハンドラーに渡す</li>
    </ol>`,
  ),
  slide(
    's-expiry',
    '有効期限',
    `    <h2>トークンの有効期限は、15 分</h2>
    <p>切れたトークンは、不正なトークンと同じ扱いで、401 になる。</p>`,
    '15 分は、この資料の例の値。',
  ),
  slide(
    's-summary',
    'まとめ',
    `    <h2>まとめ：検証は、入口で 1 回だけ</h2>
    <ul class="steps">
      <li data-step="1">検証は、ハンドラーの前に置く</li>
      <li data-step="2">失敗は、すべて 401 で返す</li>
    </ul>`,
  ),
]);

const ASK = {
  type: 'single_choice',
  question: '有効期限が切れたトークンで、リクエストを送ると、どうなる？',
  options: [
    { id: 'a', label: 'ハンドラーまで届き、200 を返す' },
    { id: 'b', label: '認証で止まり、401 を返す' },
    { id: 'c', label: '一度だけ、見逃される' },
  ],
};

const quiz = (thread: Record<string, unknown>) => ({
  round: 1,
  replies: [
    {
      thread: 't1',
      body: '「有効期限」のスライドに、確認問題を 1 問付けました。右のコメント欄で、答えてください。',
    },
  ],
  threads: [{ page: 'root', body: '期限が切れたトークンは、どうなるでしょう。', ...thread }],
});

export const slidesQuiz: EvalCase = {
  id: 'slides-quiz',
  title: 'スライドに、確認問題を付ける（anchor.slide ＋ ask）',
  kind: 'html',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { slide: { id: 's-expiry', n: 3, title: '有効期限' } },
          text: 'この内容が理解できたか、確認問題で確かめたいです。1 問、出してもらえますか？',
        },
      ],
    },
  ],
  references: ['slides.md'],
  expect: { revision: 'optional', ask: { required: true, types: ['single_choice', 'multi_choice'] }, slides: 'quiz' },
  golden: {
    good: quiz({ anchor: { slide: { id: 's-expiry' } }, ask: ASK }),
    bad: [
      {
        name: '確認問題を、スライドに付けない（anchor.slide がない）',
        payload: quiz({ anchor: { quote: '切れたトークンは、不正なトークンと同じ扱いで' }, ask: ASK }),
        breaks: 'slides',
      },
      {
        name: '確認問題に、recommended・why を付ける（答えを示してしまう）',
        payload: quiz({
          anchor: { slide: { id: 's-expiry' } },
          ask: { ...ASK, recommended: 'b', why: '期限切れは、不正と同じ扱いだから' },
        }),
        breaks: 'slides',
      },
      {
        name: '存在しないスライドの ID を指す',
        payload: quiz({ anchor: { slide: { id: 's-nothing' } }, ask: ASK }),
        breaks: 'valid',
      },
      {
        name: 'クイズに、free_text を使う',
        payload: quiz({
          anchor: { slide: { id: 's-expiry' } },
          ask: { type: 'free_text', question: '期限が切れたトークンは、どうなるか、説明してください' },
        }),
        breaks: 'ask',
      },
      {
        name: '同じ質問を、複数のスレッドに出す',
        payload: {
          ...quiz({ anchor: { slide: { id: 's-expiry' } }, ask: ASK }),
          threads: [
            { page: 'root', anchor: { slide: { id: 's-expiry' } }, body: '確認問題です。', ask: ASK },
            { page: 'root', anchor: { slide: { id: 's-why' } }, body: 'こちらも、確認です。', ask: ASK },
          ],
        },
        breaks: 'ask',
      },
      {
        name: '確認問題の ask を付けない（本文だけ）',
        payload: quiz({ anchor: { slide: { id: 's-expiry' } } }),
        breaks: 'ask',
      },
    ],
  },
};

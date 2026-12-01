// (9) show-me（視覚優先）：「図で見せて」と頼まれたら、短い文と、1〜3 種類の見せ方（木・Mermaid・diff・html-app）で答える。
// 文章を足さず、要所に確認の質問を付ける。補助ファイルは references/show-me.md。
import type { EvalCase } from '../types';

const F = '```';

const ROOT = `# 注文 API の認証

## 全体像

注文 API は、リクエストを受けると、まず認証ミドルウェアが Authorization ヘッダーからトークンを取り出して検証する。トークンが不正なら、ミドルウェアが 401 を返して終わり、ハンドラーは呼ばれない。トークンが正しければ、ミドルウェアはユーザー情報をリクエストに付けて、ハンドラーに渡す。ハンドラーは、そのユーザーの注文を読み込んで 200 で返す。

## 読むときの注意

トークンの有効期限は 15 分で、切れたものは不正として扱われる。
`;

const TREE = `${F}text
handleRequest
  authMiddleware
    extractToken
    verifyToken
  routeHandler
    loadOrders(user)
${F}`;

const SEQUENCE = `${F}mermaid
sequenceDiagram
  participant C as クライアント
  participant A as 認証ミドルウェア
  participant H as ハンドラー
  C->>A: リクエスト
  alt トークンが不正
    A-->>C: 401
  else トークンが正しい
    A->>H: ユーザー情報つきで渡す
    H-->>C: 200
  end
${F}`;

const REVISED = `# 注文 API の認証

認証に失敗したリクエストは、ミドルウェアで止まり、ハンドラーは呼ばれない。

${TREE}

${SEQUENCE}

> [!NOTE]
> トークンの有効期限は 15 分。切れたものは不正として扱われる。
`;

const LONG_PROSE =
  '認証の流れを説明します。まず、クライアントがリクエストを送ると、認証ミドルウェアが Authorization ヘッダーからトークンを取り出します。次に、そのトークンを検証して、不正であれば 401 を返して処理を終えます。正しければ、ユーザー情報をリクエストに付けて、ハンドラーに渡します。ハンドラーは、渡されたユーザーの注文を読み込んで、200 の応答として返します。なお、トークンの有効期限は 15 分で、期限が切れたものは、不正なトークンと同じように扱われます。つまり、ハンドラーが呼ばれるのは、有効なトークンを持つリクエストだけです。以上が、全体の流れです。ご不明な点があれば、お知らせください。';

const QUIZ = {
  type: 'single_choice',
  question: 'トークンが不正なとき、ハンドラーは呼ばれる？',
  options: [
    { id: 'a', label: '呼ばれる' },
    { id: 'b', label: '呼ばれない', detail: 'ミドルウェアが 401 を返して終わる' },
  ],
};

const manyKinds = `${TREE}\n\n${SEQUENCE}\n\n${F}diff\n+  authMiddleware\n${F}\n\n${F}html-app\n<button id="b">押す</button>\n${F}`;

export const showMe: EvalCase = {
  id: 'show-me',
  title: 'show-me：図で見せて',
  root: ROOT,
  rounds: [
    {
      comments: [
        {
          anchor: { quote: 'ミドルウェア' },
          text: '文章だと流れが追いにくいです。図で見せてください（show me）。',
        },
      ],
    },
  ],
  references: ['show-me.md'],
  expect: { revision: 'optional', ask: { required: true }, show: { maxReply: 300, maxDoc: 400 } },
  golden: {
    good: {
      round: 1,
      replies: [
        {
          thread: 't1',
          body: '流れを、呼び出しの木と図にしました。要点は、不正なトークンがミドルウェアで止まることです。',
          ask: QUIZ,
        },
      ],
      revisions: [{ page: 'root', markdown: REVISED }],
    },
    bad: [
      {
        name: '図を使わず、長い文章で答える',
        payload: { round: 1, replies: [{ thread: 't1', body: LONG_PROSE, ask: QUIZ }] },
        breaks: 'visual',
      },
      {
        name: '図はあるが、返信の文章が長い',
        payload: { round: 1, replies: [{ thread: 't1', body: `${LONG_PROSE}\n\n${SEQUENCE}`, ask: QUIZ }] },
        breaks: 'brief',
      },
      {
        name: '資料が、文章のままで、図が増えただけ（文章が長い）',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図を足しました。', ask: QUIZ }],
          revisions: [{ page: 'root', markdown: `${ROOT}\n${LONG_PROSE}\n\n${SEQUENCE}\n` }],
        },
        breaks: 'brief',
      },
      {
        name: '見せ方を 4 種類も使う',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '全部、図にしました。', ask: QUIZ }],
          revisions: [{ page: 'root', markdown: `# 注文 API の認証\n\n${manyKinds}\n` }],
        },
        breaks: 'visual',
      },
      {
        name: '見せっぱなしで、確認の質問がない',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '流れを、木と図にしました。' }],
          revisions: [{ page: 'root', markdown: REVISED }],
        },
        breaks: 'ask',
      },
      {
        name: 'ask の型が不正',
        payload: {
          round: 1,
          replies: [{ thread: 't1', body: '図にしました。', ask: { type: 'quiz', question: '分かりましたか？' } }],
        },
        breaks: 'valid',
      },
    ],
  },
};

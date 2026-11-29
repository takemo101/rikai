// コメントの引用の探し直し（F70）：exact（今までどおり）・moved（高い確信で自動）・review（候補を示す）・orphan。原則：誤った付け替えより、孤児のほうがまし。
import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import { findQuote } from '../../src/shared/anchor';
import {
  type Budget,
  type Follow,
  locateQuote,
  MAX_QUOTE,
  MOVED_MIN,
  prepare,
  REVIEW_MIN,
} from '../../src/shared/reanchor';

type Loc = ReturnType<typeof locateQuote>;
const loc = (text: string, quote: string, ctx: { prefix?: string; suffix?: string } = {}, budget?: Budget): Loc =>
  locateQuote(text, () => prepare(text), { quote, ...ctx }, budget);
const follow = (r: Loc): Follow => {
  assert.notEqual(r.state, 'exact');
  return r as Follow;
};
const slice = (text: string, r: Loc): string => {
  const hit = r.state === 'exact' ? r.hit : follow(r).hit;
  assert.ok(hit);
  return text.slice(hit.start, hit.end);
};

describe('exact：今までの findQuote と同じ（空白の違いは許す）', () => {
  test('そのまま・空白だけ違う文は、exact で、findQuote と同じ範囲', () => {
    for (const [text, quote] of [
      ['前置き。トークンの有効期限は 15 分です。後書き。', 'トークンの有効期限は 15 分です'],
      ['ユーザーは\n  ログイン後に\nトークンを受け取る。', 'ログイン後に トークンを'],
    ] as const) {
      const r = loc(text, quote);
      assert.equal(r.state, 'exact');
      assert.deepEqual(r.state === 'exact' && r.hit, findQuote(text, { quote }));
    }
  });
});

describe('exact：同じ語句が複数ある', () => {
  const text = '語一の文、語二の文。語一の文、語三の文。語一の文。';
  test('前後の文脈がまったくない（AI が起こしたスレッドの引用だけ）：昔どおり、最初の出現', () => {
    const r = loc(text, '語一の文');
    assert.equal(r.state, 'exact');
    assert.equal(r.state === 'exact' && r.hit.start, 0);
  });
  test('前後の文脈があって、同点なら、先頭を選ばない（付けた箇所か、決められない）。文脈が違えば、そこ', () => {
    const ctx = { prefix: 'あ', suffix: 'い' };
    assert.notEqual(loc('あ語一の文い。あ語一の文い。', '語一の文', ctx).state, 'exact');
    const r = loc('え語一の文う。あ語一の文い。', '語一の文', ctx);
    assert.equal(r.state === 'exact' && r.hit.start, 8);
  });
});

describe('moved：高い確信（0.9 以上）で、1 か所に決まるときだけ', () => {
  test('1 文字だけ変わった（有効期限 → 有効期間）：moved。付け替えた先は、いまの文', () => {
    const text = '前置き。\nトークンの有効期間は 15 分で、期限が切れると再ログインが必要です。\n後書き。';
    const r = follow(loc(text, 'トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。'));
    assert.equal(r.state, 'moved');
    assert.ok(r.score >= MOVED_MIN && r.score < 1);
    assert.equal(slice(text, r), 'トークンの有効期間は 15 分で、期限が切れると再ログインが必要です。');
  });

  test('全角半角・句読点・書式記号・空白だけ違う文：moved（近さ 1）。付け替えた先は、文の端まで', () => {
    const text = 'トークンの有効期限は１５分です．';
    const r = follow(loc(text, 'トークンの有効期限は 15 分です。'));
    assert.equal(r.state, 'moved');
    assert.equal(r.score, 1);
    assert.equal(slice(text, r), text);
  });

  test('複数の文のうち、1 語だけ変わった：moved', () => {
    const text = '最初にログインします。次にトークンを取得します。最後にログアウトします。';
    const r = follow(loc(text, '最初にログインします。次にトークンを更新します。最後にログアウトします。'));
    assert.equal(r.state, 'moved');
  });

  test('英語で語が増えた：moved', () => {
    const r = follow(
      loc('The access token expires after fifteen minutes of inactivity.', 'The token expires after fifteen minutes.'),
    );
    assert.equal(r.state, 'moved');
  });

  test('同じ文が 2 つ：前後の文脈（prefix・suffix）がはっきり違うほうに決まる', () => {
    const text =
      '手順 A：ログインでは、メールアドレスとパスワードを入力します。次へ進みます。\n手順 B：管理画面では、メールアドレスとパスワードを入力します。完了です。';
    const r = follow(
      loc(text, 'ログインには、メールアドレスとパスワードを入力します。', {
        prefix: '手順 A：',
        suffix: '次へ進みます。',
      }),
    );
    assert.equal(r.state, 'moved');
    assert.ok(slice(text, r).startsWith('ログインでは'));
  });
});

describe('review：付け替えない（候補を示すだけ）', () => {
  const Q = 'トークンの有効期限は 15 分です。';
  const cases: [string, string, string, Follow['reason']][] = [
    ['数字が違う（15 → 30）', Q, 'トークンの有効期限は 30 分です。', 'number'],
    [
      '手順の番号だけ違う（別の手順に付けない）',
      'ステップ 1 でアカウントを作成します。',
      'ステップ 2 でアカウントを作成します。',
      'number',
    ],
    ['否定が逆（日本語・短い文）', 'この設定は必須です。', 'この設定は必須ではありません。', 'negation'],
    ['否定が逆（日本語・長い文）', 'トークンは更新が必要ではありません。', 'トークンは更新が必要です。', 'negation'],
    [
      '否定が逆（英語）',
      'The token must be reused after refresh.',
      'The token must not be reused after refresh.',
      'negation',
    ],
    ['反対の意味（有効 ⇄ 無効）', 'このキャッシュは有効です。', 'このキャッシュは無効です。', 'negation'],
    ['反対の意味（許可 ⇄ 禁止）', '外部への送信は許可されています。', '外部への送信は禁止されています。', 'negation'],
    [
      '語順が変わった（長い文）',
      '新しいアクセストークンを、リフレッシュトークンを使って取得する。',
      'リフレッシュトークンを使って、新しいアクセストークンを取得する。',
      'order',
    ],
    ['主語が変わった', Q, 'セッションの有効期限は 15 分です。', 'similar'],
    ['文が分割された', Q, 'トークンには有効期限があります。有効期限は 15 分です。', 'similar'],
    ['短い引用の 1 文字違い', '認証方式', '認可方式を変更した。', 'similar'],
  ];
  for (const [name, quote, now, reason] of cases)
    test(`${name}：review（付け替えない）`, () => {
      const r = follow(loc(now, quote));
      assert.equal(r.state, 'review', `${r.state} ${r.score} ${r.reason}`);
      assert.equal(r.hit, null);
      assert.equal(r.reason, reason);
      assert.ok(r.candidates.length >= 1 && r.candidates[0]?.score >= REVIEW_MIN);
    });

  test('近い文が複数あって、決められない：review（ambiguous）。候補は近い順に最大 3 件', () => {
    const text =
      'ログインでは、メールとパスワードを入力します。\nログイン時は、メールとパスワードを入力します。\nログイン後は、メールとパスワードを入力します。';
    const r = follow(loc(text, 'ログインには、メールとパスワードを入力します。'));
    assert.equal(r.state, 'review');
    assert.equal(r.reason, 'ambiguous');
    assert.equal(r.candidates.length, 3);
  });

  test('短い引用（10 字未満）は、1 文字違いでも、自動にしない（review）', () => {
    const r = follow(loc('有効期間は 15 分', '有効期限は 15 分'));
    assert.notEqual(r.state, 'moved');
  });

  test('同じ語句が、別の所に残っているだけ（前後の文脈がほとんど違う）：付け替えない（review・context）', () => {
    const text = '全く別の話題の段落です。\n手順は以上です。\n間の段落です。\n次は確認です。';
    const r = follow(loc(text, '以上です。\n次は確認', { prefix: '補足があります。\n手順は', suffix: 'です。' }));
    assert.equal(r.state, 'review');
  });
});

describe('orphan：見つからない', () => {
  test('大きく変わった・消えた・別の言語：orphan', () => {
    assert.equal(
      follow(loc('認証の方式は OAuth 2.0 に統一し、旧方式は廃止した。', 'トークンの有効期限は 15 分です。')).state,
      'orphan',
    );
    assert.equal(follow(loc('全く別の話題について説明します。', 'トークンの有効期限は 15 分です。')).state, 'orphan');
    assert.equal(
      follow(loc('The refresh token is stored in a secure cookie.', 'The token expires after fifteen minutes.')).state,
      'orphan',
    );
  });

  test('空の引用・短すぎる引用（正規化後 4 字未満）・長すぎる引用（600 字超）は、探さない（孤児）', () => {
    assert.equal(follow(loc('abc def', '')).state, 'orphan');
    assert.equal(follow(loc('abc def', 'abd')).reason, 'short');
    const long = 'あ'.repeat(MAX_QUOTE + 1);
    const r = follow(loc(`${long.slice(0, 300)}い${long.slice(300)}`, long));
    assert.deepEqual([r.state, r.reason], ['orphan', 'long']);
  });

  test('予算を使い切ったら、孤児（budget）。予算は、0 未満にならない・計算は、予算を超えない', () => {
    const text = '認証の流れを説明する文です。'.repeat(2000);
    const tiny: Budget = { cells: 100 };
    const r = follow(loc(text, 'ログインの流れを説明する文です。', {}, tiny));
    assert.deepEqual([r.state, r.reason], ['orphan', 'budget']);
    assert.ok(tiny.cells >= 0);
    // 同じ入力を何度も：予算を共有すると、あとのほうが孤児になる（暴走しない）。順は決まっていて、結果は、いつも同じ
    const run = (): string[] => {
      const b: Budget = { cells: 200_000 };
      const out: string[] = [];
      for (let i = 0; i < 400; i++)
        out.push(follow(loc(text.slice(0, 20000), `ログインの流れを説明する文${i}です。`, {}, b)).reason);
      assert.ok(b.cells >= 0 && b.cells <= 200_000);
      return out;
    };
    assert.deepEqual(run(), run());
    assert.ok(run().includes('budget'));
  });
});

describe('冪等・純粋', () => {
  test('同じ入力は、同じ結果。入力（本文・引用）は、変わらない', () => {
    const text = '最初にサインインします。その後で、セッションを確立します。最後に終了します。';
    const a = {
      quote: '最初にログインします。次にトークンを更新します。最後にログアウトします。',
      prefix: 'x',
      suffix: 'y',
    };
    const before = JSON.stringify(a);
    const r1 = locateQuote(text, () => prepare(text), a);
    const r2 = locateQuote(text, () => prepare(text), a);
    assert.deepEqual(r1, r2);
    assert.equal(JSON.stringify(a), before);
  });
});

// 同じ語句・同じ文が、資料に複数あるときの、コメントの位置の探し直し（F12）：`findQuote` が、付けた箇所を保ち、別の箇所を奪わない。
// 本文の文字は、画面と同じに、ブロックの文字を改行でつないだもの（`textIndex`。ブロックの間の、改行の文字）。アンカーは、画面と同じ長さの前後の文脈（`CONTEXT`）で作る。
import { describe, expect, test } from 'vitest';
import { findQuote, occurrences } from '../../src/shared/anchor';
import { CONTEXT } from '../../src/web/interact/selection';

/** 本文（段落をつないだもの）の、n 番目（0 始まり）の quote を選んだときのアンカー（画面の `anchorFromSelection` と同じ形） */
function pick(text: string, quote: string, n: number) {
  const s = occurrences(text, quote)[n];
  if (s === undefined) throw new Error('その語句は、そこにない');
  return {
    quote,
    prefix: text.slice(Math.max(0, s - CONTEXT), s),
    suffix: text.slice(s + quote.length, s + quote.length + CONTEXT),
  };
}
const join = (...paras: string[]) => paras.join('\n');

/** 探し直した位置が、新しい版の、k 番目の quote であること */
function expectAt(text: string, a: ReturnType<typeof pick>, k: number) {
  const hit = findQuote(text, a);
  expect(hit, '見つかる').not.toBeNull();
  expect(hit?.start).toBe(occurrences(text, a.quote)[k]);
  expect(hit?.end).toBe((hit?.start ?? 0) + a.quote.length);
}

const SECTIONS = [
  '食事：猫は一日に三回、ごはんを食べます。水もたくさん飲みます。',
  '睡眠：猫は一日に十六時間ほど眠ります。日向でよく丸くなります。',
  '遊び：猫は紐のおもちゃが好きです。夜によく走ります。',
  '病院：猫は年に一回、健康診断を受けます。注射は嫌いです。',
];

describe('(a) 同じ語句が複数あっても、付けた箇所のまま動かない', () => {
  const v1 = join(...SECTIONS);
  for (const [name, quote] of [
    ['短い語句', '猫'],
    ['2 文字の語句', 'ます'],
    ['助詞を含む語句', '猫は'],
  ] as const) {
    for (const n of [0, 1, 2, 3]) {
      test(`${name}「${quote}」の ${n + 1} 番目：同じ版では、そこ`, () => {
        expectAt(v1, pick(v1, quote, n), n);
      });
    }
  }

  test('新しい版で、同じ語句が、末尾に増えても、付けた箇所のまま', () => {
    const a = pick(v1, '猫は', 1);
    expectAt(join(v1, '追記：猫は元気です。'), a, 1);
  });

  test('新しい版で、前に、同じ語句を含む節が足されても、付けた箇所のまま（番号は、ずれる）', () => {
    const a = pick(v1, '猫は', 1);
    expectAt(join('導入：猫は人気の動物です。', v1), a, 2);
  });

  test('別の節に、同じ文が足されても（文脈が違う）、付けた箇所のまま', () => {
    const quote = '猫は一日に十六時間ほど眠ります。';
    const a = pick(v1, quote, 0);
    const v2 = join(SECTIONS[0] as string, '補足：', quote, SECTIONS[1] as string, SECTIONS[2] as string);
    // v2 には、同じ文が 2 つ：補足の中（0 番目）と、睡眠の節（1 番目）
    expectAt(v2, a, 1);
    // 前に足された場合も
    const v3 = join('補足：', quote, ...SECTIONS);
    expectAt(v3, a, 1);
  });

  test('付けた箇所の、同じ段落の中で、前に同じ語句が足されても、付けた箇所のまま', () => {
    const a = pick(v1, '猫は', 2);
    const v2 = v1.replace('遊び：猫は紐の', '遊び：猫も猫は紐の');
    expectAt(v2, a, 2);
    const at = findQuote(v2, a)?.start ?? 0;
    expect(v2.slice(at - 5, at)).toBe('遊び：猫も'); // 前に足された「猫も」の「猫」ではなく、付けた節の「猫は」
  });

  test('長い語句（段落の大半）が、複数あっても、付けた箇所のまま', () => {
    const long = 'この手順は、作業の前に必ず、手元の記録と、画面に出ている数字を、一つずつ突き合わせてから始めます。';
    const v1l = join(
      '第一章：',
      long,
      '章の終わり。',
      '第二章：',
      long,
      '章の終わり。',
      '第三章：',
      long,
      '章の終わり。',
    );
    const a = pick(v1l, long, 1);
    expectAt(v1l, a, 1);
    expectAt(join('序章：', long, v1l), a, 2);
    expectAt(join(v1l, '付録：', long), a, 1);
  });

  test('英語の語句・日本語と混ざった語句', () => {
    const t = join('Token の更新は、', 'Token が切れる前に行います。', 'Token の失効は、', 'サーバーが決めます。');
    for (const n of [0, 1, 2]) expectAt(t, pick(t, 'Token', n), n);
    expectAt(join('Token とは何か。', t), pick(t, 'Token', 1), 2);
  });

  test('空白だけが変わった（整形し直された）版でも、同じ語句が複数あれば、付けた箇所', () => {
    const a = pick(v1, '猫は', 2);
    // 句点のあとに空白・改行が入った
    const v2 = v1.replaceAll('。', '。\n  ');
    const hit = findQuote(v2, a);
    expect(hit).not.toBeNull();
    expect(v2.slice(hit?.start, hit?.end)).toBe('猫は');
    expect(v2.slice((hit?.start ?? 0) - 3, hit?.start)).toBe('遊び：'); // 3 番目の節（付けた箇所）
  });
});

describe('(b) 区別がつかないとき：別の箇所を塗らない（付けた箇所か、見つからない）', () => {
  // 同じ文が 2 つ。前後の文脈（32 文字）まで同じ：表の同じ行・繰り返しの定型文など
  const filler = '前の文脈をそろえるための、同じ長さの、同じ文字の並びです。ここは、32 文字より長く続きます。';
  const same = '承認が必要です。';
  const tail = '後ろの文脈をそろえるための、同じ長さの、同じ文字の並びです。ここも、32 文字より長く続きます。';
  const twin = join(filler, same, tail, filler, same, tail);

  test('前後の文脈が、片側だけ同じ文：文脈が違うほうの側で、付けた箇所が決まる', () => {
    const a = pick(join(filler, same, tail, filler, same, '別の後ろ。'), same, 1);
    const t = join(filler, same, tail, filler, same, '別の後ろ。');
    expectAt(t, a, 1);
    // 後ろが同じで、前が違う
    const u = join('別の前。', same, tail, filler, same, tail);
    expectAt(u, pick(u, same, 0), 0);
    expectAt(u, pick(u, same, 1), 1);
  });

  // 以前の不具合（F70 で直した）：文脈まで同じ文は、最初の箇所が選ばれていた（`bestHit` は、点が同じなら、先に見つけたほうを返し、`findQuote` は blockId・blockHash を見なかった）。
  // いまは、同点なら決めず（null）、呼ぶ側が渡す `prefer`（描いたブロックが、付けたときと同じか）が 1 つに決めるときだけ、そこ。
  test('前後の文脈まで同じ文：2 番目に付けても、同じ版で、1 番目を塗らない', () => {
    const a = pick(twin, same, 1);
    expect(a.prefix).toBe(pick(twin, same, 0).prefix);
    expect(a.suffix).toBe(pick(twin, same, 0).suffix);
    const hit = findQuote(twin, a);
    // 付けた箇所（2 番目）か、見つからない（null）のどちらか。1 番目へ付くのは、別の箇所を奪っている
    if (hit) expect(hit.start).toBe(occurrences(twin, same)[1]);
  });

  test('前後の文脈まで同じ文：さらに同じ文が足された版でも、別の箇所を塗らない', () => {
    const a = pick(twin, same, 1);
    const v2 = join(twin, filler, same, tail);
    const hit = findQuote(v2, a);
    if (hit) expect(hit.start).toBe(occurrences(v2, same)[1]);
  });
});

describe('(c) 3 回以上・隣り合う・入れ子・ブロックをまたぐ', () => {
  test('隣り合う同じ語句（区切りなし）：真ん中を選んでも、そこ', () => {
    const t = `前置き。\nはいはいはい。\n後書き。`;
    expectAt(t, pick(t, 'はい', 1), 1);
    expectAt(t, pick(t, 'はい', 2), 2);
  });

  test('重なって数えられる語句（ああああ の「ああ」）：選んだ位置が、1 つに決まる', () => {
    const t = `前置き。\nああああ。\n後書き。`;
    // 「ああ」は、0・1・2 の位置にある（重なる）。付けた位置の文脈は、それぞれ違う
    for (const n of [0, 1, 2]) expectAt(t, pick(t, 'ああ', n), n);
  });

  test('3 回以上の同じ語句：中の 1 つに付けて、前後に同じ語句が足されても、そこ', () => {
    const t = join(
      'A 社の件。',
      '確認します。',
      'B 社の件。',
      '確認します。',
      'C 社の件。',
      '確認します。',
      'D 社の件。',
      '確認します。',
    );
    const a = pick(t, '確認します。', 2);
    expectAt(join('0 社の件。', '確認します。', t, 'E 社の件。', '確認します。'), a, 3);
  });

  test('入れ子の語句（「猫」と「黒猫」）：別々のコメントが、それぞれの箇所に付く', () => {
    const t = join('黒猫が鳴きます。', 'そのあと猫が来ます。', '黒猫は、また鳴きます。');
    const cat = pick(t, '猫', 1); // 「そのあと猫」
    const black = pick(t, '黒猫', 1);
    const v2 = join('白猫もいます。', t);
    expectAt(v2, cat, 2);
    expectAt(v2, black, 1);
  });

  test('ブロックをまたぐ語句：段落の境目をまたぐ並びが 2 つあっても、付けた箇所', () => {
    // 画面の本文の文字は、段落を改行でつなぐ：「…です。」+ 改行 +「次は…」
    const t = join(
      '手順は以上です。',
      '次は確認です。',
      '補足があります。',
      '手順は以上です。',
      '次は確認です。',
      'おわり。',
    );
    const quote = '以上です。\n次は確認';
    const a = pick(t, quote, 1);
    expectAt(t, a, 1);
    expectAt(join('導入。', t), a, 1);
  });
});

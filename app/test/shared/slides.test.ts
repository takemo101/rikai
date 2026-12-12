// スライドモード（F73）の契約（`shared/slides.ts`）：位置の計算（前／次のスライド・端）・`locateSlide`・`slideStatus`・ラベル・`slideOfOffset`。敵意のある入力を含む。
import { describe, expect, test } from 'vitest';
import {
  LABELS,
  labelOfText,
  locateSlide,
  nextSlide,
  prevSlide,
  SLIDE_BODY_MAX,
  type SlideThreadLike,
  slideBodyTexts,
  slideOfOffset,
  slideStatus,
  titleNear,
} from '../../src/shared/slides';
import { QUICK_LABELS } from '../../src/web/panel/logic';

describe('nextSlide：▶', () => {
  test('次のスライドの番号（段階では止まらない）', () => {
    expect(nextSlide(4, 0)).toBe(1);
    expect(nextSlide(4, 1)).toBe(2);
    expect(nextSlide(4, 2)).toBe(3);
  });
  test('最後のスライドでは null（何もしない）', () => {
    expect(nextSlide(4, 3)).toBeNull();
    expect(nextSlide(1, 0)).toBeNull();
  });
  test('範囲外・小数・NaN・Infinity・負・文字・巨大な cur は null', () => {
    for (const cur of [-1, 4, 5, 1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e12, -1e12])
      expect(nextSlide(4, cur)).toBeNull();
    for (const cur of ['1', null, undefined, {}, [], true] as unknown[]) expect(nextSlide(4, cur as number)).toBeNull();
  });
  test('枚数が 0・負・小数・NaN のときは null', () => {
    for (const count of [0, -1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY]) expect(nextSlide(count, 0)).toBeNull();
  });
});

describe('prevSlide：◀', () => {
  test('前のスライドの番号（段階では止まらない）', () => {
    expect(prevSlide(4, 3)).toBe(2);
    expect(prevSlide(4, 2)).toBe(1);
    expect(prevSlide(4, 1)).toBe(0);
  });
  test('最初のスライドでは null（何もしない）', () => {
    expect(prevSlide(4, 0)).toBeNull();
    expect(prevSlide(1, 0)).toBeNull();
  });
  test('範囲外・小数・NaN・Infinity・負・文字・巨大な cur は null', () => {
    for (const cur of [-1, 4, 5, 1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e12, -1e12])
      expect(prevSlide(4, cur)).toBeNull();
    for (const cur of ['1', null, undefined, {}, [], true] as unknown[]) expect(prevSlide(4, cur as number)).toBeNull();
  });
  test('枚数が 0・負・小数・NaN のときは null', () => {
    for (const count of [0, -1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY]) expect(prevSlide(count, 0)).toBeNull();
  });
});

describe('nextSlide・prevSlide：端から端まで', () => {
  test('▶ を繰り返すと、全部のスライドを 1 枚ずつ通って止まる。◀ で、同じ道を戻る', () => {
    const seen = [0];
    for (let n = nextSlide(5, 0); n !== null; n = nextSlide(5, seen.at(-1) as number)) seen.push(n);
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    const back = [4];
    for (let n = prevSlide(5, 4); n !== null; n = prevSlide(5, back.at(-1) as number)) back.push(n);
    expect(back).toEqual([4, 3, 2, 1, 0]);
  });
});

describe('slideOfOffset：文字の位置 → スライド', () => {
  const doc = {
    blocks: [
      { s: 0, e: 5, slide: -1 }, // 見出し（スライドの外）
      { s: 6, e: 20, slide: 0 },
      { s: 21, e: 40, slide: 1 }, // 外側
      { s: 25, e: 30, slide: 1 }, // 入れ子（同じスライド）
      { s: 41, e: 50, slide: 2 },
    ],
  };
  test('位置を含む、いちばん内側のブロックのスライド', () => {
    expect(slideOfOffset(doc, 3)).toBe(-1);
    expect(slideOfOffset(doc, 6)).toBe(0);
    expect(slideOfOffset(doc, 19)).toBe(0);
    expect(slideOfOffset(doc, 22)).toBe(1);
    expect(slideOfOffset(doc, 27)).toBe(1);
    expect(slideOfOffset(doc, 35)).toBe(1);
    expect(slideOfOffset(doc, 45)).toBe(2);
  });
  test('ブロックの外（区切り・末尾の先・負）・非 deck の文書・NaN は −1', () => {
    expect(slideOfOffset(doc, 20)).toBe(-1);
    expect(slideOfOffset(doc, 50)).toBe(-1);
    expect(slideOfOffset(doc, 1e9)).toBe(-1);
    expect(slideOfOffset(doc, -1)).toBe(-1);
    expect(slideOfOffset(doc, Number.NaN)).toBe(-1);
    expect(slideOfOffset({ blocks: [{ s: 0, e: 10 }] }, 3)).toBe(-1);
    expect(slideOfOffset({ blocks: [] }, 0)).toBe(-1);
  });
});

describe('locateSlide：版を進めたあとの、スライド全体のコメントの位置', () => {
  const v2 = [
    { id: 'intro', title: 'はじめに' },
    { id: 'token', title: 'トークンとは何か' },
    { id: 'flow', title: '認可の流れ' },
  ];
  test('① id が、ちょうど 1 つ一致 → found（並べ替え・題の変更があっても、id で決まる）', () => {
    expect(locateSlide({ id: 'flow', n: 1, title: '古い題' }, v2)).toEqual({
      state: 'found',
      index: 2,
      candidates: [],
    });
    expect(locateSlide({ id: 'intro' }, v2).index).toBe(0);
  });
  test('② id がなく、題が、ちょうど 1 つ一致 → moved（前後の空白・大文字小文字を無視）', () => {
    expect(locateSlide({ id: 'a-x1', n: 9, title: '  認可の流れ  ' }, v2)).toEqual({
      state: 'moved',
      index: 2,
      candidates: [],
    });
    expect(locateSlide({ id: 'a-x1', title: 'HELLO' }, [{ id: 'h', title: 'hello' }])).toMatchObject({
      state: 'moved',
      index: 0,
    });
  });
  test('題が 2 つ以上のスライドに一致するときは、決めない（moved にしない）', () => {
    const dup = [
      { id: 'a', title: '同じ題' },
      { id: 'b', title: '同じ題' },
    ];
    const loc = locateSlide({ id: 'gone', title: '同じ題' }, dup);
    expect(loc.state).toBe('review');
    expect(loc.candidates).toEqual([0, 1]);
  });
  test('③ 題が近い（Dice 0.6 以上）→ review：候補は近い順に 3 つまで・n の位置が候補にあればそれを選ぶ', () => {
    const loc = locateSlide({ id: 'gone', n: 2, title: 'トークンとはなにか' }, v2);
    expect(loc.state).toBe('review');
    expect(loc.index).toBe(1);
    expect(loc.candidates).toEqual([1]);
    const many = ['認可の流れ図', '認可の流れ', '認可の流れ表', '認可の流れ表現', '無関係'].map((title, i) => ({
      id: `s${i}`,
      title,
    }));
    const m = locateSlide({ id: 'gone', title: '認可の流れ' }, many);
    expect(m.state).toBe('moved'); // 題が 1 つだけ完全一致
    const m2 = locateSlide({ id: 'gone', title: '認可の流れ。' }, many);
    expect(m2.state).toBe('review');
    expect(m2.candidates.length).toBe(3);
    expect(m2.candidates).not.toContain(4);
  });
  test('題が少し似ているだけ（Dice 0.6 未満）では、review にしない・0.6 以上は review', () => {
    expect(locateSlide({ id: 'gone', title: 'abcd' }, [{ id: 'x', title: 'abxd' }])).toEqual({
      state: 'orphan',
      index: -1,
      candidates: [],
    });
    expect(locateSlide({ id: 'gone', title: 'abcde' }, [{ id: 'x', title: 'abcdx' }]).state).toBe('review');
  });
  test('候補は、題の近い順（同点は、前のスライドが先）・n の位置のスライドが候補にあれば、それを選ぶ', () => {
    const list = ['認可の流れ表現', '認可の流れ図', '認可の流れ', '認可の流れ表', '無関係'].map((title, i) => ({
      id: `s${i}`,
      title,
    }));
    const ref = { id: 'gone', title: '認可の流れ。' };
    const loc = locateSlide(ref, list);
    const near = (i: number) => titleNear(ref.title, list[i]?.title ?? '');
    expect(loc.state).toBe('review');
    expect(loc.candidates.length).toBe(3);
    for (let k = 1; k < loc.candidates.length; k++)
      expect(near(loc.candidates[k - 1] as number)).toBeGreaterThanOrEqual(near(loc.candidates[k] as number));
    expect(loc.index).toBe(loc.candidates[0]);
    const second = loc.candidates[1] as number;
    expect(locateSlide({ ...ref, n: second + 1 }, list).index).toBe(second);
    expect(locateSlide({ ...ref, n: 5 }, list).index).toBe(loc.candidates[0]); // n の位置が候補にない
  });
  test('④ どれにも近くない・題がない → orphan', () => {
    expect(locateSlide({ id: 'gone', n: 1, title: 'まったく別の話題' }, v2)).toEqual({
      state: 'orphan',
      index: -1,
      candidates: [],
    });
    expect(locateSlide({ id: 'gone', n: 2 }, v2).state).toBe('orphan');
    expect(locateSlide({ id: 'gone', title: 'x' }, [])).toEqual({ state: 'orphan', index: -1, candidates: [] });
  });
  test('id が重複（枠が壊れた一覧）→ found にしない', () => {
    const dup = [
      { id: 'a', title: 'A' },
      { id: 'a', title: 'B' },
    ];
    expect(locateSlide({ id: 'a' }, dup).state).toBe('orphan');
  });
  test('敵意のある ref（題が文字列でない・n が小数・NaN）で、例外にならない', () => {
    expect(locateSlide({ id: 'gone', title: 5, n: 1.5 } as never, v2).state).toBe('orphan');
    expect(locateSlide({ id: 'gone', title: '認可の流れ', n: Number.NaN }, v2).state).toBe('moved');
    expect(locateSlide({ id: '__proto__' }, v2).state).toBe('orphan');
  });
  test('titleNear：同じ=1・空=0・1 文字は同じときだけ・大文字小文字と空白の違いは無視', () => {
    expect(titleNear('abc', 'abc')).toBe(1);
    expect(titleNear('', 'abc')).toBe(0);
    expect(titleNear('a', 'b')).toBe(0);
    expect(titleNear('a', 'a')).toBe(1);
    expect(titleNear('abcd', 'abxd')).toBeCloseTo(1 / 3);
    expect(titleNear('ABC', 'abc')).toBe(1);
    expect(titleNear('  Hello \n World ', 'hello world')).toBe(1);
  });
});

describe('ラベルと理解の状態', () => {
  const t = (over: Partial<SlideThreadLike> & { text?: string } = {}): SlideThreadLike => ({
    resolved: false,
    origin: 'user',
    messages: [{ author: 'user', text: over.text ?? LABELS[0].text }],
    ...over,
  });
  test('ラベルは 4 つ・文は重ならない・F62 のクイックラベル（例で・深掘りして）と、同じ文', () => {
    expect(LABELS.map((l) => l.label)).toEqual(['わからない', '例がほしい', 'もっと詳しく', '飛ばしてよい']);
    expect(new Set(LABELS.map((l) => l.text)).size).toBe(4);
    expect(LABELS.find((l) => l.id === 'example')?.text).toBe(QUICK_LABELS.find((q) => q.label === '例で')?.text);
    expect(LABELS.find((l) => l.id === 'deeper')?.text).toBe(QUICK_LABELS.find((q) => q.label === '深掘りして')?.text);
  });
  test('labelOfText：全体が一致したときだけ', () => {
    expect(labelOfText(LABELS[1].text)).toBe('example');
    expect(labelOfText(`${LABELS[1].text}。`)).toBeNull();
    expect(labelOfText(` ${LABELS[1].text}`)).toBeNull();
    expect(labelOfText(undefined)).toBeNull();
    expect(labelOfText('')).toBeNull();
  });
  test('slideStatus の優先順：confused ＞ open ＞ done ＞ none', () => {
    expect(slideStatus([])).toBe('none');
    expect(slideStatus([t({ text: 'ふつうのコメント' })])).toBe('open');
    expect(slideStatus([t({ resolved: true })])).toBe('done');
    expect(slideStatus([t({ resolved: true }), t({ resolved: true, text: 'x' })])).toBe('done');
    expect(slideStatus([t({ text: 'x' }), t()])).toBe('confused');
    expect(slideStatus([t({ resolved: true }), t({ text: 'x' })])).toBe('open');
  });
  test('slideStatus：解決した「わからない」は、わからないではない・AI が返信しても、解決するまで、わからない・AI 起点は数えない', () => {
    expect(slideStatus([t({ resolved: true }), t({ resolved: true })])).toBe('done');
    expect(
      slideStatus([
        t({
          messages: [
            { author: 'user', text: LABELS[0].text },
            { author: 'ai', text: '説明します' },
          ],
        }),
      ]),
    ).toBe('confused');
    expect(slideStatus([t({ origin: 'ai' })])).toBe('open');
    expect(slideStatus([t({ text: LABELS[1].text })])).toBe('open'); // 「例がほしい」は、わからないではない
  });
});

describe('slideBodyTexts（PowerPoint の代替テキストの本文）', () => {
  // text: "表紙 はじめに 解説:ここは補足 二枚目 本文2"（ブロックは、スライドごとの範囲）
  const text = '表紙\n はじめに\n解説:ここは補足\n二枚目\n本文2';
  const at = (t: string): [number, number] => [text.indexOf(t), text.indexOf(t) + t.length];
  const blk = (t: string, slide: number | undefined) => {
    const [s, e] = at(t);
    return { s, e, slide };
  };
  const doc = (blocks: ReturnType<typeof blk>[]) => ({ text, blocks });

  test('スライドに属するブロックの、最初の始まり〜最後の終わり。空白は 1 つ・解説の文字は除く・ブロックのないスライドは空', () => {
    const d = doc([blk('表紙', 0), blk('はじめに', 0), blk('解説:ここは補足', 0), blk('二枚目', 1), blk('本文2', 1)]);
    expect(slideBodyTexts(d, [{ note: '解説:ここは補足' }, { note: '' }, { note: '' }])).toEqual([
      '表紙 はじめに',
      '二枚目 本文2',
      '',
    ]);
  });

  test('解説（note）の前後・途中の空白が違っても、同じ文字として本文から除く（空白は 1 つに整えて比べる）', () => {
    const d = doc([blk('表紙', 0), blk('解説:ここは補足', 0)]);
    expect(slideBodyTexts(d, [{ note: ' 解説:ここは補足\n' }])).toEqual(['表紙 はじめに']);
  });

  test('入れ子（外側と内側のブロック）を二重に数えない。スライドの外（−1・undefined）・範囲外の番号は、無視する', () => {
    const d = doc([
      { s: 0, e: text.length, slide: 0 }, // 外側が全体を含んでいても…
      blk('二枚目', -1),
      blk('本文2', undefined),
      blk('二枚目', 5),
    ]);
    expect(slideBodyTexts(d, [{ note: '' }])).toEqual([text.replace(/\s+/g, ' ').trim()]);
  });

  test(`${SLIDE_BODY_MAX} 字まで。切れ目が絵文字の途中なら、その 1 字を落とす`, () => {
    const long = `${'a'.repeat(SLIDE_BODY_MAX - 1)}😀😀`;
    const out = slideBodyTexts({ text: long, blocks: [{ s: 0, e: long.length, slide: 0 }] }, [{ note: '' }]);
    expect(out[0]).toBe('a'.repeat(SLIDE_BODY_MAX - 1));
    const plain = 'b'.repeat(1000);
    expect(slideBodyTexts({ text: plain, blocks: [{ s: 0, e: 1000, slide: 0 }] }, [{ note: '' }])[0]).toHaveLength(
      SLIDE_BODY_MAX,
    );
  });
});

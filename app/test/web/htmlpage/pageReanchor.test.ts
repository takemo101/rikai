// @vitest-environment jsdom
// 完全な HTML のページ：版を進めたあとの、コメントの位置づけ（S5b：`htmlpage/pageReanchor.ts`・`pageModel.ts` の `layoutFrameThreads`）と、目次の見出し（`htmlpage/pageOutline.ts`・`layout/outlineHeadings.ts` の `sectionCountsAt`）の、純粋な部分。
// 枠・DOM は使わない（`test/support/page-frame.ts` の `pageDoc` が、検査に通した文字の索引を作る）。
import { describe, expect, test } from 'vitest';
import { blockIndexAt } from '../../../src/shared/htmlpage-bridge';
import type { Anchor } from '../../../src/shared/types';
import { blockInfos, layoutFrameThreads, locateTargetsOf } from '../../../src/web/htmlpage/pageModel';
import { headingTargets, outlineHeadingsOf } from '../../../src/web/htmlpage/pageOutline';
import { anchorOfRange, elementSpot, stableSel } from '../../../src/web/htmlpage/pageReanchor';
import { sectionCounts, sectionCountsAt } from '../../../src/web/layout/outlineHeadings';
import { pageDoc } from '../../support/page-frame';
import { thread } from '../helpers';

const blank = {
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
};

describe('elementSpot：要素のコメントの探し直し', () => {
  const doc = pageDoc([
    { text: '注文 API の認証', heading: 1 },
    { text: 'トークンを検証してから、ハンドラーに渡す。', hash: 'hbody' },
    { text: '失敗したら 401 を返す。' },
  ]);
  const infos = blockInfos(doc);

  test('同じ内容のブロックがあれば、そのブロック（approx なし）。`sel` は、枠に渡す手がかりとして添える', () => {
    const r = elementSpot(doc, infos, { ...blank, blockId: 'f9', blockHash: 'hbody', blockTag: 'p', sel: 'p#body' });
    expect(r).toEqual({
      spot: { shape: 'block', id: 'f1', sel: 'p#body', s: doc.blocks[1]?.s },
      approx: null,
    });
  });

  test('内容が少し変わった（ハッシュが違う）：近い内容のブロック（approx: similar）', () => {
    const r = elementSpot(doc, infos, {
      ...blank,
      blockId: 'f7',
      blockHash: 'old',
      blockTag: 'p',
      blockText: 'トークンを検証してから、ハンドラーへ渡す。',
    });
    expect(r.spot).toMatchObject({ shape: 'block', id: 'f1' });
    expect(r.approx).toBe('similar');
  });

  test('ブロックが見つからなくても、`sel` の最後が `id` を持てば、枠に探させる（probe）。並びは、付けたときのブロックの番号が、この版にあればその位置', () => {
    const a = {
      ...blank,
      blockId: 'f2',
      blockHash: 'gone',
      blockTag: 'section',
      blockText: '全く違う',
      sel: 'section#flow',
    };
    const r = elementSpot(doc, infos, a);
    expect(r.spot).toEqual({
      shape: 'block',
      id: '',
      sel: 'section#flow',
      probe: true,
      s: doc.blocks[2]?.s,
    });
    expect(r.approx).toBeNull();
    // 番号が、この版にもない：文書の終わり
    expect(elementSpot(doc, infos, { ...a, blockId: 'f40' }).spot).toMatchObject({ probe: true, s: doc.text.length });
  });

  test('`id` のない `sel`（`div.card:nth-of-type(2)`）は、別の要素にも当たりうる：見つからなければ、位置なし', () => {
    const a = {
      ...blank,
      blockId: 'f40',
      blockHash: 'gone',
      blockTag: 'div',
      blockText: '全く違う',
      sel: 'main > div.card:nth-of-type(2)',
    };
    expect(elementSpot(doc, infos, a)).toEqual({ spot: null, approx: null });
    expect(elementSpot(doc, infos, { ...a, sel: undefined })).toEqual({ spot: null, approx: null });
  });

  test('`blockTag` は、**ブロックの**種類（要素を選んだとき、選んだ要素は `text`・ブロックは `svg`）：`sel` の要素の種類と照らさない。枠へ送る目標に `tag` を入れない（入れると、枠が `sel` を捨て、ブロック全体に付く）', () => {
    const d = pageDoc([{ text: '図', tag: 'svg', hash: 'svgh' }]);
    const a = {
      ...blank,
      blockId: 'f0',
      blockHash: 'svgh',
      blockTag: 'svg',
      sel: '#flow-diagram svg text:nth-of-type(3)',
    };
    const layout = layoutFrameThreads(d, [thread({ id: 't1', anchor: a, messages: [] })], 1);
    expect(locateTargetsOf(d, layout, null, 10)).toEqual([
      { tid: 't1', k: 'blk', id: 'f0', sel: '#flow-diagram svg text:nth-of-type(3)' },
    ]);
  });

  test('stableSel：最後の要素だけを見る（祖先に `#` があっても、要素自身が `id` を持たなければ、安定でない）', () => {
    expect(stableSel('section#flow')).toBe(true);
    expect(stableSel('main#m > section#flow > figure#d')).toBe(true);
    expect(stableSel('section#flow > p:nth-of-type(2)')).toBe(false);
    expect(stableSel('div.card')).toBe(false);
  });
});

describe('layoutFrameThreads：版を進めたあと（moved・review・orphan・要素）', () => {
  const quoteOf = (quote: string, prefix = '', suffix = ''): Anchor => ({ ...blank, quote, prefix, suffix });
  const th = (id: string, anchor: Anchor, version = 1) => thread({ id, version, anchor, messages: [] });

  test('文：そのまま見つかる／少し直した（review：候補を持つ）／消した（orphan）。Markdown と同じ関数・同じ値', () => {
    const doc = pageDoc([
      '認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。',
      '不正なトークンは、ここで止まり、ハンドラーまで届かない。',
    ]);
    const { spots, follow } = layoutFrameThreads(
      doc,
      [
        th('t1', quoteOf('ヘッダーのトークンを検証してから')),
        th('t2', quoteOf('ここで止まり、ハンドラーに届かない。')),
        th('t3', quoteOf('この文は、新しい版には、まったくありません。')),
      ],
      2,
    );
    expect(spots.get('t1')).toMatchObject({ shape: 'text' });
    expect(follow.has('t1')).toBe(false);
    // 近い文：自動で付け替える（moved）か、候補を出す（review）：どちらでも、「見つかる」か「候補がある」
    const f2 = follow.get('t2');
    expect(['moved', 'review']).toContain(f2?.state);
    if (f2?.state === 'review') {
      expect(spots.get('t2')).toBeNull();
      expect(f2.candidates[0]?.text).toContain('止まり');
    } else expect(spots.get('t2')).toMatchObject({ shape: 'text' });
    expect(follow.get('t3')?.state).toBe('orphan');
    expect(spots.get('t3')).toBeNull();
  });

  test('要素：`id` を変えず内容を直し、前のブロックが増えて番号がずれても、`sel` が `id` を持てば、位置を持つ（probe）。持たなければ、位置なし', () => {
    const doc = pageDoc(['新しい見出し', '前に足した段落', '全く別の内容になった節の文章。']);
    const el = (sel: string) => ({
      ...blank,
      blockId: 'f1',
      blockHash: 'old',
      blockTag: 'section',
      blockText: '古い内容の節の本文',
      sel,
    });
    const { spots, approx } = layoutFrameThreads(doc, [th('t1', el('section#flow')), th('t2', el('div.card'))], 2);
    expect(spots.get('t1')).toMatchObject({ shape: 'block', id: '', sel: 'section#flow', probe: true });
    expect(spots.get('t2')).toBeNull();
    expect(approx.size).toBe(0);
    // 枠へ送る目標：probe は、`id` が空・`sel` を持つ
    expect(locateTargetsOf(doc, layoutFrameThreads(doc, [th('t1', el('section#flow'))], 2), null, 100)).toEqual([
      { tid: 't1', k: 'blk', id: '', sel: 'section#flow' },
    ]);
  });

  test('要素：`blockHash` が同じなら、`id`（番号）が変わっても、そのブロック（locateBlock）', () => {
    const doc = pageDoc(['追加した見出し', { text: '残った段落', hash: 'keep' }]);
    const { spots } = layoutFrameThreads(
      doc,
      [th('t1', { ...blank, blockId: 'f0', blockHash: 'keep', blockTag: 'p', blockText: '残った段落' })],
      2,
    );
    expect(spots.get('t1')).toMatchObject({ shape: 'block', id: 'f1' });
  });

  test('これより新しい版で付けたコメントは、位置なし', () => {
    const doc = pageDoc(['本文です。']);
    expect(layoutFrameThreads(doc, [th('t1', quoteOf('本文です。'), 3)], 2).spots.get('t1')).toBeNull();
  });
});

describe('anchorOfRange：候補を、付け直し先の文のアンカーにする', () => {
  const doc = pageDoc([
    { text: '前の段落です。', hash: 'a' },
    { text: '  近い文を、ここに付ける。  ', hash: 'b' },
  ]);
  const blockAt = (d: typeof doc, c: number) => d.blocks[blockIndexAt(d, c)];

  test('前後の空白を除く・始まりのブロックの id・hash・前後の文脈', () => {
    const at = doc.text.indexOf('  近い文');
    const a = anchorOfRange(doc, at, at + 20, blockAt);
    expect(a).toMatchObject({
      quote: '近い文を、ここに付ける。',
      blockId: 'f1',
      blockHash: 'b',
      blockTag: '',
      blockText: '',
      label: '',
    });
    expect(a?.prefix.endsWith('\n  ')).toBe(true);
    expect(a?.prefix.length).toBeLessThanOrEqual(32);
  });

  test('空・空白だけの範囲は null。引用は 2000 字まで。範囲外は、端に収める', () => {
    expect(anchorOfRange(doc, 3, 3, blockAt)).toBeNull();
    expect(anchorOfRange(pageDoc(['   ']), 0, 3, blockAt)).toBeNull();
    const long = pageDoc(['あ'.repeat(5000)]);
    expect(anchorOfRange(long, 0, 5000, blockAt)?.quote.length).toBe(2000);
    expect(anchorOfRange(doc, -5, 9999, blockAt)?.quote).toContain('近い文');
  });
});

describe('目次の見出し（枠の中）', () => {
  test('見出しの矩形を求める目標：見出しの始まりに、同じ始まりのブロックがあれば、そのブロック（要素の矩形）。文字のない見出しは出さない。`tid` は `h<見出しの添字>`', () => {
    const doc = pageDoc([
      { text: '前置き', hash: 'x' },
      { text: '第 1 節', heading: 2 },
      { text: '', heading: 2, hash: 'e' },
      { text: '第 2 節', heading: 3 },
    ]);
    expect(headingTargets(doc)).toEqual([
      { tid: 'h0', k: 'blk', id: 'f1' },
      { tid: 'h2', k: 'blk', id: 'f3' },
    ]);
  });

  test('ブロックが始まらない見出し：文字の範囲（見える形の位置を、生の位置にする：見えない文字があっても、見出しの文字を指す）', () => {
    const zw = '\u200B';
    const raw = `前${zw}置き\n第 1 節`;
    const doc = pageDoc(['x'], {
      text: raw,
      blocks: [{ id: 'f0', hash: 'a', tag: 'p', label: '', s: 0, e: 4 }],
      headings: [{ level: 2, text: '第 1 節', s: 5 }],
    });
    const [t] = headingTargets(doc);
    expect(t?.k).toBe('text');
    if (t?.k === 'text') expect(doc.raw.slice(t.s, t.e)).toBe('第 1 節');
  });

  test('目次の見出し：文字のない見出しは出さない。`top()` は、添字で測る（測れなければ NaN）', () => {
    const doc = pageDoc([
      { text: '章', heading: 1 },
      { text: '', heading: 2, hash: 'e' },
      { text: '節', heading: 2 },
    ]);
    const tops = new Map([[2, 120]]);
    const hs = outlineHeadingsOf(
      doc,
      (i) => tops.get(i) ?? Number.NaN,
      () => false,
      () => false,
    );
    expect(hs.map((h) => [h.level, h.text])).toEqual([
      [1, '章'],
      [2, '節'],
    ]);
    expect(hs[0]?.top()).toBeNaN();
    expect(hs[1]?.top()).toBe(120);
    expect(hs[1]?.at).toBe(doc.headings[2]?.s);
  });

  test('見出しが 300（橋の上限）：目標も 300。巨大な数でも、固まらない', () => {
    const doc = pageDoc(Array.from({ length: 300 }, (_, i) => ({ text: `節 ${i}`, heading: 2 as const })));
    expect(headingTargets(doc)).toHaveLength(300);
    const items = Array.from({ length: 2000 }, (_, i) => ({ id: `t${i}`, at: i * 3, yours: false }));
    const t0 = performance.now();
    const counts = sectionCountsAt(
      doc.headings.map((h) => ({ at: h.s, level: h.level })),
      items,
    );
    expect(performance.now() - t0).toBeLessThan(500);
    expect(counts.reduce((n, c) => n + c.ids.length, 0)).toBeGreaterThan(0);
  });
});

describe('sectionCountsAt：節ごとのコメント（文字の索引の位置で）', () => {
  const hs = [
    { at: 0, level: 1 },
    { at: 100, level: 2 },
    { at: 200, level: 3 },
    { at: 300, level: 2 },
  ];
  test('コメントは、位置以下で最大の見出しの節と、それを含む上の階層の節に入る。最初の見出しより前は、どの節にも入らない', () => {
    const c = sectionCountsAt(hs, [
      { id: 'a', at: 150, yours: true },
      { id: 'b', at: 250, yours: false },
      { id: 'c', at: 320, yours: false },
    ]);
    expect(c.map((x) => x.ids)).toEqual([['a', 'b', 'c'], ['a', 'b'], ['b'], ['c']]);
    expect(c.map((x) => x.yoursIds)).toEqual([['a'], ['a'], [], []]);
    const before = sectionCountsAt([{ at: 50, level: 2 }], [{ id: 'x', at: 10, yours: false }]);
    expect(before[0]?.ids).toEqual([]);
  });

  test('見出しの始まりの位置のコメントは、その見出しの節。同じ位置は、渡された順。渡された順に関わらず、本文の順に並ぶ', () => {
    const c = sectionCountsAt(hs, [
      { id: 'late', at: 130, yours: false },
      { id: 'on', at: 100, yours: false },
      { id: 'on2', at: 100, yours: false },
    ]);
    expect(c[1]?.ids).toEqual(['on', 'on2', 'late']);
  });

  test('本文（DOM）の `sectionCounts` と、同じ規則（同じ並びを、要素と位置で数えた結果が、一致する）', () => {
    document.body.innerHTML =
      '<h1 id="a">題</h1><p id="p0">導入</p><h2 id="b">節</h2><p id="p1">本文</p><h3 id="c">小</h3><p id="p2">小本文</p><h2 id="d">次</h2><p id="p3">末</p>';
    const el = (id: string) => document.getElementById(id) as HTMLElement;
    const hEls = ['a', 'b', 'c', 'd'].map((id, i) => ({ el: el(id), level: [1, 2, 3, 2][i] as number }));
    const items = [
      { id: 'x', el: el('p0'), at: 5, yours: false },
      { id: 'y', el: el('p1'), at: 15, yours: true },
      { id: 'z', el: el('p3'), at: 35, yours: false },
      { id: 'w', el: el('c'), at: 20, yours: false },
    ];
    const hAt = [0, 10, 20, 30].map((at, i) => ({ at, level: [1, 2, 3, 2][i] as number }));
    expect(sectionCountsAt(hAt, items)).toEqual(sectionCounts(hEls, items));
  });
});

// @vitest-environment jsdom
// スライド表示（F73）のコメントの位置づけ（`htmlpage/pageModel.ts` の `layoutFrameThreads` に、スライドの一覧を渡したとき）：
// ・文・要素のコメントの「いまのスライド」は、**位置から導く**（並べ替えで付いてくる：保存した `slide` ではない）
// ・スライド全体を指すもの（ラベル・確認問題）は、`locateSlide`（id → 題 → 近い題）で探す：found・moved（自動）・review（候補・付けない）・orphan
// ・位置が決まらない文・要素のコメントだけ、保存した `slide` の手がかりで、スライドに結ぶ
// ・スライド全体を指すものは、枠へ測らせない（`locateTargetsOf`・`zonesOf` に出ない）・`locsOf` は、`shape: 'slide'`・矩形なし・番号なし
import { describe, expect, test } from 'vitest';
import type { Anchor, SlideRef } from '../../../src/shared/types';
import {
  isSlideAnchor,
  layoutFrameThreads,
  locateTargetsOf,
  locsOf,
  zonesOf,
} from '../../../src/web/htmlpage/pageModel';
import { deckFixture } from '../../support/page-frame';
import { thread } from '../helpers';

const blank: Anchor = {
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
};
const slideAnchor = (slide: SlideRef, over: Partial<Anchor> = {}): Anchor => ({
  ...blank,
  blockTag: 'section',
  slide,
  ...over,
});
const quoteAnchor = (quote: string, slide?: SlideRef): Anchor => ({ ...blank, quote, ...(slide ? { slide } : {}) });

const fx = deckFixture([
  { id: 'intro', title: '全体像', blocks: ['不正なトークンは、ミドルウェアで止まる。'] },
  { id: 'token', title: 'トークンを検証する', blocks: ['署名と有効期限を確かめてから、通す。'] },
  { id: 'expired', title: '期限が切れたら', blocks: ['更新用の鍵で、取り直す。'] },
]);
const items = fx.slides.items;

describe('いまのスライド：位置から導く', () => {
  test('文のコメントは、その文があるスライド。保存した slide が古くても（並べ替え）、位置が正しい', () => {
    const t1 = thread({ id: 't1', anchor: quoteAnchor('更新用の鍵で、取り直す。', { id: 'token', n: 2 }) });
    const t2 = thread({ id: 't2', anchor: quoteAnchor('署名と有効期限を確かめてから、通す。') });
    const { slideOf } = layoutFrameThreads(fx.doc, [t1, t2], 1, items);
    expect(slideOf.get('t1')).toBe(2); // 保存した slide は token（2 枚目）だが、文は 3 枚目にある
    expect(slideOf.get('t2')).toBe(1);
  });

  test('slides を渡さない（通常の表示）：slideOf は空（これまでの結果と同じ）', () => {
    const t1 = thread({ id: 't1', anchor: quoteAnchor('更新用の鍵で、取り直す。') });
    const l = layoutFrameThreads(fx.doc, [t1], 1);
    expect(l.slideOf.size).toBe(0);
    expect(l.slideFollow.size).toBe(0);
  });

  test('位置が決まらない文（孤児）は、保存した slide の手がかりで、スライドに結ぶ。手がかりもなければ、どこにも結ばない', () => {
    const t1 = thread({ id: 't1', anchor: quoteAnchor('どこにもない文章です。', { id: 'expired', n: 3 }) });
    const t2 = thread({ id: 't2', anchor: quoteAnchor('どこにもない文章です。') });
    const l = layoutFrameThreads(fx.doc, [t1, t2], 1, items);
    expect(l.spots.get('t1')).toBeNull();
    expect(l.slideOf.get('t1')).toBe(2);
    expect(l.slideOf.has('t2')).toBe(false);
  });
});

describe('スライドの並べ替え：前後の文脈が、スライドの境をまたいでいても、文が付いてくる', () => {
  const A = 'ミドルウェアが、不正なトークンを止める。';
  const B = '署名と有効期限を確かめてから、通す。';
  const C = '更新用の鍵で、取り直す。';
  const v1 = deckFixture([{ blocks: [A] }, { blocks: [B] }, { blocks: [C] }]);
  const v2 = deckFixture([{ blocks: [C] }, { blocks: [A] }, { blocks: [B] }]);
  // 付けたときの前後の文脈：前の文は、1 つ前のスライドの文（ブロックの境の `\n` をまたぐ）
  const at = (quote: string, text: string) => {
    const i = v1.doc.text.indexOf(quote);
    return {
      ...quoteAnchor(quote),
      prefix: v1.doc.text.slice(Math.max(0, i - 32), i),
      suffix: v1.doc.text.slice(i + quote.length, i + quote.length + 32),
      blockText: text,
    };
  };

  test('3 枚目の文が、先頭へ移った：そのまま付く（exact）。いまのスライドは、先頭', () => {
    const t = thread({ id: 't1', anchor: at(C, C), version: 1 });
    expect(v1.doc.text.slice(v1.doc.text.indexOf(C) - 2, v1.doc.text.indexOf(C))).toContain('\n');
    const l = layoutFrameThreads(v2.doc, [t], 2, v2.slides.items);
    expect(l.spots.get('t1')).toMatchObject({ shape: 'text' });
    expect(l.slideOf.get('t1')).toBe(0);
    expect(l.follow.has('t1')).toBe(false);
  });

  test('通常の表示（slides なし）は、これまでどおり：文脈が違えば、付かない（変わらない）', () => {
    const t = thread({ id: 't1', anchor: at(C, C), version: 1 });
    expect(layoutFrameThreads(v2.doc, [t], 2).spots.get('t1')).toBeNull();
  });
});

describe('スライド全体を指すスレッド（ラベル・確認問題）', () => {
  test('id が一致：そのスライド（found）。spot は slide・フォローの知らせなし', () => {
    const t = thread({ id: 't1', anchor: slideAnchor({ id: 'expired', n: 3, title: '期限が切れたら' }) });
    const l = layoutFrameThreads(fx.doc, [t], 1, items);
    expect(l.spots.get('t1')).toEqual({ shape: 'slide', index: 2, s: fx.doc.blocks.find((b) => b.slide === 2)?.s });
    expect(l.slideOf.get('t1')).toBe(2);
    expect(l.slideFollow.size).toBe(0);
  });

  test('id が無いが、題が同じ 1 枚：自動で付け替える（moved）。付け替えた先を知らせる', () => {
    const t = thread({ id: 't1', anchor: slideAnchor({ id: 'old-id', n: 9, title: '期限が切れたら' }) });
    const l = layoutFrameThreads(fx.doc, [t], 1, items);
    expect(l.slideOf.get('t1')).toBe(2);
    expect(l.slideFollow.get('t1')).toEqual({
      state: 'moved',
      title: '期限が切れたら',
      candidates: [{ index: 2, title: '期限が切れたら' }],
    });
    expect(l.spots.get('t1')).toMatchObject({ shape: 'slide', index: 2 });
  });

  test('題が近いだけ：要確認（review）。付けない（位置なし）。候補を出す。「このスライド」の振り分けは、最有力の 1 枚', () => {
    const t = thread({ id: 't1', anchor: slideAnchor({ id: 'old-id', n: 3, title: 'トークンを検証' }) });
    const l = layoutFrameThreads(fx.doc, [t], 1, items);
    expect(l.spots.get('t1')).toBeNull();
    expect(l.slideFollow.get('t1')?.state).toBe('review');
    expect(l.slideFollow.get('t1')?.candidates.map((c) => c.index)).toContain(1);
    expect(l.slideOf.get('t1')).toBe(1);
  });

  test('何も近くない：見つからない（orphan）。どのスライドにも結ばない（「すべて」にだけ出る）', () => {
    const t = thread({ id: 't1', anchor: slideAnchor({ id: 'gone', n: 5, title: '全く別の話題' }) });
    const l = layoutFrameThreads(fx.doc, [t], 1, items);
    expect(l.spots.get('t1')).toBeNull();
    expect(l.slideOf.has('t1')).toBe(false);
    expect(l.slideFollow.get('t1')).toMatchObject({ state: 'orphan', candidates: [] });
  });

  test('スライド全体を指す位置の判定：slide だけを持つもの（文・要素・範囲・ブロックを持たない）', () => {
    expect(isSlideAnchor(slideAnchor({ id: 'a' }))).toBe(true);
    expect(isSlideAnchor(slideAnchor({ id: 'a' }, { quote: 'x' }))).toBe(false);
    expect(isSlideAnchor(slideAnchor({ id: 'a' }, { sel: 'p' }))).toBe(false);
    expect(isSlideAnchor(slideAnchor({ id: 'a' }, { blockId: 'f1' }))).toBe(false);
    expect(isSlideAnchor(slideAnchor({ id: 'a' }, { rect: { x: 0, y: 0, w: 1, h: 1 } }))).toBe(false);
    expect(isSlideAnchor(blank)).toBe(false);
  });

  test('枠に測らせない・押せる矩形にならない。位置は shape: slide・矩形なし・番号なし。並びは、そのスライドの先頭', () => {
    const t = thread({ id: 't1', anchor: slideAnchor({ id: 'token' }) });
    const q = thread({ id: 't2', anchor: quoteAnchor('署名と有効期限を確かめてから、通す。') });
    const layout = layoutFrameThreads(fx.doc, [t, q], 1, items);
    const targets = locateTargetsOf(fx.doc, layout, null, 100);
    expect(targets.map((x) => x.tid)).toEqual(['t2']);
    expect(zonesOf(layout, new Map([['t1', [{ x: 0, y: 0, w: 5, h: 5 }]]]), 100)).toEqual([]);
    const frame = { iframe: document.createElement('iframe') } as never;
    const { locs, nums } = locsOf(layout, [t, q], new Map([['t2', [{ x: 1, y: 2, w: 3, h: 4 }]]]), frame);
    expect(locs.get('t1')).toMatchObject({ kind: 'frame', shape: 'slide', rects: [] });
    expect(nums.has('t1')).toBe(false);
    expect(nums.get('t2')).toBe(1);
  });
});

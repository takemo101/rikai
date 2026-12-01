import { expect, test } from 'vitest';
import {
  byTitle,
  foldQuery,
  GROUP_LIMIT,
  groupOf,
  matchesTitle,
  PAGES_LIMIT,
  pagesToShow,
  visibleOf,
} from '../../../src/web/layout/topicGroups';

test('グループ：終了→終了・あなたの番と未送信→あなたの番・そのほか（読めない形式も）→進行中。終了は、あなたの番より先', () => {
  expect(groupOf({ closed: true }, { kind: 'closed' })).toBe('closed');
  expect(groupOf({ closed: true }, { kind: 'your-turn' })).toBe('closed'); // 終了した印が先
  expect(groupOf({}, { kind: 'your-turn' })).toBe('yours');
  expect(groupOf({}, { kind: 'unsent' })).toBe('yours');
  for (const kind of ['waiting-ai', 'open', 'done', 'empty'] as const)
    expect(groupOf({}, { kind }), kind).toBe('active');
  expect(groupOf({ unsupported: true }, null)).toBe('active');
});

test('並び：題の順（数は数として）。同じ題は slug の順。サーバーの順には、頼らない', () => {
  const items = [
    { slug: 'c', title: '資料 10' },
    { slug: 'b', title: '資料 2' },
    { slug: 'a2', title: 'あ' },
    { slug: 'a1', title: 'あ' },
    { slug: 'z', title: 'API' },
  ];
  expect([...items].sort(byTitle).map((t) => t.slug)).toEqual(['z', 'a1', 'a2', 'b', 'c']);
  expect(
    [...items]
      .reverse()
      .sort(byTitle)
      .map((t) => t.slug),
  ).toEqual(['z', 'a1', 'a2', 'b', 'c']);
});

test('絞り込み：全角半角・大文字小文字・空白・記号を無視。空の入力は、すべて一致。題に無ければ、一致しない', () => {
  expect(foldQuery(' Ａｐｉ・設計 ')).toBe('api設計');
  expect(matchesTitle('API 設計の基本', foldQuery('api設計'))).toBe(true);
  expect(matchesTitle('API 設計の基本', foldQuery('ＡＰＩ 設計'))).toBe(true);
  expect(matchesTitle('決済の流れ', foldQuery('api'))).toBe(false);
  expect(matchesTitle('決済の流れ', foldQuery('  '))).toBe(true);
  expect(matchesTitle('決済の流れ', '')).toBe(true);
});

test('見せる行：先頭から上限まで＋いまのトピック（元の順）。隠れるのが 1 件だけなら、隠さない。開けば、すべて。畳み（上限 0）は、いまのトピックだけ', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ slug: `t${i}` }));
  const cur = (slug: string | null) => (t: { slug: string }) => t.slug === slug;
  let v = visibleOf(items, 6, false, cur(null));
  expect(v.shown.map((t) => t.slug)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
  expect(v.hidden).toBe(6);
  v = visibleOf(items, 6, false, cur('t9')); // いまのトピックは、上限の外でも、元の順のまま見える
  expect(v.shown.map((t) => t.slug)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't9']);
  expect(v.hidden).toBe(5);
  expect(visibleOf(items, 6, true, cur(null))).toEqual({ shown: items, hidden: 0 });
  expect(visibleOf(items.slice(0, 7), 6, false, cur(null)).hidden).toBe(0); // 7 件：隠すのは 1 件だけ→隠さない
  expect(visibleOf(items.slice(0, 8), 6, false, cur(null)).hidden).toBe(2);
  expect(visibleOf(items, 0, false, cur('t3'))).toEqual({ shown: [{ slug: 't3' }], hidden: 11 });
  expect(visibleOf(items, 0, false, cur(null))).toEqual({ shown: [], hidden: 12 });
  expect(visibleOf(items.slice(0, 1), 0, false, cur(null)).hidden).toBe(1); // 畳みでは、1 件でも隠す（上限 0 は、畳みの印）
  expect(GROUP_LIMIT.yours).toBeGreaterThan(0);
});

test('ページの木：先頭の上限＋いまのページとその祖先（木を切らない）。開けば、すべて。隠れるのが 1 ページだけなら、すべて。循環しても止まる', () => {
  const parents: Record<string, string | null> = {
    a: null,
    a1: 'a',
    a1x: 'a1',
    a1y: 'a1',
    b: null,
    b1: 'b',
    b1x: 'b1',
    c: null,
    d: null,
    e: null,
  };
  const order = Object.keys(parents);
  const parentOf = (id: string) => parents[id] ?? null;
  const s = pagesToShow(order, parentOf, 'a', 4, false);
  expect([...s]).toEqual(['a', 'a1', 'a1x', 'a1y']);
  // 隠れた中にある、いまのページ：その祖先ごと、見える（親が隠れて、子だけが残らない）
  const deep = pagesToShow(order, parentOf, 'b1x', 4, false);
  expect([...deep].sort()).toEqual(['a', 'a1', 'a1x', 'a1y', 'b', 'b1', 'b1x']);
  expect(pagesToShow(order, parentOf, 'a', 4, true).size).toBe(order.length);
  expect(pagesToShow(order, parentOf, 'a', order.length - 1, false).size).toBe(order.length);
  const loop = pagesToShow(['x', 'y', 'z'], (id) => (id === 'x' ? 'y' : 'x'), 'x', 1, false);
  expect(loop.has('x')).toBe(true);
  expect(PAGES_LIMIT).toBe(8);
});

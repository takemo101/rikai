// 密度ストリップの、位置の割合・見えている範囲・色の種類・出す条件・キーボード移動（純粋な関数）。
import { expect, test } from 'vitest';
import {
  docRatio,
  HIT_HALF,
  hitExtents,
  orderTicks,
  STRIP_GAP,
  STRIP_ROOM,
  STRIP_TEXT_GAP,
  STRIP_W,
  stepIndex,
  stripShown,
  TICK_SIZE,
  tabStop,
  tickKind,
  viewportOf,
} from '../../../src/web/overlay/strip';
import { msg, thread } from '../helpers';

const ai = msg({ id: 'm2', author: 'ai', text: '確認です' });

test('種類：解決済み → resolved（AI の返信があっても）・AI の返信が最後 → mine（あなたの番）・自分の発言が最後 → open・送って返信待ち → open', () => {
  expect(tickKind(thread({ resolved: true, messages: [msg(), ai] }))).toBe('resolved');
  expect(tickKind(thread({ messages: [msg({ sent: true, round: 1 }), ai] }))).toBe('mine');
  expect(tickKind(thread({ origin: 'ai', messages: [ai] }))).toBe('mine');
  expect(tickKind(thread({ messages: [msg()] }))).toBe('open');
  expect(tickKind(thread({ messages: [msg({ sent: true, round: 1 })] }), [1])).toBe('open');
});

test('位置：本文全体の高さに対する割合。スクロールしても、同じ対象は同じ割合。0〜1 に収める', () => {
  // 対象の上端が、`#docscroll` の上端から 300px 下（スクロール 0）。本文の高さ 3000
  expect(docRatio(400, 100, 0, 3000)).toBeCloseTo(0.1);
  // 1000 スクロールしたあと：対象は、見える範囲の上へ動くが、本文の中の位置は同じ
  expect(docRatio(-600, 100, 1000, 3000)).toBeCloseTo(0.1);
  expect(docRatio(-5000, 100, 0, 3000)).toBe(0);
  expect(docRatio(9000, 100, 0, 3000)).toBe(1);
  expect(docRatio(400, 100, 0, 0)).toBe(0);
  expect(docRatio(Number.NaN, 100, 0, 3000)).toBe(0);
});

test('見えている範囲：上端と高さの割合。下端までスクロールすると、枠の下端が帯の下端。1 画面に収まるなら、全体', () => {
  expect(viewportOf(0, 500, 2000)).toEqual({ top: 0, height: 0.25 });
  expect(viewportOf(1000, 500, 2000)).toEqual({ top: 0.5, height: 0.25 });
  const end = viewportOf(1500, 500, 2000);
  expect(end.top + end.height).toBeCloseTo(1);
  expect(viewportOf(9999, 500, 2000).top + 0.25).toBeCloseTo(1); // 行き過ぎても、帯の外へ出ない
  expect(viewportOf(0, 500, 500)).toEqual({ top: 0, height: 1 });
  expect(viewportOf(0, 0, 0)).toEqual({ top: 0, height: 1 });
});

test('出す条件：目盛りがない・1 画面に収まる・本文の右の空きが足りない（狭い窓）・帯の高さがない、のどれでも出さない', () => {
  const ok = { count: 3, scrollHeight: 3000, clientHeight: 800, room: 40, stripHeight: 700 };
  expect(stripShown(ok)).toBe(true);
  expect(stripShown({ ...ok, count: 0 })).toBe(false);
  expect(stripShown({ ...ok, scrollHeight: 800 })).toBe(false);
  expect(stripShown({ ...ok, scrollHeight: 801 })).toBe(false); // 1px の誤差は、スクロールとみなさない
  expect(stripShown({ ...ok, scrollHeight: 802 })).toBe(true);
  expect(stripShown({ ...ok, room: STRIP_ROOM - 1 })).toBe(false); // 本文に重なる
  expect(stripShown({ ...ok, room: STRIP_ROOM })).toBe(true);
  expect(stripShown({ ...ok, stripHeight: 10 })).toBe(false);
});

test('並び：位置の順・同じ位置は番号の順（キーボードの移動の順）', () => {
  const t = [
    { id: 'c', ratio: 0.5, n: 1 },
    { id: 'b', ratio: 0.2, n: 3 },
    { id: 'a', ratio: 0.2, n: 2 },
  ];
  expect(orderTicks(t).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  expect(t.map((x) => x.id)).toEqual(['c', 'b', 'a']); // 元を、書き換えない
});

test('Tab の止まる 1 つ：直前にフォーカスしたもの → 選んでいるもの → あなたの番の最初 → 先頭。消えた ID は、使わない', () => {
  const ids = ['a', 'b', 'c'];
  const mine = (id: string) => id === 'c';
  expect(tabStop(ids, 'b', 'a', mine)).toBe('b');
  expect(tabStop(ids, 'x', 'a', mine)).toBe('a');
  expect(tabStop(ids, null, 'x', mine)).toBe('c');
  expect(tabStop(ids, null, null, () => false)).toBe('a');
  expect(tabStop([], null, null, mine)).toBeNull();
});

test('矢印・Home・End：端で止まる。ほかのキーは、扱わない', () => {
  expect(stepIndex('ArrowDown', 0, 3)).toBe(1);
  expect(stepIndex('ArrowDown', 2, 3)).toBe(2);
  expect(stepIndex('ArrowUp', 0, 3)).toBe(0);
  expect(stepIndex('ArrowUp', 2, 3)).toBe(1);
  expect(stepIndex('Home', 2, 3)).toBe(0);
  expect(stepIndex('End', 0, 3)).toBe(2);
  expect(stepIndex('Enter', 0, 3)).toBeNull();
  expect(stepIndex('Tab', 0, 3)).toBeNull();
});

test('押せる範囲：離れた目盛りは上下に HIT_HALF まで・近い目盛りは、真ん中で区切る（重ならない）・帯の端の外へは出ない', () => {
  expect(hitExtents([100], 500)).toEqual([{ up: HIT_HALF, down: HIT_HALF }]);
  expect(hitExtents([0, 300], 500)).toEqual([
    { up: 0, down: HIT_HALF },
    { up: HIT_HALF, down: HIT_HALF },
  ]);
  expect(hitExtents([496], 500)).toEqual([{ up: HIT_HALF, down: 4 }]);
  const ys = [100, 104, 106, 200];
  const hits = hitExtents(ys, 500);
  expect(hits.map((h) => h.up + h.down)).toEqual([HIT_HALF + 2, 2 + 1, 1 + HIT_HALF, HIT_HALF + HIT_HALF]);
  // 隣の範囲と、重ならない：下の端 ≦ 次の上の端
  for (let i = 1; i < ys.length; i++) {
    expect((ys[i - 1] as number) + (hits[i - 1]?.down ?? 0)).toBeLessThanOrEqual(
      (ys[i] as number) - (hits[i]?.up ?? 0),
    );
  }
});

test('帯の寸法（利用者の指摘：細すぎた）：幅 20px・種類は、長さと太さの両方で違う（あなたの番＞未解決＞解決済み）・押せる高さは、離れた目盛りで 24px', () => {
  expect(STRIP_W).toBe(20);
  expect(TICK_SIZE.mine).toEqual({ w: STRIP_W, h: 5 }); // あなたの番：帯の全幅
  expect(TICK_SIZE.open.w).toBeLessThan(TICK_SIZE.mine.w);
  expect(TICK_SIZE.resolved.w).toBeLessThan(TICK_SIZE.open.w);
  expect(TICK_SIZE.open.h).toBeLessThan(TICK_SIZE.mine.h);
  expect(TICK_SIZE.resolved.h).toBeLessThan(TICK_SIZE.open.h);
  expect(HIT_HALF * 2).toBe(24);
});

test('出さない条件：帯・外側の余白・本文との最低限の隙間が、右の余白（40px。901〜1360px の窓）に収まる。900px 以下の余白（12px）には、収まらない', () => {
  expect(STRIP_ROOM).toBe(STRIP_W + STRIP_GAP + STRIP_TEXT_GAP);
  expect(STRIP_ROOM).toBeLessThanOrEqual(40);
  expect(STRIP_ROOM).toBeGreaterThan(12);
});

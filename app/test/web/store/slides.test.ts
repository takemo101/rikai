// @vitest-environment jsdom
// スライド表示（F73）の状態：絞り込み・概観（`slices/slideView.ts`：タブの間だけ覚える・**保存しない**・1 操作 1 回の `set`。「通常」へ戻す選びは、持たない）と、スライドの置き場（`store/slides.ts`：
// 書くのは `pageSlides.ts` だけ。枠を作り直す・消すと、前の枠のものを残さない）。
import { beforeEach, expect, test, vi } from 'vitest';
import { createUi } from '../../../src/web/store/createUi';
import { useSlides } from '../../../src/web/store/slides';

const store = () => createUi({ getView: () => null });

beforeEach(() => {
  localStorage.clear();
  useSlides.setState({
    key: null,
    active: false,
    rev: 0,
    items: [],
    ready: false,
    cur: 0,
    step: 0,
    go: null,
    move: null,
  });
});

test('絞り込み・概観：既定は、このスライドだけ・概観は閉じている。同じ値は、何もしない（購読者を呼ばない）。localStorage に書かない。「通常」へ戻す選びは、持たない', () => {
  const s = store();
  expect(s.getState()).toMatchObject({ slideFilter: 'this', overview: false });
  expect('slideViewByPage' in s.getState()).toBe(false);
  expect('setSlideView' in s.getState()).toBe(false);
  const fn = vi.fn();
  const off = s.subscribe(fn);
  s.getState().setSlideFilter('this'); // すでに既定：何もしない
  s.getState().closeOverview(); // すでに閉じている：何もしない
  expect(fn).not.toHaveBeenCalled();
  s.getState().setSlideFilter('all');
  s.getState().openOverview();
  s.getState().openOverview();
  expect(fn).toHaveBeenCalledTimes(2);
  off();
  expect(s.getState()).toMatchObject({ slideFilter: 'all', overview: true });
  s.getState().closeOverview();
  expect(s.getState().overview).toBe(false);
  expect(localStorage.length).toBe(0); // 保存しない（`rikai-ui`・`rikai-seen` も作らない）
});

test('スライドの置き場：`begin` で前の枠のものを消す・`publish` で一覧（現在の位置は、範囲に収める）・`setPos` は同じ値で通知しない・`clear` は同じ版のものだけ', () => {
  const go = vi.fn();
  const move = vi.fn();
  const st = useSlides;
  const items = [0, 1, 2].map((i) => ({ id: `s${i}`, title: `題${i}`, steps: 0, note: '', hash: 'a' }));
  st.getState().begin('demo/root/1', { go, move });
  expect(st.getState()).toMatchObject({ key: 'demo/root/1', active: true, ready: false, items: [] });
  st.getState().publish(1, items);
  st.getState().setPos(2, 0);
  expect(st.getState()).toMatchObject({ ready: true, cur: 2 });
  const fn = vi.fn();
  const off = st.subscribe(fn);
  st.getState().setPos(2, 0);
  expect(fn).not.toHaveBeenCalled();
  off();
  st.getState().publish(2, items.slice(0, 1)); // 一覧が減った：現在の位置を、範囲に収める
  expect(st.getState().cur).toBe(0);
  // 別の版のものが、すでに入っていれば、残す
  st.getState().clear('demo/other/1');
  expect(st.getState().active).toBe(true);
  st.getState().clear('demo/root/1');
  expect(st.getState()).toMatchObject({ key: null, active: false, ready: false, items: [], go: null, move: null });
  // 枠を作り直す（同じ印）：前のものを残さない
  st.getState().begin('demo/root/1', { go, move });
  st.getState().publish(1, items);
  st.getState().begin('demo/root/1', { go, move });
  expect(st.getState()).toMatchObject({ ready: false, items: [], cur: 0 });
});

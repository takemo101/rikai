// @vitest-environment jsdom
// 画面の状態のスライス F：舞台（最大表示：F74）。`slices.test.ts` と同じ流儀：**1 つの操作は、1 回の `set`**（購読者が、中間の状態を見ない）。
// 見ること：最大表示の入切・欄の排他・比べる画面を開くと解ける（同じ 1 回の `set`）・保存した値（`ui`・localStorage）は、書き換えない・浮かぶ入力カードを出す条件。
import { beforeEach, expect, test } from 'vitest';
import type { Anchor } from '../../../src/shared/types';
import { createUi } from '../../../src/web/store/createUi';
import type { ViewRef } from '../../../src/web/store/deps';
import { composerPopoverOn, leaveMax } from '../../../src/web/store/slices/stage';

let view: ViewRef | null;
const store = () => createUi({ getView: () => view });
type Store = ReturnType<typeof store>;

beforeEach(() => {
  localStorage.clear();
  view = { key: 'demo/root/2', version: 2, latest: 2, isLatest: true, readOnly: false };
});

/** 操作を 1 回行って、購読者が呼ばれた回数と、呼ばれたときの状態を返す */
function observe(s: Store, op: () => void) {
  const seen: ReturnType<Store['getState']>[] = [];
  const off = s.subscribe((st) => void seen.push(st));
  op();
  off();
  return { calls: seen.length, seen };
}

const anchor: Anchor = {
  blockId: 'b1',
  blockHash: 'h',
  blockTag: 'p',
  blockText: 'テキスト',
  quote: 'テキスト',
  prefix: '',
  suffix: '',
  label: 'テキスト',
};

test('F 舞台：1 操作 = 1 回の set。最大表示でないとき、欄・浮かぶカードの操作は、何も変えない（購読者を呼ばない）', () => {
  const s = store();
  const st = s.getState();
  expect(observe(s, () => st.toggleDrawer('side')).calls).toBe(0);
  expect(observe(s, () => st.openPop('t1')).calls).toBe(0);
  expect(observe(s, () => st.setNotes(true)).calls).toBe(0);
  expect(observe(s, () => st.closePop()).calls).toBe(0);
  expect(observe(s, () => st.closeDrawer()).calls).toBe(0);
  expect(observe(s, () => st.exitMax()).calls).toBe(0);

  expect(observe(s, () => st.enterMax()).calls).toBe(1);
  expect(observe(s, () => st.enterMax()).calls).toBe(0); // すでに最大表示
  expect(observe(s, () => st.toggleDrawer('side')).calls).toBe(1);
  expect(observe(s, () => st.toggleDrawer('panel')).calls).toBe(1);
  expect(observe(s, () => st.closeDrawer()).calls).toBe(1);
  expect(observe(s, () => st.openPop('t1')).calls).toBe(1);
  expect(observe(s, () => st.closePop()).calls).toBe(1);
  expect(observe(s, () => st.setNotes(true)).calls).toBe(1);
  expect(observe(s, () => st.setNotes(true)).calls).toBe(0);
  expect(observe(s, () => st.exitMax()).calls).toBe(1);
});

test('F 舞台：欄は、同時に 1 つだけ開く。同じ欄をもう一度で閉じる。浮かぶスレッドを開くと、欄は閉じ、欄を開くと、浮かぶスレッドは閉じる', () => {
  const s = store();
  s.getState().enterMax();
  s.getState().toggleDrawer('side');
  expect(s.getState().drawer).toBe('side');
  s.getState().toggleDrawer('panel');
  expect(s.getState().drawer).toBe('panel'); // 左を閉じて、右を開く
  s.getState().toggleDrawer('panel');
  expect(s.getState().drawer).toBeNull();

  s.getState().toggleDrawer('side');
  expect(observe(s, () => s.getState().openPop('t1')).calls).toBe(1);
  expect(s.getState()).toMatchObject({ pop: 't1', drawer: null });
  s.getState().toggleDrawer('panel');
  expect(s.getState()).toMatchObject({ pop: null, drawer: 'panel' });
});

test('F 舞台：入る・出る：保存した値（ui・localStorage）は、書き換えない。入るとき、重ねて出した左の一覧（☰）はしまう。出ると、欄・浮かぶカード・解説のシートも、しまう', () => {
  const s = store();
  s.getState().toggleSide(true); // 自動で隠す窓の、☰ のドロワー
  expect(s.getState().narrowSideOpen).toBe(true);
  const ui = s.getState().ui;
  const saved = localStorage.getItem('rikai-ui');
  const { seen } = observe(s, () => s.getState().enterMax());
  expect(seen).toHaveLength(1);
  expect(seen[0]?.max).toBe(true);
  expect(seen[0]?.narrowSideOpen).toBe(false); // 同じ 1 回の set で、しまう（他のスライスの項目を、合成した）
  expect(s.getState().ui).toBe(ui); // 同じ参照：`sideOpen`・`sideW`・`panelW` を、作り直してもいない
  s.getState().toggleDrawer('panel');
  s.getState().setNotes(true);
  s.getState().openPop('t1');
  s.getState().exitMax();
  expect(s.getState()).toMatchObject({ max: false, drawer: null, notes: false, pop: null, composerHidden: null });
  expect(s.getState().ui).toBe(ui);
  expect(localStorage.getItem('rikai-ui')).toBe(saved);
});

test('F 舞台：版を並べて比べる画面を開くと、最大表示は、同じ 1 回の set で解ける。比べている間は、入らない。閉じると、入れる', () => {
  const s = store();
  s.getState().enterMax();
  s.getState().toggleDrawer('side');
  const { calls, seen } = observe(s, () => expect(s.getState().openCompare(0)).toBe(true));
  expect(calls).toBe(1);
  expect(seen[0]).toMatchObject({ max: false, drawer: null, pop: null, notes: false });
  expect(seen[0]?.compare).not.toBeNull();
  expect(observe(s, () => s.getState().enterMax()).calls).toBe(0);
  expect(s.getState().max).toBe(false);
  s.getState().closeCompare();
  s.getState().enterMax();
  expect(s.getState().max).toBe(true);
});

test('F 舞台：`leaveMax` は、最大表示の状態を、すべて初期値にする（比べる画面などが、自分の set に合成する）', () => {
  expect(leaveMax()).toEqual({ max: false, drawer: null, notes: false, pop: null, composerHidden: null });
});

test('F 舞台：浮かぶ入力カードを出す条件＝最大表示・入力欄が開いている・そのカードを閉じていない・拡大表示が開いていない。閉じても入力欄・下書きは残り、別の入力欄を開くと、また出る', () => {
  const s = store();
  const on = () => composerPopoverOn(s.getState());
  expect(on()).toBe(false); // 最大表示でない
  s.getState().enterMax();
  expect(on()).toBe(false); // 入力欄がない
  expect(s.getState().startComposer(anchor)).toBe(true);
  expect(on()).toBe(true);
  s.getState().setComposerDraft('書きかけ');

  expect(observe(s, () => s.getState().hideComposerPopover()).calls).toBe(1);
  expect(on()).toBe(false);
  expect(s.getState().composer).not.toBeNull(); // 入力欄は残る（右の欄・通常の表示へ戻ると出る）
  expect(s.getState().drafts.composer).toBe('書きかけ');
  expect(observe(s, () => s.getState().hideComposerPopover()).calls).toBe(0); // もう閉じている

  s.getState().startComposer(anchor); // 別の対象を選び直した（新しい入力欄）：また出る
  expect(on()).toBe(true);
  expect(s.getState().drafts.composer).toBe('書きかけ');

  s.getState().openZoom({ kind: 'img', src: 'x.png', alt: 'x' });
  expect(on()).toBe(false); // 拡大表示が開いている間は、入力欄は、ドックのもの
  s.getState().closeLightbox();
  expect(on()).toBe(true);

  s.getState().exitMax();
  expect(on()).toBe(false);
  expect(s.getState().composer).not.toBeNull();
  expect(s.getState().drafts.composer).toBe('書きかけ'); // 下書きは、最大表示の出入りで消えない
});

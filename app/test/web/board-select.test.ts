// ボードのページの、画面の状態（F78・`store/boardSel.ts`）：描いているボード・いまのフレーム・view と、Esc で戻る先・見える所への依頼（reveal の連番）・ページごとの覚え・画像の版／比較／仕切りの選び。
import { beforeEach, describe, expect, test } from 'vitest';
import type { Board } from '../../src/shared/board';
import {
  cmpOf,
  posOf,
  recallPose,
  rememberPose,
  resetBoardSel,
  useBoardSel,
  verOf,
} from '../../src/web/store/boardSel';

const board = (...ids: string[]): Board => ({
  aspect: '4:3',
  frames: ids.map((id) => ({ id, image: `${id}.png`, title: id })),
});
const sel = () => useBoardSel.getState();

beforeEach(resetBoardSel);

describe('publish・retract', () => {
  test('描くボードを入れる：いまのフレームは先頭・view はグリッド。ページが違えば、そのページの覚えを戻す', () => {
    sel().publish('d/root', 'd/root/1', board('a', 'b', 'c'));
    expect([sel().cur, sel().view, sel().key]).toEqual(['a', 'grid', 'd/root/1']);
    sel().select('b');
    sel().setView('strip');
    sel().setPos('b', 0.8);
    sel().setCmpMode('side');
    sel().retract('d/root'); // ページを離れる
    expect([sel().board, sel().cur]).toEqual([null, null]);
    sel().publish('d/root', 'd/root/1', board('a', 'b', 'c')); // 戻る：覚えが戻る
    expect([sel().cur, sel().view, sel().cmpMode, posOf(sel().pos, 'b')]).toEqual(['b', 'strip', 'side', 0.8]);
    sel().publish('other/root', 'other/root/1', board('x')); // 別のページは、覚えがない：新しい状態
    expect([sel().cur, sel().view, sel().cmpMode]).toEqual(['x', 'grid', 'slider']);
  });

  test('同じページの版が進んでも、`subscribe` が見る状態は、いつも `cur` が `board` の中にある（古い `board` に `cur` がない途中の状態を見せない）', () => {
    sel().publish('d/root', 'd/root/1', board('b', 'c'));
    sel().select('c');
    const seen: boolean[] = [];
    const off = useBoardSel.subscribe((s) => {
      if (s.board && s.cur) seen.push(s.board.frames.some((f) => f.id === s.cur));
    });
    sel().publish('d/root', 'd/root/2', board('a', 'b')); // c が消えた：先頭の a（古い board にはない）へ
    off();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
    expect(sel().cur).toBe('a');
  });

  test('同じページの版が進んだ：状態を保つ。いまのフレームがなくなったら、先頭へ。覚えたフレームが、もうなければ、使わない', () => {
    sel().publish('d/root', 'd/root/1', board('a', 'b', 'c'));
    sel().select('c');
    sel().setView('strip');
    sel().publish('d/root', 'd/root/2', board('a', 'b', 'c', 'd'));
    expect([sel().cur, sel().view, sel().key]).toEqual(['c', 'strip', 'd/root/2']);
    sel().publish('d/root', 'd/root/3', board('a', 'b')); // c が消えた
    expect([sel().cur, sel().view]).toEqual(['a', 'strip']);
    sel().retract('d/root');
    sel().publish('d/root', 'd/root/3', board('b', 'z')); // 覚えは a：もうない → 先頭
    expect(sel().cur).toBe('b');
  });

  test('retract は、自分のページが入っているときだけ（ボードからボードへ移るとき、新しい方の登録が先で、古い方の片づけが後に走る）', () => {
    sel().publish('a/root', 'a/root/1', board('a'));
    sel().publish('b/root', 'b/root/1', board('b')); // 新しい方が先
    sel().retract('a/root'); // 古い方の片づけが後
    expect([sel().page, sel().cur]).toEqual(['b/root', 'b']);
    sel().retract('b/root');
    expect(sel().page).toBeNull();
  });
});

describe('選ぶ・前後へ', () => {
  beforeEach(() => sel().publish('d/root', 'd/root/1', board('a', 'b', 'c')));

  test('選ぶ：知らない id は、無視（いまのフレームが、ボードにないものにならない）。ボードがなければ何もしない', () => {
    sel().select('zzz');
    expect(sel().cur).toBe('a');
    sel().select('c');
    expect(sel().cur).toBe('c');
    sel().retract('d/root');
    sel().select('a');
    expect(sel().cur).toBeNull();
  });

  test('前・次：端では動かない', () => {
    sel().step('prev');
    expect(sel().cur).toBe('a');
    sel().step('next');
    sel().step('next');
    sel().step('next');
    expect(sel().cur).toBe('c');
    sel().step('prev');
    expect(sel().cur).toBe('b');
  });

  test('reveal の連番：依頼のたびに進み、同じフレームを選び直しても、別の依頼になる。reveal なしの選びは、依頼しない', () => {
    sel().select('b', { reveal: true });
    const first = sel().reveal;
    expect(first?.id).toBe('b');
    sel().select('b', { reveal: true });
    expect(sel().reveal?.n).toBe((first?.n ?? 0) + 1);
    const before = sel().reveal;
    sel().select('c'); // グリッドで押した：寄せない
    expect(sel().reveal).toBe(before);
    sel().step('prev'); // ← →・◀▶：一覧・グリッドを、見える所へ
    expect(sel().reveal?.id).toBe('b');
    expect(sel().reveal?.n).toBeGreaterThan(before?.n ?? 0);
  });
});

describe('view と Esc で戻る先', () => {
  beforeEach(() => sel().publish('d/root', 'd/root/1', board('a', 'b')));

  test('フォーカス・比較に入るとき、いまの view（グリッド・ストリップ）を覚える。フォーカス → 比較では、変えない。グリッド ↔ ストリップでも、変えない', () => {
    sel().setView('strip');
    expect(sel().prevView).toBe('grid');
    sel().setView('draw');
    expect(sel().prevView).toBe('strip');
    sel().setView('compare');
    expect(sel().prevView).toBe('strip'); // フォーカスを覚えない
    sel().setView('grid');
    sel().setView('compare');
    expect(sel().prevView).toBe('grid');
  });

  test('同じ view への切り替えは、何もしない。open：フレームを選んで、view を替える', () => {
    sel().setView('strip');
    sel().setView('strip');
    expect(sel().prevView).toBe('grid');
    sel().setView('grid');
    sel().open('b', 'draw');
    expect([sel().cur, sel().view, sel().prevView]).toEqual(['b', 'draw', 'grid']);
  });
});

describe('画像の版・比較・仕切り（フレームごと）', () => {
  beforeEach(() => sel().publish('d/root', 'd/root/1', board('a', 'b')));

  test('ストリップで見せる画像の版：選ぶ・いまの画像（null）へ戻す。フレームごと', () => {
    sel().setVer('a', 1);
    sel().setVer('b', 3);
    expect(sel().ver).toEqual({ a: 1, b: 3 });
    sel().setVer('a', null);
    expect(sel().ver).toEqual({ b: 3 });
  });

  test('比較の左右の選び：片方を替えても、もう片方を保つ', () => {
    sel().setCmp('a', 'left', 1);
    sel().setCmp('a', 'right', 2);
    sel().setCmp('a', 'left', 3);
    expect(sel().cmp.a).toEqual({ left: 3, right: 2 });
  });

  test('状態の表（pos・ver・cmp）は、フレームの id が constructor・toString・valueOf・hasOwnProperty でも、継承プロパティを拾わない', () => {
    for (const id of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      expect(posOf({}, id), id).toBe(0.5);
      expect(verOf({}, id), id).toBeUndefined();
      expect(cmpOf({}, id), id).toBeUndefined();
    }
    sel().setPos('constructor', 0.2);
    sel().setVer('valueOf', 3);
    sel().setCmp('toString', 'left', 1);
    expect([posOf(sel().pos, 'constructor'), posOf(sel().pos, 'toString')]).toEqual([0.2, 0.5]);
    expect([verOf(sel().ver, 'valueOf'), verOf(sel().ver, 'constructor')]).toEqual([3, undefined]);
    expect([cmpOf(sel().cmp, 'toString'), cmpOf(sel().cmp, 'valueOf')]).toEqual([{ left: 1 }, undefined]);
  });

  test('仕切りの位置：既定は中央・フレームごと', () => {
    expect(posOf(sel().pos, 'a')).toBe(0.5);
    sel().setPos('a', 0.2);
    expect([posOf(sel().pos, 'a'), posOf(sel().pos, 'b')]).toEqual([0.2, 0.5]);
  });
});

test('舞台の姿勢の覚え：ページごと（メモリ）。リセットで消える', () => {
  expect(recallPose('d/root')).toBeNull();
  rememberPose('d/root', { for: 'a|a.png', scale: 2, x: 10, y: -4 });
  expect(recallPose('d/root')).toEqual({ for: 'a|a.png', scale: 2, x: 10, y: -4 });
  expect(recallPose('other/root')).toBeNull();
  resetBoardSel();
  expect(recallPose('d/root')).toBeNull();
});

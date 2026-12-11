// @vitest-environment jsdom
// カードを押す → そのスライドへ移る（`htmlpage/slideGoto.ts`：設計書 §2.6）：`goto` を頼み、`slide-state` で移ったことを確かめてから終わる。
// 競合：続けて別のカードを押した（最後だけが勝つ）・待つ間に別のスライドへ移った（別の操作：何もしない）・枠が応えない（トースト）・すでにそこにいる（何もしない）・枠がない。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SLIDE_GOTO_WAIT_MS } from '../../../src/shared/slides';
import { gotoSlide } from '../../../src/web/htmlpage/slideGoto';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture } from '../../support/page-frame';

const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }, { blocks: ['c'] }, { blocks: ['d'] }]);
const gos: Array<{ cur: number; step: number }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  gos.length = 0;
  useSlides.getState().begin('k', { go: (p) => void gos.push(p), move: () => {} });
  useSlides.getState().publish(fx.slides.rev, fx.slides.items);
  useUi.setState({ toast: null });
});
afterEach(() => {
  vi.useRealTimers();
  useSlides.getState().clear('k');
});

describe('gotoSlide', () => {
  test('移るよう頼み、枠が slide-state で知らせたら、終わる（成功）', async () => {
    const p = gotoSlide(2);
    expect(gos).toEqual([{ cur: 2, step: 0 }]);
    useSlides.getState().setPos(2, 0);
    expect(await p).toBe(true);
  });

  test('すでにそのスライドにいる：頼まない（成功）', async () => {
    expect(await gotoSlide(0)).toBe(true);
    expect(gos).toEqual([]);
  });

  test('枠が応えない：SLIDE_GOTO_WAIT_MS のあと、失敗のトースト', async () => {
    const p = gotoSlide(3);
    await vi.advanceTimersByTimeAsync(SLIDE_GOTO_WAIT_MS + 5);
    expect(await p).toBe(false);
    expect(useUi.getState().toast?.err).toBe(true);
  });

  test('続けて別のカードを押した：最後だけが勝つ（前の待ちは、トーストなしで取り消される）', async () => {
    const first = gotoSlide(1);
    const second = gotoSlide(3);
    useSlides.getState().setPos(1, 0); // 前の目標へ移った知らせが、あとから届いても、前の待ちは終わっている
    expect(await first).toBe(false);
    useSlides.getState().setPos(3, 0);
    expect(await second).toBe(true);
    expect(useUi.getState().toast).toBeNull();
    expect(gos.map((g) => g.cur)).toEqual([1, 3]);
  });

  test('待つ間に、別の操作（◀ ▶・一覧）で、別のスライドへ移った：何もしない（トーストも出さない）', async () => {
    const p = gotoSlide(3);
    useSlides.getState().setPos(1, 0);
    expect(await p).toBe(false);
    await vi.advanceTimersByTimeAsync(SLIDE_GOTO_WAIT_MS + 5);
    expect(useUi.getState().toast).toBeNull();
  });

  test('範囲外・枠がない・スライドが届く前：頼まない', async () => {
    expect(await gotoSlide(9)).toBe(false);
    expect(await gotoSlide(-1)).toBe(false);
    useSlides.getState().clear('k');
    expect(await gotoSlide(1)).toBe(false);
    expect(gos).toEqual([]);
  });
});

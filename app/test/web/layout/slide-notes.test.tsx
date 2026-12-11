// @vitest-environment jsdom
// スライド表示の解説欄（`layout/SlideNotes.tsx`）：文字だけ（HTML を解釈しない）・`。` で 1 文ずつの段落・解説のないスライドでは何も出さない・見出し行のボタン（`aria-expanded`）で畳む／広げる（スライドを移っても保つ）・
// 窓が低いとき（`fits` が偽）は、畳んで始まる・スライドを移ると、本文は作り直される（先頭に戻る）・最大表示では、いつもは出さず、`stage.notes` のシートで出す（見出し行のボタンで閉じる）。
// 寸法（高さの 40%・文が切れない・「範囲を選ぶ」が重ならない）は、レイアウトのない jsdom では測れない：実際の Chrome の e2e（`e2e/slide-notes.spec.ts`）。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { NOTES_BODY_ID, SlideNotes, splitSentences } from '../../../src/web/layout/SlideNotes';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture } from '../../support/page-frame';
import { resetAll } from '../helpers';

const fx = deckFixture([
  { blocks: ['a'], note: '最初の文です。次の文です。「引用です。」最後の文' },
  { blocks: ['b'] },
  { blocks: ['c'], note: '<b>強い</b>解説' },
]);

const go = (cur: number): void => void act(() => useSlides.getState().setPos(cur, 0));
const head = (): HTMLElement => screen.getByRole('button', { name: /解説（AI の補足）/ });
const body = (): HTMLElement | null => document.getElementById(NOTES_BODY_ID);

beforeEach(() => {
  resetAll();
  useSlides.getState().begin('k', { go: () => {}, move: () => {} });
  useSlides.getState().publish(fx.slides.rev, fx.slides.items);
});
afterEach(cleanup);

describe('splitSentences', () => {
  test('`。` の後ろで分ける（閉じ括弧は、前の文に付ける）。文字は、増やさない・削らない（空白だけ捨てる）', () => {
    expect(splitSentences('最初の文です。次の文です。「引用です。」最後の文')).toEqual([
      '最初の文です。',
      '次の文です。',
      '「引用です。」',
      '最後の文',
    ]);
    expect(splitSentences('一つ。 二つ。')).toEqual(['一つ。', '二つ。']);
    expect(splitSentences('。。始まり')).toEqual(['。', '。', '始まり']);
    expect(splitSentences('a sentence. another one.')).toEqual(['a sentence. another one.']); // `。` のない文は、1 つのまま
    expect(splitSentences('')).toEqual([]);
    const text = '一。二。（三。）四';
    expect(splitSentences(text).join('')).toBe(text);
  });
});

describe('解説欄', () => {
  test('文字だけ：HTML は解釈しない。`。` で 1 文ずつの段落。見出し行は「解説（AI の補足）」と「n 枚目」', () => {
    render(<SlideNotes />);
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(head().textContent).toBe('解説（AI の補足）1 枚目');
    expect([...(body()?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      '最初の文です。',
      '次の文です。',
      '「引用です。」',
      '最後の文',
    ]);
    go(2);
    expect(head().textContent).toBe('解説（AI の補足）3 枚目');
    expect(body()?.textContent).toBe('<b>強い</b>解説');
    expect(body()?.querySelector('b')).toBeNull();
  });

  test('解説のないスライドでは、領域を出さない（空の枠を出さない）。スライドが届く前も、出さない', () => {
    useSlides.getState().clear('k');
    const { container } = render(<SlideNotes />);
    expect(container.innerHTML).toBe(''); // まだ届いていない
    act(() => {
      useSlides.getState().begin('k', { go: () => {}, move: () => {} });
      useSlides.getState().publish(fx.slides.rev, fx.slides.items);
    });
    expect(container.querySelector('.slide-notes')).not.toBeNull();
    go(1);
    expect(container.innerHTML).toBe('');
  });

  test('畳む／広げる：見出し行のボタン。畳むと本文が消える。スライドを移っても、選びを保つ（解説のないスライドをはさんでも）', () => {
    render(<SlideNotes />);
    fireEvent.click(head());
    expect(head().getAttribute('aria-expanded')).toBe('false');
    expect(head().getAttribute('aria-controls')).toBeNull();
    expect(body()).toBeNull();
    expect(useUi.getState().notesOpen).toBe(false);
    go(2);
    expect(head().getAttribute('aria-expanded')).toBe('false');
    go(1); // 解説なし
    go(0);
    expect(head().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(head());
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(head().getAttribute('aria-controls')).toBe(NOTES_BODY_ID);
    go(2);
    expect(body()).not.toBeNull();
  });

  test('窓が低い（`fits` が偽）：選んでいなければ、畳んで始まる（見出し行は、残る）。選んだあとは、`fits` に、よらない', () => {
    render(<SlideNotes fits={() => false} />);
    expect(head().getAttribute('aria-expanded')).toBe('false');
    expect(body()).toBeNull();
    fireEvent.click(head());
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(body()).not.toBeNull();
  });

  test('窓が高い（`fits` が真）・測らない：広げて始まる。すでに選んでいれば、`fits` は、聞かない', () => {
    render(<SlideNotes fits={() => true} />);
    expect(head().getAttribute('aria-expanded')).toBe('true');
    cleanup();
    act(() => useUi.getState().setNotesOpen(false));
    let asked = 0;
    render(
      <SlideNotes
        fits={() => {
          asked++;
          return true;
        }}
      />,
    );
    expect(head().getAttribute('aria-expanded')).toBe('false'); // 選びが、先
    expect(asked).toBe(0);
  });

  test('スライドを移ると、本文は作り直される（スクロールが先頭に戻る）。同じスライドの再描画では、作り直さない', () => {
    render(<SlideNotes />);
    const first = body();
    act(() => useSlides.getState().setPos(0, 0)); // 同じ位置：作り直さない
    expect(body()).toBe(first);
    go(2);
    expect(body()).not.toBe(first);
  });

  test('最大表示：いつもは出さない。`stage.notes` のシートで出す。見出し行のボタンで閉じる（通常の `notesOpen` は、変えない）。通常へ戻すと、通常の状態', () => {
    render(<SlideNotes />);
    act(() => useUi.getState().enterMax());
    expect(document.querySelector('.slide-notes')).toBeNull();
    act(() => useUi.getState().setNotes(true));
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(body()?.textContent).toContain('最初の文です。');
    fireEvent.click(head());
    expect(useUi.getState().notes).toBe(false);
    expect(document.querySelector('.slide-notes')).toBeNull();
    expect(useUi.getState().notesOpen).toBeNull();
    act(() => {
      useUi.getState().setNotes(true);
      useUi.getState().exitMax();
    });
    expect(useUi.getState().notes).toBe(false);
    expect(head().getAttribute('aria-expanded')).toBe('true');
  });
});

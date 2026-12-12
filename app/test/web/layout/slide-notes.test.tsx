// @vitest-environment jsdom
// スライド表示の解説欄（`layout/SlideNotes.tsx`）：文字だけ（HTML を解釈しない）・`。` で 1 文ずつの段落・解説のないスライドでは、欄は残して「解説がありません」・どのスライドにも解説がないデッキでは、欄ごと出さない・
// 見出し行のボタン（`aria-expanded`）で畳む／広げる（スライドを移っても保つ）・窓が低いとき（設定した高さの欄を出すと、舞台が 360px 未満）は、畳んで始まる・スライドを移ると、本文は作り直される（先頭に戻る）・
// 高さは固定（割合 × 本文の領域の高さ：スライドを移っても同じ値）・広げているときだけ、高さの仕切り（`NotesResizer`）・最大表示では、いつもは出さず、`stage.notes` のシートで出す（見出し行のボタンで閉じる）。
// 寸法の実測（舞台が揺れない・ドラッグ・保存・窓の大きさ）は、レイアウトのない jsdom では測れない：実際の Chrome の e2e（`e2e/slide-notes-resize.spec.ts`・`e2e/slide-notes.spec.ts`）。ここでは、寸法を、要素の `clientHeight`・`offsetHeight` の差し替えで与える。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { DeckBox } from '../../../src/web/htmlpage/deckLayout';
import { NO_NOTE_TEXT, NOTES_BODY_ID, SlideNotes, splitSentences } from '../../../src/web/layout/SlideNotes';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture } from '../../support/page-frame';
import { resetAll } from '../helpers';

const fx = deckFixture([
  { blocks: ['a'], note: '最初の文です。次の文です。「引用です。」最後の文' },
  { blocks: ['b'] },
  { blocks: ['c'], note: '<b>強い</b>解説' },
]);

/** レイアウトのない jsdom に、寸法を与える：本文の領域の高さ `total`・舞台以外 `other`（解説欄の今の高さに、舞台が合わせる） */
function deckBox(total: number, other = 73): DeckBox {
  const box: DeckBox = {
    host: document.createElement('div'),
    stage: document.createElement('div'),
    notes: document.createElement('div'),
  };
  const def = (e: HTMLElement, k: string, get: () => number): void =>
    void Object.defineProperty(e, k, { get, configurable: true });
  def(box.host, 'clientHeight', () => total);
  def(box.notes, 'offsetHeight', () => document.querySelector<HTMLElement>('.slide-notes')?.offsetHeight ?? 0);
  def(box.stage, 'offsetHeight', () => total - other - box.notes.offsetHeight);
  return box;
}
const region = (): HTMLElement | null => document.querySelector<HTMLElement>('.slide-notes');
const sep = (): HTMLElement | null => screen.queryByRole('separator', { name: '解説の高さ' });

const go = (cur: number): void => void act(() => useSlides.getState().setCur(cur));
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

  test('解説のないスライドでは、欄は残して、同じ見出し行と「解説がありません」（薄い文字）を出す。スライドが届く前は、出さない', () => {
    useSlides.getState().clear('k');
    const { container } = render(<SlideNotes />);
    expect(container.innerHTML).toBe(''); // まだ届いていない
    act(() => {
      useSlides.getState().begin('k', { go: () => {}, move: () => {} });
      useSlides.getState().publish(fx.slides.rev, fx.slides.items);
    });
    expect(container.querySelector('.slide-notes')).not.toBeNull();
    go(1); // 解説なし
    expect(container.querySelector('.slide-notes')).not.toBeNull();
    expect(head().textContent).toBe('解説（AI の補足）2 枚目');
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(body()?.textContent).toBe(NO_NOTE_TEXT);
    expect(NO_NOTE_TEXT).toBe('このスライドには、解説がありません');
    expect(body()?.querySelector('p.sn-none')).not.toBeNull();
    go(2); // 解説のあるスライドへ戻る
    expect(body()?.textContent).toBe('<b>強い</b>解説');
    expect(body()?.querySelector('.sn-none')).toBeNull();
  });

  test('デッキのどのスライドにも解説がないときだけ、欄ごと出さない（見出し行も、仕切りも）', () => {
    const none = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }]);
    act(() => {
      useSlides.getState().begin('k', { go: () => {}, move: () => {} });
      useSlides.getState().publish(none.slides.rev, none.slides.items);
    });
    const { container } = render(<SlideNotes deck={deckBox(800)} />);
    expect(container.innerHTML).toBe('');
    go(1);
    expect(container.innerHTML).toBe('');
    // 最大表示のシートを開いていても、出さない
    act(() => {
      useUi.getState().enterMax();
      useUi.getState().setNotes(true);
    });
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

  test('窓が低い（設定した高さの欄を出すと、舞台が 360px 未満）：選んでいなければ、畳んで始まる（見出し行は、残る）。選んだあとは、窓の高さに、よらない', () => {
    render(<SlideNotes deck={deckBox(500)} />); // 舞台以外 73・既定 26%（130px）：500 − 73 − 130 = 297 < 360
    expect(head().getAttribute('aria-expanded')).toBe('false');
    expect(body()).toBeNull();
    expect(sep()).toBeNull(); // 畳んでいる間は、仕切りも出ない
    fireEvent.click(head());
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(body()).not.toBeNull();
  });

  test('窓が高い（舞台が 360px 以上）・測れない（寸法なし）：広げて始まる。すでに選んでいれば、窓の高さは、聞かない', () => {
    render(<SlideNotes deck={deckBox(800)} />); // 800 − 73 − 208 = 519
    expect(head().getAttribute('aria-expanded')).toBe('true');
    cleanup();
    render(<SlideNotes />);
    expect(head().getAttribute('aria-expanded')).toBe('true');
    cleanup();
    act(() => useUi.getState().setNotesOpen(false));
    render(<SlideNotes deck={deckBox(800)} />);
    expect(head().getAttribute('aria-expanded')).toBe('false'); // 選びが、先
  });

  test('高さは固定：割合（`ui.notesH`）× 本文の領域の高さ。スライドを移っても、解説の長さ・有無に関わらず、同じ。割合を変えると、その高さ。範囲に収める', () => {
    render(<SlideNotes deck={deckBox(1000)} />);
    expect(region()?.style.height).toBe('260px'); // 既定 0.26 × 1000
    for (const n of [1, 2, 0]) {
      go(n); // 解説なし・短い・長い（いずれも）
      expect(region()?.style.height, `${n} 枚目`).toBe('260px');
    }
    act(() => useUi.getState().setNotesH(0.4, { save: false }));
    expect(region()?.style.height).toBe('400px');
    act(() => useUi.getState().setNotesH(0.05, { save: false }));
    expect(region()?.style.height).toBe('96px'); // 最小
    act(() => useUi.getState().setNotesH(0.6, { save: false }));
    expect(region()?.style.height).toBe('600px'); // 最大（60%：舞台 1000 − 73 − 600 = 327 ≥ 280）
  });

  test('畳むと、高さを決めない（見出し行だけ）・仕切りも出ない。広げると、設定した高さに戻る（仕切りも）', () => {
    render(<SlideNotes deck={deckBox(1000)} />);
    expect(sep()).not.toBeNull();
    fireEvent.click(head());
    expect(region()?.style.height).toBe('');
    expect(sep()).toBeNull();
    fireEvent.click(head());
    expect(region()?.style.height).toBe('260px');
    expect(sep()?.getAttribute('aria-valuenow')).toBe('260');
  });

  test('仕切り：広げているとき、欄の中にある（見出し行の前）。値は、いまの高さ・最小 96・最大。寸法がなければ、出さない', () => {
    render(<SlideNotes deck={deckBox(1000)} />);
    const s = sep();
    expect(s?.parentElement).toBe(region());
    expect(s?.getAttribute('aria-valuenow')).toBe('260');
    expect(s?.getAttribute('aria-valuemin')).toBe('96');
    expect(s?.getAttribute('aria-valuemax')).toBe('600');
    cleanup();
    render(<SlideNotes />);
    expect(sep()).toBeNull();
  });

  test('スライドを移ると、本文は作り直される（スクロールが先頭に戻る）。同じスライドの再描画では、作り直さない', () => {
    render(<SlideNotes />);
    const first = body();
    act(() => useSlides.getState().setCur(0)); // 同じ位置：作り直さない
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

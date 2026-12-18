// @vitest-environment jsdom
// ボードの説明欄の高さ（F78：`board/FrameCaption.tsx`・`CapResizer.tsx`・`useCapHeight.ts`）：仕切り（separator・横・名前・値）・ドラッグ（上へ動かすと高くなる・離したとき保存）・キー・ダブルクリック（もとの高さ＝CSS の高さ）・
// 高さは固定（フレームを移っても、説明の長さで変わらない）・保存した高さは、いまの範囲に収める（保存した値は書き換えない）・測れない環境（レイアウトなし）では、何も出さない・解説欄（`notesH`）とは別の項目。
// 実際の窓での寸法・ドラッグ・再読み込みは、レイアウトのない jsdom では測れない：実際の Chrome の e2e（`e2e/board-cap-resize.spec.ts`）。ここは、**寸法を与えた**代用（舞台 800・画像の窓と説明欄以外 100）で、振る舞いを確かめる。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { BoardFrame } from '../../src/shared/board';
import { FrameCaption } from '../../src/web/board/FrameCaption';
import { UI_KEY } from '../../src/web/lib/storage';
import { useUi } from '../../src/web/store/ui';
import { installPointerCapture, resetAll } from './helpers';

beforeAll(installPointerCapture);

const TOTAL = 800; // 舞台（`.bd-stage`）の高さ
const OTHER = 100; // 画像の窓・説明欄を除いた高さ（操作帯など）
const DEFAULT_H = 104; // CSS の高さ（`board.css` の `.bd-cap`）の代用
const MAX = TOTAL - OTHER - 280; // 420：画像の窓を 280px 残す高さ（60% = 480 より小さい）

/** 実際の窓の代用：舞台の高さ・説明欄の高さ（`style.height`、なければ CSS の高さ）・画像の窓は、残り（`flex: 1`）。0 なら、レイアウトなし */
let layout = true;
const px = (e: HTMLElement): number => (e.style.height ? Number.parseFloat(e.style.height) : DEFAULT_H);
const NAMES = ['clientHeight', 'offsetHeight'] as const;
const originals = NAMES.map((n) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, n));
/** 代用を外して、元の定義へ戻す（ほかの試験へ漏らさない） */
function restoreLayout(): void {
  NAMES.forEach((n, i) => {
    const d = originals[i];
    if (d) Object.defineProperty(HTMLElement.prototype, n, d);
    else Reflect.deleteProperty(HTMLElement.prototype, n);
  });
}
function stubLayout(): void {
  const h = (name: (typeof NAMES)[number], get: (e: HTMLElement) => number): void =>
    void Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return layout ? get(this) : 0;
      },
    });
  h('clientHeight', (e) => (e.classList.contains('bd-stage') ? TOTAL : 0));
  h('offsetHeight', (e) =>
    e.classList.contains('bd-cap')
      ? px(e)
      : e.classList.contains('bd-vp')
        ? TOTAL - OTHER - px(e.parentElement?.querySelector<HTMLElement>('.bd-cap') as HTMLElement)
        : 0,
  );
}

// 1 フレームの代用：`flush()` で、積んだものを 1 回だけ実行する
let queue: Array<(t: number) => void> = [];
const flush = (): void => {
  const q = queue;
  queue = [];
  act(() => {
    for (const f of q) f(0);
  });
};

const frame = (id: string, caption: string, over: Partial<BoardFrame> = {}): BoardFrame => ({
  id,
  title: `題 ${id}`,
  image: `${id}.png`,
  caption,
  ...over,
});
const SHORT = frame('a', '短い説明');
const LONG = frame('b', 'とても長い説明です。'.repeat(80), { note: '長いメモ'.repeat(40) });

function Stage({ f, compare = false }: { f: BoardFrame; compare?: boolean }) {
  const vp = useRef<HTMLDivElement>(null);
  return (
    <div className="bd-stage">
      <div ref={vp} className="bd-vp" />
      <FrameCaption frame={f} n={1} rev={null} compare={compare} vp={vp} />
    </div>
  );
}

const sep = (): HTMLElement | null => screen.queryByRole('separator', { name: '説明欄の高さ' });
const cap = (): HTMLElement => document.querySelector<HTMLElement>('.bd-cap') as HTMLElement;
const saved = (): { boardCapH?: number | null; notesH?: number } =>
  JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { boardCapH?: number | null; notesH?: number };
const now = (): number | null => useUi.getState().ui.boardCapH;
const up = (id: number): void => void act(() => (sep() as HTMLElement).releasePointerCapture(id));

beforeEach(() => {
  resetAll();
  layout = true;
  queue = [];
  stubLayout();
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => queue.push(f));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue[id - 1] = () => {};
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  restoreLayout();
});

test('変えていないとき：高さは決めない（CSS の高さのまま）・仕切りは、separator・横・名前「説明欄の高さ」・Tab で届く・値（いまの高さ＝測った高さ・最小 64・最大）', () => {
  render(<Stage f={SHORT} />);
  expect(cap().style.height).toBe('');
  expect(sep()).toHaveAttribute('aria-orientation', 'horizontal');
  expect(sep()).toHaveAttribute('tabindex', '0');
  expect(sep()).toHaveAttribute('aria-valuenow', String(DEFAULT_H));
  expect(sep()).toHaveAttribute('aria-valuemin', '64');
  expect(sep()).toHaveAttribute('aria-valuemax', String(MAX));
  expect(cap().previousElementSibling).toBe(sep()); // 説明欄の上端
});

test('キー：↑ で 16px・↓・PageUp／PageDown で 64px・Home／End で最小／最大。範囲で止まる。そのつど保存する（px）。解説欄（notesH）は、動かさない', () => {
  render(<Stage f={SHORT} />);
  fireEvent.keyDown(sep() as HTMLElement, { key: 'ArrowUp' });
  expect(now()).toBe(DEFAULT_H + 16);
  expect(cap().style.height).toBe('120px');
  expect(sep()).toHaveAttribute('aria-valuenow', '120');
  expect(saved().boardCapH).toBe(120);
  fireEvent.keyDown(sep() as HTMLElement, { key: 'ArrowDown' });
  expect(cap().style.height).toBe('104px');
  fireEvent.keyDown(sep() as HTMLElement, { key: 'PageUp' });
  expect(cap().style.height).toBe('168px');
  fireEvent.keyDown(sep() as HTMLElement, { key: 'PageDown' });
  expect(cap().style.height).toBe('104px');
  fireEvent.keyDown(sep() as HTMLElement, { key: 'End' });
  expect(cap().style.height).toBe(`${MAX}px`);
  fireEvent.keyDown(sep() as HTMLElement, { key: 'ArrowUp' });
  expect(cap().style.height).toBe(`${MAX}px`); // 最大で止まる
  fireEvent.keyDown(sep() as HTMLElement, { key: 'Home' });
  expect(cap().style.height).toBe('64px');
  fireEvent.keyDown(sep() as HTMLElement, { key: 'ArrowDown' });
  expect(cap().style.height).toBe('64px'); // 最小で止まる
  expect(saved().boardCapH).toBe(64);
  expect(saved().notesH).toBe(0.26);
});

test('キー：効いたキーだけ `preventDefault`。ほかのキー・修飾キーつき・変換中は、何もしない（保存もしない）', () => {
  render(<Stage f={SHORT} />);
  expect(fireEvent.keyDown(sep() as HTMLElement, { key: 'ArrowUp' })).toBe(false);
  for (const init of [
    { key: 'ArrowUp', shiftKey: true },
    { key: 'ArrowUp', ctrlKey: true },
    { key: 'ArrowUp', isComposing: true },
    { key: 'ArrowLeft' },
    { key: 'ArrowRight' },
    { key: 'Enter' },
  ])
    expect(fireEvent.keyDown(sep() as HTMLElement, init), JSON.stringify(init)).toBe(true);
  expect(now()).toBe(120); // 最初の ↑ だけ
});

test('ドラッグ：上へ動かすと高くなる（始めた位置からの差）。1 フレームに 1 回・途中は保存せず、離したとき保存。範囲で止まる', () => {
  render(<Stage f={SHORT} />);
  fireEvent.pointerDown(sep() as HTMLElement, { button: 0, pointerId: 1, clientY: 500 });
  expect(sep()).toHaveClass('drag');
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 1, clientY: 480 });
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 1, clientY: 440 });
  expect(queue.length).toBe(1);
  expect(now()).toBeNull(); // まだ反映していない
  flush();
  expect(now()).toBe(164); // 104 + (500 − 440)
  expect(cap().style.height).toBe('164px');
  expect(saved().boardCapH).toBeUndefined(); // 途中は、保存しない
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 1, clientY: 0 });
  flush();
  expect(cap().style.height).toBe(`${MAX}px`);
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 1, clientY: 5000 });
  flush();
  expect(cap().style.height).toBe('64px');
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 1, clientY: 450 });
  flush();
  up(1);
  expect(sep()).not.toHaveClass('drag');
  expect(now()).toBe(154);
  expect(saved().boardCapH).toBe(154); // 離したとき、保存
});

test('右ボタンでは始まらない。ダブルクリック：もとの高さ（高さを決めない：CSS のまま）へ戻す。保存する', () => {
  render(<Stage f={SHORT} />);
  fireEvent.pointerDown(sep() as HTMLElement, { button: 2, pointerId: 2, clientY: 500 });
  fireEvent.pointerMove(sep() as HTMLElement, { pointerId: 2, clientY: 300 });
  flush();
  expect(now()).toBeNull();
  fireEvent.keyDown(sep() as HTMLElement, { key: 'End' });
  expect(cap().style.height).toBe(`${MAX}px`);
  fireEvent.doubleClick(sep() as HTMLElement);
  expect(now()).toBeNull();
  expect(cap().style.height).toBe('');
  expect(saved().boardCapH).toBeNull();
});

test('高さは固定：フレームを移っても（説明が長くても短くても）、同じ。比較（compare）でも同じ値', () => {
  act(() => useUi.getState().setBoardCapH(180));
  const { rerender } = render(<Stage f={SHORT} />);
  expect(cap().style.height).toBe('180px');
  rerender(<Stage f={LONG} />);
  expect(cap().style.height).toBe('180px');
  expect(sep()).toHaveAttribute('aria-valuenow', '180');
  rerender(<Stage f={SHORT} compare />);
  expect(cap().style.height).toBe('180px');
  expect(document.querySelectorAll('.bd-cap')).toHaveLength(1);
});

test('保存した高さは、いまの範囲に収めて使う（窓が小さいとき）。保存した値は、書き換えない（窓を戻せば、もとの高さ）', () => {
  act(() => useUi.getState().setBoardCapH(900)); // 保存してよい範囲（〜1000）。この窓の最大は 420
  render(<Stage f={SHORT} />);
  expect(cap().style.height).toBe(`${MAX}px`);
  expect(now()).toBe(900);
  expect(saved().boardCapH).toBe(900);
});

test('測れない環境（レイアウトなし）：保存があっても、高さを決めない・仕切りも出さない', () => {
  layout = false;
  act(() => useUi.getState().setBoardCapH(180));
  render(<Stage f={SHORT} />);
  expect(cap().style.height).toBe('');
  expect(sep()).toBeNull();
});

test('AI の文字は、文字として出る（HTML を解釈しない）。高さの変更で、文が変わらない', () => {
  const evil = frame('c', '<img src=x onerror=alert(1)>説明', { note: '<b>メモ</b>' });
  act(() => useUi.getState().setBoardCapH(200));
  render(<Stage f={evil} />);
  expect(cap().querySelector('img')).toBeNull();
  expect(cap().querySelector('.bd-caption')?.textContent).toBe('<img src=x onerror=alert(1)>説明');
  expect(cap().querySelector('.bd-memo b')).toBeNull();
});

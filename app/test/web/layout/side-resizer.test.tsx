// @vitest-environment jsdom
// F23(7)：左の一覧の幅の取っ手（ドラッグ・矢印キー・ダブルクリック・狭めすぎて離すと畳む・畳んだあとの復帰・保存）
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { SideResizer } from '../../../src/web/layout/SideResizer';
import { UI_KEY } from '../../../src/web/lib/storage';
import { useUi } from '../../../src/web/store/ui';
import { installPointerCapture, resetAll } from '../helpers';

beforeAll(installPointerCapture);
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});

const sep = () => screen.getByRole('separator');
const saved = () => JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { sideW?: number; sideOpen?: boolean };
const up = (id: number) => act(() => sep().releasePointerCapture(id));

test('属性：separator・縦・名前・Tab で届く・値（既定 230・200〜480）', () => {
  render(<SideResizer />);
  expect(sep()).toHaveAttribute('id', 'side-resizer');
  expect(sep()).toHaveAttribute('aria-orientation', 'vertical');
  expect(sep()).toHaveAttribute('tabindex', '0');
  expect(sep()).toHaveAttribute('aria-label', expect.stringContaining('左の一覧の幅'));
  expect(sep()).toHaveAttribute('aria-valuemin', '200');
  expect(sep()).toHaveAttribute('aria-valuenow', '230');
  expect(sep()).toHaveAttribute('aria-valuemax', '480');
});

test('矢印キー：→ で広げ・← で狭める（24px）。保存する。下限 200・上限 480 で止まる。畳まない', () => {
  render(<SideResizer />);
  fireEvent.keyDown(sep(), { key: 'ArrowRight' });
  expect(useUi.getState().ui.sideW).toBe(254);
  expect(saved().sideW).toBe(254);
  expect(sep()).toHaveAttribute('aria-valuenow', '254');
  for (let i = 0; i < 4; i++) fireEvent.keyDown(sep(), { key: 'ArrowLeft' });
  expect(useUi.getState().ui.sideW).toBe(200); // 下限で止まる
  expect(useUi.getState().ui.sideOpen).toBe(true); // キーボードでは、畳まない
  for (let i = 0; i < 20; i++) fireEvent.keyDown(sep(), { key: 'ArrowRight' });
  expect(useUi.getState().ui.sideW).toBe(480);
  fireEvent.keyDown(sep(), { key: 'Enter' }); // ほかのキーは、何もしない
  expect(useUi.getState().ui.sideW).toBe(480);
});

test('ダブルクリック：もとの幅（230）へ。保存する', () => {
  render(<SideResizer />);
  act(() => useUi.getState().setSideW(400));
  expect(sep()).toHaveAttribute('aria-valuenow', '400');
  fireEvent.doubleClick(sep());
  expect(useUi.getState().ui.sideW).toBe(230);
  expect(saved().sideW).toBe(230);
});

test('ドラッグ：ポインターの x が幅。途中は保存せず、離したとき保存。下限・上限で止まる。drag の class と body.resizing', () => {
  render(<SideResizer />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 1, clientX: 230 });
  expect(sep()).toHaveClass('drag');
  expect(document.body).toHaveClass('resizing');
  fireEvent.pointerMove(sep(), { pointerId: 1, clientX: 320 });
  expect(useUi.getState().ui.sideW).toBe(320);
  expect(saved().sideW).toBeUndefined(); // 途中は、保存しない
  fireEvent.pointerMove(sep(), { pointerId: 1, clientX: 900 }); // 上限
  expect(useUi.getState().ui.sideW).toBe(480);
  fireEvent.pointerMove(sep(), { pointerId: 1, clientX: 170 }); // 下限と、畳む境（140）の間：下限で止まる。畳まない
  expect(useUi.getState().ui.sideW).toBe(200);
  expect(sep()).not.toHaveClass('willfold');
  fireEvent.pointerMove(sep(), { pointerId: 1, clientX: 350 });
  up(1);
  expect(sep()).not.toHaveClass('drag');
  expect(document.body).not.toHaveClass('resizing');
  expect(saved().sideW).toBe(350);
  expect(useUi.getState().ui.sideOpen).toBe(true);
});

test('狭めすぎ（140px 未満）：離すと畳む。途中は、「離すと畳まれます」の印と値（aria-valuetext）。130 から 140 以上へ戻せば、畳まない', () => {
  render(<SideResizer />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 2, clientX: 230 });
  fireEvent.pointerMove(sep(), { pointerId: 2, clientX: 139 });
  expect(sep()).toHaveClass('willfold');
  expect(sep().getAttribute('aria-valuetext')).toContain('離すと畳まれます');
  expect(useUi.getState().ui.sideOpen).toBe(true); // 離すまで、閉じない
  fireEvent.pointerMove(sep(), { pointerId: 2, clientX: 140 }); // ちょうど 140：畳まない
  expect(sep()).not.toHaveClass('willfold');
  fireEvent.pointerMove(sep(), { pointerId: 2, clientX: 60 });
  expect(sep()).toHaveClass('willfold');
  fireEvent.pointerMove(sep(), { pointerId: 2, clientX: 300 }); // 戻した
  expect(sep()).not.toHaveClass('willfold');
  up(2);
  expect(useUi.getState().ui.sideOpen).toBe(true);
  expect(saved().sideW).toBe(300);
});

test('畳んだあと、開き直すと、ドラッグを始めたときの幅に戻る（狭めている途中の幅ではない）。保存される', () => {
  document.body.innerHTML += '<button id="btn-side">☰</button>';
  act(() => useUi.getState().setSideW(360));
  render(<SideResizer />);
  fireEvent.pointerDown(sep(), { button: 0, pointerId: 3, clientX: 360 });
  fireEvent.pointerMove(sep(), { pointerId: 3, clientX: 250 });
  fireEvent.pointerMove(sep(), { pointerId: 3, clientX: 90 });
  up(3);
  expect(useUi.getState().ui.sideOpen).toBe(false); // 畳んだ
  expect(useUi.getState().ui.sideW).toBe(360); // 畳む直前（始めたとき）の幅
  expect(saved()).toMatchObject({ sideOpen: false, sideW: 360 });
  expect(document.activeElement?.id).toBe('btn-side'); // 取っ手が消えても、焦点は失われない
  act(() => useUi.getState().toggleSide()); // ☰ で開き直す
  expect(useUi.getState().ui.sideOpen).toBe(true);
  expect(useUi.getState().ui.sideW).toBe(360);
});

test('右ボタンでは、始まらない。取り込みのない移動は、無視', () => {
  render(<SideResizer />);
  fireEvent.pointerDown(sep(), { button: 2, pointerId: 4, clientX: 230 });
  expect(sep()).not.toHaveClass('drag');
  fireEvent.pointerMove(sep(), { pointerId: 4, clientX: 400 });
  expect(useUi.getState().ui.sideW).toBe(230);
});

test('窓が狭く、右のコメントが広いとき：上限は、窓 − 右 − 360（200 まで）。保存した幅は、書き換えない', () => {
  Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
  act(() => useUi.getState().setPanelW(500));
  act(() => useUi.getState().setSideW(480));
  render(<SideResizer />);
  expect(sep()).toHaveAttribute('aria-valuemax', '340'); // 1200 − 360 − 500
  expect(sep()).toHaveAttribute('aria-valuenow', '340'); // 保存した 480 は、収まる幅に抑える
  expect(useUi.getState().ui.sideW).toBe(480);
});

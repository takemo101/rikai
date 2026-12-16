// @vitest-environment jsdom
// トーストの読み上げ（RIK-055。UX の分析 P8）：読み上げの入れ物・通常と、エラーの role。
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Toast } from '../../../src/web/layout/Toast';
import { toast } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';
import { stubScroll } from '../panel/fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const $id = (id: string) => document.getElementById(id) as HTMLElement;

// ---- トースト ----

test('トースト：読み上げの入れ物（#toast-region）は、トーストが出る前から、画面にある。通常は polite・エラーは、#toast 自身が role="alert"（入れ物は off）', () => {
  render(<Toast />);
  const region = $id('toast-region');
  expect(region).toBeInTheDocument();
  expect(region).toHaveAttribute('aria-live', 'polite');
  expect($id('toast')).toHaveAttribute('hidden');
  expect($id('toast')).not.toHaveAttribute('role');

  act(() => toast('コピーしました'));
  expect($id('toast')).not.toHaveAttribute('hidden');
  expect($id('toast')).not.toHaveAttribute('role'); // 通常は、入れ物の polite が読み上げる
  expect($id('toast')).not.toHaveClass('err');
  expect(region).toHaveAttribute('aria-live', 'polite');
  expect(region).toContainElement($id('toast')); // 窓口の中に出る：後から出ても、読み上げられる

  act(() => toast('画像は 4 枚までです', true));
  expect($id('toast')).toHaveAttribute('role', 'alert');
  expect($id('toast')).toHaveClass('err');
  expect(region).toHaveAttribute('aria-live', 'off'); // 同じ文を、2 度、読み上げない
  expect(screen.getByRole('alert')).toHaveTextContent('画像は 4 枚までです');
});

// ---- AI に送る が押せない理由 ----

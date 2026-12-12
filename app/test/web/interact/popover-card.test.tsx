// @vitest-environment jsdom
// 最大表示（F74）の浮かぶカード（入力欄・スレッド）が同じに使うフック（`usePopoverCard.ts`）：
// `useCardModel`＝いまのページ・版の本文の model だけ（別のものが残っていれば null）・`useCardActions`＝カードを押しても本文を動かさず選ぶだけ（`focusThread`）・追加したあとの処理は右のパネルのもの（`afterComment`）。
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { useCardActions, useCardModel } from '../../../src/web/interact/usePopoverCard';
import type { View } from '../../../src/web/lib/view';
import { PanelContext } from '../../../src/web/panel/panelContext';
import { type DocModel, useDoc } from '../../../src/web/store/doc';
import { useUi } from '../../../src/web/store/ui';

afterEach(() => {
  useDoc.setState({ model: null });
  useUi.getState().setActive(null);
});

const viewOf = (key: string): View => ({ key }) as View;

test('useCardModel：いまの版の model だけ。別のページ・版の model は、使わない', () => {
  const model = { key: 'demo/root/v1' } as DocModel;
  useDoc.setState({ model });
  expect(renderHook(() => useCardModel(viewOf('demo/root/v1'))).result.current).toBe(model);
  expect(renderHook(() => useCardModel(viewOf('demo/root/v2'))).result.current).toBeNull();
  useDoc.setState({ model: null });
  expect(renderHook(() => useCardModel(viewOf('demo/root/v1'))).result.current).toBeNull();
});

test('useCardActions：`focusThread` は選ぶだけ（本文を動かさない）。`afterComment` は、右のパネルのものへ渡す。値は、パネルが変わらない限り、同じ', () => {
  const afterComment = vi.fn();
  const parent = { focusThread: vi.fn(), afterComment };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PanelContext.Provider value={parent}>{children}</PanelContext.Provider>
  );
  const { result, rerender } = renderHook(() => useCardActions(), { wrapper });
  const first = result.current;
  result.current.focusThread('t1', true);
  expect(useUi.getState().active).toBe('t1');
  expect(parent.focusThread).not.toHaveBeenCalled(); // 右のパネルの `focusThread`（本文を、画面の真ん中へ動かす）は、使わない
  result.current.afterComment('t2', 7);
  expect(afterComment).toHaveBeenCalledWith('t2', 7);
  rerender();
  expect(result.current).toBe(first);
});

test('useCardActions：右のパネルの外でも、落ちない（`afterComment` は、何もしない）', () => {
  const { result } = renderHook(() => useCardActions());
  expect(() => result.current.afterComment('t', 1)).not.toThrow();
});

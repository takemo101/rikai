// @vitest-environment jsdom
// HTML アプリの道具帯（RIK-055）：範囲と要素の選択の排他。
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppToolbar } from '../../../src/web/htmlapp/AppToolbar';
import type { AppFrame } from '../../../src/web/htmlapp/frameRegistry';
import type { FrameState } from '../../../src/web/htmlapp/frameState';
import { useUi } from '../../../src/web/store/ui';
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

// ---- トースト ----

test('要素を選ぶボタン：範囲を選んでいる間に押すと、範囲の選択を止めてから、要素の選択を始める。押している間に、もう一度押すと、やめる', async () => {
  let st: FrameState = { width: 'auto', mode: 'light', forced: false, avail: 600, picking: false };
  const subs = new Set<() => void>();
  const frame = {
    get: () => st,
    subscribe: (cb: () => void) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    setWidth: () => {},
    setMode: () => {},
    startPick: vi.fn(() => {
      st = { ...st, picking: true };
      for (const cb of subs) cb();
    }),
    cancelPick: vi.fn(() => {
      st = { ...st, picking: false };
      for (const cb of subs) cb();
    }),
  } as unknown as AppFrame;
  render(<AppToolbar frame={frame} />);
  const pick = document.querySelector('button[data-pick]') as HTMLButtonElement;

  act(() => useUi.getState().setRegMode('selecting'));
  fireEvent.click(pick);
  expect(useUi.getState().regMode).toBe('idle'); // 範囲の選択は、止まる
  expect(frame.startPick).toHaveBeenCalledTimes(1);
  expect(pick).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(pick); // もう一度：やめる（範囲には、触らない）
  expect(frame.cancelPick).toHaveBeenCalledTimes(1);
  expect(useUi.getState().regMode).toBe('idle');
});

// ---- 下書きの操作の近くに、「まだ AI には送られません」の手がかり（0.28.0。「AI に送る」を名前にそろえたあと、「追加」「保存」が、送ると取り違えられないように） ----

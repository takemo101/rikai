// @vitest-environment jsdom
// 上のバー（`PageBar.tsx`）と、命令的な島に React の根を載せる部品（`htmlapp/mountOnFrame.tsx`）：載せる・あとから「要素を選ぶ」を出し入れする・**枠を外すと根も外れ**、外したあとの描き直しは何もしない
// （React の描画の最中に外さないよう、外すのは、あとで）。
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { registerFrame } from '../../../src/web/htmlapp/frameBridge';
import { releaseApps } from '../../../src/web/htmlapp/frameRegistry';
import { initialFrameState } from '../../../src/web/htmlapp/frameState';
import { mountPageBar, type PageBarHandle } from '../../../src/web/htmlpage/PageBar';

let host: HTMLElement;
let bar: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  const inner = document.createElement('div');
  const iframe = document.createElement('iframe');
  inner.append(iframe);
  bar = document.createElement('div');
  host.append(bar, inner);
  document.body.append(host);
});
afterEach(() => {
  releaseApps(document);
  host.remove();
});

const frameOf = () => {
  const iframe = host.querySelector('iframe') as HTMLIFrameElement;
  return registerFrame(iframe, 0, true, true, initialFrameState('bar/p/1', 0, 'light', true));
};
const pick = (): Element | null => bar.querySelector('[data-pick]');

test('バーを載せる。「要素を選ぶ」は、あとから出し入れできる（枠は、作り直さない）', async () => {
  const frame = frameOf();
  let handle!: PageBarHandle;
  await act(async () => {
    handle = mountPageBar(bar, frame, true);
  });
  expect(bar.getAttribute('role')).toBe('group');
  expect(pick()).not.toBeNull();
  await act(async () => handle.setCanPick(false));
  expect(pick()).toBeNull();
  await act(async () => handle.setCanPick(true));
  expect(pick()).not.toBeNull();
});

test('枠を外すと、根も外れる（あとで）。外したあとの `setCanPick` は、何もしない', async () => {
  const frame = frameOf();
  let handle!: PageBarHandle;
  await act(async () => {
    handle = mountPageBar(bar, frame, true);
  });
  expect(bar.childElementCount).toBeGreaterThan(0);
  releaseApps(host);
  expect(bar.childElementCount).toBeGreaterThan(0); // その場では、外さない：描画の最中かもしれない
  await act(async () => {
    await Promise.resolve();
  });
  expect(bar.childElementCount).toBe(0);
  await act(async () => handle.setCanPick(true));
  expect(bar.childElementCount).toBe(0);
});

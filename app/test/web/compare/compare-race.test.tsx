// @vitest-environment jsdom
// 版を並べて比べる画面（F44）：描いている途中で、別の版を選んだ（取得が終わるまでは、前の表示のまま）。
// 前の描画が、取得中に終わったら、その結果（枠の写し）は、**見えている前の表示のもの**として使う（比較用ツールバーが、見えている枠に効く）。
// 取得が終わって、新しい描画が始まったら、前の描画の結果は、捨てる（新しい表示を、上書きしない）。
// 前の描画の終わりを、テストが保留・解放する（`fillDiagrams` の差し替え）。
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import type * as Diagrams from '../../../src/web/doc/render/diagrams';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  topicState,
} from '../helpers';

const hold = vi.hoisted(() => ({ on: false, parked: [] as Array<() => void> }));
vi.mock('../../../src/web/doc/render/diagrams', async (orig) => {
  const real = await orig<typeof Diagrams>();
  return {
    ...real,
    fillDiagrams: async (container: ParentNode) => {
      await real.fillDiagrams(container);
      if (hold.on) await new Promise<void>((r) => hold.parked.push(r));
    },
  };
});

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  hold.on = false;
  hold.parked = [];
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const doc = (v: number) =>
  `# 題\n\n共通の段落です。\n\n版 ${v} だけの内容。\n\n\`\`\`html-app height=120\n<p>枠 v${v}</p>\n\`\`\`\n`;
const select = (side: 'left' | 'right') =>
  document.querySelector(`[data-compare-select="${side}"]`) as HTMLSelectElement;
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('#compare iframe')];

test('取得中に、前の描画が終わっても：その枠の写しは、見えている枠に効く。取得が終わると、新しい描画に替わる', async () => {
  const { promise: v1Gate, resolve: openV1 } = Promise.withResolvers<void>();
  mockFetch(async (req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (req.path === '/api/topic/demo')
      return {
        body: topicState({
          meta: meta({ pages: { root: { title: '全体', parent: null, versions: 3, createdAt: '' } } }),
        }),
      };
    const p = /^\/api\/page\/demo\/root\/(\d+)$/.exec(req.path);
    if (!p) return undefined;
    const v = Number(p[1]);
    if (v === 1) await v1Gate; // v1 は、遅れて届く
    return { body: { markdown: doc(v) } };
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('共通の段落'));

  hold.on = true; // 最初の描画（v2 と v3）は、終わりを保留する
  fireEvent.click(byId('btn-compare'));
  await waitFor(() => expect(frames()).toHaveLength(2));
  await waitFor(() => expect(hold.parked).toHaveLength(1));
  // 描いている途中で、左を v1 にする（取得が終わるまでは、前の表示のまま）
  fireEvent.change(select('left'), { target: { value: '1' } });
  await waitFor(() => expect(byId('compare').querySelector('.cmpgrid')).toHaveClass('loading'));
  hold.on = false;
  hold.parked.shift()?.(); // 前の描画が、取得中に終わる

  // 比較用ツールバーは、見えている枠（前の表示）に効く
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^枠の幅/ })).toHaveLength(5));
  fireEvent.click(screen.getByRole('button', { name: '枠の幅：スマートフォン（375px）' }));
  await waitFor(() => expect(frames().map((f) => f.style.width)).toEqual(['375px', '375px']));

  // 取得が終わる：左は v1・右は v3 に替わり、選びは、新しい枠に引き継がれる
  openV1();
  await waitFor(() => expect(frames().map((f) => f.getAttribute('src'))[0]).toContain('/root/1/0'));
  await waitFor(() => expect(byId('compare').querySelector('.cmpgrid')).not.toHaveClass('loading'));
  expect(frames().map((f) => f.getAttribute('src'))).toEqual([
    '/appframe/demo/root/1/0?mode=light',
    '/appframe/demo/root/3/0?mode=light',
  ]);
  expect(frames().map((f) => f.style.width)).toEqual(['375px', '375px']);
  const left = [...document.querySelectorAll('#compare .cmpl:not(.cmpgap)')];
  expect(left.some((c) => c.textContent?.includes('版 1 だけ'))).toBe(true);
});

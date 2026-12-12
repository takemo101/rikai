// @vitest-environment jsdom
// Mermaid の描画の、キャッシュの上限（資料を直しながら読み続けても、図のソースごとの SVG が増え続けない：draw.io と同じ全消し）・描けた図は、失敗の印（`.mermaid-error`）を外す
import { beforeEach, expect, test, vi } from 'vitest';
import { fillMermaid } from '../../../src/web/doc/render/mermaid';

const render = vi.hoisted(() =>
  vi.fn(async (_id: string, code: string) => {
    if (code.includes('BAD')) throw new Error('構文エラー');
    return { svg: `<svg data-code="${code}"><text>図</text></svg>` };
  }),
);
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render } }));

const block = (code: string): HTMLElement => {
  const el = document.createElement('div');
  el.className = 'mermaid-block';
  el.dataset.mermaid = encodeURIComponent(code);
  return el;
};
const wrap = (...els: HTMLElement[]): HTMLElement => {
  const root = document.createElement('div');
  root.append(...els);
  return root;
};

beforeEach(() => {
  render.mockClear();
});

test('キャッシュには上限がある：60 件を超えると全消しして、最初の図は描き直す。直近の図は、残る', async () => {
  await fillMermaid(wrap(...Array.from({ length: 61 }, (_, i) => block(`graph cap${i}`))), 'light');
  expect(render).toHaveBeenCalledTimes(61);
  await fillMermaid(wrap(block('graph cap0')), 'light');
  await fillMermaid(wrap(block('graph cap60')), 'light');
  expect(render).toHaveBeenCalledTimes(62); // 最初の図だけが、描き直し。最後の図は、キャッシュ
});

test('描けた図は、前の失敗の印（.mermaid-error）を外す（描き直した図・キャッシュから置く図の、どちらも）', async () => {
  const el = block('BAD graph');
  await fillMermaid(wrap(el), 'light');
  expect(el).toHaveClass('mermaid-error');
  // ソースを直した：描き直して成功
  el.dataset.mermaid = encodeURIComponent('graph fixed');
  await fillMermaid(wrap(el), 'light');
  expect(el.querySelector('svg')).not.toBeNull();
  expect(el).not.toHaveClass('mermaid-error');
  // 失敗の印が残っている要素に、キャッシュにある図を置く
  const stale = block('graph fixed');
  stale.classList.add('mermaid-error');
  await fillMermaid(wrap(stale), 'light');
  expect(stale.querySelector('svg')).not.toBeNull();
  expect(stale).not.toHaveClass('mermaid-error');
});

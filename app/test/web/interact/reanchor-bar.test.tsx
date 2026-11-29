// @vitest-environment jsdom
// 付け直す先を選んでいる間（F70）：入口のバーは、「コメント」ではなく「ここに付ける」。押すと、選んだ文を、そのスレッドの新しい位置にする（POST /api/reanchor：スレッド・版・アンカー）。入力欄は、開かない。
// Esc で、選ぶ状態を抜ける（既存の Esc の順序の中）。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { type RefObject, useRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { topicKey } from '../../../src/web/api/queries';
import { queryClient } from '../../../src/web/api/queryClient';
import { markBlocks } from '../../../src/web/doc/render/blocks';
import { Interact } from '../../../src/web/interact/Interact';
import { escapeStep } from '../../../src/web/lib/escape';
import { parseHash } from '../../../src/web/lib/route';
import { buildView } from '../../../src/web/lib/view';
import { useUi } from '../../../src/web/store/ui';
import { installPointerCapture, meta, mockFetch, renderWithClient, resetAll, topicState } from '../helpers';

const q = <T extends Element>(sel: string): T => {
  const e = document.querySelector<T>(sel);
  if (!e) throw new Error(sel);
  return e;
};

function Harness({ view }: { view: ReturnType<typeof buildView> }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <QueryClientProvider client={queryClient}>
      <div id="docscroll" ref={ref}>
        <article id="article">
          <p id="p1">最初の段落の文</p>
        </article>
      </div>
      <Interact view={view} scrollRef={ref as RefObject<HTMLElement | null>} />
    </QueryClientProvider>
  );
}

let posts: { path: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  resetAll();
  installPointerCapture();
  posts = [];
  const t = topicState({ meta: meta({ pages: { root: { title: 'T', parent: null, versions: 2, createdAt: '' } } }) });
  queryClient.setQueryData(topicKey('demo'), t);
  location.hash = '#/demo/root';
  mockFetch(async (req) => {
    if (req.method === 'POST') {
      posts.push({ path: req.path, body: (req.body ?? {}) as Record<string, unknown> });
      return { body: { ok: true, thread: 't1' } };
    }
    if (req.path === '/api/topic/demo') return { body: t };
    return undefined;
  });
  Range.prototype.getBoundingClientRect = () => new DOMRect(200, 300, 120, 18);
  document.elementFromPoint = vi.fn(() => null);
});
afterEach(() => vi.useRealTimers());

async function mountAndSelect(): Promise<void> {
  vi.useFakeTimers();
  const t = queryClient.getQueryData(topicKey('demo')) as ReturnType<typeof topicState>;
  renderWithClient(<Harness view={buildView(parseHash('#/demo/root'), t)} />);
  markBlocks(q('#article'));
  const node = q('#p1').firstChild as Text;
  const r = document.createRange();
  r.setStart(node, 0);
  r.setEnd(node, 5);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(r);
  fireEvent.mouseUp(q('#p1'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5);
  });
}

test('選ぶ状態の間：バーは「ここに付ける」（「コメント」は出ない）。押すと reanchor を POST（スレッド・最新版・選んだ文）。入力欄は開かない。成功すると、状態を抜ける', async () => {
  useUi.setState({ reanchor: 't1' });
  await mountAndSelect();
  expect(document.querySelector('#act-comment')).toBeNull();
  expect(q('#act-reanchor').textContent).toBe('ここに付ける');
  vi.useRealTimers();
  fireEvent.click(q('#act-reanchor'));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]?.path).toBe('/api/reanchor');
  expect(posts[0]?.body).toMatchObject({
    topic: 'demo',
    thread: 't1',
    version: 2,
    anchor: { quote: '最初の段落', blockId: 'b0' },
  });
  await waitFor(() => expect(useUi.getState().reanchor).toBeNull());
  expect(useUi.getState().composer).toBeNull();
});

test('選ぶ状態でなければ、今までどおり「コメント」（入力欄が開く）', async () => {
  await mountAndSelect();
  expect(document.querySelector('#act-reanchor')).toBeNull();
  fireEvent.click(q('#act-comment'));
  expect(useUi.getState().composer?.anchor.quote).toBe('最初の段落');
  expect(posts).toHaveLength(0);
});

test('Esc：選ぶ状態を抜ける（ほかの Esc の処理より先。もう一度では、何も起きない）', () => {
  useUi.setState({ reanchor: 't1' });
  expect(escapeStep()).toBe(true);
  expect(useUi.getState().reanchor).toBeNull();
  expect(escapeStep()).toBe(false);
});

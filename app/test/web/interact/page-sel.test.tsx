// @vitest-environment jsdom
// 枠の中で、利用者が文を選んだ（`htmlpage/pageSel.ts`：検査済み）→ 入口のバー（`#actbar`）が、その位置に「コメント」を出す。選びが外れたら、隠す。押すと、枠の選択のアンカーで、入力欄が開く。
// 出さない：最新版でない・範囲を選んでいる間。HTML のページでは、範囲の入口（#regbtn）は、まだ出さない。Markdown のページの本文の選択は、変わらない（reanchor-bar.test.tsx・interact.test.tsx）。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react';
import { type RefObject, useRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { topicKey } from '../../../src/web/api/queries';
import { queryClient } from '../../../src/web/api/queryClient';
import { usePageSel } from '../../../src/web/htmlpage/pageSel';
import { Interact } from '../../../src/web/interact/Interact';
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
        <article id="article" className="htmlpage" />
      </div>
      <Interact view={view} scrollRef={ref as RefObject<HTMLElement | null>} />
    </QueryClientProvider>
  );
}

const anchor = {
  blockId: 'f1',
  blockHash: 'a1',
  blockTag: '',
  blockText: '',
  quote: '枠の中の文',
  prefix: '前',
  suffix: '後',
  label: '',
};

function mount(versions = 2, shown?: number) {
  const t = topicState({
    meta: meta({ pages: { root: { title: 'T', parent: null, versions, createdAt: '', kind: 'html' } } }),
  });
  queryClient.setQueryData(topicKey('demo'), t);
  location.hash = `#/demo/root${shown ? `/v${shown}` : ''}`;
  mockFetch(async (req) => (req.path === '/api/topic/demo' ? { body: t } : undefined));
  renderWithClient(<Harness view={buildView(parseHash(location.hash), t)} />);
}
const show = (right = 400, top = 120): void => void act(() => usePageSel.getState().show({ anchor, right, top }));

beforeEach(() => {
  resetAll();
  installPointerCapture();
  usePageSel.setState({ sel: null });
  document.elementFromPoint = vi.fn(() => null);
});
afterEach(() => vi.restoreAllMocks());

test('枠の中の選択が届くと、バー（#actbar）が出る。押すと、その文のアンカーで入力欄が開く（枠の選択のアンカー：quote・前後の文脈・始まりのブロック）', () => {
  mount();
  expect(q<HTMLElement>('#actbar').hidden).toBe(true);
  show();
  expect(q<HTMLElement>('#actbar').hidden).toBe(false);
  fireEvent.click(q('#act-comment'));
  expect(useUi.getState().composer?.anchor).toEqual(anchor);
  expect(q<HTMLElement>('#actbar').hidden).toBe(true); // 入力欄を開いたら、隠す
});

test('選びが外れる（枠が none を送る）と、バーを隠す。ブロックのバー（マウスを置いたとき）は、枠の選択を消さない', () => {
  mount();
  show();
  expect(q<HTMLElement>('#actbar').hidden).toBe(false);
  act(() => usePageSel.getState().clear());
  expect(q<HTMLElement>('#actbar').hidden).toBe(true);
});

test('最新版でない版・範囲を選んでいる間は、出さない（コメントは、最新版にだけ）。範囲の入口（#regbtn）は、HTML のページでは、まだ出さない', () => {
  mount(2, 1); // v1 を見ている（最新は v2）
  show();
  expect(q<HTMLElement>('#actbar').hidden).toBe(true);
  expect(q<HTMLElement>('#regbtn').hidden).toBe(true);
});

test('範囲を選んでいる間（regMode）は出さない。入力欄が開いたら、隠す', () => {
  mount();
  useUi.setState({ regMode: 'selecting' });
  show();
  expect(q<HTMLElement>('#actbar').hidden).toBe(true);
  useUi.setState({ regMode: 'idle' });
  show(401);
  expect(q<HTMLElement>('#actbar').hidden).toBe(false);
  act(() => {
    useUi.setState({ composer: { id: 9, anchor } });
  });
  expect(q<HTMLElement>('#actbar').hidden).toBe(true);
});

test('付け直す先を選んでいる間（F70）：バーは「ここに付ける」（枠の中の文も、付け直す先に選べる）', () => {
  useUi.setState({ reanchor: 't1' });
  mount();
  show();
  expect(q<HTMLElement>('#actbar').hidden).toBe(false);
  expect(document.querySelector('#act-comment')).toBeNull();
  expect(q('#act-reanchor').textContent).toBe('ここに付ける');
});

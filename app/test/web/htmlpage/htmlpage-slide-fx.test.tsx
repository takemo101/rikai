// @vitest-environment jsdom
// スライド表示の動き（F73・SL4）の、画面の側：枠へ `fx`（動きの量・切り替え）を送る（枠の `page-doc` が届いたとき・`ui` の変化・OS の「視差効果を減らす」の変化）・選んだスレッドの対象を `pulse` で頼む（別のスライドなら、移るのを待つ）・
// 操作帯の「段階 a/b」と、▶ が段階を先に進める・「表示」の設定（動き・切り替え）。jsdom は iframe を読み込まない：枠からの知らせは、テストが送る（`deckFixture`）。実際の動きは、実際の Chrome の e2e（`e2e/slide-fx.spec.ts`）。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import { UI_KEY } from '../../../src/web/lib/storage';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture, slideStateMessage } from '../../support/page-frame';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  thread,
  topicState,
} from '../helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  useSlides.setState({
    key: null,
    active: false,
    rev: 0,
    items: [],
    ready: false,
    cur: 0,
    step: 0,
    go: null,
    move: null,
  });
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const DECK_SRC =
  '<!doctype html><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section><section class="slide"><h1>三</h1></section>';
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' },
    other: { title: 'ほか', parent: null, versions: 1, createdAt: '', kind: 'html' },
  },
};
const SPECS = [
  { blocks: [{ text: '一枚目の本文', heading: 1 as const }], title: '一枚目', steps: 3 },
  { blocks: [{ text: '二枚目の本文', heading: 1 as const }], title: '二枚目' },
  { blocks: [{ text: '三枚目の本文', heading: 1 as const }], title: '三枚目', steps: 2 },
];
const anchorOf = (quote: string) => ({
  blockId: 'f0',
  blockHash: 'x',
  blockTag: 'h1',
  blockText: quote,
  quote,
  prefix: '',
  suffix: '',
  label: '',
});

function server(
  threads = [
    thread({ id: 't1', anchor: anchorOf('三枚目の本文') }),
    thread({ id: 't2', anchor: anchorOf('一枚目の本文') }),
  ],
) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta), threads }) };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path)) return { body: { kind: 'html', html: DECK_SRC } };
    if (/^\/api\/page\/demo\/other\/1$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><h1>ふつう</h1>' } };
    return undefined;
  });
}
const frame = () => document.querySelector<HTMLIFrameElement>('#article iframe.appframe');
const fromFrame = (data: Record<string, unknown>) => {
  const win = frame()?.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source: win }));
  });
};
const count = () => document.querySelector('.deckbar .dk-count')?.textContent;

async function openDeck(threads?: Parameters<typeof server>[0]) {
  server(threads);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(frame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  const fx = deckFixture(SPECS);
  fromFrame(fx.docMessage);
  fromFrame(fx.slidesMsg);
  fromFrame(slideStateMessage(1, 0, 1));
  await waitFor(() => expect(count()).toBe('1 / 3'));
  return { sent };
}
const of = (sent: Record<string, unknown>[], type: string) => sent.filter((m) => m.type === type);

function fakeMatchMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    matches: initial,
    addEventListener: (_t: string, cb: () => void) => void listeners.add(cb),
    removeEventListener: (_t: string, cb: () => void) => void listeners.delete(cb),
  };
  const other = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal('matchMedia', (q: string) => (q.includes('prefers-reduced-motion') ? mq : other)); // 外観（ダーク）などの問い合わせは、別
  return Object.assign(
    (v: boolean) => {
      mq.matches = v;
      for (const cb of [...listeners]) cb();
    },
    { listeners: () => listeners.size },
  );
}

test('`fx`：枠の `page-doc` が届いたとき、動きの量（`auto` は OS の設定で解決した値）・切り替えを送る。OS の「視差効果を減らす」が変わったら、追従して送り直す', async () => {
  const setReduced = fakeMatchMedia(false);
  const { sent } = await openDeck();
  expect(of(sent, 'fx')).toEqual([{ __rikai: 1, type: 'fx', motion: 'full', transition: 'slide' }]);
  act(() => setReduced(true));
  expect(of(sent, 'fx').at(-1)).toEqual({ __rikai: 1, type: 'fx', motion: 'none', transition: 'slide' });
  act(() => setReduced(false));
  expect(of(sent, 'fx').at(-1)).toMatchObject({ motion: 'full' });
});

test('進み具合の線をつかんでいる間は、枠の動きを止める：`fx`（none・none）が先に届き、そのあとに `goto`。離すと、設定の値（full・slide）を送り直す。枠の位置は、枠の `slide-state` で決まる', async () => {
  fakeMatchMedia(false);
  const { sent } = await openDeck();
  const from = sent.length;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const w = this.classList.contains('dk-track') ? 300 : 0; // 3 枚：1 枚 100px（x = 0〜300）
    return { left: 0, right: w, width: w, top: 0, bottom: 0, height: 0, x: 0, y: 0 } as DOMRect;
  });
  const bar = document.querySelector('.deckbar .dk-bar') as HTMLElement;
  expect(bar.getAttribute('role')).toBe('slider');
  fireEvent.pointerDown(bar, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 250 });
  expect(useSlides.getState().scrubbing).toBe(true);
  expect(sent.slice(from)).toEqual([{ __rikai: 1, type: 'fx', motion: 'none', transition: 'none' }]);
  fireEvent.pointerUp(bar, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 0, clientX: 250 });
  expect(sent.slice(from)).toEqual([
    { __rikai: 1, type: 'fx', motion: 'none', transition: 'none' },
    { __rikai: 1, type: 'goto', rev: 1, slide: 2, step: 1 }, // 3 枚目：段階 2 つ。先頭＝最初の段階
    { __rikai: 1, type: 'fx', motion: 'full', transition: 'slide' },
  ]);
  expect(count()).toBe('1 / 3'); // 楽観的に書き換えない
  fromFrame(slideStateMessage(1, 2, 1));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  expect(bar.getAttribute('aria-valuenow')).toBe('3');
});

test('OS が「視差効果を減らす」のとき、`auto` は `none`。`ui.motion` を選ぶと、OS に関係なく、その値。切り替えも、すぐ送る。保存される（`rikai-ui`）', async () => {
  fakeMatchMedia(true);
  const { sent } = await openDeck();
  expect(of(sent, 'fx')[0]).toMatchObject({ motion: 'none' });
  act(() => useUi.getState().setMotion('calm'));
  expect(of(sent, 'fx').at(-1)).toMatchObject({ motion: 'calm', transition: 'slide' });
  act(() => useUi.getState().setTransition('zoom'));
  expect(of(sent, 'fx').at(-1)).toMatchObject({ motion: 'calm', transition: 'zoom' });
  act(() => useUi.getState().setMotion('auto'));
  expect(of(sent, 'fx').at(-1)).toMatchObject({ motion: 'none' });
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({ motion: 'auto', transition: 'zoom' });
});

test('「表示」の設定：「スライドの動き」「スライドの切り替え」を選べる。選ぶと保存される。「既定に戻す」は、本文の見え方だけ（動きの設定は残る）', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  fireEvent.click(document.getElementById('btn-view') as HTMLElement);
  const motion = document.querySelector<HTMLSelectElement>('.viewfx select[name$="-motion"]');
  const trans = document.querySelector<HTMLSelectElement>('.viewfx select[name$="-transition"]');
  expect([...(motion?.options ?? [])].map((o) => o.value)).toEqual(['auto', 'full', 'calm', 'none']);
  expect([...(trans?.options ?? [])].map((o) => o.value)).toEqual(['slide', 'fade', 'zoom', 'none']);
  fireEvent.change(motion as HTMLSelectElement, { target: { value: 'none' } });
  fireEvent.change(trans as HTMLSelectElement, { target: { value: 'fade' } });
  expect(useUi.getState().ui).toMatchObject({ motion: 'none', transition: 'fade' });
  fireEvent.click(document.querySelector('.viewreset') as HTMLElement);
  expect(useUi.getState().ui).toMatchObject({ motion: 'none', transition: 'fade' });
  expect(document.querySelectorAll('.viewpop input:checked')).toHaveLength(3); // 本文の見え方のラジオは、3 つのまま
});

test('「表示」の設定：スライドの動きは、スライド表示のあいだだけ出る（ほかのページの「表示」は、これまでどおり）', async () => {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta), threads: [] }) };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><h1>ふつう</h1>' } };
    return undefined;
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  fireEvent.click(document.getElementById('btn-view') as HTMLElement);
  expect(document.querySelector('.viewpop')).not.toBeNull();
  expect(document.querySelector('.viewpop select')).toBeNull();
  expect(document.querySelectorAll('.viewpop input:checked')).toHaveLength(3);
});

test('操作帯：段階のあるスライドは「段階 a/b」。▶ は、段階を先に進め（`goto` の `step`）、出し終えたら次のスライドへ。◀ は、戻る向き', async () => {
  const { sent } = await openDeck();
  expect(document.querySelector('.deckbar .dk-step')?.textContent).toBe('段階 1/3');
  const next = document.querySelector('.deckbar .dk-next') as HTMLButtonElement;
  const prev = document.querySelector('.deckbar .dk-prev') as HTMLButtonElement;
  fireEvent.click(next);
  expect(of(sent, 'goto').at(-1)).toEqual({ __rikai: 1, type: 'goto', rev: 1, slide: 0, step: 2 });
  fromFrame(slideStateMessage(1, 0, 2));
  await waitFor(() => expect(document.querySelector('.deckbar .dk-step')?.textContent).toBe('段階 2/3'));
  fireEvent.click(next);
  fromFrame(slideStateMessage(1, 0, 3));
  await waitFor(() => expect(document.querySelector('.deckbar .dk-step')?.textContent).toBe('段階 3/3'));
  expect(document.querySelector('.deckbar .dk-bar .dk-fill')?.getAttribute('style')).toContain('33%'); // 1 枚目を出し終えた：1 / 3
  fireEvent.click(next); // 出し終えた：次のスライド（段階なし）
  expect(of(sent, 'goto').at(-1)).toMatchObject({ slide: 1, step: 0 });
  fromFrame(slideStateMessage(1, 1, 0));
  await waitFor(() => expect(count()).toBe('2 / 3'));
  expect(document.querySelector('.deckbar .dk-step')).toBeNull(); // 段階のないスライド
  fireEvent.click(next); // 3 枚目：最初の段階が出た状態で入る
  expect(of(sent, 'goto').at(-1)).toMatchObject({ slide: 2, step: 1 });
  fromFrame(slideStateMessage(1, 2, 1));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  fireEvent.click(prev); // 2 段階目以降でなければ、前のスライドへ（出し終えた状態）
  expect(of(sent, 'goto').at(-1)).toMatchObject({ slide: 1, step: 0 });
});

test('`pulse`：選んだスレッド（`focusThread`）の対象を、枠へ頼む。同じスライドなら、すぐ（`rev` つき・`tid` なし）。同じスレッドをもう一度押しても、送る（`focusSeq`）', async () => {
  const { sent } = await openDeck();
  const t2 = thread({ id: 't2', anchor: anchorOf('一枚目の本文') });
  act(() => useUi.getState().focusThread(t2));
  await waitFor(() => expect(of(sent, 'pulse')).toHaveLength(1));
  const p = of(sent, 'pulse')[0] as Record<string, unknown>;
  expect(p).toMatchObject({ __rikai: 1, type: 'pulse', rev: 1, k: 'text' });
  expect(p).not.toHaveProperty('tid');
  expect(Number.isInteger(p.s) && Number.isInteger(p.e) && (p.e as number) > (p.s as number)).toBe(true);
  act(() => useUi.getState().focusThread(t2));
  await waitFor(() => expect(of(sent, 'pulse')).toHaveLength(2));
});

test('`pulse`：別のスライドの対象は、そのスライドへ移るのを待ち、切り替えの動きが終わってから。移らなければ、送らない。続けて別のカード：最後だけ', async () => {
  const { sent } = await openDeck();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const t1 = thread({ id: 't1', anchor: anchorOf('三枚目の本文') });
    const t2 = thread({ id: 't2', anchor: anchorOf('一枚目の本文') });
    act(() => useUi.getState().focusThread(t1)); // 3 枚目：いまは 1 枚目
    expect(of(sent, 'pulse')).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(900)); // 移らない（待ちが切れる）
    act(() => void vi.advanceTimersByTime(2000));
    expect(of(sent, 'pulse')).toHaveLength(0);
    // 移る：動きが終わってから
    act(() => useUi.getState().focusThread(t1));
    fromFrame(slideStateMessage(1, 2, 2));
    act(() => void vi.advanceTimersByTime(200));
    expect(of(sent, 'pulse')).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(400));
    expect(of(sent, 'pulse')).toHaveLength(1);
    // 続けて別のカード：1 枚目のカードの待ちの途中で、いまのスライド（3 枚目）のカードを押す → 後のものだけ（前の待ちは、取り消される）
    act(() => useUi.getState().focusThread(t2));
    act(() => useUi.getState().focusThread(t1));
    expect(of(sent, 'pulse')).toHaveLength(2); // 3 枚目のカード：いまのスライドなので、すぐ
    fromFrame(slideStateMessage(1, 0, 3)); // 1 枚目へ移っても、取り消した待ちは、光らせない
    act(() => void vi.advanceTimersByTime(1500));
    expect(of(sent, 'pulse')).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

test('`pulse`：位置のないスレッド（別のページ・見つからない文）・スレッドなしは、送らない', async () => {
  const { sent } = await openDeck([
    thread({ id: 'tx', page: 'other', anchor: anchorOf('一枚目の本文') }),
    thread({ id: 'ty', anchor: anchorOf('どこにもない文') }),
  ]);
  act(() => useUi.getState().focusThread(thread({ id: 'tx', page: 'other', anchor: anchorOf('一枚目の本文') })));
  act(() => useUi.getState().focusThread(thread({ id: 'ty', anchor: anchorOf('どこにもない文') })));
  act(() => useUi.getState().setActive('t-none'));
  act(() => useUi.getState().setActive(null));
  await new Promise((r) => setTimeout(r, 50));
  expect(of(sent, 'pulse')).toHaveLength(0);
});

test('スライド表示を離れる（規約のないページへ移る）：購読（`ui` の変化・OS の設定の変化）と、強調の待ちを、すべて解く。離れたあとの変化は、枠へ送らない', async () => {
  const setReduced = fakeMatchMedia(false);
  const unsubs: Array<() => void> = [];
  const real = useUi.subscribe;
  vi.spyOn(useUi, 'subscribe').mockImplementation(((l: never) => {
    const off = vi.fn(real(l));
    if (new Error().stack?.includes('pageSlides')) unsubs.push(off); // スライド表示の枠が作った購読だけ
    return off;
  }) as never);
  const { sent } = await openDeck();
  expect(setReduced.listeners()).toBe(1);
  expect(unsubs.length).toBeGreaterThan(0);
  location.hash = '#/demo/other';
  await waitFor(() => expect(document.getElementById('article')?.classList.contains('deck')).toBe(false));
  expect(setReduced.listeners()).toBe(0);
  for (const off of unsubs) expect(off).toHaveBeenCalled();
  const n = of(sent, 'fx').length;
  act(() => useUi.getState().setMotion('calm'));
  act(() => setReduced(true));
  expect(of(sent, 'fx')).toHaveLength(n);
});

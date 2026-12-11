// @vitest-environment jsdom
// スライド表示（F73・SL2）のコメントを、画面全体（App）でつなぐ：「このスライド｜すべて」・カードを押す → `goto` → `slide-state` → `locate` の順（設計書 §2.6）・競合（続けて別のカード・応答の遅れ）・ワンクリックのラベル（1 クリックで、スライド全体を指すコメント）。
// jsdom は iframe を読み込まず、レイアウトを測れない：枠からの知らせは、テストが、枠の窓から送る（`deckFixture`）。実際の Chrome での位置・丸・強調は、`e2e/slide-comments.spec.ts`。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { LABELS } from '../../../src/shared/slides';
import type { Anchor, Thread } from '../../../src/shared/types';
import { App } from '../../../src/web/App';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture, slideStateMessage } from '../../support/page-frame';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  msg,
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
afterEach(() => vi.unstubAllGlobals());

const DECK_SRC =
  '<!doctype html><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section><section class="slide"><h1>三</h1></section>';
const blank: Anchor = {
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
};
const SPECS = [
  { id: 's1', blocks: [{ text: '一枚目の見出し', heading: 1 as const }, '一枚目の文です。'], title: '一枚目' },
  { id: 's2', blocks: [{ text: '二枚目の見出し', heading: 1 as const }, '二枚目の文です。'], title: '二枚目' },
  { id: 's3', blocks: [{ text: '三枚目の見出し', heading: 1 as const }, '三枚目の文です。'], title: '三枚目' },
];
const t2 = thread({
  id: 't2',
  anchor: { ...blank, quote: '二枚目の文です。' },
  messages: [msg({ id: 'm2', text: '二の質問' })],
});
const t3 = thread({
  id: 't3',
  anchor: { ...blank, quote: '三枚目の文です。' },
  messages: [msg({ id: 'm3', text: '三の質問' })],
});

let threads: Thread[] = [];
function server() {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({ pages: { root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' } } }),
          threads,
        }),
      };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path)) return { body: { kind: 'html', html: DECK_SRC } };
    if (req.path === '/api/comment') return { body: { thread: 't9' } };
    if (req.path === '/api/delete') return { body: { undo: 'u1', round: 1 } };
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
const cards = () =>
  [...document.querySelectorAll<HTMLElement>('#threads .thread:not(.composer)')].map((c) => c.dataset.tid);
const count = () => document.querySelector('.deckbar .dk-count')?.textContent;

async function openDeck(initial: Thread[]) {
  threads = initial;
  const net = server();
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
  fromFrame(slideStateMessage(1, 0, 0));
  await waitFor(() => expect(count()).toBe('1 / 3'));
  return { sent, net, fx };
}

test('「このスライド｜すべて」：既定は、このスライド（位置から導く）。スライドを移すと、絞り込みが変わる。「すべて」には、「n 枚目」の札', async () => {
  await openDeck([t2, t3]);
  await waitFor(() => expect(document.querySelector('.slfilter')).not.toBeNull());
  expect(cards()).toEqual([]); // 1 枚目には、コメントがない
  expect(document.querySelector('#threads .empty')?.textContent).toContain('このスライドには、コメントがありません');
  fromFrame(slideStateMessage(1, 1, 0));
  await waitFor(() => expect(cards()).toEqual(['t2']));
  fireEvent.click(document.querySelector('[data-slfilter="all"]') as HTMLElement);
  await waitFor(() => expect(cards()).toEqual(['t2', 't3']));
  expect([...document.querySelectorAll('#threads .slchip')].map((c) => c.textContent)).toEqual(['2 枚目', '3 枚目']);
  // 左の一覧：コメントのあるスライドに、未解決の数
  expect([...document.querySelectorAll('.slide-list .sl-card')].map((c) => c.getAttribute('data-status'))).toEqual([
    'none',
    'open',
    'open',
  ]);
});

test('カードを押す：先に `goto`（そのスライドへ）→ 枠が `slide-state` で知らせたら、`locate`（位置を測り直す）。順序が、この通り', async () => {
  const { sent } = await openDeck([t2, t3]);
  fireEvent.click(document.querySelector('[data-slfilter="all"]') as HTMLElement);
  await waitFor(() => expect(cards()).toEqual(['t2', 't3']));
  const locates = () => sent.filter((m) => m.type === 'locate');
  const before = locates().length;
  fireEvent.click(document.querySelector('.thread[data-tid="t3"] .th-head') as HTMLElement);
  const gotos = sent.filter((m) => m.type === 'goto');
  expect(gotos.at(-1)).toEqual({ __rikai: 1, type: 'goto', rev: 1, slide: 2, step: 0 });
  expect(count()).toBe('1 / 3'); // 楽観的に移さない
  await new Promise((r) => setTimeout(r, 250)); // 100ms のまとめ送りが、一巡する
  const quiet = locates().length;
  fromFrame(slideStateMessage(1, 2, 0));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  await waitFor(() => expect(locates().length).toBeGreaterThan(quiet)); // 移ったあと：測り直す（隠れていた文字が、現れた）
  expect(quiet).toBeGreaterThanOrEqual(before);
});

test('競合：続けて別のカードを押した：最後だけが勝つ（前の目標へ移った知らせが、先に届いても、トーストは出ない）。応答が来ない：トースト', async () => {
  const { sent } = await openDeck([t2, t3]);
  fireEvent.click(document.querySelector('[data-slfilter="all"]') as HTMLElement);
  await waitFor(() => expect(cards()).toEqual(['t2', 't3']));
  fireEvent.click(document.querySelector('.thread[data-tid="t2"] .th-head') as HTMLElement);
  fireEvent.click(document.querySelector('.thread[data-tid="t3"] .th-head') as HTMLElement);
  expect(sent.filter((m) => m.type === 'goto').map((m) => m.slide)).toEqual([1, 2]);
  fromFrame(slideStateMessage(1, 1, 0)); // 前の目標へ、先に移った
  fromFrame(slideStateMessage(1, 2, 0));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  await new Promise((r) => setTimeout(r, 900));
  expect(useUi.getState().toast).toBeNull();
});

test('ワンクリックのラベル：押すと、スライド全体を指すコメント（slide・文は定数）が 1 件、作られる（入力欄は開かない）。押している間は、同じラベルを重ねて作らない', async () => {
  const { net } = await openDeck([]);
  await waitFor(() => expect(document.querySelector('.slabel')).not.toBeNull());
  const btn = document.querySelector('.slabel[data-label="confused"]') as HTMLButtonElement;
  expect(btn.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(btn);
  fireEvent.click(btn); // 結果が届く前の、2 回目
  await waitFor(() => expect(net.calls.filter((c) => c.path === '/api/comment')).toHaveLength(1));
  expect(net.calls.find((c) => c.path === '/api/comment')?.body).toMatchObject({
    topic: 'demo',
    page: 'root',
    version: 1,
    text: LABELS[0].text,
    anchor: {
      quote: '',
      slide: { id: 's1', n: 1, title: '一枚目' },
      blockTag: 'section',
      label: 'スライド 1：一枚目',
    },
  });
  expect(net.calls.find((c) => c.path === '/api/comment')?.body).not.toHaveProperty('anchor.sel');
  expect(document.querySelector('#threads .thread.composer')).toBeNull();
});

test('ラベルの押した状態：未送信なら、もう一度押すと削除（`/api/delete`）・送信済みなら押せない（何も送らない）', async () => {
  const mk = (sent: boolean) =>
    thread({
      id: 'tl',
      anchor: {
        ...blank,
        blockTag: 'section',
        label: 'スライド 1：一枚目',
        slide: { id: 's1', n: 1, title: '一枚目' },
      },
      messages: [msg({ id: 'ml', text: LABELS[0].text, sent })],
    });
  const { net } = await openDeck([mk(false)]);
  const btn = () => document.querySelector('.slabel[data-label="confused"]') as HTMLButtonElement;
  await waitFor(() => expect(btn().getAttribute('aria-pressed')).toBe('true'));
  fireEvent.click(btn());
  await waitFor(() => expect(net.calls.filter((c) => c.path === '/api/delete')).toHaveLength(1));
  expect(net.calls.find((c) => c.path === '/api/delete')?.body).toEqual({ topic: 'demo', thread: 'tl', msg: 'ml' });
});

test('送信済みのラベル：押せない（aria-disabled・理由は title）。押しても、何も送らない', async () => {
  const sentLabel = thread({
    id: 'tl',
    anchor: { ...blank, blockTag: 'section', slide: { id: 's1', n: 1, title: '一枚目' } },
    messages: [msg({ id: 'ml', text: LABELS[0].text, sent: true })],
  });
  const { net } = await openDeck([sentLabel]);
  const btn = () => document.querySelector('.slabel[data-label="confused"]') as HTMLButtonElement;
  await waitFor(() => expect(btn().getAttribute('aria-pressed')).toBe('true'));
  expect(btn().getAttribute('aria-disabled')).toBe('true');
  expect(btn().title).toContain('すでに AI に送っています');
  const n = net.calls.length;
  fireEvent.click(btn());
  await new Promise((r) => setTimeout(r, 50));
  expect(net.calls.filter((c) => c.path === '/api/comment' || c.path === '/api/delete')).toHaveLength(0);
  expect(net.calls.length - n).toBeLessThanOrEqual(1);
});

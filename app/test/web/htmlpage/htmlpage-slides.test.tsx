// @vitest-environment jsdom
// スライド表示（F73・SL1）を、画面全体（App）でつなぐ：規約のページに「通常｜スライド」が出る・スライドで開く（枠は `?deck=1`）・枠が送る `page-doc`（`slide` つき）・`slides`・`slide-state` が、左の一覧・操作帯・解説欄に届く。
// jsdom は iframe を読み込まず、レイアウトを測れない：枠からの知らせは、テストが、枠の窓から送る（`test/support/page-frame.ts` の `deckFixture`：親の検査を通る正しい形）。舞台の縮小・`100vh`・実際の橋は、実際の Chrome の e2e（`e2e/slides.spec.ts`）。
// 敵意のある入力（偽の `slides`・`slide-state`・古い `rev`）は、親の検査が捨てる：表示を変えるだけで、コメント・保存に触れない。
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture, navMessage, slideStateMessage, slidesMessage } from '../../support/page-frame';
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
    go: null,
    move: null,
  });
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const DECK_SRC =
  '<!doctype html><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section><section class="slide"><h1>三</h1></section>';
const PLAIN_SRC = '<!doctype html><h1>ふつう</h1><p>本文</p>';
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' },
    other: { title: 'ほか', parent: null, versions: 1, createdAt: '', kind: 'html' },
  },
};

/** `root`：`html`・`other`：規約のない HTML のページ */
function server(html: string) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta), threads: [] }) };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path)) return { body: { kind: 'html', html } };
    if (/^\/api\/page\/demo\/other\/1$/.test(req.path)) return { body: { kind: 'html', html: PLAIN_SRC } };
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
const SPECS = [
  { blocks: [{ text: '一', heading: 1 as const }], title: '一枚目', note: '一枚目の解説' },
  { blocks: [{ text: '二', heading: 1 as const }], title: '二枚目', note: '<b>強い</b>解説' },
  { blocks: [{ text: '三', heading: 1 as const }], title: '三枚目' },
];
const buttons = () => ({
  prev: document.querySelector<HTMLButtonElement>('.deckbar .dk-prev') as HTMLButtonElement,
  next: document.querySelector<HTMLButtonElement>('.deckbar .dk-next') as HTMLButtonElement,
});
const count = () => document.querySelector('.deckbar .dk-count')?.textContent;
const cardTitles = () => [...document.querySelectorAll('.slide-list .sl-t')].map((e) => e.textContent);

/** ページを開いて、枠が送る `page-doc`・`slides`・`slide-state`（最初の位置）を届ける。`sent`：画面が枠へ送ったメッセージ */
async function openDeck(html = DECK_SRC) {
  server(html);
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
  fromFrame(slideStateMessage(1, 0));
  return { sent, fx };
}

test('規約のないページ：「通常｜スライド」が出ない。枠は `?deck=1` なし。スライドの操作帯・一覧も出ない', async () => {
  server(PLAIN_SRC);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  expect(document.querySelector('.viewseg')).toBeNull();
  expect(frame()?.getAttribute('src')).not.toContain('deck');
  expect(document.querySelector('.deckbar')).toBeNull();
  expect(document.getElementById('article')?.classList.contains('deck')).toBe(false);
  expect(useSlides.getState().active).toBe(false);
});

test('規約のページ：いつも「スライド」で開く（枠は `?deck=1`・隔離は同じ）。「通常｜スライド」の切り替えは、出さない（上のバーも、空なら出ない）', async () => {
  server(DECK_SRC);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  expect(frame()?.getAttribute('src')).toMatch(/\/page\?mode=(light|dark)&deck=1$/);
  expect(frame()?.getAttribute('sandbox')).toBe('allow-scripts');
  expect(document.querySelector('.viewseg')).toBeNull();
  expect(document.querySelector('#docbar [data-view]')).toBeNull();
  expect((document.getElementById('docbar') as HTMLElement).hidden).toBe(true); // 版が 1 つ・子でない：ほかに出すものがない
  expect(document.getElementById('article')?.classList.contains('deck')).toBe(true);
  expect(document.querySelector('.stagewrap .appview .appscale > iframe')).not.toBeNull();
  // コメントの入口（範囲を選ぶ）は、スライド表示でも出す（F73：現在のスライドの上の範囲）
  expect((document.getElementById('regbtn') as HTMLButtonElement).hidden).toBe(false);
});

test('枠の `slides`・`slide-state`：左の一覧（題と番号のカード）・操作帯（n / N・端で無効）・解説欄（文字だけ）に届く。目次（見出し）は、一覧に入れ替わる', async () => {
  await openDeck();
  await waitFor(() => expect(cardTitles()).toEqual(['一枚目', '二枚目', '三枚目']));
  expect(count()).toBe('1 / 3');
  expect(buttons().prev.disabled).toBe(true);
  expect(buttons().next.disabled).toBe(false);
  expect(document.querySelector('.slide-list .sl-card[aria-current="true"] .sl-t')?.textContent).toBe('一枚目');
  expect(document.querySelector('.slide-notes p')?.textContent).toBe('一枚目の解説');
  expect(document.querySelector('nav.toc')).toBeNull(); // 目次の見出しは、出さない（同じ場所の入れ替え）
  // 2 枚目：`<b>` は文字のまま（要素にならない）
  fromFrame(slideStateMessage(1, 1));
  await waitFor(() => expect(count()).toBe('2 / 3'));
  expect(document.querySelector('.slide-notes p')?.textContent).toBe('<b>強い</b>解説');
  expect(document.querySelector('.slide-notes b')).toBeNull();
  // 3 枚目（最後）：次へが無効・解説なし（欄は残して「解説がありません」）
  fromFrame(slideStateMessage(1, 2));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  expect(buttons().next.disabled).toBe(true);
  expect(buttons().prev.disabled).toBe(false);
  expect(document.querySelector('.slide-notes .sn-body')?.textContent).toBe('このスライドには、解説がありません'); // 解説のないスライドでも、欄は残る（同じ高さ）
  expect(
    document.querySelector('.deckbar .dk-count')?.closest('[aria-live]')?.getAttribute('aria-live') ??
      document.querySelector('.dk-count')?.getAttribute('aria-live'),
  ).toBe('polite');
});

test('◀ ▶ は、`goto`（絶対の位置・`rev`）で頼む。位置は、枠の `slide-state` が来るまで、書き換えない。続けて押すと、頼んだ位置から数える', async () => {
  const { sent } = await openDeck();
  await waitFor(() => expect(count()).toBe('1 / 3'));
  fireEvent.click(buttons().next);
  expect(sent.filter((m) => m.type === 'goto')).toEqual([{ __rikai: 1, type: 'goto', rev: 1, slide: 1 }]);
  expect(count()).toBe('1 / 3'); // 楽観的に、書き換えない
  fireEvent.click(buttons().next); // 枠の応答の前に、もう一度：頼んだ位置（2 枚目）から数える
  expect(sent.filter((m) => m.type === 'goto').at(-1)).toMatchObject({ slide: 2 });
  fromFrame(slideStateMessage(1, 2));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  fireEvent.click(buttons().prev);
  expect(sent.filter((m) => m.type === 'goto').at(-1)).toMatchObject({ slide: 1 });
});

test('枠へ送るのは `goto`（`{rev, slide}`）などだけ：`fx`・`pulse` は 1 度も送らない（◀ ▶・一覧・OS の「視差効果を減らす」の切り替えをしても）', async () => {
  const { sent } = await openDeck();
  await waitFor(() => expect(count()).toBe('1 / 3'));
  for (const reduced of [true, false]) {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce') ? reduced : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    fireEvent.click(buttons().next);
    fromFrame(slideStateMessage(1, 1));
    await waitFor(() => expect(count()).toBe('2 / 3'));
    fireEvent.click(document.querySelectorAll('.slide-list .sl-card')[0] as HTMLElement);
    fromFrame(slideStateMessage(1, 0));
    await waitFor(() => expect(count()).toBe('1 / 3'));
  }
  const types = new Set(sent.map((m) => m.type));
  expect(types.has('goto')).toBe(true);
  expect(types.has('fx')).toBe(false);
  expect(types.has('pulse')).toBe(false);
  for (const m of sent.filter((x) => x.type === 'goto')) {
    expect(Object.keys(m).sort()).toEqual(['__rikai', 'rev', 'slide', 'type']);
  }
});

test('一覧のカードを押すと、そのスライドへ（`goto`）。タッチのスワイプ（`nav`）は ▶ ◀ と同じ。端では、何も送らない', async () => {
  const { sent } = await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  fireEvent.click(document.querySelectorAll('.slide-list .sl-card')[2] as HTMLElement);
  expect(sent.filter((m) => m.type === 'goto').at(-1)).toEqual({ __rikai: 1, type: 'goto', rev: 1, slide: 2 });
  fromFrame(slideStateMessage(1, 2));
  await waitFor(() => expect(count()).toBe('3 / 3'));
  const n = sent.filter((m) => m.type === 'goto').length;
  fromFrame(navMessage('next')); // 最後：進めない
  expect(sent.filter((m) => m.type === 'goto')).toHaveLength(n);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 5000); // `nav` の頻度の窓（1 秒）を、空ける
  fromFrame(navMessage('prev'));
  vi.useRealTimers();
  expect(sent.filter((m) => m.type === 'goto').at(-1)).toMatchObject({ slide: 1 });
});

test('`rev` の競合：`page-doc` より先に届いた `slides` は、覚えておき、`page-doc` が追いついてから処理する。古い `rev` の `slide-state` は、捨てる', async () => {
  const { sent } = await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  const next = deckFixture(
    [
      { blocks: ['新しい 1'], title: '新 1' },
      { blocks: ['新しい 2'], title: '新 2' },
    ],
    { rev: 2 },
  );
  fromFrame(next.slidesMsg); // `page-doc`（rev 2）より先
  expect(cardTitles()).toEqual(['一枚目', '二枚目', '三枚目']); // まだ、古い一覧
  fromFrame(slideStateMessage(2, 1)); // 同じく、先に届いた位置
  fromFrame(next.docMessage);
  await waitFor(() => expect(cardTitles()).toEqual(['新 1', '新 2']));
  await waitFor(() => expect(count()).toBe('2 / 2')); // 覚えていた位置も、処理された
  fromFrame(slideStateMessage(1, 0)); // 古い rev
  expect(count()).toBe('2 / 2');
  void sent;
});

test.each([
  [
    '`id` が重なる',
    (m: Record<string, unknown>) => ({ ...m, items: (m.items as object[]).map((i) => ({ ...i, id: 'same' })) }),
  ],
  ['余分なキー', (m: Record<string, unknown>) => ({ ...m, extra: 1 })],
  [
    '古い形の `steps`（各要素の余分なキー）：検査は緩めず、全体を捨てる',
    (m: Record<string, unknown>) => ({
      ...m,
      items: (m.items as Array<Record<string, unknown>>).map((i) => ({ ...i, steps: 0 })),
    }),
  ],
  [
    '件数が、ブロックの `slide` に足りない',
    (m: Record<string, unknown>) => ({ ...m, items: (m.items as object[]).slice(0, 1) }),
  ],
  [
    '題が長い',
    (m: Record<string, unknown>) => ({
      ...m,
      items: (m.items as Array<Record<string, unknown>>).map((i) => ({ ...i, title: 'あ'.repeat(121) })),
    }),
  ],
])('偽の `slides`（%s）は、捨てる：一覧は、変わらない', async (_name, forge) => {
  await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  const base = slidesMessage(1, useSlides.getState().items as never);
  fromFrame(forge(base));
  expect(cardTitles()).toEqual(['一枚目', '二枚目', '三枚目']);
});

test.each([
  ['範囲外の `cur`', { cur: 3 }],
  ['小数', { cur: 1.5 }],
  ['負', { cur: -1 }],
  ['古い形の `step`（余分なキー）', { step: 0 }],
  ['余分なキー', { extra: 1 }],
])('偽の `slide-state`（%s）は、捨てる：位置は、変わらない', async (_n, over) => {
  await openDeck();
  await waitFor(() => expect(count()).toBe('1 / 3'));
  fromFrame(slideStateMessage(1, 1, over));
  expect(count()).toBe('1 / 3');
});

test('`page-doc` が deck の形でない（`slide` のないブロック）枠からの `slides` は、一覧にならない（親の検査）', async () => {
  server(DECK_SRC);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const fx = deckFixture(SPECS);
  const plain = {
    ...fx.docMessage,
    blocks: (fx.docMessage.blocks as Array<Record<string, unknown>>).map(({ slide: _s, ...b }) => b),
  };
  fromFrame(plain);
  fromFrame(fx.slidesMsg);
  await new Promise((r) => setTimeout(r, 20));
  expect(cardTitles()).toEqual([]);
  expect(useSlides.getState().ready).toBe(false);
});

test('枠の再読み込み（`rev` が戻る）：古いスライドの一覧・位置を、残さない', async () => {
  await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  fromFrame(deckFixture(SPECS, { rev: 1 }).docMessage); // rev が、前より大きくならない
  await waitFor(() => expect(useSlides.getState().ready).toBe(false));
  expect(cardTitles()).toEqual([]);
});

test('スライドのあるページは、いつもスライド：規約のないページへ移って戻っても、切り替えの部品は出ず、スライドのまま（「通常」の記憶を持たない）', async () => {
  await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  expect(document.querySelector('.viewseg')).toBeNull();
  location.hash = '#/demo/other';
  await waitFor(() => expect(frame()?.getAttribute('src')).not.toContain('deck'));
  expect(document.getElementById('article')?.classList.contains('deck')).toBe(false);
  expect(document.querySelector('.deckbar')).toBeNull();
  expect(document.querySelector('.viewseg')).toBeNull();
  location.hash = '#/demo/root';
  await waitFor(() => expect(frame()?.getAttribute('src')).toContain('&deck=1'));
  expect(document.getElementById('article')?.classList.contains('deck')).toBe(true);
  const fx = deckFixture(SPECS);
  fromFrame(fx.docMessage);
  fromFrame(fx.slidesMsg);
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  expect(document.querySelector('.deckbar')).not.toBeNull();
  expect(document.querySelector('.viewseg')).toBeNull();
  expect('slideViewByPage' in useUi.getState()).toBe(false);
});

test('枠が作り直されると、スライドの置き場は、前の枠のものを残さない（別ページへ移る）', async () => {
  await openDeck();
  await waitFor(() => expect(cardTitles()).toHaveLength(3));
  location.hash = '#/demo/other';
  await waitFor(() => expect(useSlides.getState().items).toEqual([]));
});

test('スライドが 0 枚（空の `slides`）：「このページには、スライドがありません」だけを出す（「通常へ」の入口は、ない）', async () => {
  server(DECK_SRC);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const empty = deckFixture([], { outside: ['外の文'] });
  fromFrame(empty.docMessage);
  fromFrame(empty.slidesMsg);
  await waitFor(() =>
    expect(document.querySelector('.deckbar .dk-empty')?.textContent).toContain('スライドがありません'),
  );
  expect(within(document.querySelector('.deckbar') as HTMLElement).queryByRole('button')).toBeNull();
  expect(frame()?.getAttribute('src')).toContain('&deck=1');
});

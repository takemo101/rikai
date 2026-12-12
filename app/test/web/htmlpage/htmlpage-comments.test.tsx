// @vitest-environment jsdom
// 完全な HTML のページの、文字列のコメントを、画面全体（App）でつなぐ（S3）：枠から届く `page-doc`・`located`・`selection` が、画面の部品（右のカード・入口のバー）に届く。
// jsdom は iframe を読み込まず、レイアウトを測れない：枠からの知らせは、テストが、枠の窓から送る。強調・矩形・実際のドラッグは、実際の Chrome の e2e（`e2e/page-comments.spec.ts`）で確かめる。
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import { useDoc } from '../../../src/web/store/doc';
import { useUi } from '../../../src/web/store/ui';
import {
  articleFrame,
  byId,
  fromFrame,
  htmlPage,
  installDialog,
  installPointerCapture,
  meta,
  renderWithClient,
  resetAll,
  serveTopic,
  thread,
  topicState,
} from '../helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const TEXT = 'はじめの文です。\nヘッダーのトークンを検証して渡す。\n';
const QUOTE = 'ヘッダーのトークンを検証して';
const AT = TEXT.indexOf(QUOTE);
const fromPage = (data: Record<string, unknown>) => fromFrame(articleFrame(), { __rikai: 1, ...data });
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: { root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' } },
};
const anchor = {
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: QUOTE,
  prefix: '',
  suffix: '',
  label: '',
};

const server = () =>
  serveTopic({
    state: topicState({
      meta: meta(pagesMeta),
      threads: [thread({ id: 't1', page: 'root', version: 1, anchor, messages: [] })],
    }),
    pages: { root: () => htmlPage('<!doctype html><p>x</p>') },
  });

const docMsg = {
  type: 'page-doc',
  rev: 1,
  text: TEXT,
  truncated: false,
  blocks: [
    { id: 'f0', hash: 'a0', tag: 'p', label: '', s: 0, e: 8 },
    { id: 'f1', hash: 'a1', tag: 'p', label: '', s: 9, e: 25 },
  ],
  headings: [],
  caps: { highlight: true },
};

test('枠の page-doc で、コメントの位置が決まる：hl・locate を枠へ送り、located の矩形が、位置（番号）になる。右のカードに番号が出る', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(articleFrame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(articleFrame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  await waitFor(() => expect(document.querySelector('.thread[data-tid="t1"]')).not.toBeNull());
  fromPage(docMsg);
  await waitFor(() => expect(sent.map((m) => m.type)).toEqual(expect.arrayContaining(['hl', 'locate'])));
  expect(sent.find((m) => m.type === 'hl')).toMatchObject({
    rev: 1,
    marks: [{ tid: 't1', s: AT, e: AT + QUOTE.length, st: 'live' }],
  });
  const locate = sent.find((m) => m.type === 'locate') as { id: string };
  fromPage({
    type: 'located',
    id: locate.id,
    rev: 1,
    items: [{ tid: 't1', rects: [{ x: 10, y: 40, w: 200, h: 16 }], ok: true }],
  });
  expect(useDoc.getState().model?.locs.get('t1')).toMatchObject({ kind: 'frame', shape: 'text' });
  await waitFor(() => expect(document.querySelector('.thread[data-tid="t1"] .th-head .no')?.textContent).toBe('1'));
});

test('枠の中で文を選ぶ（フォーカスが枠にある）と、バーが出る。押すと入力欄が開き、強調（pending）を枠へ送る。枠にフォーカスがなければ、バーは出ない', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(articleFrame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(articleFrame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  fromPage(docMsg);
  const sel = {
    type: 'selection',
    rev: 1,
    s: AT,
    e: AT + QUOTE.length,
    quote: QUOTE,
    prefix: TEXT.slice(0, AT),
    suffix: TEXT.slice(AT + QUOTE.length),
    blockId: 'f1',
    blockHash: 'a1',
    rect: { x: 20, y: 40, w: 200, h: 16 },
  };
  fromPage(sel); // フォーカスがない：偽の（利用者の操作なしの）選択
  expect(byId('actbar').hidden).toBe(true);
  articleFrame()?.setAttribute('tabindex', '0');
  articleFrame()?.focus();
  fromPage(sel);
  expect(byId('actbar').hidden).toBe(false);
  fireEvent.click(byId('act-comment'));
  expect(useUi.getState().composer?.anchor).toMatchObject({ quote: QUOTE, blockId: 'f1', blockHash: 'a1' });
  await waitFor(() =>
    expect(sent.filter((m) => m.type === 'hl').at(-1)).toMatchObject({
      marks: expect.arrayContaining([expect.objectContaining({ tid: 'pending', st: 'pending' })]),
    }),
  );
});

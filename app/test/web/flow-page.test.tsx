// @vitest-environment jsdom
// フローのページ（F77）を開いても、画面が壊れない（FL0 の最小の表示：「フローの画面は、準備中です」。FL1 が差し替える）：`isFlowPage`・本文の取得（`usePage`：フローは `{ kind: 'flow', flow }`）・
// 保存のボタン・コメントの入口を出さない（フローの JSON を、Markdown として保存・コメントさせない）・前の版を取りにいかない。Markdown・HTML のページは、変わらない。
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Flow } from '../../src/shared/flow';
import { App } from '../../src/web/App';
import { buildView, isFlowPage, isHtmlPage } from '../../src/web/lib/view';
import { useDoc } from '../../src/web/store/doc';
import {
  byId,
  flowPage,
  installDialog,
  installPointerCapture,
  mdPage,
  meta,
  renderWithClient,
  resetAll,
  serveTopic,
  topicState,
} from './helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: '始まり' },
    { id: 'b', kind: 'end', title: '終わり' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};
const pages = {
  root: { title: 'フロー', parent: null, versions: 2, createdAt: '', kind: 'flow' as const },
  plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  html: { title: '図解', parent: 'root', versions: 1, createdAt: '', kind: 'html' as const },
};

test('isFlowPage：kind が flow のページだけ。Markdown（kind なし）・HTML は偽。isHtmlPage は、フローで偽', () => {
  const view = (page: string) => ({ pages, page });
  expect(isFlowPage(view('root'))).toBe(true);
  expect(isFlowPage(view('plain'))).toBe(false);
  expect(isFlowPage(view('html'))).toBe(false);
  expect(isHtmlPage(view('root'))).toBe(false);
  expect(isFlowPage(view('constructor'))).toBe(false);
  const v = buildView(
    { slug: 'demo', page: 'root', version: null },
    { rev: 1, meta: meta({ pages }), threads: [], unsent: 0 },
  );
  expect(v && isFlowPage(v)).toBe(true);
});

test('フローのページを開く：「準備中」の案内が出る。フローの JSON は、本文に出ない。前の版は取りにいかない。DocModel は残らない', async () => {
  const seen: string[] = [];
  serveTopic({
    state: topicState({ meta: meta({ pages }) }),
    pages: {
      root: (v) => {
        seen.push(`root@${v}`);
        return flowPage(FLOW);
      },
      plain: () => mdPage('# 平文\n\n本文です。\n'),
    },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('フローの画面は、準備中です。'));
  expect(byId('article')).not.toHaveTextContent('始まり');
  expect(seen).toEqual(['root@2']); // v1（前の版）は、取りにいかない
  expect(useDoc.getState().model).toBeNull();
});

test('フローのページ：Markdown・HTML として保存するボタンと、PDF・PowerPoint は出さない（フローの JSON を、Markdown として保存させない）。コメントの入口（#actbar・#regbtn）も出ない', async () => {
  serveTopic({
    state: topicState({ meta: meta({ pages }) }),
    pages: { root: () => flowPage(FLOW), plain: () => mdPage('# 平文\n\n本文です。\n') },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('準備中'));
  expect(document.getElementById('btn-save-md')).toBeNull();
  expect(document.getElementById('btn-save-html')).toBeNull();
  expect(byId('actbar')).toHaveAttribute('hidden'); // 入口は、view なしで動く（隠れたまま。文の選択・範囲の入口は、働かない）
  expect(byId('regbtn')).toHaveAttribute('hidden');
});

test('フローのページから、Markdown のページ（子ページ）へ移ると、いつもどおりの本文が出る。保存のボタンも戻る', async () => {
  serveTopic({
    state: topicState({ meta: meta({ pages }) }),
    pages: { root: () => flowPage(FLOW), plain: () => mdPage('# 平文\n\n本文です。\n') },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('準備中'));
  location.hash = '#/demo/plain';
  fireEvent(window, new HashChangeEvent('hashchange'));
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
  expect(byId('article')).not.toHaveTextContent('準備中');
  expect(byId('btn-save-md')).toBeTruthy();
});

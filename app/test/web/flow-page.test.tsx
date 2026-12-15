// @vitest-environment jsdom
// フローのページ（F77）の画面（jsdom）：カードと線が出る・AI の文字は文字として出る（`<img onerror>` が要素にならない）・種類の形・選ぶ（カード・線・背景で外す）・
// 左のカード一覧（矢印キー・Tab の止まりは 1 つ・子ページのしるし）・カードを開いて子ページへ移る／戻ると選びが残る・「変更を重ねる」「並べて比べる」「保存」を出さない・
// 前の版を取りにいかない・DocModel を残さない。Markdown・HTML のページは、変わらない。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Flow } from '../../src/shared/flow';
import type { Anchor, Thread } from '../../src/shared/types';
import { App } from '../../src/web/App';
import { buildView, isFlowPage, isHtmlPage } from '../../src/web/lib/view';
import { useDoc } from '../../src/web/store/doc';
import { resetFlowSel, useFlowSel } from '../../src/web/store/flowSel';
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
  thread,
  topicState,
} from './helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  resetFlowSel();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const EVIL = '<img src=x onerror=alert(1)>';
const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', tag: '申請者' },
    { id: 'b', kind: 'decision', title: `判断 ${EVIL}`, summary: '<script>alert(2)</script>' },
    { id: 'c', kind: 'step', title: '上長が承認', tone: 'good', page: 'plain' },
    { id: 'd', kind: 'end', title: '終わり', tone: 'bad' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'はい', condition: 'amount >= 50000' },
    { from: 'b', to: 'd', label: 'いいえ' },
    { from: 'c', to: 'd' },
  ],
};
const pages = {
  root: { title: 'フロー', parent: null, versions: 2, createdAt: '', kind: 'flow' as const },
  plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  html: { title: '図解', parent: 'root', versions: 1, createdAt: '', kind: 'html' as const },
};

function serve(over: { threads?: Thread[]; seen?: string[] } = {}) {
  return serveTopic({
    state: topicState({ meta: meta({ pages }), threads: over.threads ?? [] }),
    pages: {
      root: (v) => {
        over.seen?.push(`root@${v}`);
        return flowPage(FLOW);
      },
      plain: () => mdPage('# 平文\n\n本文です。\n'),
    },
  });
}

/** カードへのコメントの付け先（`Anchor.flow`） */
const cardAnchor = (id: string): Anchor => ({
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: 'カード',
  flow: { kind: 'card', id },
});
const cardEl = (id: string): HTMLElement => document.querySelector(`#article [data-card="${id}"]`) as HTMLElement;
const listItem = (id: string): HTMLElement => document.querySelector(`nav.fl-list [data-card="${id}"]`) as HTMLElement;
const edgeLabel = (id: string): HTMLElement =>
  document.querySelector(`#article [data-edge-label="${id}"]`) as HTMLElement;
const go = (hash: string): void => {
  location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};
async function openFlow(): Promise<void> {
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('a')).toBeTruthy());
}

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

test('フローのページを開く：カードと線の札が出る。種類は形のクラス（開始・判断・終了）・色調。前の版は取りにいかない・DocModel は残らない', async () => {
  const seen: string[] = [];
  serve({ seen });
  await openFlow();
  expect(byId('article')).toHaveClass('flow');
  expect(document.querySelectorAll('#article [data-card]')).toHaveLength(4);
  expect(cardEl('a')).toHaveClass('k-start');
  expect(cardEl('b')).toHaveClass('k-decision');
  expect(cardEl('b').querySelector('svg.fc-shape polygon')).toBeTruthy(); // 判断の形
  expect(cardEl('c')).toHaveClass('k-step', 't-good', 'has-page');
  expect(cardEl('d')).toHaveClass('k-end', 't-bad');
  expect(cardEl('a')).toHaveTextContent('開始'); // 種類の名前も、文字で出る（色・形だけにしない）
  expect(cardEl('a')).toHaveTextContent('申請者');
  expect(document.querySelectorAll('#article svg.flowedges g.fe')).toHaveLength(4);
  expect(edgeLabel('b>c')).toHaveTextContent('はい');
  expect(edgeLabel('b>c')).toHaveTextContent('amount >= 50000');
  expect(edgeLabel('a>b')).toBeNull(); // 札のない線
  expect(byId('article')).toHaveTextContent('向き：左から右');
  expect(seen).toEqual(['root@2']); // v1（前の版）は、取りにいかない
  expect(useDoc.getState().model).toBeNull();
});

test('AI の文字は、文字として出る：<img onerror>・<script> は、要素にならない（カード・一覧・詳細）', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('b'));
  const root = document.getElementById('app') as HTMLElement;
  expect(root.querySelector('#article img, #article script, nav.fl-list img, #article section img')).toBeNull();
  expect(cardEl('b')).toHaveTextContent(EVIL);
  expect(document.querySelector('.flowdetail')).toHaveTextContent(EVIL);
  expect(document.querySelector('.flowdetail')).toHaveTextContent('<script>alert(2)</script>');
  expect(listItem('b')).toHaveTextContent(EVIL);
});

test('選ぶ：カードを押すと選ぶ（詳細・一覧の現在）・線の札で線を選ぶ・背景を押すと外す・ドラッグのあとは外さない', async () => {
  serve();
  await openFlow();
  expect(document.querySelector('.flowdetail')).toBeNull();
  fireEvent.click(cardEl('c'));
  expect(cardEl('c')).toHaveAttribute('aria-pressed', 'true');
  expect(listItem('c')).toHaveAttribute('aria-current', 'true');
  const detail = document.querySelector('.flowdetail') as HTMLElement;
  expect(detail).toHaveTextContent('上長が承認');
  expect(detail).toHaveTextContent('子ページ「平文」を開く');
  // 線
  fireEvent.click(edgeLabel('b>c'));
  expect(cardEl('c')).toHaveAttribute('aria-pressed', 'false');
  expect(edgeLabel('b>c')).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('.flowdetail')).toHaveTextContent('amount >= 50000');
  expect(document.querySelector('g.fe-sel')).toBeTruthy();
  // 背景を押すと外す
  const vp = document.querySelector('.flowvp') as HTMLElement;
  fireEvent.click(vp);
  expect(useFlowSel.getState().sel).toBeNull();
  expect(document.querySelector('.flowdetail')).toBeNull();
  // ドラッグ（4px 超）のあとの click は、選びを外さない
  fireEvent.click(cardEl('a'));
  fireEvent.pointerDown(vp, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
  fireEvent.pointerMove(vp, { clientX: 60, clientY: 40, pointerId: 1 });
  fireEvent.pointerUp(vp, { clientX: 60, clientY: 40, pointerId: 1 });
  fireEvent.click(vp);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'a' });
});

test('詳細のつながる線から、線を選べる・線の両端から、カードへ移れる（キーボードでも、移り歩ける）', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('b'));
  const link = [...document.querySelectorAll('.fd-links button')].find((b) =>
    b.textContent?.includes('はい'),
  ) as HTMLElement;
  expect(link).toHaveTextContent('→ 上長が承認（はい）');
  fireEvent.click(link);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'edge', id: 'b>c' });
  const ends = document.querySelectorAll('.fd-end');
  expect(ends[1]).toHaveTextContent('上長が承認');
  fireEvent.click(ends[1] as HTMLElement);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'c' });
  expect(useFlowSel.getState().reveal?.id).toBe('c'); // キャンバスが、そのカードを中央へ寄せる
});

test('左のカード一覧：1 枚 1 行（原本の順）・Tab の止まりは 1 つ・矢印キー／Home／End で動く・押すと選ぶ・子ページのしるし・未解決のコメントの数', async () => {
  serve({
    threads: [
      thread({ id: 't1', anchor: cardAnchor('b') }),
      thread({ id: 't2', anchor: cardAnchor('b') }),
      thread({ id: 't3', resolved: true, anchor: cardAnchor('a') }),
    ],
  });
  await openFlow();
  const items = [...document.querySelectorAll<HTMLElement>('nav.fl-list .fl-item')];
  expect(items.map((i) => i.dataset.card)).toEqual(['a', 'b', 'c', 'd']);
  expect(items.filter((i) => i.tabIndex === 0)).toHaveLength(1); // Tab の止まりは 1 つ
  expect(items[0]?.tabIndex).toBe(0);
  expect(document.querySelector('nav.fl-list')).toHaveAccessibleName('フローのカードの一覧');
  expect(listItem('b').closest('li')?.querySelector('.toc-n')).toHaveTextContent('2'); // 未解決だけ
  expect(listItem('a').closest('li')?.querySelector('.toc-n')).toBeNull();
  expect(listItem('c').closest('li')?.querySelector('a.fl-open')).toHaveAttribute('href', '#/demo/plain');
  expect(listItem('c').closest('li')?.querySelector('a.fl-open')?.getAttribute('tabindex')).toBe('-1');

  items[0]?.focus();
  const key = (el: Element, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key: k, ...init });
  key(document.activeElement as Element, 'ArrowDown');
  expect(document.activeElement).toBe(items[1]);
  expect(items[1]?.tabIndex).toBe(0); // 止まりが、動く
  expect(items[0]?.tabIndex).toBe(-1);
  key(document.activeElement as Element, 'End');
  expect(document.activeElement).toBe(items[3]);
  key(document.activeElement as Element, 'ArrowDown'); // 端で止まる
  expect(document.activeElement).toBe(items[3]);
  key(document.activeElement as Element, 'Home');
  expect(document.activeElement).toBe(items[0]);
  key(document.activeElement as Element, 'ArrowDown', { shiftKey: true }); // 修飾キーつきは、動かさない
  expect(document.activeElement).toBe(items[0]);
  key(document.activeElement as Element, 'ArrowDown', { isComposing: true }); // 変換中は、動かさない
  expect(document.activeElement).toBe(items[0]);
  // 行の中：項目 → 子ページのリンク
  items[2]?.focus();
  key(items[2] as Element, 'ArrowRight');
  expect(document.activeElement).toBe(listItem('c').closest('li')?.querySelector('a.fl-open'));
  key(document.activeElement as Element, 'ArrowLeft');
  expect(document.activeElement).toBe(items[2]);
  // 押すと選ぶ（キャンバスへ、中央へ寄せる合図）
  fireEvent.click(items[1] as HTMLElement);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'b' });
  expect(useFlowSel.getState().reveal?.id).toBe('b');
  expect(cardEl('b')).toHaveAttribute('aria-pressed', 'true');
});

test('カードを開く：ダブルクリックで子ページへ（page のあるカードだけ）。戻ると、選んでいたカードが残る。左のページの木に、フローのアイコン', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('a')); // page がない：動かない
  expect(location.hash).toBe('#/demo/root');
  fireEvent.click(cardEl('c'));
  fireEvent.doubleClick(cardEl('c'));
  expect(location.hash).toBe('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
  expect(byId('article')).not.toHaveClass('flow');
  expect(document.querySelector('nav.fl-list')).toBeNull(); // 一覧は、Markdown の目次へ戻る
  expect(byId('btn-save-md')).toBeTruthy();
  // パンくず：フロー › 平文
  expect(document.querySelector('#docbar .crumbs a')).toHaveAttribute('href', '#/demo/root');
  go('#/demo/root');
  await waitFor(() => expect(cardEl('c')).toBeTruthy());
  expect(cardEl('c')).toHaveAttribute('aria-pressed', 'true');
  expect(listItem('c')).toHaveAttribute('aria-current', 'true');
});

test('保存のボタン・コメントの入口・「変更を重ねる」「並べて比べる」は、フローでは出さない。版の選択は、そのまま', async () => {
  serve();
  await openFlow();
  expect(document.getElementById('btn-save-md')).toBeNull();
  expect(document.getElementById('btn-save-html')).toBeNull();
  expect(document.querySelector('#docbar .modeseg')).toBeNull();
  expect(document.getElementById('btn-compare')).toBeNull();
  expect(document.getElementById('btn-changes')).toBeNull();
  expect(byId('actbar')).toHaveAttribute('hidden');
  expect(byId('regbtn')).toHaveAttribute('hidden');
  expect(document.querySelector('#docbar .verpick select')).toBeTruthy();
});

test('拡大縮小の操作：＋／−／全体に合わせる（％の表示）。ホイールで、カーソルを中心に拡大縮小（ページのスクロールにしない）', async () => {
  serve();
  await openFlow();
  const pct = (): string => document.querySelector('.fb-pct')?.textContent ?? '';
  const start = pct();
  fireEvent.click(document.querySelector('button[aria-label="拡大"]') as HTMLElement);
  expect(pct()).not.toBe(start);
  fireEvent.click(document.querySelector('.fb-fit') as HTMLElement);
  expect(pct()).toBe(start);
  const vp = document.querySelector('.flowvp') as HTMLElement;
  expect(vp.dataset.lod).toBe('full');
  const ev = new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true });
  act(() => {
    vp.dispatchEvent(ev);
  });
  expect(ev.defaultPrevented).toBe(true);
});

test('壊れた版のファイルは、案内を出す（落ちない）', async () => {
  serveTopic({
    state: topicState({ meta: meta({ pages }) }),
    pages: { root: () => ({ body: { kind: 'flow', flow: null } }) },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('壊れています'));
  expect(document.querySelector('nav.fl-list')).toBeNull();
});

test('フローのページから、Markdown のページ（子ページ）へ移ると、いつもどおりの本文が出る。保存のボタンも戻る', async () => {
  serve();
  await openFlow();
  go('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
  expect(byId('btn-save-md')).toBeTruthy();
});

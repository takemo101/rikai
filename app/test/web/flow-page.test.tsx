// @vitest-environment jsdom
// フローのページ（F77）の画面（jsdom）：カードと線が出る・AI の文字は文字として出る（`<img onerror>` が要素にならない）・種類の形・選ぶ（カード・線・背景で外す）・
// 左のカード一覧（矢印キー・Tab の止まりは 1 つ・子ページのしるし）・カードを開いて子ページへ移る／戻ると選びが残る・「変更を重ねる」「並べて比べる」・Markdown の保存を出さない・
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
/** ブラウザのダブルクリック：`click`・`click`・`dblclick` の順に届く（カードは、2 回目の `click` で詳細を開く） */
const dbl = (el: HTMLElement): void => {
  fireEvent.click(el);
  fireEvent.click(el);
  fireEvent.doubleClick(el);
};
const listItem = (id: string): HTMLElement => document.querySelector(`nav.fl-list [data-card="${id}"]`) as HTMLElement;
const edgeLabel = (id: string): HTMLElement =>
  document.querySelector(`#article [data-edge-label="${id}"]`) as HTMLElement;
const detailButton = (): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('.flowstrip button')].find((b) =>
    b.textContent?.includes('詳細を見る'),
  ) as HTMLElement;
const modalEl = (): HTMLElement | null => document.querySelector('.flmodal');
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

test('フローのページを開く：カードと線の札が出る。種類は形のクラス（開始・判断・終了）・色調。前の版は取りにいかない・DocModel は、フローの位置の表だけ（本文のブロックはない）', async () => {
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
  expect([...seen].sort()).toEqual(['root@1', 'root@2']); // 前の版（v1）は、変更を重ねるために取る（既定）
  const model = useDoc.getState().model;
  expect(model?.key).toBe('demo/root/2');
  expect(model?.blocks).toEqual([]);
  expect(model?.locs.size).toBe(0); // コメントはない
});

test('AI の文字は、文字として出る：<img onerror>・<script> は、要素にならない（カード・一覧・操作帯・詳細のモーダル）', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('b'));
  fireEvent.click(detailButton());
  const modal = document.querySelector('.flmodal') as HTMLElement;
  expect(modal).toBeTruthy();
  expect(
    document.querySelector('#article img, #article script, nav.fl-list img, .flowstrip img, .flmodal img'),
  ).toBeNull();
  expect(document.querySelector('.flmodal script, .flmodal [onerror]')).toBeNull();
  expect(cardEl('b')).toHaveTextContent(EVIL);
  expect(document.querySelector('.flowstrip')).toHaveTextContent(EVIL);
  expect(modal).toHaveTextContent(EVIL);
  expect(modal).toHaveTextContent('<script>alert(2)</script>');
  expect(listItem('b')).toHaveTextContent(EVIL);
});

test('選ぶ：カードを押すと選ぶ（操作帯・一覧の現在。詳細は開かない）・もう一度押すと詳細・線の札で線を選ぶ・背景を押すと外す・ドラッグのあとは外さない', async () => {
  serve();
  await openFlow();
  expect(document.querySelector('.flowstrip[data-sel-bar]')).toBeNull(); // 選んでいない：案内だけ
  expect(document.querySelector('.flowstrip')).toHaveTextContent('カード・線を押すと選べます');
  fireEvent.click(cardEl('c'));
  expect(cardEl('c')).toHaveAttribute('aria-pressed', 'true');
  expect(listItem('c')).toHaveAttribute('aria-current', 'true');
  const strip = document.querySelector('.flowstrip[data-sel-bar]') as HTMLElement;
  expect(strip).toHaveTextContent('上長が承認');
  expect(strip).toHaveTextContent('詳細を見る');
  expect(modalEl()).toBeNull(); // 1 回押すだけでは、詳細を開かない
  // 選んでいるカードを、もう一度押す：詳細（モーダル）
  fireEvent.click(cardEl('c'));
  expect(modalEl()).toHaveAttribute('role', 'dialog');
  expect(modalEl()).toHaveAttribute('aria-modal', 'true');
  expect(modalEl()).toHaveTextContent('上長が承認');
  expect(modalEl()).toHaveTextContent('ページとして開く');
  fireEvent.click(modalEl()?.querySelector('.flm-close') as HTMLElement);
  expect(modalEl()).toBeNull();
  // 線
  fireEvent.click(edgeLabel('b>c'));
  expect(cardEl('c')).toHaveAttribute('aria-pressed', 'false');
  expect(edgeLabel('b>c')).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('.flowstrip[data-sel-bar]')).toHaveTextContent('判断');
  fireEvent.click(detailButton());
  expect(modalEl()).toHaveTextContent('amount >= 50000');
  fireEvent.click(modalEl()?.querySelector('.flm-close') as HTMLElement);
  expect(document.querySelector('g.fe-sel')).toBeTruthy();
  // 背景を押すと外す
  const vp = document.querySelector('.flowvp') as HTMLElement;
  fireEvent.click(vp);
  expect(useFlowSel.getState().sel).toBeNull();
  expect(document.querySelector('.flowstrip[data-sel-bar]')).toBeNull();
  // ドラッグ（4px 超）のあとの click は、選びを外さない
  fireEvent.click(cardEl('a'));
  fireEvent.pointerDown(vp, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
  fireEvent.pointerMove(vp, { clientX: 60, clientY: 40, pointerId: 1 });
  fireEvent.pointerUp(vp, { clientX: 60, clientY: 40, pointerId: 1 });
  fireEvent.click(vp);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'a' });
});

test('選びの見え方：選ぶと、選んだカードに「✓」・つながるカードに印・ほかは薄める目印（data-sel）。操作帯にも「✓ 選択中」と「外す」・一覧の行にも「✓」。外すと全部消える', async () => {
  serve();
  await openFlow();
  const vp = document.querySelector('.flowvp') as HTMLElement;
  // 選んでいないとき：どこにも印がない（全体が薄まらない）
  expect(vp).not.toHaveAttribute('data-sel');
  expect(document.querySelector('.fc.sel, .fc.rel, .fc-check, .fl-check, .fs-sel')).toBeNull();
  // カードを選ぶ：b（前 a・後ろ c と d）
  fireEvent.click(cardEl('b'));
  expect(vp).toHaveAttribute('data-sel', 'card');
  expect(cardEl('b')).toHaveClass('sel');
  expect(cardEl('b')).toHaveAttribute('aria-pressed', 'true');
  expect(cardEl('b').querySelector('.fc-check')).toHaveTextContent('選択中'); // 色・太さだけにしない
  for (const id of ['a', 'c', 'd']) {
    expect(cardEl(id)).toHaveClass('rel');
    expect(cardEl(id)).not.toHaveClass('sel');
    expect(cardEl(id).querySelector('.fc-check')).toBeNull();
  }
  expect(document.querySelectorAll('.fc.sel, .fc.rel')).toHaveLength(4);
  expect(listItem('b').querySelector('.fl-check')).toBeTruthy();
  expect(document.querySelectorAll('nav.fl-list .fl-check')).toHaveLength(1);
  expect(document.querySelector('.flowstrip .fs-sel')).toHaveTextContent('選択中');
  // 線を選ぶ：両端のカードがつながり・ほかのカードは、つながらない
  fireEvent.click(edgeLabel('b>c'));
  expect(vp).toHaveAttribute('data-sel', 'edge');
  expect(cardEl('b')).toHaveClass('rel');
  expect(cardEl('c')).toHaveClass('rel');
  expect(cardEl('a')).not.toHaveClass('rel');
  expect(document.querySelector('.fc.sel')).toBeNull();
  expect(document.querySelector('.fe-halo')).toBeTruthy(); // 選んだ線の外側の光
  expect(document.querySelector('.flowstrip .fs-sel')).toHaveTextContent('選択中');
  // 「外す」：選びを外す（背景を押さなくても）
  fireEvent.click(document.querySelector('.flowstrip button.fs-off') as HTMLElement);
  expect(useFlowSel.getState().sel).toBeNull();
  expect(vp).not.toHaveAttribute('data-sel');
  expect(document.querySelector('.fc.sel, .fc.rel, .fc-check, .fl-check, .fs-sel, .fe-halo')).toBeNull();
});

test('詳細（モーダル）の、つながる線から、そのカードの詳細へ移れる（選びも移る）・「線」で線の詳細へ・線の両端から、カードの詳細へ戻れる', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('b'));
  fireEvent.click(detailButton());
  const links = [...(modalEl()?.querySelectorAll<HTMLElement>('.flm-link') ?? [])];
  expect(links.map((l) => l.textContent)).toEqual(['上長が承認はい', '終わりいいえ', '始まり']); // 出る線（このあと）→ 入る線（このまえ）
  fireEvent.click(links[0] as HTMLElement);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'c' });
  expect(useFlowSel.getState().reveal?.id).toBe('c'); // 閉じたとき、図は、そのカードを中央へ寄せている
  expect(modalEl()?.querySelector('.flm-title')).toHaveTextContent('上長が承認'); // 詳細は、開いたまま、中身が移る
  expect(modalEl()).toHaveTextContent('子ページ「平文」');
  // 線そのもの：入る線の「線」
  fireEvent.click(modalEl()?.querySelector('.flm-linkedge') as HTMLElement);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'edge', id: 'c>d' });
  const ends = modalEl()?.querySelectorAll('.flm-end') as NodeListOf<HTMLElement>;
  expect(ends[0]).toHaveTextContent('上長が承認');
  expect(ends[1]).toHaveTextContent('終わり');
  fireEvent.click(ends[0] as HTMLElement);
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'c' });
  expect(useFlowSel.getState().detail).toBe(true);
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

test('カードの詳細：ダブルクリックでモーダル（page のないカードも）。「ページとして開く」で子ページへ（page のあるカードだけ）。戻ると、選んでいたカードが残る。左のページの木に、フローのアイコン', async () => {
  serve();
  await openFlow();
  dbl(cardEl('a')); // page がない：詳細は開くが、「ページとして開く」はない
  expect(location.hash).toBe('#/demo/root');
  expect(modalEl()).toBeTruthy();
  expect(modalEl()).not.toHaveTextContent('ページとして開く');
  fireEvent.click(modalEl()?.querySelector('.flm-close') as HTMLElement);
  fireEvent.click(cardEl('c'));
  dbl(cardEl('c'));
  expect(location.hash).toBe('#/demo/root'); // 詳細を開くだけ：移らない
  const open = [...(modalEl()?.querySelectorAll('button') ?? [])].find((b) =>
    b.textContent?.includes('ページとして開く'),
  ) as HTMLElement;
  fireEvent.click(open);
  expect(location.hash).toBe('#/demo/plain');
  expect(modalEl()).toBeNull();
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
  expect(useFlowSel.getState().detail).toBe(false); // 戻ったとき、詳細は閉じている
});

test('Markdown の保存・コメントの入口・「変更を重ねる」「並べて比べる」は、フローでは出さない（保存は「フロー（JSON）」「HTML」：`layout/save-flow.test.tsx`）。版の選択は、そのまま', async () => {
  serve();
  await openFlow();
  expect(document.getElementById('btn-save-md')).toBeNull();
  expect(document.getElementById('btn-save-flow')).toBeTruthy();
  expect(document.getElementById('btn-save-html')).toBeTruthy();
  const seg = document.querySelector('#docbar .modeseg') as HTMLElement;
  expect([...seg.querySelectorAll('button')].map((b) => b.dataset.mode)).toEqual(['normal', 'overlay']);
  expect(document.getElementById('btn-compare')).toBeNull();
  expect(document.getElementById('btn-changes')).toBe(seg.querySelector('[data-mode="overlay"]'));
  expect(byId('actbar')).toHaveAttribute('hidden');
  expect(byId('regbtn')).toHaveAttribute('hidden');
  expect(document.querySelector('#docbar .verpick select')).toBeTruthy();
});

test('拡大縮小の操作：＋／−／全体に合わせる（％の表示）。ホイール＝移動・Ctrl／⌘ ＋ ホイール＝拡大縮小（どちらも、ページのスクロールにしない）', async () => {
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
  const wheel = (init: WheelEventInit): WheelEvent => {
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    act(() => {
      vp.dispatchEvent(ev);
    });
    return ev;
  };
  const before = pct();
  expect(wheel({ deltaY: -200 }).defaultPrevented).toBe(true);
  expect(pct()).toBe(before); // ふつうのホイール：拡大縮小しない（移動）
  expect(wheel({ deltaY: -200, ctrlKey: true }).defaultPrevented).toBe(true);
  expect(wheel({ deltaY: -200, metaKey: true }).defaultPrevented).toBe(true);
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

// ---- 変更を重ねる（FL3） ----

/** 前の版（v1）：今の版（`FLOW`）から、`c` の題を変え・`d` を持たず・消えるカード `old`（`b` から出る線つき）を持つ */
const OLD: Flow = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', tag: '申請者' },
    FLOW.cards[1] as Flow['cards'][number],
    { id: 'c', kind: 'step', title: '上長が確認', tone: 'good', page: 'plain' },
    { id: 'old', kind: 'step', title: '古い手順' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'はい', condition: 'amount >= 50000' },
    { from: 'b', to: 'old', label: 'いいえ' },
  ],
};

function serveRevised(over: { seen?: string[]; prevMissing?: boolean } = {}) {
  return serveTopic({
    state: topicState({ meta: meta({ pages }), threads: [] }),
    pages: {
      root: (v) => {
        over.seen?.push(`root@${v}`);
        if (v === 1) return over.prevMissing ? undefined : flowPage(OLD);
        return flowPage(FLOW);
      },
      plain: () => mdPage('# 平文\n\n本文です。\n'),
    },
  });
}
const edgeEl = (id: string): Element | null => document.querySelector(`#article g.fe[data-edge="${id}"]`);
const changeItem = (target: string, id: string): HTMLElement =>
  document.querySelector(`.flowchg [data-target="${target}"][data-id="${id}"]`) as HTMLElement;
/** 変えた項目の見出し（押すと、一覧を、広げる／たたむ） */
const changesHead = (): HTMLElement => document.querySelector('.flowchg button.fch-head') as HTMLElement;
const changesPanel = (): HTMLElement => document.querySelector('.flowchg .fch-panel') as HTMLElement;

test('変更を重ねる（既定）：和のグラフ。追加・変更・削除の印（クラス）。削除したカードは図に残り、左の一覧には出ない。変えた項目の一覧（数・題）', async () => {
  serveRevised();
  await openFlow();
  await waitFor(() => expect(document.querySelector('.flowchg')).toBeTruthy());
  expect(cardEl('d')).toHaveClass('flow-mark-add'); // 今の版にだけ
  expect(cardEl('c')).toHaveClass('flow-mark-chg'); // 題が違う
  expect(cardEl('old')).toHaveClass('flow-mark-del'); // 前の版にだけ：見えるまま
  expect(cardEl('old')).toHaveTextContent('古い手順');
  expect(cardEl('a').className).not.toMatch(/flow-mark/);
  expect(cardEl('b').className).not.toMatch(/flow-mark/);
  expect(edgeEl('b>old')).toHaveClass('flow-mark-del');
  expect(edgeEl('b>d')).toHaveClass('flow-mark-add');
  expect(edgeEl('c>d')).toHaveClass('flow-mark-add');
  expect(edgeEl('a>b')?.getAttribute('class')).not.toMatch(/flow-mark/);
  // 左の一覧は、今の版のカードだけ（削除したカードに、コメントは付けられない）
  expect(listItem('old')).toBeNull();
  expect(listItem('d')).toBeTruthy();
  // 一覧：追加 2（カード d・線 b>d、c>d は追加）… 数は、カード・線の合計
  const head = document.querySelector('.flowchg .fch-head') as HTMLElement;
  expect(head).toHaveTextContent('追加 3');
  expect(head).toHaveTextContent('変更 1');
  expect(head).toHaveTextContent('削除 2');
  // 一覧は、既定でたたんである（見出しを押すと広げる）
  expect(changesHead()).toHaveAttribute('aria-expanded', 'false');
  expect(changesPanel()).not.toBeVisible();
  fireEvent.click(changesHead());
  expect(changesHead()).toHaveAttribute('aria-expanded', 'true');
  expect(changesPanel()).toBeVisible();
  expect(changeItem('card', 'd')).toHaveTextContent('追加カード終わり');
  expect(changeItem('card', 'c')).toHaveTextContent('変更カード上長が承認題');
  expect(changeItem('card', 'old')).toHaveTextContent('削除カード古い手順');
  expect(changeItem('edge', 'b>old')).toHaveTextContent('削除線判断');
  // 押すと、そのカードへ移る（選ぶ・中央へ寄せる合図）。たたむ（焦点は、見出しへ戻る）
  fireEvent.click(changeItem('card', 'old'));
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'old' });
  expect(useFlowSel.getState().reveal?.id).toBe('old');
  expect(document.querySelector('.flowstrip')).toHaveTextContent('古い手順');
  expect(changesHead()).toHaveAttribute('aria-expanded', 'false');
  expect(changesHead()).toHaveFocus();
  fireEvent.click(changesHead());
  fireEvent.click(changeItem('edge', 'b>old'));
  expect(useFlowSel.getState().sel).toEqual({ kind: 'edge', id: 'b>old' });
  expect(useFlowSel.getState().reveal?.id).toBe('b'); // 線は、元のカードへ寄せる
});

test('「通常」へ戻すと、今の版だけ（印・一覧・削除したカードが消える）。もう一度「変更を重ねる」で、戻る。切り替えは「通常｜変更を重ねる」の 2 つ', async () => {
  serveRevised();
  await openFlow();
  await waitFor(() => expect(cardEl('old')).toBeTruthy());
  fireEvent.click(document.querySelector('#docbar [data-mode="normal"]') as HTMLElement);
  await waitFor(() => expect(cardEl('old')).toBeNull());
  expect(document.querySelector('.flowchg')).toBeNull();
  expect(document.querySelectorAll('#article [class*="flow-mark-"]')).toHaveLength(0);
  expect(document.querySelectorAll('#article [data-card]')).toHaveLength(4);
  expect(document.querySelector('#docbar [data-mode="normal"]')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(document.querySelector('#docbar [data-mode="overlay"]') as HTMLElement);
  await waitFor(() => expect(cardEl('old')).toBeTruthy());
  expect(document.querySelector('.flowchg')).toBeTruthy();
});

test('v1 には、前の版がない：一覧も、印も、切り替えも出ない。前の版（v0）を取りにいかない', async () => {
  const seen: string[] = [];
  serveRevised({ seen });
  location.hash = '#/demo/root/v1';
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('old')).toBeTruthy());
  expect(document.querySelector('.flowchg')).toBeNull();
  expect(document.querySelectorAll('#article [class*="flow-mark-"]')).toHaveLength(0);
  expect(document.querySelector('#docbar .modeseg')).toBeNull();
  expect(seen).toEqual(['root@1']);
});

test('前の版を読み込めなければ、印は出さず、案内を出す（今の版は、そのまま見える）', async () => {
  serveRevised({ prevMissing: true });
  await openFlow();
  await waitFor(() => expect(document.querySelector('.fch-note')).toBeTruthy());
  expect(document.querySelector('.fch-note')).toHaveTextContent('前の版を読み込めませんでした');
  expect(document.querySelector('.flowchg')).toBeNull();
  expect(cardEl('d')).toBeTruthy();
  expect(cardEl('old')).toBeNull();
});

test('フローからフローへ移っても、左のカード一覧は消えない（古いフローの片づけが、新しいフローの登録を消さない）', async () => {
  const FLOW2: Flow = {
    direction: 'TB',
    cards: [
      { id: 'x', kind: 'start', title: '別の始まり' },
      { id: 'y', kind: 'end', title: '別の終わり' },
    ],
    edges: [{ from: 'x', to: 'y' }],
  };
  const second = { title: '別のフロー', parent: null, versions: 1, createdAt: '', kind: 'flow' as const };
  serveTopic({
    state: topicState({ meta: meta({ pages: { ...pages, second } }), threads: [] }),
    pages: { root: () => flowPage(FLOW), second: () => flowPage(FLOW2), plain: () => mdPage('# 平文\n') },
  });
  await openFlow();
  expect(document.querySelectorAll('nav.fl-list .fl-item')).toHaveLength(4);
  go('#/demo/second');
  await waitFor(() => expect(cardEl('x')).toBeTruthy());
  await waitFor(() => expect(document.querySelectorAll('nav.fl-list .fl-item')).toHaveLength(2));
  expect(useFlowSel.getState().page).toBe('demo/second');
  expect(listItem('x')).toHaveTextContent('別の始まり');
  go('#/demo/root');
  await waitFor(() => expect(document.querySelectorAll('nav.fl-list .fl-item')).toHaveLength(4));
  expect(useFlowSel.getState().page).toBe('demo/root');
  // フローでないページへ移ったら、描いているフローは、空になる（一覧は、出ない）
  go('#/demo/plain');
  await waitFor(() => expect(cardEl('a')).toBeFalsy());
  expect(useFlowSel.getState().page).toBeNull();
  expect(document.querySelector('nav.fl-list')).toBeNull();
});

test('図の上のカードを押しても、「中央へ寄せる」の合図は出ない（出るのは、一覧・コメント・変更の項目から選んだとき）', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('b'));
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'b' });
  expect(useFlowSel.getState().reveal).toBeNull();
  fireEvent.click(edgeLabel('b>c'));
  expect(useFlowSel.getState().reveal).toBeNull();
  fireEvent.click(listItem('d'));
  expect(useFlowSel.getState().reveal?.id).toBe('d');
});

/** 図の窓（`.flowvp`）だけ、300×200 の大きさにする（jsdom は、レイアウトをしない）：全体は、窓より大きいので、開いた倍率（0.9）で、開始カードの辺りを見せる */
function sizeViewport(): void {
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!this.classList.contains('flowvp')) return real.call(this);
    return { x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 200, width: 300, height: 200, toJSON: () => ({}) };
  });
}
const worldTransform = (): string => (document.querySelector('.flowworld') as HTMLElement).style.transform;

test('図を押したあとでも、一覧から選んだカードを、図は中央へ寄せる（寄せの連番は、図の上の選びで 1 に戻らない）。変更の一覧の、線の項目も同じ', async () => {
  sizeViewport();
  serve();
  await openFlow();
  await waitFor(() => expect(worldTransform()).not.toBe(''));
  fireEvent.click(listItem('a')); // ① 一覧から：寄せる
  await waitFor(() => expect(useFlowSel.getState().reveal?.id).toBe('a'));
  const atA = worldTransform();
  fireEvent.click(cardEl('b')); // ② 図の上：寄せない（`reveal` は null に戻る）
  expect(useFlowSel.getState().reveal).toBeNull();
  expect(worldTransform()).toBe(atA);
  fireEvent.click(listItem('d')); // ③ 一覧から、窓の外のカード：また、寄せる
  await waitFor(() => expect(worldTransform()).not.toBe(atA));
  const atD = worldTransform();
  fireEvent.click(cardEl('b')); // ④ 図の上
  act(() => useFlowSel.getState().revealCard('a')); // ⑤ 変更の一覧の、線の項目（選びは線・寄せるのは元のカード）
  await waitFor(() => expect(worldTransform()).not.toBe(atD));
});

test('描くのをやめた（retract）のは、自分のページが入っているときだけ。ほかのページが入っていれば、何もしない', () => {
  const { publish, retract } = useFlowSel.getState();
  publish('demo/root', 'k1', FLOW);
  retract('demo/second'); // 古いフローの片づけが、あとから来ても
  expect(useFlowSel.getState().page).toBe('demo/root');
  expect(useFlowSel.getState().flow).toBe(FLOW);
  retract('demo/root');
  expect(useFlowSel.getState().page).toBeNull();
  expect(useFlowSel.getState().flow).toBeNull();
});

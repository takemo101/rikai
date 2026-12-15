// @vitest-environment jsdom
// フローの詳細（F77・FlowUx2）：図の下の 1 行の操作帯と、詳細のモーダル（`flow/FlowModal.tsx`）。
// 開く（もう一度押す・ダブルクリック・「詳細を見る」・一覧で選んでいる行をもう一度）・ダイアログの作法（`role`・`aria-modal`・`inert`・題へフォーカス・Tab は窓の中・Esc〔変換中は閉じない〕・背景を押して閉じる・閉じたらフォーカスを戻す）・
// 子ページのプレビュー（読み取り専用・Markdown だけ・無害化：`<script>`・`<img onerror>` は要素にならない・外部の画像は出さない）・「ページとして開く」・「コメント」・最大表示の中でも開く・Esc の段（最大表示を残す）。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Flow } from '../../src/shared/flow';
import { App } from '../../src/web/App';
import { escapeStep } from '../../src/web/lib/escape';
import { resetFlowSel, useFlowSel } from '../../src/web/store/flowSel';
import { useUi } from '../../src/web/store/ui';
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
  resetFlowSel();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const FLOW: Flow = {
  direction: 'TB',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', tag: '申請者', summary: '申請者が入力する' },
    { id: 'b', kind: 'decision', title: '判断する' },
    { id: 'c', kind: 'step', title: '上長が承認', tone: 'good', page: 'plain', summary: '3 日以内に判断する' },
    { id: 'd', kind: 'end', title: '終わり', page: 'html' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c', label: 'はい' },
    { from: 'b', to: 'd', label: 'いいえ' },
    { from: 'c', to: 'd' },
  ],
};
const PLAIN = [
  '# 上長の画面',
  '',
  '本文です。',
  '',
  '<script>window.__pwned = 1</script>',
  '',
  '<img src=x onerror="window.__pwned = 2">',
  '',
  '![外部](https://example.com/x.png)',
  '',
  '[別のページ](page:html)',
].join('\n');
const pages = {
  root: { title: 'フロー', parent: null, versions: 1, createdAt: '', kind: 'flow' as const },
  plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  html: { title: '図解', parent: 'root', versions: 1, createdAt: '', kind: 'html' as const },
};
function serve() {
  return serveTopic({
    state: topicState({ meta: meta({ pages }), threads: [] }),
    pages: {
      root: () => flowPage(FLOW),
      plain: () => mdPage(PLAIN),
      html: () => ({ body: { kind: 'html', html: '<p>x</p>' } }),
    },
  });
}
const cardEl = (id: string): HTMLElement => document.querySelector(`#article [data-card="${id}"]`) as HTMLElement;
const listItem = (id: string): HTMLElement => document.querySelector(`nav.fl-list [data-card="${id}"]`) as HTMLElement;
const modal = (): HTMLElement | null => document.querySelector('.flmodal');
const strip = (): HTMLElement => document.querySelector('.flowstrip') as HTMLElement;
const stripBtn = (name: string): HTMLElement =>
  [...strip().querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes(name)) as HTMLElement;
const esc = (init: KeyboardEventInit & { keyCode?: number } = {}): boolean => {
  let r = false;
  act(() => {
    r = escapeStep(new KeyboardEvent('keydown', { key: 'Escape', ...init }));
  });
  return r;
};
/** 描画の根（`renderWithClient` の入れ物）：ポータルの兄弟。モーダルが開いている間、`inert` になる */
const appRoot = (): HTMLElement => byId('app').closest('body > *') as HTMLElement;
async function openFlow(): Promise<void> {
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('a')).toBeTruthy());
}

test('図の下は、1 行の操作帯だけ：選ぶと「✓ 選択中」・題・「詳細を見る」・「コメント」・「外す」。詳細の帯（.flowdetail）は出ない。選んでも、詳細は開かない', async () => {
  serve();
  await openFlow();
  expect(strip()).toHaveTextContent('カード・線を押すと選べます');
  fireEvent.click(cardEl('c'));
  expect(strip()).toHaveTextContent('選択中');
  expect(strip()).toHaveTextContent('上長が承認');
  expect(stripBtn('詳細を見る')).toBeTruthy();
  expect(stripBtn('コメント')).toBeTruthy();
  expect(stripBtn('外す')).toBeTruthy();
  expect(document.querySelector('.flowdetail')).toBeNull();
  expect(modal()).toBeNull();
  expect(useFlowSel.getState().detail).toBe(false);
  // 帯は、図の窓の外に、いつも同じ場所にある（図を覆わない：重ねる位置指定を持たない）
  expect(strip().closest('.flowbody')?.querySelector('.flowvp')).toBeTruthy();
  fireEvent.click(stripBtn('外す'));
  expect(strip()).toHaveTextContent('カード・線を押すと選べます');
});

test('詳細を開く 4 つの入口：選んでいるカードをもう一度押す・ダブルクリック・「詳細を見る」・一覧で選んでいる行をもう一度押す（Enter も同じ）', async () => {
  serve();
  await openFlow();
  const close = (): void => {
    fireEvent.click(modal()?.querySelector('.flm-close') as HTMLElement);
    expect(modal()).toBeNull();
  };
  fireEvent.click(cardEl('a'));
  expect(modal()).toBeNull();
  fireEvent.click(cardEl('a')); // ① もう一度
  expect(modal()).toBeTruthy();
  close();
  fireEvent.doubleClick(cardEl('b')); // ② ダブルクリック（選んでいなくても）
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'b' });
  expect(modal()).toBeTruthy();
  close();
  fireEvent.click(stripBtn('詳細を見る')); // ③ ボタン
  expect(modal()).toBeTruthy();
  close();
  fireEvent.click(listItem('c')); // ④ 一覧：1 回目は選ぶだけ
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'c' });
  expect(modal()).toBeNull();
  fireEvent.click(listItem('c')); // 2 回目（Enter も、ボタンの click）：詳細
  expect(modal()).toBeTruthy();
  expect(modal()?.querySelector('.flm-title')).toHaveTextContent('上長が承認');
});

test('ダイアログの作法：role・aria-modal・名前。背景（ほかの要素）は inert。題にフォーカス。Tab は窓の中で回る。閉じると、inert を外して、開いた要素へフォーカスを戻す', async () => {
  serve();
  await openFlow();
  fireEvent.click(cardEl('c'));
  const opener = stripBtn('詳細を見る');
  opener.focus();
  fireEvent.click(opener);
  const m = modal() as HTMLElement;
  expect(m).toHaveAttribute('role', 'dialog');
  expect(m).toHaveAttribute('aria-modal', 'true');
  expect(m).toHaveAccessibleName('カードの詳細：上長が承認');
  expect(m.parentElement?.parentElement).toBe(document.body); // body へのポータル（背景の枠 → 窓）
  expect(document.activeElement).toBe(m.querySelector('.flm-title'));
  expect(appRoot()).toHaveAttribute('inert');
  expect(document.documentElement).toHaveClass('fl-modal-open'); // 背景のスクロールを止める
  // Tab：最後 → 最初・Shift+Tab：最初（題）→ 最後
  const focusables = [...m.querySelectorAll<HTMLElement>('button, [href]')].filter((e) => e.tabIndex >= 0);
  const last = focusables[focusables.length - 1] as HTMLElement;
  last.focus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(focusables[0]);
  fireEvent.keyDown(m.querySelector('.flm-title') as HTMLElement, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  // Esc：閉じる → inert・スクロールの固定を戻す・フォーカスは、開いた要素へ
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(modal()).toBeNull();
  expect(appRoot()).not.toHaveAttribute('inert');
  expect(document.documentElement).not.toHaveClass('fl-modal-open');
  expect(document.activeElement).toBe(opener);
});

test('Esc は 1 段：変換中（IME）は閉じない。ほかに閉じるものがなければ、詳細だけ（最大表示は残る）。もう一度で、最大表示が解ける', async () => {
  serve();
  await openFlow();
  useUi.getState().enterMax();
  fireEvent.click(cardEl('a'));
  fireEvent.click(cardEl('a'));
  expect(modal()).toBeTruthy(); // 最大表示の中でも開ける
  expect(esc({ isComposing: true })).toBe(false);
  expect(esc({ keyCode: 229 })).toBe(false);
  expect(modal()).toBeTruthy();
  expect(esc()).toBe(true);
  expect(modal()).toBeNull();
  expect(useUi.getState().max).toBe(true); // 最大表示は、残る
  expect(esc()).toBe(true);
  expect(useUi.getState().max).toBe(false);
});

test('背景を押すと閉じる（窓の中を押しても閉じない）。閉じたあと、選びは残る', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('a'));
  fireEvent.click(modal()?.querySelector('.flm-sum') as HTMLElement);
  expect(modal()).toBeTruthy();
  fireEvent.click(document.querySelector('.flmodal-back') as HTMLElement, { detail: 2 }); // ダブルクリックの 2 回目：開いた直後に、窓の外へ当たっても、閉じない
  expect(modal()).toBeTruthy();
  fireEvent.click(document.querySelector('.flmodal-back') as HTMLElement, { detail: 1 });
  expect(modal()).toBeNull();
  expect(useFlowSel.getState().sel).toEqual({ kind: 'card', id: 'a' });
  expect(cardEl('a')).toHaveAttribute('aria-pressed', 'true');
});

test('カードの詳細の中身：種類・担当・題・あらすじ・つながる線（出る線・入る線）。子ページのないカードは、プレビューもない', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('a'));
  const m = modal() as HTMLElement;
  expect(m.querySelector('.flm-kind')).toHaveTextContent('開始');
  expect(m).toHaveTextContent('申請者');
  expect(m.querySelector('.flm-title')).toHaveTextContent('始まり');
  expect(m.querySelector('.flm-sum')).toHaveTextContent('申請者が入力する');
  expect(m.querySelector('[aria-label="出る線（このあと）"]')).toHaveTextContent('判断する');
  expect(m.querySelector('[aria-label="入る線（このまえ）"]')).toBeNull(); // 入る線はない
  expect(m.querySelector('.flm-child')).toBeNull();
  expect([...m.querySelectorAll('.flm-foot button')].map((b) => b.textContent)).toEqual(['コメント']);
});

test('子ページのプレビュー：読み取り専用の Markdown。<script>・<img onerror> は要素にならない・外部の画像は出さない・html のページはプレビューしない', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('c'));
  await waitFor(() => expect(modal()?.querySelector('.flm-md')).toHaveTextContent('本文です。'));
  const md = modal()?.querySelector('.flm-md') as HTMLElement;
  expect(md.querySelector('h1')).toHaveTextContent('上長の画面');
  expect(md.querySelector('script, img[onerror], [onerror]')).toBeNull();
  expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  for (const img of md.querySelectorAll('img')) expect(img.getAttribute('src')).toMatch(/^\/asset\/demo\//); // 画像は、トピックの assets/ だけ（`<img src=x>` も、そこへ）
  expect(md.querySelector('img[src*="example.com"]')).toBeNull(); // 外部の画像は、出さない
  expect(md).toHaveTextContent('[外部画像は表示しません');
  expect(md.querySelector('a.pagelink')).toHaveAttribute('href', '#/demo/html');
  expect(modal()?.querySelector('.flm-ro')).toHaveTextContent('読み取り専用');
  // html のページ：プレビューしない・案内
  fireEvent.click(modal()?.querySelector('.flm-close') as HTMLElement);
  fireEvent.doubleClick(cardEl('d'));
  expect(modal()?.querySelector('.flm-md')).toBeNull();
  expect(modal()?.querySelector('.flm-child')).toHaveTextContent('HTML のページです');
});

test('「ページとして開く」：詳細を閉じて、子ページへ移る。コメントできるのは、そちら', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('c'));
  const open = [...(modal()?.querySelectorAll('button') ?? [])].find((b) =>
    b.textContent?.includes('ページとして開く'),
  );
  fireEvent.click(open as HTMLElement);
  expect(location.hash).toBe('#/demo/plain');
  expect(modal()).toBeNull();
  expect(useFlowSel.getState().detail).toBe(false);
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
});

test('「コメント」：詳細を閉じて、既存の入力欄を、そのカードで開く（フォーカスを、閉じる処理が奪わない）。過去の版・終了したトピックには、出さない', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('c'));
  const comment = [...(modal()?.querySelectorAll('.flm-foot button') ?? [])].find((b) => b.textContent === 'コメント');
  fireEvent.click(comment as HTMLElement);
  expect(modal()).toBeNull();
  expect(useUi.getState().composer?.anchor.flow).toMatchObject({ kind: 'card', id: 'c' });
});

test('選んでいるカードが、版の更新でなくなったら、詳細は閉じる（選びが外れる）', async () => {
  serve();
  await openFlow();
  fireEvent.doubleClick(cardEl('a'));
  expect(modal()).toBeTruthy();
  act(() => useFlowSel.getState().select(null));
  expect(modal()).toBeNull();
  expect(useFlowSel.getState().detail).toBe(false);
});

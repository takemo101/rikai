// @vitest-environment jsdom
// スライドの概観（`layout/SlideOverview.tsx`）：開閉（「閉じる」・Esc〔`escapeStep`〕・外・IME の Esc は閉じない）・押すと移って閉じる・理解の状態（色の語＋aria-label）・フォーカスの戻し・Tab が概観の中で回る。
// 縮小図の画素は、実際の Chrome（`e2e/slide-overview.spec.ts`）。ここでは、縮小図の要求（`want`）が、見えている行から出ることまで。
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Thread } from '../../../src/shared/types';
import { SlideOverview } from '../../../src/web/layout/SlideOverview';
import { escapeStep, useEscapeKey } from '../../../src/web/lib/escape';
import { useDoc } from '../../../src/web/store/doc';
import { useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture } from '../../support/page-frame';

const thread = (id: string, text: string, over: Partial<Thread> = {}): Thread =>
  ({
    id,
    page: 'root',
    origin: 'user',
    resolved: false,
    messages: [{ id: `${id}m`, author: 'user', text }],
    ...over,
  }) as unknown as Thread;

const threads: Thread[] = [
  thread('t1', 'このスライドが、わかりません'),
  thread('t2', '具体例で説明してください'),
  thread('t3', '具体例で説明してください', { resolved: true }),
];
vi.mock('../../../src/web/lib/view', () => ({
  useView: () => ({ key: 'k', slug: 's', page: 'root', topic: { threads }, pages: {} }),
}));

const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }, { blocks: ['c'] }, { blocks: ['d'] }]);
const gos: number[] = [];
const wants: number[] = [];

beforeEach(() => {
  gos.length = 0;
  wants.length = 0;
  useSlides.getState().begin('k', {
    go: (p) => void gos.push(p),
    move: () => {},
    want: (i) => void wants.push(i),
    unwant: () => {},
  });
  useSlides.getState().publish(fx.slides.rev, fx.slides.items);
  useDoc.setState({
    model: {
      key: 'k',
      slideOf: new Map([
        ['t1', 0],
        ['t2', 1],
        ['t3', 2],
      ]),
    } as never,
  });
  useUi.setState({ overview: false });
});
afterEach(() => {
  cleanup();
  useSlides.getState().clear('k');
  useDoc.setState({ model: null });
});

const open = (): void => void act(() => useUi.getState().openOverview());

describe('概観', () => {
  test('閉じているときは、何も出さない。開くと、ダイアログ（aria-modal）に、スライドの数だけ縮小図のボタン。いまのスライドが `aria-current`', () => {
    render(<SlideOverview />);
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    const dlg = screen.getByRole('dialog', { name: 'スライドの一覧（概観）' });
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(document.body.contains(dlg)).toBe(true); // body へのポータル
    const cells = dlg.querySelectorAll('.ov-cell');
    expect(cells).toHaveLength(4);
    expect(cells[0]?.getAttribute('aria-current')).toBe('true');
    expect(cells[1]?.getAttribute('aria-current')).toBeNull();
  });

  test('理解の状態：わからない・コメントあり・解決済み・なし。文字（`.ov-s`）と aria-label の両方に、状態の語。なしには、語も丸もない', () => {
    render(<SlideOverview />);
    open();
    const cells = [...document.querySelectorAll<HTMLElement>('.ov-cell')];
    const word = (i: number): string | undefined => cells[i]?.querySelector('.ov-s')?.textContent ?? undefined;
    expect(cells.map((c) => c.dataset.status)).toEqual(['confused', 'open', 'done', 'none']);
    expect([0, 1, 2, 3].map(word)).toEqual(['わからない', 'コメントあり', '解決済み', undefined]);
    expect(cells[0]?.getAttribute('aria-label')).toBe('1 枚目 スライド 1（わからない、未解決 1 件）');
    expect(cells[1]?.getAttribute('aria-label')).toContain('コメントあり');
    expect(cells[2]?.getAttribute('aria-label')).toContain('解決済み');
    expect(cells[3]?.getAttribute('aria-label')).toBe('4 枚目 スライド 4');
    expect(cells[3]?.querySelector('.ov-c')).toBeNull();
    expect(cells[0]?.querySelector('.ov-c')?.textContent).toBe('1');
    expect(cells[2]?.querySelector('.ov-c')?.textContent).toBe('✓');
  });

  test('押すと、そのスライドへ移って（`go`：スライドの番号）、閉じる', async () => {
    render(<SlideOverview />);
    open();
    await userEvent.click(screen.getByRole('button', { name: /^2 枚目/ }));
    expect(gos).toEqual([1]);
    expect(useUi.getState().overview).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('閉じる手段：「閉じる」ボタン・`escapeStep`（Esc）・外（格子の外の余白）。見出しの文字を押しても、閉じない', async () => {
    render(<SlideOverview />);
    open();
    await userEvent.click(screen.getByRole('button', { name: '一覧を閉じる' }));
    expect(useUi.getState().overview).toBe(false);
    open();
    act(() => void escapeStep());
    expect(useUi.getState().overview).toBe(false);
    open();
    await userEvent.click(document.querySelector('.ov-head strong') as Element);
    expect(useUi.getState().overview).toBe(true);
    await userEvent.click(document.getElementById('slide-overview') as Element); // 余白（レイヤー自身）
    expect(useUi.getState().overview).toBe(false);
    open();
    await userEvent.click(document.querySelector('.ov-grid') as Element);
    expect(useUi.getState().overview).toBe(false);
  });

  test('Esc の順序：概観が最上段（最大表示・拡大表示・比べる画面より先に閉じる）。変換中（IME）の Esc は、閉じない。1 回の押下で、1 段だけ', () => {
    useUi.setState({ max: true, compare: null });
    renderHook(() => useEscapeKey()); // アプリの Esc の受け口（`App.tsx`）
    render(<SlideOverview />);
    open();
    fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
    expect(useUi.getState().overview).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
    expect(useUi.getState().overview).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useUi.getState().overview).toBe(false);
    expect(useUi.getState().max).toBe(true); // 最大表示は、残る
    expect(escapeStep()).toBe(true); // 次の 1 段（最大表示を解く）
    expect(useUi.getState().max).toBe(false);
  });

  test('開いたら、いまのスライドへフォーカス。閉じたら、開く前にフォーカスのあったボタンへ戻す。Tab は、概観の中で回る', async () => {
    const btn = document.createElement('button');
    document.body.append(btn);
    btn.focus();
    render(<SlideOverview />);
    open();
    expect(document.activeElement?.getAttribute('aria-current')).toBe('true');
    const els = [...document.querySelectorAll<HTMLElement>('#slide-overview button')];
    (els.at(-1) as HTMLElement).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(els[0]); // 最後から、最初へ
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(els.at(-1));
    act(() => useUi.getState().closeOverview());
    expect(document.activeElement).toBe(btn);
    btn.remove();
  });

  test('開いている間、窓の後ろ（`document.body` の、ほかの要素）は inert。閉じたら外れる。閉じたあと、開いたボタンへフォーカスが戻る（`inert` を外してから）', () => {
    const behind = document.createElement('div');
    const btn = document.createElement('button');
    behind.append(btn);
    document.body.append(behind);
    btn.focus();
    render(<SlideOverview />);
    open();
    expect(behind).toHaveAttribute('inert');
    expect(document.getElementById('slide-overview')).not.toHaveAttribute('inert');
    act(() => useUi.getState().closeOverview());
    expect(behind).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(btn);
    behind.remove();
  });

  test('スライド表示を離れる（`SlideOverview` が外れる）と、ポータルの層も消える', () => {
    const { unmount } = render(<SlideOverview />);
    open();
    expect(document.getElementById('slide-overview')).not.toBeNull();
    unmount();
    expect(document.getElementById('slide-overview')).toBeNull();
  });

  test('縮小図の要求：見えている行から出る（IntersectionObserver がなければ、すぐ）。閉じると、取り下げる', () => {
    render(<SlideOverview />);
    open();
    expect(wants.sort()).toEqual([0, 1, 2, 3]);
  });
});

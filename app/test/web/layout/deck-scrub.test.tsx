// @vitest-environment jsdom
// 進み具合の線（`DeckBar` の `.dk-bar`：動画のシークバーのように、スライドを選ぶ）：`role="slider"` の属性・クリックで `goto`（スライドの先頭＝最初の段階から）・ドラッグの間引き（1 フレーム 1 回・同じ位置は重ねて頼まない・最後の 1 つが効く）・
// キー（← →・Home End・PageUp PageDown：フォーカスがあるときだけ・IME 中・修飾キーつきは無視）・ホバーのプレビュー（マウスだけ・撮っていない縮小図を、頼まない）・目盛りの間引き・状態の点。実際の位置・画素・枠は、Chrome（`e2e/slide-scrub.spec.ts`）。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { thumbKey } from '../../../src/shared/slides';
import type { Thread } from '../../../src/shared/types';
import { DeckBar } from '../../../src/web/layout/DeckBar';
import { floatKept } from '../../../src/web/layout/useIdle';
import { useDoc } from '../../../src/web/store/doc';
import { useSlides } from '../../../src/web/store/slides';
import { deckFixture } from '../../support/page-frame';
import { installPointerCapture } from '../helpers';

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

// 4 枚：2 枚目だけ段階あり（3 段階）。題は「スライド n」
const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'], steps: 3 }, { blocks: ['c'] }, { blocks: ['d'] }]);
const gos: Array<{ cur: number; step: number }> = [];
const wants: number[] = [];
let frames: Array<() => void> = [];
const frame = (): void => {
  const run = frames;
  frames = [];
  act(() => {
    for (const f of run) f();
  });
};

// 線（`.dk-track`）は、画面の x = 100〜500（幅 400）。1 枚あたり 100px：1 枚目 100〜200・2 枚目 200〜300…
const TRACK = { left: 100, right: 500, width: 400, top: 310, bottom: 316, height: 6, x: 100, y: 310 };
const BAR = { left: 90, right: 510, width: 420, top: 300, bottom: 326, height: 26, x: 90, y: 300 };
const X = (slide: number, frac = 0.5): number => 100 + (slide + frac) * 100;

beforeAll(installPointerCapture);
beforeEach(() => {
  Object.assign(TRACK, { left: 100, right: 500 });
  gos.length = 0;
  wants.length = 0;
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = [];
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const r = this.classList.contains('dk-track') ? TRACK : this.classList.contains('dk-bar') ? BAR : null;
    return (r ?? { left: 0, right: 0, width: 0, top: 0, bottom: 0, height: 0, x: 0, y: 0 }) as DOMRect;
  });
  Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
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
        ['t1', 2],
        ['t2', 3],
        ['t3', 1],
      ]),
    } as never,
  });
});
afterEach(() => {
  cleanup();
  useSlides.getState().clear('k');
  useDoc.setState({ model: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const slider = (): HTMLElement => screen.getByRole('slider', { name: 'スライドを選ぶ' });
const down = (x: number, over: Record<string, unknown> = {}): void =>
  void fireEvent.pointerDown(slider(), {
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    clientX: x,
    ...over,
  });
const move = (x: number, over: Record<string, unknown> = {}): void =>
  void fireEvent.pointerMove(slider(), { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: x, ...over });
const up = (x: number, over: Record<string, unknown> = {}): void =>
  void fireEvent.pointerUp(slider(), {
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 0,
    clientX: x,
    ...over,
  });
const hover = (x: number, over: Record<string, unknown> = {}): void => {
  fireEvent.pointerEnter(slider(), { pointerId: 1, pointerType: 'mouse', clientX: x, ...over });
  fireEvent.pointerMove(slider(), { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: x, ...over });
};
const preview = (): HTMLElement | null => document.querySelector<HTMLElement>('.dk-pv');

describe('role="slider"（a11y）', () => {
  test('進み具合の線は、スライダー：値の範囲・いまの値・読み上げの文・名前・向き・フォーカスできる（progressbar ではない）', () => {
    render(<DeckBar />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    const s = slider();
    expect(s.getAttribute('aria-valuemin')).toBe('1');
    expect(s.getAttribute('aria-valuemax')).toBe('4');
    expect(s.getAttribute('aria-valuenow')).toBe('1');
    expect(s.getAttribute('aria-valuetext')).toBe('1 / 4：スライド 1');
    expect(s.getAttribute('aria-label')).toBe('スライドを選ぶ');
    expect(s.getAttribute('aria-orientation')).toBe('horizontal');
    expect(s.tabIndex).toBe(0);
  });

  test('位置が変わると、値・読み上げの文も変わる（枠の `slide-state` が正：押しただけでは、変わらない）', () => {
    render(<DeckBar />);
    down(X(2));
    up(X(2));
    expect(slider().getAttribute('aria-valuenow')).toBe('1');
    act(() => useSlides.getState().setPos(2, 0));
    expect(slider().getAttribute('aria-valuenow')).toBe('3');
    expect(slider().getAttribute('aria-valuetext')).toBe('3 / 4：スライド 3');
  });

  test('塗りは、いまの進み具合（`progress`：段階も入る）のまま', () => {
    render(<DeckBar />);
    const fill = (): string | null =>
      document.querySelector('.deckbar .dk-bar .dk-fill')?.getAttribute('style') ?? null;
    expect(fill()).toContain('width: 25%'); // 1 枚目（段階なし）：1 / 4
    act(() => useSlides.getState().setPos(1, 1));
    expect(fill()).toContain('width: 33%'); // 2 枚目の 1 / 3 段階：(1 + 1/3) / 4
    act(() => useSlides.getState().setPos(1, 3));
    expect(fill()).toContain('width: 50%');
  });
});

describe('クリック・ドラッグ', () => {
  test('クリック：その位置のスライドの先頭へ（`goto`）。段階のあるスライドは、最初の段階から（▶ と同じ規則）', () => {
    render(<DeckBar />);
    down(X(3));
    up(X(3));
    expect(gos).toEqual([{ cur: 3, step: 0 }]);
    down(X(1));
    up(X(1));
    expect(gos).toEqual([
      { cur: 3, step: 0 },
      { cur: 1, step: 1 },
    ]);
  });

  test('いまのスライドを押しても、頼まない（段階を、巻き戻さない）。主ボタン以外・知らない種類の押下も、頼まない', () => {
    render(<DeckBar />);
    act(() => useSlides.getState().setPos(1, 2));
    down(X(1));
    up(X(1));
    down(X(3), { button: 2, buttons: 2 });
    up(X(3), { button: 2 });
    expect(gos).toEqual([]);
    expect(useSlides.getState().scrubbing).toBe(false);
  });

  test('線の外（左右）を押しても、最初・最後に収まる（clamp）', () => {
    render(<DeckBar />);
    down(9999);
    up(9999);
    down(-50);
    up(-50);
    expect(gos.map((g) => g.cur)).toEqual([3, 0]);
  });

  test('ドラッグ：押した位置から、動かしながら移る。1 フレームに 1 回まで・最後の位置だけが効く・同じ位置は重ねて頼まない', () => {
    render(<DeckBar />);
    act(() => useSlides.getState().setPos(0, 0));
    down(X(1));
    move(X(1, 0.9));
    move(X(2, 0.1));
    move(X(2, 0.8)); // 同じフレームの中の 3 つ：最後の 1 つ（3 枚目）だけ
    expect(gos).toEqual([]);
    frame();
    expect(gos).toEqual([{ cur: 2, step: 0 }]);
    move(X(2, 0.2));
    move(X(2, 0.9)); // 同じ位置：頼まない
    frame();
    expect(gos).toHaveLength(1);
    move(X(3));
    frame();
    expect(gos.map((g) => g.cur)).toEqual([2, 3]);
    up(X(3)); // 離した：同じ位置なので、頼み直さない
    expect(gos.map((g) => g.cur)).toEqual([2, 3]);
  });

  test('離した位置が、最後の頼みと違えば、離した時点で、すぐ頼む（次のフレームを待たない）', () => {
    render(<DeckBar />);
    down(X(1));
    frame();
    move(X(3));
    up(X(3));
    expect(gos.map((g) => g.cur)).toEqual([1, 3]);
    frame(); // 待っていたフレームは、取り消されている：増えない
    expect(gos.map((g) => g.cur)).toEqual([1, 3]);
  });

  test('スライド 10 枚を端から端へドラッグしても、`goto` は、枚数（10）を超えない', () => {
    const big = deckFixture(Array.from({ length: 10 }, (_, i) => ({ blocks: [`s${i}`] })));
    act(() => useSlides.getState().publish(big.slides.rev, big.slides.items));
    render(<DeckBar />);
    down(101);
    for (let x = 101; x <= 499; x += 3) {
      move(x);
      if (x % 12 === 0) frame();
    }
    up(499);
    expect(gos.length).toBeLessThanOrEqual(10);
    expect(gos.at(-1)).toEqual({ cur: 9, step: 0 });
    expect(new Set(gos.map((g) => g.cur)).size).toBe(gos.length); // 単調な往路：同じスライドを 2 度は頼まない
  });

  test('ドラッグの間は、枠の切り替えの動きを抑える（`scrubbing`）。離す・取り消す（pointercancel）・外れる（アンマウント）と、戻る', () => {
    const { unmount } = render(<DeckBar />);
    down(X(1));
    expect(useSlides.getState().scrubbing).toBe(true);
    up(X(1));
    expect(useSlides.getState().scrubbing).toBe(false);
    down(X(2));
    expect(useSlides.getState().scrubbing).toBe(true);
    fireEvent.pointerCancel(slider(), { pointerId: 1, pointerType: 'mouse' });
    expect(useSlides.getState().scrubbing).toBe(false);
    down(X(2));
    unmount();
    expect(useSlides.getState().scrubbing).toBe(false);
  });

  test('つかんでいる間に、帯の中身が変わって、線が動いても、つかんだ時点の線で位置を決める（つかんだまま、つまみが、手からずれない）', () => {
    render(<DeckBar />);
    down(X(1));
    TRACK.left = 160; // 線が、60px 右へずれた（段階の札が出たなど）
    TRACK.right = 560;
    move(X(2, 0.5)); // つかんだ時点の線では 3 枚目の区間（x = 350）。ずれた線では、2 枚目（350 − 160 = 190 → 区間 1）
    up(X(2, 0.5));
    expect(gos.at(-1)).toEqual({ cur: 2, step: 0 });
  });

  test('ドラッグの間、つまみは、ポインターの位置のスライドに出る（枠の `slide-state` を待たない）。離すと、枠の位置に戻る', () => {
    render(<DeckBar />);
    const left = (): string => document.querySelector<HTMLElement>('.dk-thumb')?.style.left ?? '';
    expect(left()).toBe('12.5%'); // 1 枚目の区間の真ん中
    down(X(2));
    expect(left()).toBe('62.5%');
    up(X(2));
    expect(left()).toBe('12.5%'); // 枠の位置（まだ 1 枚目）
    act(() => useSlides.getState().setPos(2, 0));
    expect(left()).toBe('62.5%');
  });

  test('ドラッグの間、操作帯は消えない（`floatKept`：最大表示の自動で消える動作）', () => {
    render(<DeckBar />);
    expect(floatKept()).toBe(false);
    down(X(1));
    expect(floatKept()).toBe(true);
    up(X(1));
    expect(floatKept()).toBe(false);
  });
});

describe('キーボード（フォーカスがあるときの、スライダーの標準）', () => {
  const key = (k: string, over: Record<string, unknown> = {}): boolean =>
    fireEvent.keyDown(slider(), { key: k, ...over });

  test('→ ← は 1 枚・Home End は端・PageUp PageDown は 5 枚。先頭から入る（段階のあるスライドは、最初の段階から）', () => {
    render(<DeckBar />);
    key('ArrowRight');
    frame();
    expect(gos.at(-1)).toEqual({ cur: 1, step: 1 });
    key('End');
    frame();
    expect(gos.at(-1)).toEqual({ cur: 3, step: 0 });
    key('Home');
    frame();
    expect(gos.at(-1)).toEqual({ cur: 0, step: 0 });
    key('PageUp'); // 4 枚しかないので、最後で止まる
    frame();
    expect(gos.at(-1)).toEqual({ cur: 3, step: 0 });
    key('PageDown');
    frame();
    expect(gos.at(-1)).toEqual({ cur: 0, step: 0 });
    expect(gos).toHaveLength(5);
  });

  test('枠が応える前に、続けて押しても、押した分だけ進む（頼んだ位置から数える）。端では頼まない', () => {
    render(<DeckBar />);
    key('ArrowRight');
    frame();
    key('ArrowRight');
    frame();
    key('ArrowRight');
    frame();
    expect(gos.map((g) => g.cur)).toEqual([1, 2, 3]);
    key('ArrowRight');
    frame();
    expect(gos).toHaveLength(3);
    key('ArrowLeft');
    key('ArrowLeft'); // 同じフレームの中：最後の 1 つ（1 枚だけ戻って 2 枚目）だけ。途中の位置は、頼まない
    frame();
    expect(gos.map((g) => g.cur)).toEqual([1, 2, 3, 1]);
  });

  test('IME の変換中・修飾キー（Ctrl・Meta・Alt・Shift）つき・知らないキーは、無視する（既定の動作も止めない）', () => {
    render(<DeckBar />);
    expect(key('ArrowRight', { isComposing: true })).toBe(true);
    expect(key('ArrowRight', { keyCode: 229 })).toBe(true);
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'])
      expect(key('ArrowRight', { [mod]: true })).toBe(true);
    expect(key('ArrowUp')).toBe(true);
    expect(key('Enter')).toBe(true);
    frame();
    expect(gos).toEqual([]);
    expect(key('ArrowRight')).toBe(false); // 扱ったキーは、既定の動作（スクロールなど）を止める
  });

  test('スライダーのキーは、スライダーにフォーカスがあるときだけ（`DeckBar` は、全体のキーを受けない：ボタン・本文・document に届いても、動かさない）', () => {
    render(<DeckBar />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(document, { key: 'End' });
    fireEvent.keyDown(screen.getByRole('button', { name: '次へ進む' }), { key: 'ArrowRight' });
    frame();
    expect(gos).toEqual([]);
  });
});

describe('ホバーのプレビュー', () => {
  test('マウスが線の上にあると、その位置のスライドの「n / N」と題が、body に浮かぶ（ポインターに追従）。離れると消える', () => {
    render(<DeckBar />);
    expect(preview()).toBeNull();
    hover(X(1));
    const pv = preview();
    expect(pv).not.toBeNull();
    expect(document.body.contains(pv)).toBe(true);
    expect(pv?.parentElement).toBe(document.body); // 帯の `transform`・`overflow` の影響を受けない
    expect(pv?.textContent).toContain('2 / 4');
    expect(pv?.textContent).toContain('スライド 2');
    hover(X(3));
    expect(preview()?.textContent).toContain('4 / 4');
    fireEvent.pointerLeave(slider(), { pointerId: 1, pointerType: 'mouse' });
    expect(preview()).toBeNull();
  });

  test('プレビューは、読み上げに出さない・操作を奪わない（aria-hidden・pointer-events なし）。状態（わからない・コメントあり）は、文字で出す', () => {
    render(<DeckBar />);
    hover(X(2));
    expect(preview()?.getAttribute('aria-hidden')).toBe('true');
    expect(preview()?.textContent).toContain('わからない');
    hover(X(3));
    expect(preview()?.textContent).toContain('コメントあり');
    hover(X(1));
    expect(preview()?.textContent).toContain('解決済み'); // 文字では出す（点は、出さない：下の「状態の点」）
    hover(X(0));
    expect(preview()?.textContent).not.toMatch(/わからない|コメントあり/);
  });

  test('縮小図：撮れている絵（キャッシュ）があれば出す。なければ、題と番号のカード。**このために、撮影を頼まない**（`want` を呼ばない）', () => {
    render(<DeckBar />);
    const it = fx.slides.items[1];
    if (!it) throw new Error('fixture');
    hover(X(1));
    expect(preview()?.querySelector('.slthumb')?.getAttribute('data-state')).toBe('wait');
    act(() => useSlides.getState().setThumb(thumbKey('k', 'light', it), 'data:image/png;base64,AAAA'));
    expect(preview()?.querySelector('.slthumb')?.getAttribute('data-state')).toBe('img');
    expect(preview()?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    act(() => useSlides.getState().setThumb(thumbKey('k', 'light', it), null));
    expect(preview()?.querySelector('.slthumb')?.getAttribute('data-state')).toBe('card');
    hover(X(2));
    hover(X(3));
    expect(wants).toEqual([]);
  });

  test('ドラッグ中も出る（押した状態）。離すと、マウスが線の上にあるあいだは、出たまま', () => {
    render(<DeckBar />);
    down(X(1));
    expect(preview()?.textContent).toContain('2 / 4');
    move(X(2));
    expect(preview()?.textContent).toContain('3 / 4');
    up(X(2));
    expect(preview()).not.toBeNull();
  });

  test('タッチ・ペンでは、縮小図のプレビューを出さない：押している間だけ「n / N」と題の札。離すと消える', () => {
    render(<DeckBar />);
    for (const pointerType of ['touch', 'pen']) {
      hover(X(1), { pointerType });
      expect(preview()).toBeNull();
      down(X(1), { pointerType });
      expect(preview()?.textContent).toContain('2 / 4');
      expect(preview()?.querySelector('.slthumb')).toBeNull();
      up(X(1), { pointerType });
      expect(preview()).toBeNull();
      gos.length = 0;
    }
  });

  test('窓の端で、プレビューが切れない（左端・右端に、余白 8px で収まる）。線の上に置く', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
    render(<DeckBar />);
    const card = (): HTMLElement => preview() as HTMLElement;
    hover(101);
    expect(card().style.left).toBe('8px');
    expect(card().dataset.placement).toBe('above');
    expect(Number.parseInt(card().style.top, 10)).toBe(300 - 10 - 120); // 線（top 300）の上
    hover(499);
    fireEvent.pointerMove(slider(), { pointerId: 1, pointerType: 'mouse', clientX: 999 });
    expect(Number.parseInt(card().style.left, 10)).toBe(1000 - 200 - 8);
  });
});

describe('目盛り・状態の点', () => {
  test('目盛りは、スライドの境（n − 1 個）。つまみは 1 つ', () => {
    render(<DeckBar />);
    expect(document.querySelectorAll('.dk-tick')).toHaveLength(3);
    expect(document.querySelectorAll('.dk-thumb')).toHaveLength(1);
  });

  test('枚数が多い（40 枚超）ときは、間引く（潰れない）', () => {
    const big = deckFixture(Array.from({ length: 120 }, (_, i) => ({ blocks: [`s${i}`] })));
    act(() => useSlides.getState().publish(big.slides.rev, big.slides.items));
    render(<DeckBar />);
    const n = document.querySelectorAll('.dk-tick').length;
    expect(n).toBeGreaterThan(10);
    expect(n).toBeLessThanOrEqual(Math.floor(400 / 6)); // 隣の目盛りが、6px 以上離れる（線の幅 400px）
  });

  test('状態の点：わからない（琥珀）・コメントあり（青）だけ（解決済み・なしは、点なし）。点は、色だけの手がかりにしない（文字は、プレビューと、一覧）', () => {
    render(<DeckBar />);
    const dots = [...document.querySelectorAll<HTMLElement>('.dk-dot')];
    expect(dots.map((d) => d.dataset.status)).toEqual(['confused', 'open']);
    expect(dots.map((d) => d.style.left)).toEqual(['62.5%', '87.5%']);
    for (const d of dots) expect(d.closest('[aria-hidden="true"]')).not.toBeNull(); // 点は、読み上げに出さない（線の中：`aria-hidden`）
  });
});

describe('操作帯の場所取り', () => {
  test('段階のあるスライドが、デッキのどこかにあれば、段階のないスライドでも「段階 a/b」の場所を空ける（見えず・読み上げず）。段階のあるスライドでは、本物の札', () => {
    render(<DeckBar />);
    const empty = (): Element | null => document.querySelector('.deckbar .dk-slot');
    expect(empty()?.getAttribute('aria-hidden')).toBe('true'); // 1 枚目：段階なし
    act(() => useSlides.getState().setPos(1, 1)); // 2 枚目：3 段階
    expect(empty()).toBeNull();
    expect(document.querySelector('.deckbar .dk-step')?.textContent).toBe('段階 1/3');
  });

  test('段階のあるスライドが 1 枚もなければ、場所は空けない（これまでの帯と同じ）', () => {
    const plain = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }]);
    act(() => useSlides.getState().publish(plain.slides.rev, plain.slides.items));
    render(<DeckBar />);
    expect(document.querySelector('.deckbar .dk-step')).toBeNull();
    expect(document.querySelector('.deckbar .dk-slot')).toBeNull();
  });
});

describe('スライドが 0 枚', () => {
  test('読み込み中（まだ届かない）は、触れない線（スライダーにしない）', () => {
    act(() => useSlides.getState().begin('k', { go: () => {}, move: () => {} }));
    render(<DeckBar />);
    expect(screen.queryByRole('slider')).toBeNull();
    expect(document.querySelector('.dk-bar')?.getAttribute('aria-hidden')).toBe('true');
  });
});

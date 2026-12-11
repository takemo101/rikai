// @vitest-environment jsdom
// スライド表示の矢印キー（← → ＝ 前へ・次へ：`htmlpage/slideKeys.ts`・枠の `key`：`pageSlides.ts`）。
// 上：部品（向き・フォーカスのある要素・画面の状態・頻度の絞り込み）。下：画面全体（App）：画面の `keydown`・枠から届く `key` が、◀ ▶ と同じ `goto` になる／ならない場面の表。
// 枠の中の実際のキー（橋）は `test/server/appframe-deck-bridge.test.ts`、実際の Chrome は `e2e/slide-keys.spec.ts`。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import { createPageSlides } from '../../../src/web/htmlpage/pageSlides';
import { createKeyGate, keyTargetBlocked, slideKeyDir, slideKeysBlocked } from '../../../src/web/htmlpage/slideKeys';
import { createSlidesStore, useSlides } from '../../../src/web/store/slides';
import { useUi } from '../../../src/web/store/ui';
import { deckFixture, keyMessage, slideStateMessage } from '../../support/page-frame';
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
const EMPTY_SLIDES = {
  key: null,
  active: false,
  rev: 0,
  items: [],
  ready: false,
  cur: 0,
  step: 0,
  go: null,
  move: null,
};
/** 試験が足す要素の置き場（React の根・ポータルとは別：片づけるのは、ここだけ） */
const holder = (): HTMLElement => document.getElementById('kh') as HTMLElement;
beforeEach(() => {
  const h = document.createElement('div');
  h.id = 'kh';
  document.body.append(h);
  resetAll();
  useSlides.setState(EMPTY_SLIDES);
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  holder()?.remove();
});

const kd = (init: KeyboardEventInit & { keyCode?: number } = {}): KeyboardEvent => {
  const { keyCode, ...rest } = init;
  const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...rest });
  if (keyCode !== undefined) Object.defineProperty(e, 'keyCode', { value: keyCode });
  return e;
};

describe('slideKeyDir：← → だけ。修飾キー・変換中・抑止済みは、向きなし', () => {
  test('← ＝ prev・→ ＝ next', () => {
    expect(slideKeyDir(kd({ key: 'ArrowLeft' }))).toBe('prev');
    expect(slideKeyDir(kd({ key: 'ArrowRight' }))).toBe('next');
  });
  test.each([
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    ' ',
    'Enter',
    'Escape',
    'Tab',
    'h',
    'l',
    'Left',
  ])('%s：向きなし（足さない）', (key) => expect(slideKeyDir(kd({ key }))).toBeNull());
  test.each([
    { shiftKey: true },
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])('%j：向きなし', (extra) => expect(slideKeyDir(kd(extra))).toBeNull());
  test('ほかの処理が `preventDefault` 済み：向きなし', () => {
    const e = kd();
    e.preventDefault();
    expect(slideKeyDir(e)).toBeNull();
  });
});

describe('keyTargetBlocked：← → を自分で使う要素', () => {
  const mk = (html: string): Element => {
    const host = document.createElement('div');
    host.innerHTML = html;
    holder().append(host);
    return host.firstElementChild as Element;
  };
  test.each([
    '<input>',
    '<input type="range">',
    '<textarea></textarea>',
    '<select><option>a</option></select>',
    '<div contenteditable="true">x</div>',
    '<div contenteditable>x</div>',
    '<div contenteditable="plaintext-only">x</div>',
    '<video controls></video>',
    '<audio controls></audio>',
    ...[
      'slider',
      'tab',
      'tablist',
      'radio',
      'radiogroup',
      'menu',
      'menuitem',
      'listbox',
      'option',
      'combobox',
      'spinbutton',
      'textbox',
      'scrollbar',
      'separator',
    ].map((r) => `<div role="${r}" tabindex="0"></div>`),
    '<div role="SLIDER" tabindex="0"></div>',
    '<div role="slider presentation" tabindex="0"></div>',
    '<div class="max-pop"><button type="button">添付</button></div>',
  ])('%s：使う', (html) => {
    const root = mk(html);
    const target = root.querySelector('button') ?? root;
    expect(keyTargetBlocked(target)).toBe(true);
  });
  test.each([
    '<button type="button">b</button>',
    '<a href="#x">a</a>',
    '<p>本文</p>',
    '<div contenteditable="false">x</div>',
    '<div role="group" aria-label="スライドの操作"></div>',
    '<div role="progressbar"></div>',
    '<div role="toolbar"><span>最大表示の操作</span></div>',
  ])('%s：使わない（動かす）', (html) => {
    expect(keyTargetBlocked(mk(html))).toBe(false);
  });
  test('要素でないもの（窓・文書・null）：使わない', () => {
    expect(keyTargetBlocked(null)).toBe(false);
    expect(keyTargetBlocked(document)).toBe(false);
    expect(keyTargetBlocked(window)).toBe(false);
  });
});

describe('slideKeysBlocked：画面の状態', () => {
  const ready = () =>
    useSlides.setState({
      active: true,
      ready: true,
      items: [{ id: 'a', title: 'a', steps: 0, note: '', hash: 'h' }],
      move: () => {},
    });
  test('枠がある・読み込み済み・スライドがある：動かしてよい', () => {
    ready();
    expect(slideKeysBlocked()).toBe(false);
  });
  test.each([
    ['枠がない', { active: false }],
    ['読み込み中（`slides` がまだ）', { ready: false }],
    ['スライドが 0 枚', { items: [] }],
    ['`move` がない', { move: null }],
  ])('%s：動かさない', (_n, over) => {
    ready();
    useSlides.setState(over as never);
    expect(slideKeysBlocked()).toBe(true);
  });
  test.each([
    ['概観', () => useUi.getState().openOverview()],
    ['ダイアログ（`s.dialog`）', () => useUi.getState().openDialog('submit' as never)],
    ['浮かぶスレッド', () => useUi.setState({ pop: 't1' })],
    ['拡大表示', () => useUi.setState({ lightbox: { kind: 'math' } as never })],
    ['比べる画面', () => useUi.setState({ compare: {} as never })],
  ])('%s が開いている：動かさない', (_n, open) => {
    ready();
    act(() => open());
    expect(slideKeysBlocked()).toBe(true);
  });
  test.each([
    ['dialog[open]', '<dialog open></dialog>'],
    ['role=dialog（ポップオーバー・メニュー）', '<div role="dialog"></div>'],
    ['aria-modal', '<div aria-modal="true"></div>'],
  ])('DOM に開いている %s：動かさない', (_n, html) => {
    ready();
    holder().insertAdjacentHTML('beforeend', html);
    expect(slideKeysBlocked()).toBe(true);
  });
});

describe('createKeyGate：1 秒に 20 回まで・押しっぱなしは 200ms に 1 回まで', () => {
  test('押しっぱなし（repeat）は、前に通してから 200ms たつまで捨てる。捨てた回は、数えない', () => {
    let t = 0;
    const g = createKeyGate(() => t);
    expect(g.admit(false)).toBe(true);
    t = 100;
    expect(g.admit(true)).toBe(false);
    t = 199;
    expect(g.admit(true)).toBe(false);
    t = 200;
    expect(g.admit(true)).toBe(true);
  });
  test('repeat でない押下は、20 回まで（同じ 1 秒の中）。窓がずれると、また通る', () => {
    let t = 0;
    const g = createKeyGate(() => t);
    for (let i = 0; i < 20; i++) expect(g.admit(false), `#${i}`).toBe(true);
    expect(g.admit(false)).toBe(false);
    t = 999;
    expect(g.admit(false)).toBe(false);
    t = 1000;
    expect(g.admit(false)).toBe(true);
  });
});

// ---- 画面全体 ----
const DECK_SRC =
  '<!doctype html><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section><section class="slide"><h1>三</h1></section>';
const PLAIN_SRC = '<!doctype html><h1>ふつう</h1><p>本文</p>';
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' },
  },
};
function server(html: string) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta), threads: [] }) };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path)) return { body: { kind: 'html', html } };
    return undefined;
  });
}
const frame = () => document.querySelector<HTMLIFrameElement>('#article iframe.appframe');
const fromFrame = (data: unknown) => {
  const win = frame()?.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source: win }));
  });
};
const SPECS = [
  { blocks: [{ text: '一', heading: 1 as const }], title: '一枚目' },
  { blocks: [{ text: '二', heading: 1 as const }], title: '二枚目' },
  { blocks: [{ text: '三', heading: 1 as const }], title: '三枚目' },
];
async function openDeck(html = DECK_SRC) {
  server(html);
  location.hash = '#/demo/root';
  const view = renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(frame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  const fx = deckFixture(SPECS);
  fromFrame(fx.docMessage);
  fromFrame(fx.slidesMsg);
  fromFrame(slideStateMessage(1, 0, 0));
  await waitFor(() => expect(document.querySelector('.deckbar .dk-count')?.textContent).toBe('1 / 3'));
  const gotos = () => sent.filter((m) => m.type === 'goto');
  return { sent, gotos, view };
}
/** 何も起きなかったことの確認：`goto` の数が変わらない */
const press = (init: KeyboardEventInit & { keyCode?: number }, target: EventTarget = document.body): KeyboardEvent => {
  const e = kd(init);
  act(() => void target.dispatchEvent(e));
  return e;
};

describe('画面の keydown（フォーカスが、枠の外）', () => {
  test('→ ＝ ▶（次へ）・← ＝ ◀（前へ）：頼んだ位置から数える（`move`）。端では、何も送らない', async () => {
    const { gotos } = await openDeck();
    press({ key: 'ArrowRight' });
    expect(gotos().at(-1)).toMatchObject({ __rikai: 1, type: 'goto', rev: 1, slide: 1 });
    fromFrame(slideStateMessage(1, 1, 0));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 1000);
    press({ key: 'ArrowRight' });
    expect(gotos().at(-1)).toMatchObject({ slide: 2 });
    fromFrame(slideStateMessage(1, 2, 0));
    const last = gotos().length;
    vi.setSystemTime(Date.now() + 1000);
    press({ key: 'ArrowRight' }); // 最後：何も起きない
    expect(gotos()).toHaveLength(last);
    vi.setSystemTime(Date.now() + 1000);
    press({ key: 'ArrowLeft' });
    expect(gotos().at(-1)).toMatchObject({ slide: 1 });
    fromFrame(slideStateMessage(1, 1, 0));
    vi.setSystemTime(Date.now() + 1000);
    press({ key: 'ArrowLeft' });
    expect(gotos().at(-1)).toMatchObject({ slide: 0 });
    fromFrame(slideStateMessage(1, 0, 0));
    const n = gotos().length;
    vi.setSystemTime(Date.now() + 1000);
    press({ key: 'ArrowLeft' }); // 最初：何も起きない
    expect(gotos()).toHaveLength(n);
  });

  test.each([
    ['↑', { key: 'ArrowUp' }],
    ['↓', { key: 'ArrowDown' }],
    ['Home', { key: 'Home' }],
    ['End', { key: 'End' }],
    ['PageDown', { key: 'PageDown' }],
    ['Space', { key: ' ' }],
    ['Enter', { key: 'Enter' }],
    ['Shift+→', { key: 'ArrowRight', shiftKey: true }],
    ['Ctrl+→', { key: 'ArrowRight', ctrlKey: true }],
    ['Alt+←', { key: 'ArrowLeft', altKey: true }],
    ['Meta+←', { key: 'ArrowLeft', metaKey: true }],
    ['IME 変換中（isComposing）', { key: 'ArrowRight', isComposing: true }],
    ['IME 変換中（keyCode 229）', { key: 'ArrowRight', keyCode: 229 }],
  ])('%s：動かさない・`preventDefault` もしない', async (_n, init) => {
    const { gotos } = await openDeck();
    const e = press(init);
    expect(gotos()).toHaveLength(0);
    expect(e.defaultPrevented).toBe(false);
  });

  test('動かしたキーは、`preventDefault` する（横スクロールさせない）', async () => {
    await openDeck();
    expect(press({ key: 'ArrowRight' }).defaultPrevented).toBe(true);
  });

  test('入力欄・textarea・contenteditable・slider など、標準を優先する要素にフォーカスがあるときは、動かさない。フォーカスを外すと、また動く（解除）', async () => {
    const { gotos } = await openDeck();
    const els = [
      '<input id="x">',
      '<textarea id="x"></textarea>',
      '<div id="x" contenteditable="true">t</div>',
      '<div id="x" role="slider" tabindex="0">s</div>',
      '<div id="x" role="tab" tabindex="0">s</div>',
    ];
    for (const html of els) {
      holder().insertAdjacentHTML('beforeend', html);
      const el = document.getElementById('x') as HTMLElement;
      el.focus();
      expect(document.activeElement).toBe(el);
      const e = press({ key: 'ArrowRight' }, el);
      expect(gotos(), html).toHaveLength(0);
      expect(e.defaultPrevented, html).toBe(false);
      el.blur();
      el.remove();
    }
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(1);
  });

  test('スライダー（`role="slider"`：進み具合の線）の中のキーは、スライダーが先に `preventDefault` する：二重に動かない', async () => {
    const { gotos } = await openDeck();
    holder().insertAdjacentHTML('beforeend', '<div id="sl" role="slider" tabindex="0"></div>');
    const sl = document.getElementById('sl') as HTMLElement;
    sl.addEventListener('keydown', (e) => e.preventDefault());
    sl.focus();
    press({ key: 'ArrowRight' }, sl);
    expect(gotos()).toHaveLength(0);
  });

  test('概観が開いているときは、動かさない（閉じると、また動く）', async () => {
    const { gotos } = await openDeck();
    act(() => useUi.getState().openOverview());
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(0);
    act(() => useUi.getState().closeOverview());
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(1);
  });

  test('ダイアログ（`<dialog open>`・`role="dialog"`）・浮かぶカードの中は、動かさない', async () => {
    const { gotos } = await openDeck();
    holder().insertAdjacentHTML('beforeend', '<div class="max-pop"><button id="pb" type="button">x</button></div>');
    press({ key: 'ArrowRight' }, document.getElementById('pb') as HTMLElement);
    expect(gotos()).toHaveLength(0);
    document.getElementById('pb')?.closest('.max-pop')?.remove();
    holder().insertAdjacentHTML('beforeend', '<div role="dialog" id="dg"></div>');
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(0);
    document.getElementById('dg')?.remove();
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(1);
  });

  test('最大表示でも効く', async () => {
    const { gotos } = await openDeck();
    act(() => useUi.getState().enterMax());
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(1);
  });

  test('押しっぱなし（repeat）は、200ms に 1 回まで', async () => {
    const { gotos } = await openDeck();
    vi.useFakeTimers({ toFake: ['Date'] });
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(1);
    fromFrame(slideStateMessage(1, 1, 0));
    vi.setSystemTime(Date.now() + 50);
    press({ key: 'ArrowRight', repeat: true });
    expect(gotos()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 200);
    press({ key: 'ArrowRight', repeat: true });
    expect(gotos()).toHaveLength(2);
  });

  test('スライド表示を離れる（本文を外す）と、キーは効かない（監視が外れる）', async () => {
    const { gotos, view } = await openDeck();
    view.unmount();
    press({ key: 'ArrowRight' });
    expect(gotos()).toHaveLength(0);
  });
});

describe('枠の中のキー（`key`）：親が検査して、`move`', () => {
  test('`key`（next・prev）は、◀ ▶ と同じ `goto`', async () => {
    const { gotos } = await openDeck();
    fromFrame(keyMessage('next'));
    expect(gotos().at(-1)).toMatchObject({ __rikai: 1, type: 'goto', rev: 1, slide: 1 });
    fromFrame(slideStateMessage(1, 1, 0));
    fromFrame(keyMessage('prev'));
    expect(gotos().at(-1)).toMatchObject({ slide: 0 });
  });

  test.each([
    ['dir の形（nav）', { __rikai: 1, type: 'key', dir: 'next' }],
    ['未知の値', keyMessage('jump' as never)],
    ['大文字', keyMessage('NEXT' as never)],
    ['余分なキー', keyMessage('next', { slide: 2 })],
    ['型違い', keyMessage(1 as never)],
    ['配列', keyMessage(['next'] as never)],
    ['`__rikai` が違う', keyMessage('next', { __rikai: 2 })],
  ])('敵意のある入力（%s）：捨てる', async (_n, msg) => {
    const { gotos } = await openDeck();
    fromFrame(msg);
    expect(gotos()).toHaveLength(0);
  });

  test('1 秒に 20 回を超える連打は、捨てる（上限：`goto` は 20 回まで）', async () => {
    const { gotos } = await openDeck();
    for (let i = 0; i < 60; i++) fromFrame(keyMessage(i % 2 === 0 ? 'next' : 'prev'));
    expect(gotos().length).toBeLessThanOrEqual(20);
    expect(gotos().length).toBeGreaterThan(0);
  });

  test('概観が開いているとき・スライドがないときは、動かさない', async () => {
    const { gotos } = await openDeck();
    act(() => useUi.getState().openOverview());
    fromFrame(keyMessage('next'));
    expect(gotos()).toHaveLength(0);
  });

  test('`key` は、`goto` のほかに、何も変えない（位置は、枠が持つ：表示の位置は、`slide-state` まで動かない）', async () => {
    await openDeck();
    fromFrame(keyMessage('next'));
    expect(useSlides.getState().cur).toBe(0);
    expect(useSlides.getState().step).toBe(0);
  });
});

test('規約のないページ：キーを足さない（`goto` を送らない・`preventDefault` しない：スクロール等の標準が残る）', async () => {
  server(PLAIN_SRC);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const sent: unknown[] = [];
  vi.spyOn(frame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: unknown) => {
    sent.push(m);
  }) as never);
  const e = kd();
  act(() => void document.body.dispatchEvent(e));
  expect(e.defaultPrevented).toBe(false);
  expect(sent).toHaveLength(0);
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
  expect(sent).toHaveLength(0);
});

describe('版を並べて比べる画面の枠（`compare: true`）：`key` で動かさない', () => {
  const setup = (compare: boolean) => {
    const iframe = document.createElement('iframe');
    holder().append(iframe);
    const posted: unknown[] = [];
    vi.spyOn(iframe.contentWindow as Window, 'postMessage').mockImplementation(((m: unknown) => {
      posted.push(m);
    }) as never);
    const store = createSlidesStore();
    const ps = createPageSlides(iframe, { key: 'cmp', store, compare });
    const fx = deckFixture(SPECS);
    ps.onMessage(fx.docMessage);
    ps.onMessage(fx.slidesMsg);
    ps.onMessage(slideStateMessage(1, 0, 0));
    // 画面の本文の置き場も「動かしてよい」状態にして、比べる枠の判定だけを見る
    useSlides.setState({ active: true, ready: true, items: fx.slides.items, move: () => {} });
    return { ps, posted, gotos: () => posted.filter((m) => (m as { type?: string }).type === 'goto') };
  };
  test('比べる画面の枠：`key` を捨てる（`goto` を送らない）', () => {
    const { ps, gotos } = setup(true);
    ps.onMessage(keyMessage('next'));
    expect(gotos()).toHaveLength(0);
    ps.dispose();
  });
  test('対照：同じ入力でも、比べる画面でない枠は、`goto` を送る', () => {
    const { ps, gotos } = setup(false);
    ps.onMessage(keyMessage('next'));
    expect(gotos()).toHaveLength(1);
    ps.dispose();
  });
});

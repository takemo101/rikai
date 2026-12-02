// @vitest-environment jsdom
// 書き出した HTML に入る、ただ 1 つのスクリプト（`exportScript.ts` の `HOST_SCRIPT`）：**書き出すものと同じ文字列を、そのまま実行して**試す。
// (A) 枠の高さ：`event.source` が、この文書の自動の高さの枠と一致するものだけ・値の検査（数・有限・正）・丸め（上下限）・固定の高さの枠は無視。
// (B) 外観：ボタンで `data-theme` を切り替える（OS の設定が、ダーク／ライトのどちらでも）・保存（使えなくても動く）・枠へ、画面と同じ知らせを送る。
// 通信・eval・HTML の組み立てを、文字として含まない。

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAX_HEIGHT, MIN_HEIGHT } from '../../../src/shared/htmlapp-resize';
import { THEME_BUTTON_ID, THEME_KEY } from '../../../src/web/doc/export/exportCommon';
import { HOST_SCRIPT, READ_LINE, TOC_KEY, WIDE_MIN } from '../../../src/web/doc/export/exportScript';
import { activeHeading } from '../../../src/web/layout/outlineHeadings';

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
const added: Listener[] = [];

beforeEach(() => {
  document.body.innerHTML = `<button id="${THEME_BUTTON_ID}" type="button"></button><iframe id="auto" data-auto height="300"></iframe><iframe id="fixed" height="200"></iframe><iframe id="other" data-auto height="300"></iframe>`;
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
  // スクリプトが付けた聞き手を覚えて、あとで外す（実行のたびに、聞き手が、積み重ならないように）
  for (const target of [window, document] as const) {
    const orig = target.addEventListener.bind(target) as (t: string, l: EventListenerOrEventListenerObject) => void;
    vi.spyOn(target, 'addEventListener').mockImplementation(((t: string, l: EventListenerOrEventListenerObject) => {
      added.push([target, t, l]);
      orig(t, l);
    }) as typeof window.addEventListener);
  }
});
afterEach(() => {
  for (const [t, type, l] of added) t.removeEventListener(type, l);
  added.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'matchMedia', { value: undefined, configurable: true, writable: true });
});

const run = (): void => {
  new Function(HOST_SCRIPT)();
};
const frame = (id: string): HTMLIFrameElement => document.getElementById(id) as HTMLIFrameElement;
const send = (source: MessageEventSource | null, data: unknown): void => {
  window.dispatchEvent(new MessageEvent('message', { data, source }));
};
const resize = (height: unknown): unknown => ({ __rikai: 1, type: 'resize', height });
const height = (id: string): string | null => frame(id).getAttribute('height');
const theme = (): string | null => document.documentElement.getAttribute('data-theme');
const prefersDark = (dark: boolean): void => {
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn(() => ({ matches: dark })),
    configurable: true,
    writable: true,
  });
};

// ---- (A) 枠の高さ ----

test('自動の高さの枠の知らせ（source が、その枠の contentWindow）で、その枠の height だけが変わる', () => {
  run();
  send(frame('auto').contentWindow, resize(500));
  expect([height('auto'), height('fixed'), height('other')]).toEqual(['500', '200', '300']);
  send(frame('other').contentWindow, resize(640));
  expect([height('auto'), height('other')]).toEqual(['500', '640']); // 別の枠は、別の枠だけ
});

test('source が、枠でない（この窓・別の枠でない窓・null）知らせは、無視する。固定の高さの枠の知らせも、無視する', () => {
  run();
  const stranger = document.createElement('iframe');
  document.body.append(stranger);
  for (const source of [window, stranger.contentWindow, null, frame('fixed').contentWindow]) send(source, resize(999));
  expect([height('auto'), height('fixed'), height('other')]).toEqual(['300', '200', '300']);
});

test('高さの検査：数（有限・正）だけ。NaN・Infinity・負・0・文字・null・別の型は無視。形の違う知らせ（__rikai・type）も無視', () => {
  run();
  const w = frame('auto').contentWindow;
  for (const bad of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -5,
    0,
    '400',
    null,
    undefined,
    {},
    [],
    true,
  ])
    send(w, resize(bad));
  send(w, { __rikai: 2, type: 'resize', height: 400 });
  send(w, { __rikai: 1, type: 'state', height: 400 });
  send(w, { type: 'resize', height: 400 });
  for (const junk of ['resize', 42, null, undefined, [], () => 1]) send(w, junk);
  expect(height('auto')).toBe('300');
});

test('高さの丸め：整数に・画面の枠と同じ上下限（shared/htmlapp-resize）に収める', () => {
  run();
  const w = frame('auto').contentWindow;
  send(w, resize(300.6));
  expect(height('auto')).toBe('301');
  send(w, resize(1e12));
  expect(height('auto')).toBe(String(MAX_HEIGHT));
  send(w, resize(1));
  expect(height('auto')).toBe(String(MIN_HEIGHT));
  send(w, resize(MAX_HEIGHT + 0.4));
  expect(height('auto')).toBe(String(MAX_HEIGHT));
});

// ---- (B) 外観 ----

test('ボタンで、data-theme を切り替える：OS がライトなら、ダーク → ライト。保存される', () => {
  prefersDark(false);
  run();
  expect(theme()).toBeNull(); // 既定は、OS の設定に従う（属性なし）
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).toBe('dark');
  expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).toBe('light');
  expect(localStorage.getItem(THEME_KEY)).toBe('light');
});

test('OS がダークなら、最初の 1 回で、ライトになる（OS の設定より、利用者の選びが優先）', () => {
  prefersDark(true);
  run();
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).toBe('light');
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).toBe('dark');
});

test('保存した選びは、最初に付く（リロードで保たれる）。知らない値は、無視する', () => {
  localStorage.setItem(THEME_KEY, 'dark');
  run();
  expect(theme()).toBe('dark');
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem(THEME_KEY, '<script>');
  run();
  expect(theme()).toBeNull();
});

test('localStorage が使えなくても（読み・書きとも失敗）、切り替えは動く', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('denied');
  });
  prefersDark(false);
  run();
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).toBe('dark');
});

test('枠へ、画面と同じ知らせ（__rikai・type: theme・mode・by: auto）を送る。外観を選んだときと、枠の読み込みのとき（選んでいなければ、送らない）', () => {
  prefersDark(false);
  const spies = ['auto', 'fixed', 'other'].map((id) => vi.spyOn(frame(id).contentWindow as Window, 'postMessage'));
  run();
  expect(spies.map((s) => s.mock.calls.length)).toEqual([0, 0, 0]); // OS の設定のまま：何も送らない
  frame('auto').dispatchEvent(new Event('load'));
  expect(spies[0]).not.toHaveBeenCalled(); // 選んでいない：読み込みでも、送らない
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  for (const s of spies) expect(s.mock.calls).toEqual([[{ __rikai: 1, type: 'theme', mode: 'dark', by: 'auto' }, '*']]);
  frame('auto').dispatchEvent(new Event('load')); // 枠が読み込み直された
  expect(spies[0]?.mock.calls).toHaveLength(2);
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(spies[1]?.mock.calls.at(-1)).toEqual([{ __rikai: 1, type: 'theme', mode: 'light', by: 'auto' }, '*']);
});

test('保存した外観があれば、枠へ、最初に送る', () => {
  localStorage.setItem(THEME_KEY, 'dark');
  const s = vi.spyOn(frame('auto').contentWindow as Window, 'postMessage');
  run();
  expect(s.mock.calls).toEqual([[{ __rikai: 1, type: 'theme', mode: 'dark', by: 'auto' }, '*']]);
});

// ---- 文字としての保証 ----

test('通信・eval・HTML の組み立てを、含まない（書き出すものと、同じ文字）。`</script` も含まない', () => {
  for (const banned of [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'sendBeacon',
    'eval',
    'Function(',
    'innerHTML',
    'outerHTML',
    'insertAdjacentHTML',
    'document.write',
    'import(',
    'importScripts',
    'location.href',
    'location.assign',
    'location.replace',
    'location =',
    'location=',
    'new Image',
    '</script',
    '<!--',
  ])
    expect(HOST_SCRIPT, banned).not.toContain(banned);
});

// ---- (C) 目次（サイドバー） ----

const tocLinks = (): HTMLAnchorElement[] => [...document.querySelectorAll<HTMLAnchorElement>('#rk-toc a')];
const current = (): number => tocLinks().findIndex((a) => a.getAttribute('aria-current') === 'location');
const toggle = (): HTMLButtonElement => document.getElementById('rk-toc-toggle') as HTMLButtonElement;
const html = document.documentElement;

/** 目次つきの文書：見出し 4 つ（h-1〜h-4）・目次のリンク・開閉のボタン・背景。見出しの上端（画面の座標）は、`tops` で決める */
function tocDoc(tops: number[] = [200, 700, 1200, 1700]): HTMLElement[] {
  const heads = tops.map((_, i) => `<h2 id="h-${i + 1}">見出し ${i + 1}</h2>`).join('');
  document.body.innerHTML = `<button id="rk-toc-toggle" type="button" aria-expanded="false"></button><nav id="rk-toc"><ol>${tops
    .map((_, i) => `<li><a href="#h-${i + 1}">見出し ${i + 1}</a></li>`)
    .join(
      '',
    )}</ol></nav><div id="rk-backdrop"></div><main id="rk-main">${heads}</main><button id="${THEME_BUTTON_ID}"></button>`;
  return setTops(tops);
}
function setTops(tops: number[]): HTMLElement[] {
  const heads = [...document.querySelectorAll<HTMLElement>('main h2')];
  heads.forEach((h, i) => {
    h.getBoundingClientRect = () =>
      ({
        top: tops[i] as number,
        bottom: (tops[i] as number) + 30,
        left: 0,
        right: 0,
        width: 100,
        height: 30,
      }) as DOMRect;
    h.scrollIntoView = vi.fn();
  });
  return heads;
}
function page(o: { y?: number; inner?: number; height?: number } = {}): void {
  Object.defineProperty(window, 'pageYOffset', { value: o.y ?? 0, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: o.inner ?? 800, configurable: true });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: o.height ?? 3000, configurable: true });
}
/** 窓の幅の判定（`min-width`＝広い窓）と、変化の聞き手。外観の判定（`prefers-color-scheme`）は、ライト */
function media(wide: boolean): { change: (wide: boolean) => void } {
  let isWide = wide;
  const listeners: Array<() => void> = [];
  Object.defineProperty(window, 'matchMedia', {
    value: (q: string) => ({
      get matches() {
        return q.includes('min-width') ? isWide : false;
      },
      addEventListener: (_: string, l: () => void) => listeners.push(l),
    }),
    configurable: true,
    writable: true,
  });
  return {
    change(w) {
      isWide = w;
      for (const l of listeners) l();
    },
  };
}
const syncRaf = (): void => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0; // 同期に呼ぶ：返す番号は 0（スクリプトの「予約中」の印を、残さない）
  });
  window.requestAnimationFrame = (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  };
};
const scrollTo = (tops: number[], p: Parameters<typeof page>[0] = {}): void => {
  setTops(tops);
  page(p);
  window.dispatchEvent(new Event('scroll'));
};

beforeEach(() => {
  html.className = '';
  syncRaf();
  page();
});

test('読んでいる見出し：線（READ_LINE）より上にある、最後の見出しが aria-current=location。最初の見出しの手前でも、最初の見出し', () => {
  media(true);
  tocDoc([-500, -100, 60, 300]);
  run();
  expect(current()).toBe(2);
  scrollTo([500, 900, 1300, 1700]);
  expect(current()).toBe(0); // まだ最初の見出しに着いていない：最初の項目（床）
  scrollTo([-1000, -500, -100, READ_LINE]); // ちょうど線の上：その見出し
  expect(current()).toBe(3);
  scrollTo([-1000, -500, -100, READ_LINE + 1]);
  expect(current()).toBe(2);
  expect(tocLinks().filter((a) => a.hasAttribute('aria-current')).length).toBe(1); // 強調は、常に 1 つ
});

test('いちばん下までスクロールしたとき：最後の節が短くて、線まで上がれなくても、最後の見出しを強調する', () => {
  media(true);
  tocDoc();
  run();
  scrollTo([-2200, -1700, -1200, 640], { y: 2200, inner: 800, height: 3000 }); // 下端：最後の見出しは、窓の内（640 < 800）だが、線の下
  expect(current()).toBe(3);
  scrollTo([-2200, -1700, 760, 900], { y: 2200, inner: 800, height: 3000 }); // 下端：窓の内にある見出しの、最後（760 < 800）
  expect(current()).toBe(2);
  scrollTo([-2200, -1700, -1200, 640], { y: 1000, inner: 800, height: 3000 }); // 下端ではない：線で決まる
  expect(current()).toBe(2);
  scrollTo([100, 500, 900, 1300], { y: 0, inner: 800, height: 700 }); // スクロールできない短い資料：下端の扱いにしない（y が 0）
  expect(current()).toBe(0);
});

test('画面の目次（F61）の activeHeading と、同じ結果（規則のずれを、捕まえる）：いろいろな見出しの位置・下端の有無で比べる', () => {
  media(true);
  tocDoc();
  run();
  const cases: Array<[number[], boolean]> = [
    [[-900, -400, 100, 600], false],
    [[-900, -400, 100, 600], true],
    [[900, 1400, 1900, 2400], false],
    [[-3000, -2500, -2000, -90], true],
    [[-3000, -2500, 400, 790], true],
    [[-3000, -2500, 400, 810], true],
    [[0, 0, 0, 0], false],
    [[READ_LINE, READ_LINE, READ_LINE + 1, 2000], false],
  ];
  for (const [tops, atBottom] of cases) {
    scrollTo(tops, atBottom ? { y: 2200, inner: 800, height: 3000 } : { y: 100, inner: 800, height: 3000 });
    const expected = Math.max(activeHeading(tops, READ_LINE, atBottom ? 800 : null), 0);
    expect(current(), JSON.stringify([tops, atBottom])).toBe(expected);
  }
});

test('項目を押す：履歴を積まず（replaceState）見出しへ移る・見出しへ焦点・強調する。修飾キーつき・右ボタンは、ブラウザに任せる', () => {
  media(true);
  const heads = tocDoc();
  run();
  const replace = vi.spyOn(window.history, 'replaceState');
  const push = vi.spyOn(window.history, 'pushState');
  const link = tocLinks()[2] as HTMLAnchorElement;
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  link.dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(true);
  expect(replace).toHaveBeenCalledWith(null, '', '#h-3');
  expect(push).not.toHaveBeenCalled();
  expect(heads[2]?.scrollIntoView).toHaveBeenCalled();
  expect(document.activeElement).toBe(heads[2]);
  expect(heads[2]?.getAttribute('tabindex')).toBe('-1');
  expect(current()).toBe(2); // 押した項目：移動の間も、強調が揺れない（スクロールの途中の測りに、上書きされない）
  scrollTo([-100, 0, 40, 500]); // 移動の途中
  expect(current()).toBe(2);
  // 修飾キー・中ボタン：何もしない
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
    (tocLinks()[0] as HTMLElement).dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  }
});

test('押した項目の固定は、移動が終わったとき（scrollend）に解ける：途中の見出しを、強調が通り過ぎない・終わったら、読んでいる見出しに従う', () => {
  media(true);
  tocDoc();
  run();
  (tocLinks()[3] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  scrollTo([-1000, -300, 100, 900]); // 途中
  expect(current()).toBe(3);
  window.dispatchEvent(new Event('scrollend'));
  expect(current()).toBe(1); // 終わった：読んでいる見出し（線 80px より上にある、最後の見出し）。固定は解けた
});

test('利用者が操作したら（wheel・キー・マウス・タッチ）、押した項目の固定を解く：スクロールで、強調が追従する', () => {
  media(true);
  tocDoc();
  run();
  (tocLinks()[3] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  expect(current()).toBe(3);
  document.dispatchEvent(new Event('wheel'));
  scrollTo([-100, 300, 700, 1100]);
  expect(current()).toBe(0);
});

test('広い窓：ボタンで、サイドバーを閉じる・開く（rk-toc-closed）。aria-expanded・名前が変わる。選びは localStorage（rikai-html-toc）に保つ', () => {
  media(true);
  tocDoc();
  run();
  expect(toggle().getAttribute('aria-expanded')).toBe('true'); // 広い窓は、既定で開いている
  expect(toggle().getAttribute('aria-label')).toBe('目次を閉じる');
  toggle().click();
  expect(html.classList.contains('rk-toc-closed')).toBe(true);
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(toggle().getAttribute('aria-label')).toBe('目次を開く');
  expect(toggle().getAttribute('title')).toBe('目次を開く');
  expect(localStorage.getItem(TOC_KEY)).toBe('closed');
  toggle().click();
  expect(html.classList.contains('rk-toc-closed')).toBe(false);
  expect(localStorage.getItem(TOC_KEY)).toBe('open');
  expect(html.classList.contains('rk-js')).toBe(true); // スクリプトが動いている印（CSS が、ボタンを出す）
});

test('保存した「閉じた」は、最初に付く（描く前：head のスクリプト）。使えない localStorage でも、開閉は動く。知らない値は無視', () => {
  media(true);
  localStorage.setItem(TOC_KEY, 'closed');
  tocDoc();
  run();
  expect(html.classList.contains('rk-toc-closed')).toBe(true);
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  html.className = '';
  localStorage.setItem(TOC_KEY, 'zzz');
  run();
  expect(html.classList.contains('rk-toc-closed')).toBe(false);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('denied');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  tocDoc();
  run();
  toggle().click();
  expect(html.classList.contains('rk-toc-closed')).toBe(true);
});

test('狭い窓：サイドバーは既定で閉じたドロワー。ボタンで開く（rk-toc-open）・焦点は、強調している項目へ・保存はしない（広い窓の選びとは別）', () => {
  media(false);
  tocDoc([-500, -100, 60, 300]);
  run();
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  toggle().click();
  expect(html.classList.contains('rk-toc-open')).toBe(true);
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  expect(toggle().getAttribute('aria-label')).toBe('目次を閉じる');
  expect(document.activeElement).toBe(tocLinks()[2]); // 強調している項目
  expect(localStorage.getItem(TOC_KEY)).toBeNull();
  toggle().click();
  expect(html.classList.contains('rk-toc-open')).toBe(false);
});

test('ドロワーを閉じる：Esc・背景を押す → 開いたボタンへ焦点が戻る。項目を選ぶ → 閉じて、焦点は見出しへ。焦点が外へ出たら、閉じる（焦点は動かさない）。広い窓の Esc は、何もしない', () => {
  const m = media(false);
  const heads = tocDoc();
  run();
  const open = (): void => {
    if (!html.classList.contains('rk-toc-open')) toggle().click();
  };
  open();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  expect(document.activeElement).toBe(toggle());
  open();
  (document.getElementById('rk-backdrop') as HTMLElement).click();
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  expect(document.activeElement).toBe(toggle());
  open();
  (tocLinks()[1] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  expect(document.activeElement).toBe(heads[1]);
  open();
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).focus(); // ドロワーの外へ焦点が出た
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  expect(document.activeElement).toBe(document.getElementById(THEME_BUTTON_ID));
  // 窓が広くなったら、ドロワーの状態は捨てる
  open();
  m.change(true);
  expect(html.classList.contains('rk-toc-open')).toBe(false);
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(html.classList.contains('rk-toc-closed')).toBe(false); // 広い窓の Esc は、何もしない
});

test('ドロワーの Esc：日本語の変換中（isComposing・keyCode 229）は、閉じない。変換が終われば、閉じる', () => {
  media(false);
  tocDoc();
  run();
  toggle().click();
  expect(html.classList.contains('rk-toc-open')).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true }));
  expect(html.classList.contains('rk-toc-open')).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(html.classList.contains('rk-toc-open')).toBe(false);
});

test('ハッシュつきで開いたとき：枠の高さが変わるたびに、利用者が操作するまで、その見出しへ合わせ直す（読み込みで、位置がずれない）。操作したら、やめる', () => {
  media(true);
  window.history.replaceState(null, '', '#h-3');
  const heads = tocDoc();
  document.body.insertAdjacentHTML('beforeend', '<iframe id="f" data-auto height="300"></iframe>');
  run();
  const f = document.getElementById('f') as HTMLIFrameElement;
  send(f.contentWindow, resize(500));
  expect(heads[2]?.scrollIntoView).toHaveBeenCalled();
  vi.mocked(heads[2]?.scrollIntoView as () => void).mockClear();
  document.dispatchEvent(new Event('wheel')); // 利用者が、動かした
  send(f.contentWindow, resize(700));
  expect(heads[2]?.scrollIntoView).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '#');
});

test('目次のない文書（見出しが少ない）でも、スクリプトは壊れない（枠・外観は、いつもどおり）', () => {
  document.body.innerHTML = `<button id="${THEME_BUTTON_ID}"></button><iframe id="auto" data-auto height="300"></iframe>`;
  run();
  send(frame('auto').contentWindow, resize(500));
  expect(height('auto')).toBe('500');
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(theme()).not.toBeNull();
  expect(WIDE_MIN).toBe(1100);
});

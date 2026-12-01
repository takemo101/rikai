// @vitest-environment jsdom
// 完全な HTML のページ（`kind: 'html'`）の画面（S1）：本文は、隔離した枠 1 つ（`sandbox="allow-scripts"`・`allow-same-origin` なし・`/appframe/…/page`）・高さの上限 30000・
// 上のバー（版の選択は動く・「並べて比べる」は出る〔S6〕・「変更を重ねる」は出さない）・「HTML のソースを保存」と「HTML を保存」（書き出し：S6）・コメントの入口は出さない・読み込みの失敗・
// Markdown のページは変わらない。jsdom は iframe を読み込まない：枠から届く知らせは、テストが、枠の窓から送る。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PAGE_MAX_HEIGHT } from '../../src/shared/htmlpage-bridge';
import { App } from '../../src/web/App';
import { registeredFrames } from '../../src/web/htmlapp/frameRegistry';
import { PAGE_LOAD_FAILED, PAGE_LOAD_GRACE_MS } from '../../src/web/htmlpage/PageFrame';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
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

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const SRC = '<!doctype html><title>図解</title><h1>題</h1><script>document.title="x"</script>';
const SRC_FOLLOWS = '<!doctype html><style>body{color:var(--color-ink)}</style><h1>題</h1>';
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 3, createdAt: '', kind: 'html' },
    plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  },
};

function server(src: (v: number) => string = () => SRC) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta) }) };
    const m = /^\/api\/page\/demo\/([^/]+)\/(\d+)$/.exec(req.path);
    if (m) {
      return m[1] === 'root'
        ? { body: { kind: 'html', html: src(Number(m[2])) } }
        : { body: { markdown: '# 平文\n\n本文です。\n' } };
    }
    return undefined;
  });
}
const frame = () => document.querySelector<HTMLIFrameElement>('#article iframe.appframe');
const fromFrame = (data: Record<string, unknown>) => {
  const win = frame()?.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { __rikai: 1, ...data }, source: win }));
  });
};

test('本文は、隔離した枠 1 つだけ：sandbox は allow-scripts だけ・allow は空・referrer なし・src は /appframe/…/<版>/page。Markdown の本文の仕組みは、入らない', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const f = frame() as HTMLIFrameElement;
  expect(f.getAttribute('sandbox')).toBe('allow-scripts'); // allow-same-origin を足さない
  expect((f.getAttribute('sandbox') ?? '').split(/\s+/)).not.toContain('allow-same-origin');
  expect(f.getAttribute('allow')).toBe('');
  expect(f.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(f.getAttribute('loading')).toBe('eager');
  expect(f.getAttribute('src')).toMatch(/^\/appframe\/demo\/root\/3\/page\?mode=(light|dark)$/);
  expect(f.getAttribute('title')).toContain('図解');
  expect(f.getAttribute('title')).toContain('隔離されています');
  const art = byId('article');
  expect(art).toHaveClass('htmlpage');
  expect(art).not.toHaveClass('md');
  expect(art.querySelectorAll('iframe')).toHaveLength(1);
  expect(art.querySelector('[data-bid]')).toBeNull(); // ブロックは、枠の中（#article の直下には持たない）
  expect(art.querySelector('script')).toBeNull();
  expect(art.textContent).not.toContain('図解の本文'); // 資料の中身を、親の DOM に入れない
  // 橋に登録されている（高さ・外観の追従）
  expect(registeredFrames()).toBe(1);
});

test('高さは、枠の知らせに追従し、上限は PAGE_MAX_HEIGHT（html-app の 2400 を超えて伸びる）。別の窓・形の違う知らせは、捨てる', async () => {
  server();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  try {
    location.hash = '#/demo/root';
    renderWithClient(<App />);
    await vi.waitFor(() => expect(frame()).not.toBeNull());
    const f = frame() as HTMLIFrameElement;
    expect(f.getAttribute('height')).toBe('200');
    fromFrame({ type: 'resize', height: 9000 });
    await vi.advanceTimersByTimeAsync(50);
    expect(f.getAttribute('height')).toBe('9000'); // 2400 に丸めない
    fromFrame({ type: 'resize', height: 99999999 });
    await vi.advanceTimersByTimeAsync(1200);
    expect(f.getAttribute('height')).toBe(String(PAGE_MAX_HEIGHT));
    // 画面の別の窓から来た知らせは、効かない
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { data: { __rikai: 1, type: 'resize', height: 500 }, source: window }),
      );
    });
    await vi.advanceTimersByTimeAsync(1200);
    expect(f.getAttribute('height')).toBe(String(PAGE_MAX_HEIGHT));
  } finally {
    vi.useRealTimers();
  }
});

test('上のバー：版の選択は出て、切り替えられる。「並べて比べる」は出る。「変更を重ねる」「変更の件数」は出さない。範囲を選ぶ入口は出る（最新版：範囲のコメント）', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const bar = byId('docbar');
  expect(bar).not.toHaveAttribute('hidden');
  const select = bar.querySelector('select') as HTMLSelectElement;
  expect(select.value).toBe('3');
  expect(byId('btn-compare')).not.toBeNull(); // 並べて比べる（枠 2 つ・ソースの差分：S6）
  expect(bar.querySelector('.chip.stats')).toBeNull();
  expect(bar.textContent).not.toContain('変更を重ねる');
  expect(byId('regbtn')).not.toHaveAttribute('hidden'); // 範囲を選ぶ入口：最新版では出す（基準のブロック・画像は、枠に問う：`htmlpage/pageRegion.ts`）
  // 版を切り替えると、その版の枠になる
  fireEvent.change(select, { target: { value: '1' } });
  await waitFor(() => expect(frame()?.getAttribute('src')).toMatch(/\/appframe\/demo\/root\/1\/page\?/));
  expect(byId('docbar').textContent).toContain('過去の版 v1');
  expect(registeredFrames()).toBe(1); // 前の版の枠は、橋から外れる
});

test('保存：「HTML のソースを保存」（vN.html・AI が書いたまま）と「HTML を保存」（書き出し）が出る。Markdown のページは、従来どおり', async () => {
  const saved: { name: string; text: string }[] = [];
  const blobs = new Map<string, Blob>();
  Object.assign(URL, {
    createObjectURL: (b: Blob) => {
      const u = `blob:fake/${blobs.size}`;
      blobs.set(u, b);
      return u;
    },
    revokeObjectURL: () => {},
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    const blob = blobs.get(this.href) as Blob;
    const name = this.download;
    void blob.text().then((text) => saved.push({ name, text }));
  });
  server((v) => `${SRC}<!-- v${v} -->`);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('btn-save-md')).toBeEnabled());
  const btn = byId('btn-save-md') as HTMLButtonElement;
  expect(btn).toHaveAttribute('aria-label', 'HTML のソースを保存');
  expect(btn.getAttribute('title')).toMatch(/^HTML のソースを保存：/);
  expect(btn.getAttribute('title')).toContain('demo-v3.html');
  expect(btn.getAttribute('title')).toContain('隔離されずに動きます'); // スクリプトを含む：直接開くと、隔離されない
  expect(byId('btn-save-html')).not.toBeNull(); // 書き出し（ページそのもの）。押したときの中身は、save-html-page.test.tsx・export-standalone.test.ts・e2e
  fireEvent.click(btn);
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toEqual({ name: 'demo-v3.html', text: `${SRC}<!-- v3 -->` });

  // Markdown のページ（子）は、従来どおり
  saved.length = 0;
  act(() => {
    location.hash = '#/demo/plain';
  });
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です'));
  await waitFor(() => expect(byId('btn-save-md')).toBeEnabled());
  expect(byId('btn-save-md')).toHaveAttribute('aria-label', 'Markdown を保存');
  expect(byId('btn-save-html')).not.toBeNull();
  expect(byId('article')).not.toHaveClass('htmlpage');
  expect(frame()).toBeNull();
  fireEvent.click(byId('btn-save-md'));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]?.name).toBe('demo-plain-v1.md');
});

test('配色への対応を示した資料（var(--color-…)）は、画面の外観で始まる。示さない資料は、ライト（従来の枠と同じ）', async () => {
  document.documentElement.setAttribute('data-theme', 'dark');
  try {
    server((v) => (v === 3 ? SRC_FOLLOWS : SRC));
    location.hash = '#/demo/root';
    renderWithClient(<App />);
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(frame()?.getAttribute('src')).toMatch(/\?mode=dark$/);
    expect(frame()?.dataset.mode).toBe('dark');
    act(() => {
      location.hash = '#/demo/root/v2';
    });
    await waitFor(() => expect(frame()?.getAttribute('src')).toMatch(/\/2\/page\?mode=light$/));
    expect(frame()?.dataset.mode).toBe('light');
  } finally {
    document.documentElement.removeAttribute('data-theme');
  }
});

test('読み込みの失敗：読み込まれたのに、高さの知らせが届かないと、説明と「もう一度読み込む」を出す。知らせが届けば、出さない。やり直すと、枠を作り直す', async () => {
  server();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  try {
    location.hash = '#/demo/root';
    renderWithClient(<App />);
    await vi.waitFor(() => expect(frame()).not.toBeNull());
    const note = () => document.querySelector<HTMLElement>('#article .pageerr') as HTMLElement;
    expect(note().hidden).toBe(true);
    const first = frame() as HTMLIFrameElement;
    act(() => {
      first.dispatchEvent(new Event('load'));
    });
    await vi.advanceTimersByTimeAsync(PAGE_LOAD_GRACE_MS - 100);
    expect(note().hidden).toBe(true); // まだ待つ
    await vi.advanceTimersByTimeAsync(200);
    expect(note().hidden).toBe(false);
    expect(note().getAttribute('role')).toBe('alert');
    expect(note().textContent).toContain(PAGE_LOAD_FAILED);
    // 遅れて届いた知らせで、消える
    fromFrame({ type: 'resize', height: 400 });
    expect(note().hidden).toBe(true);
    // 「もう一度読み込む」：枠を作り直す（新しい iframe）
    act(() => {
      first.dispatchEvent(new Event('load'));
    });
    const retryBtn = [...note().querySelectorAll('button')].find(
      (b) => b.textContent === 'もう一度読み込む',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();
    act(() => {
      retryBtn.click();
    });
    expect(frame()).not.toBe(first);
    expect(registeredFrames()).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test('枠が読み込まれて、すぐに高さが届けば、失敗の説明は出ない', async () => {
  server();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  try {
    location.hash = '#/demo/root';
    renderWithClient(<App />);
    await vi.waitFor(() => expect(frame()).not.toBeNull());
    act(() => {
      (frame() as HTMLIFrameElement).dispatchEvent(new Event('load'));
    });
    fromFrame({ type: 'resize', height: 600 });
    await vi.advanceTimersByTimeAsync(PAGE_LOAD_GRACE_MS * 2);
    expect((document.querySelector('#article .pageerr') as HTMLElement).hidden).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test('古いサーバー（/appframe を配らない）：枠を作らず、開き直しの案内を出す', async () => {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return { body: { ...topicState({ meta: meta(pagesMeta) }), appframe: undefined } };
    if (/^\/api\/page\/demo\/root\/\d+$/.test(req.path)) return { body: { kind: 'html', html: SRC } };
    return undefined;
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('article')).toHaveTextContent('サーバーが古い'));
  expect(frame()).toBeNull();
});

test('ページを移ると、枠は橋から外れる（受け口を残さない）', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  expect(registeredFrames()).toBe(1);
  act(() => {
    location.hash = '#/demo/plain';
  });
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です'));
  expect(registeredFrames()).toBe(0);
});

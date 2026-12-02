// @vitest-environment jsdom
// 完全な HTML のページ（`kind: 'html'`）を、版を並べて比べる画面（F44）で：左右の版の**枠 2 つ**（隔離・読み取り専用・幅と外観が左右そろう）と、HTML のソースの差分（行ごと・折りたたみ）。
// 入口・操作（版の選択・閉じる・Esc）は、Markdown のページと同じ。「変更を重ねる」「変更のある所だけ」は、ない。jsdom は iframe を読み込まない：枠から届く知らせは、テストが、枠の窓から送る。資料は、作り物。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PAGE_MAX_HEIGHT } from '../../../src/shared/htmlpage-bridge';
import { App } from '../../../src/web/App';
import { registeredFrames } from '../../../src/web/htmlapp/frameRegistry';
import { memory } from '../../../src/web/htmlapp/frameState';
import { PAGE_LOAD_FAILED, PAGE_LOAD_GRACE_MS } from '../../../src/web/htmlpage/pageLoad';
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
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 3, createdAt: '', kind: 'html' },
    single: { title: '1 版だけ', parent: 'root', versions: 1, createdAt: '', kind: 'html' },
  },
};
/** v<n> のソース：2 行目だけが、版ごとに違う（版を取り違えると、見て分かる） */
const SRC = (v: number): string => `<!doctype html>\n<h1>題</h1>\n<p>版 ${v} の内容</p>\n<p>共通の終わり</p>`;

function server(src: (v: number) => string = SRC) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta) }) };
    const m = /^\/api\/page\/demo\/([^/]+)\/(\d+)$/.exec(req.path);
    return m ? { body: { kind: 'html', html: src(Number(m[2])) } } : undefined;
  });
}
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('#compare iframe.appframe')];
const select = (side: 'left' | 'right') =>
  document.querySelector(`[data-compare-select="${side}"]`) as HTMLSelectElement;
const fromFrame = (f: HTMLIFrameElement, data: Record<string, unknown>) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { __rikai: 1, ...data }, source: f.contentWindow }));
  });
async function openCompare(hash = '#/demo/root') {
  location.hash = hash;
  renderWithClient(<App />);
  await waitFor(() => expect(byId('btn-compare')).toBeInTheDocument());
  fireEvent.click(byId('btn-compare'));
  await waitFor(() => expect(frames()).toHaveLength(2));
}
const openSource = () => {
  const d = document.querySelector('#compare details.cmpsrc') as HTMLDetailsElement;
  d.open = true;
  fireEvent(d, new Event('toggle'));
  return d;
};

test('開く：枠が 2 つ（左 v2・右 v3）。どちらも隔離（allow-scripts だけ）・読み取り専用（要素を選ぶ・この枠にコメントの入口がない）・src は /appframe/…/<版>/page。本文（#article）は外れ、「変更を重ねる」「変更のある所だけ」は出ない', async () => {
  server();
  await openCompare();
  const [l, r] = frames() as [HTMLIFrameElement, HTMLIFrameElement];
  expect(l.getAttribute('src')).toMatch(/^\/appframe\/demo\/root\/2\/page\?mode=(light|dark)$/);
  expect(r.getAttribute('src')).toMatch(/^\/appframe\/demo\/root\/3\/page\?mode=(light|dark)$/);
  for (const f of [l, r]) {
    expect(f.getAttribute('sandbox')).toBe('allow-scripts'); // allow-same-origin を足さない
    expect(f.getAttribute('allow')).toBe('');
    expect(f.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(f.getAttribute('title')).toContain('隔離されています');
  }
  expect(l.getAttribute('title')).toContain('左');
  expect(r.getAttribute('title')).toContain('右');
  expect(document.getElementById('article')).toBeNull();
  expect(byId('app')).toHaveClass('comparing');
  expect(select('left').value).toBe('2');
  expect(select('right').value).toBe('3');
  expect(byId('compare').querySelector('.apptools, .cap')).toBeNull(); // 枠ごとの道具（要素を選ぶ・この枠にコメント）はない
  expect(byId('compare').textContent).not.toContain('要素を選ぶ');
  expect(byId('compare').querySelector('[data-key="chk-changes-only"]')).toBeNull();
  expect(byId('docbar').textContent).not.toContain('変更を重ねる');
  expect(byId('compare')).toHaveTextContent('実際の見た目で並べています');
  expect(byId('compare')).toHaveTextContent('読み取り専用');
  expect(registeredFrames()).toBe(2);
  // 左右の欄（枠の置き場）は、.htmlpage：枠の線・縮小の CSS が効く
  expect(document.querySelectorAll('#compare .cmpcell.htmlpage')).toHaveLength(2);
});

test('比較用ツールバー：幅・外観が、左右の枠そろって変わる（枠は作り直さない）。左右の枠は、別々の窓として、高さを知らせる（上限は PAGE_MAX_HEIGHT）', async () => {
  server();
  await openCompare();
  const [l, r] = frames() as [HTMLIFrameElement, HTMLIFrameElement];
  const bar = document.querySelector('#compare .cmptools') as HTMLElement;
  expect(bar).toBeInTheDocument();
  fireEvent.click(bar.querySelector('[data-width="375"]') as HTMLElement);
  expect([l.style.width, r.style.width]).toEqual(['375px', '375px']);
  expect(bar.querySelector('[data-width="375"]')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(bar.querySelector('[data-frame-mode]') as HTMLElement);
  await waitFor(() => expect([l.dataset.mode, r.dataset.mode]).toEqual(['dark', 'dark']));
  expect(frames()[0]).toBe(l); // 同じ枠（作り直していない）
  // 高さ：その枠だけ
  fromFrame(l, { type: 'resize', height: 5000 });
  fromFrame(r, { type: 'resize', height: 1e12 });
  await waitFor(() => expect(l.getAttribute('height')).toBe('5000'));
  await waitFor(() => expect(r.getAttribute('height')).toBe(String(PAGE_MAX_HEIGHT)));
  // 枠の外（この窓・別の窓）からの知らせは、受けない
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data: { __rikai: 1, type: 'resize', height: 777 }, source: window }),
    );
  });
  expect(l.getAttribute('height')).toBe('5000');
});

test('版を選ぶと、その版の枠になる（枠は 2 つのまま・前の枠は橋から外れる）。同じ版を左右に選ぶと、ソースは同じと言う。閉じると、枠は 0', async () => {
  server();
  await openCompare();
  fireEvent.change(select('left'), { target: { value: '1' } });
  await waitFor(() => expect(frames()[0]?.getAttribute('src')).toMatch(/\/appframe\/demo\/root\/1\/page/));
  expect(frames()).toHaveLength(2);
  expect(registeredFrames()).toBe(2);
  fireEvent.change(select('right'), { target: { value: '1' } });
  await waitFor(() => expect(byId('compare')).toHaveTextContent('同じ版を、左右に選んでいます'));
  await waitFor(() => expect(document.querySelector('#compare .srcsame')).toBeInTheDocument());
  fireEvent.click(document.querySelector('[data-compare-close]') as HTMLElement);
  await waitFor(() => expect(document.getElementById('compare')).toBeNull());
  await waitFor(() => expect(document.querySelectorAll('#article iframe.appframe')).toHaveLength(1)); // 通常の本文に戻る（枠 1 つ）
  expect(registeredFrames()).toBe(1); // 比べる画面の枠 2 つは、橋から外れている（本文の枠 1 つだけ）
});

test('ソースの差分：件数の札・折りたたみ（開いたとき、組み立てる）。変更の行は +/−・行番号つき・同じ行の続きは畳む。文字は textContent（タグを解釈しない）', async () => {
  server((v) => `${SRC(v)}\n<script>var x = "<img src=x onerror=alert(1)>"</script>`);
  await openCompare();
  const chip = byId('compare').querySelector('.cmpsum') as HTMLElement;
  expect(chip).toHaveTextContent('ソースの変更 追加 1 行・削除 1 行');
  const d = document.querySelector('#compare details.cmpsrc') as HTMLDetailsElement;
  expect(d.querySelector('summary')).toHaveTextContent('追加 1 行・削除 1 行');
  expect(d.querySelector('.srcdiff')).toBeNull(); // 開くまで、組み立てない
  openSource();
  const lines = [...d.querySelectorAll<HTMLElement>('.srcline')];
  expect(lines.map((e) => e.dataset.t)).toEqual(['eq', 'eq', 'del', 'ins', 'eq', 'eq']);
  expect(lines.find((e) => e.dataset.t === 'del')?.textContent).toContain('版 2 の内容');
  expect(lines.find((e) => e.dataset.t === 'ins')?.textContent).toContain('版 3 の内容');
  expect(lines.find((e) => e.dataset.t === 'del')?.querySelector('.srcsign')?.textContent).toBe('−');
  expect(lines.find((e) => e.dataset.t === 'ins')?.querySelector('.srcsign')?.textContent).toBe('+');
  expect(
    [...(lines.find((e) => e.dataset.t === 'ins')?.querySelectorAll('.srcno') ?? [])].map((e) => e.textContent),
  ).toEqual(['', '3']);
  expect(d.querySelector('img')).toBeNull(); // 資料の文字は、タグとして解釈しない
  expect(d.textContent).toContain('onerror=alert(1)');
});

test('ソースの差分：巨大な 1 行（ミニファイ）は、描く文字数に上限がある。固まらない', async () => {
  const long = 'x'.repeat(5000);
  server((v) => `<p>${long}${v}</p>`);
  await openCompare();
  openSource();
  const text = (document.querySelector('#compare .srcline[data-t="ins"] .srctext') as HTMLElement)
    .textContent as string;
  expect(text.length).toBeLessThan(2200);
  expect(text).toContain('以降');
  expect(text).toContain('文字は省略');
});

test('ソースの差分：巨大な差分（全部の行が変わる）は、描く行数に上限がある。超えた分は、省略の知らせ', async () => {
  const rows = (v: number): string => Array.from({ length: 2100 }, (_, i) => `<p>行 ${i} 版 ${v}</p>`).join('\n');
  server(rows);
  await openCompare();
  openSource();
  expect(document.querySelectorAll('#compare .srcline')).toHaveLength(4000); // 削除 2100 + 追加 2100 = 4200 行のうち、4000 行だけ
  expect(document.querySelector('#compare .srcskip')).toHaveTextContent('以降の行は、省略しました');
});

test('枠の読み込みの失敗：中身の知らせ（resize）が来ないまま 4 秒たつと、その枠に説明と「もう一度読み込む」。知らせが来れば、消える。もう一方の枠は、そのまま', async () => {
  server();
  await openCompare();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const [l, r] = frames() as [HTMLIFrameElement, HTMLIFrameElement];
  fireEvent.load(l);
  fireEvent.load(r);
  fromFrame(r, { type: 'resize', height: 400 }); // 右は、橋が動いた
  act(() => {
    vi.advanceTimersByTime(PAGE_LOAD_GRACE_MS + 10);
  });
  const note = (f: HTMLIFrameElement) => f.closest('.cmpcell')?.querySelector('.pageerr') as HTMLElement;
  expect(note(l)).toBeVisible();
  expect(note(l)).toHaveTextContent(PAGE_LOAD_FAILED);
  expect(note(r)).not.toBeVisible();
  // 押すと、同じ URL で読み込み直し、説明を隠す
  const src = l.getAttribute('src');
  fireEvent.click(note(l).querySelector('button') as HTMLElement);
  expect(note(l)).not.toBeVisible();
  expect(l.getAttribute('src')).toBe(src);
  fromFrame(l, { type: 'resize', height: 300 });
  expect(note(l)).not.toBeVisible();
});

test('1 版だけのページでは、並べて比べるは出ない', async () => {
  server();
  location.hash = '#/demo/single';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('top-title')).toBeInTheDocument());
  await waitFor(() => expect(document.querySelector('#article iframe.appframe')).not.toBeNull());
  expect(document.getElementById('btn-compare')).toBeNull();
});

test('比べる画面で選んだ幅・外観は、閉じたあとの本文の枠に、持ち越さない（本文の枠の覚えに、混ぜない）', async () => {
  server();
  await openCompare();
  const bar = document.querySelector('#compare .cmptools') as HTMLElement;
  fireEvent.click(bar.querySelector('[data-width="375"]') as HTMLElement);
  fireEvent.click(bar.querySelector('[data-frame-mode]') as HTMLElement);
  await waitFor(() => expect(frames()[0]?.dataset.mode).toBe('dark'));
  expect(memory.size).toBe(0); // 本文の枠の覚え（番号 0 から）に、書き込まない：左右の枠（番号 0・1）が、同じ覚えを使い合わない
  fireEvent.click(document.querySelector('[data-compare-close]') as HTMLElement);
  await waitFor(() => expect(document.querySelector('#article iframe.appframe')).not.toBeNull());
  const f = document.querySelector('#article iframe.appframe') as HTMLIFrameElement;
  expect(f.style.width).toBe(''); // 自動の幅（375 を持ち越さない）
  expect(f.dataset.mode).toBe('light'); // 配色への対応を示さない資料：ライト（ダークを持ち越さない）
  expect(f.getAttribute('src')).toMatch(/\?mode=light$/);
});

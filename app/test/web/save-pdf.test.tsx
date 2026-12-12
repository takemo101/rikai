// @vitest-environment jsdom
// 「PDF で保存」（F76。上のバー `#top`・狭い窓の「表示」のメニュー・「印刷の画面を開きました」の札 `#pdf-opened`）：スライドのあるページ（deck）の本文が届いているときだけ出る・比べる画面では出ない・
// 押すと、隔離した使い捨ての枠を作る（`aria-busy`・同時に 1 つ）→ 枠が受け口を知らせたら、書き出した HTML を渡す → 印刷の画面が出たら札 → `afterprint` で片付く。出なければ（10 秒）、エラーのトースト。
// 枠の中身は、`test/server/appframe-print.test.ts`（実行部）・`test/web/doc/print-frame.test.ts`（枠の管理）・実際の Chrome は `e2e/slide-pdf.spec.ts`。ここでは、枠の窓からの知らせを、手で送る。
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PRINT_BEGIN_MS } from '../../src/shared/print-frame';
import { App } from '../../src/web/App';
import { startPdfSave } from '../../src/web/layout/pdfSave';
import { ViewMenu } from '../../src/web/layout/ViewMenu';
import { getView } from '../../src/web/lib/view';
import { usePdfSave } from '../../src/web/store/pdfSave';
import { useUi } from '../../src/web/store/ui';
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
  usePdfSave.setState({ run: null });
});
afterEach(() => {
  for (const f of document.querySelectorAll('iframe[data-rikai-print]')) f.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const btn = () => document.getElementById('btn-save-pdf') as HTMLButtonElement | null;
const printFrames = () => [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-rikai-print]')];
const DECK_SRC = `<!doctype html><title>デッキ</title><main><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section></main>`;
const PLAIN_SRC = '<!doctype html><title>図解</title><h1>題</h1><p>本文</p>';

function server(src: string, kind: 'html' | 'md' = 'html'): void {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({ pages: { root: { title: '図解', parent: null, versions: 3, createdAt: '', kind } } }),
        }),
      };
    if (/^\/api\/page\/demo\/root\/\d+$/.test(req.path))
      return { body: kind === 'html' ? { kind: 'html', html: src } : { markdown: src } };
    return undefined;
  });
}
async function openPage(src: string, kind: 'html' | 'md' = 'html'): Promise<void> {
  server(src, kind);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('btn-save-html')).toBeEnabled());
}
/** 枠の窓からの知らせ（枠の `contentWindow` が送り元） */
const say = (frame: HTMLIFrameElement, type: string): void =>
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data: { __rikai: 1, type }, source: frame.contentWindow as MessageEventSource }),
    );
  });

test('規約のない HTML のページ・スライドが 1 枚だけのページ・`data-no-deck` のページには出ない', async () => {
  await openPage(PLAIN_SRC);
  expect(btn()).toBeNull();
});

test('deck のページ：ボタンは「HTML を保存」の隣（右）。名前・説明・アイコンだけ・24px 以上の押す場所の `iconbtn`', async () => {
  await openPage(DECK_SRC);
  const b = btn() as HTMLButtonElement;
  expect(b).not.toBeNull();
  expect(b).toHaveAttribute('aria-label', 'PDF で保存');
  expect(b).toHaveClass('iconbtn');
  expect(b.textContent).toBe('');
  expect(b.getAttribute('title')).toBe(
    'いま見ている版のスライドを、PDF として保存します。ブラウザの印刷の画面が開くので、送信先を「PDF に保存」にしてください（1 スライドが 1 ページ。文字は選べます。コメントは含みません）',
  );
  expect(byId('btn-save-html').nextElementSibling).toBe(b);
  expect(b).toBeEnabled();
  expect(b).not.toHaveAttribute('aria-busy');
});

test('Markdown のページには出ない', async () => {
  await openPage('# 題\n\n本文\n', 'md');
  await waitFor(() => expect(byId('btn-save-html')).toBeEnabled());
  expect(btn()).toBeNull();
});

test('版を並べて比べる画面では、出ない', async () => {
  await openPage(DECK_SRC);
  expect(btn()).not.toBeNull();
  act(() =>
    useUi.setState({
      compare: {
        left: 1,
        right: 2,
        width: 'auto',
        mode: null,
        changesOnly: false,
        from: { key: 'demo/root/3', scrollTop: 0 },
      } as never,
    }),
  );
  expect(btn()).toBeNull();
});

test('押す：使い捨ての枠（sandbox は `allow-scripts allow-modals`）を作る・ボタンは押せず `aria-busy`・同時に 1 つ。枠が受け口を知らせたら、書き出した HTML（`<title>` は `demo-v3`）を渡す', async () => {
  await openPage(DECK_SRC);
  fireEvent.click(btn() as HTMLButtonElement);
  const [f] = printFrames();
  expect(printFrames()).toHaveLength(1);
  expect(f?.getAttribute('sandbox')).toBe('allow-scripts allow-modals');
  expect(btn()).toBeDisabled();
  expect(btn()).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(btn() as HTMLButtonElement);
  startPdfSave(getView() as NonNullable<ReturnType<typeof getView>>, DECK_SRC); // 別の入口（メニューのボタン）からでも、2 つ目は作らない
  expect(printFrames()).toHaveLength(1);
  const post = vi.spyOn((f as HTMLIFrameElement).contentWindow as Window, 'postMessage');
  say(f as HTMLIFrameElement, 'print-ready');
  expect(post).toHaveBeenCalledTimes(1);
  const [msg, target] = post.mock.calls[0] as [{ __rikai: number; type: string; html: string }, string];
  expect(target).toBe('*');
  expect(msg.type).toBe('print-doc');
  const doc = new DOMParser().parseFromString(msg.html, 'text/html');
  expect(doc.title).toBe('demo-v3');
  expect(doc.head.firstElementChild?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
  expect(doc.getElementById('rk-deck')).not.toBeNull();
});

test('印刷の画面が出たら、札（`role="status"`：固定の文・閉じる）。`afterprint` で、枠・札が消え、ボタンが戻る。トーストは出さない', async () => {
  await openPage(DECK_SRC);
  fireEvent.click(btn() as HTMLButtonElement);
  const f = printFrames()[0] as HTMLIFrameElement;
  say(f, 'print-ready');
  say(f, 'print-begin');
  const note = byId('pdf-opened');
  expect(note).toHaveAttribute('role', 'status');
  expect(note.textContent).toContain('印刷の画面を開きました。送信先を「PDF に保存」にしてください');
  expect(btn()).toBeDisabled();
  expect(btn()).not.toHaveAttribute('aria-busy'); // 準備は終わった（待っているのは、利用者の操作）
  say(f, 'print-end');
  await waitFor(() => expect(btn()).toBeEnabled());
  expect(printFrames()).toHaveLength(0);
  expect(document.getElementById('pdf-opened')).toBeNull();
  expect(document.getElementById('toast')?.textContent ?? '').toBe('');
});

test('札の「閉じる」：枠をすぐ片付ける（トーストなし）。ボタンが戻る', async () => {
  await openPage(DECK_SRC);
  fireEvent.click(btn() as HTMLButtonElement);
  const f = printFrames()[0] as HTMLIFrameElement;
  say(f, 'print-ready');
  say(f, 'print-begin');
  const close = byId('pdf-opened').querySelector('button') as HTMLButtonElement;
  expect(close).toHaveAttribute('aria-label', '印刷の画面の案内を閉じる');
  fireEvent.click(close);
  await waitFor(() => expect(btn()).toBeEnabled());
  expect(printFrames()).toHaveLength(0);
  expect(document.getElementById('pdf-opened')).toBeNull();
  expect(document.getElementById('toast')?.textContent ?? '').toBe('');
});

test('10 秒たっても印刷の画面が出ない：枠を片付け、エラーのトースト（書き出した HTML を、ブラウザの印刷で）。ボタンが戻る', async () => {
  await openPage(DECK_SRC);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.click(btn() as HTMLButtonElement);
  expect(printFrames()).toHaveLength(1);
  await act(async () => {
    vi.advanceTimersByTime(PRINT_BEGIN_MS);
  });
  expect(printFrames()).toHaveLength(0);
  expect(byId('toast')).toHaveTextContent(
    '印刷の画面を開けませんでした。ブラウザの印刷（Ctrl／⌘+P）を、書き出した HTML で、お使いください',
  );
  expect(byId('toast')).toHaveClass('err');
  expect(btn()).toBeEnabled();
  expect(usePdfSave.getState().run).toBeNull();
});

test('スライドのないソースでは、始めない：枠を作らず、エラーのトースト（理由）。実行の印も残らない', async () => {
  await openPage(DECK_SRC);
  startPdfSave(getView() as NonNullable<ReturnType<typeof getView>>, PLAIN_SRC);
  expect(printFrames()).toHaveLength(0);
  await waitFor(() => expect(byId('toast')).toHaveTextContent('スライドのあるページだけ、PDF で保存できます'));
  expect(byId('toast')).toHaveClass('err');
  expect(usePdfSave.getState().run).toBeNull();
});

test('ほかの枠の `sandbox` は、変わらない（表示用の枠は `allow-scripts` だけ。`allow-modals` は、印刷の枠だけ）', async () => {
  await openPage(DECK_SRC);
  fireEvent.click(btn() as HTMLButtonElement);
  const others = [...document.querySelectorAll<HTMLIFrameElement>('iframe:not([data-rikai-print])')];
  for (const f of others) expect(f.getAttribute('sandbox')).toBe('allow-scripts');
  expect(printFrames().map((f) => f.getAttribute('sandbox'))).toEqual(['allow-scripts allow-modals']);
});

test('狭い窓の「表示」のメニュー：`pdf` があれば「PDF で保存」のボタン（広い窓では CSS で隠れる）。押すと、メニューを閉じて、始める。実行中は押せない。`pdf` がなければ、ない', () => {
  const start = vi.fn();
  const { unmount } = render(<ViewMenu pdf={{ show: true, running: false, building: false, title: '説明', start }} />);
  fireEvent.click(byId('btn-view'));
  const item = byId('btn-pdf-menu') as HTMLButtonElement;
  expect(item.textContent).toBe('PDF で保存');
  expect(item).toHaveClass('viewpdf');
  expect(item.getAttribute('title')).toBe('説明');
  fireEvent.click(item);
  expect(start).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.viewpop')).toBeNull();
  unmount();
  const busy = render(<ViewMenu pdf={{ show: true, running: true, building: true, title: '準備中', start }} />);
  fireEvent.click(byId('btn-view'));
  expect(byId('btn-pdf-menu')).toBeDisabled();
  expect(byId('btn-pdf-menu')).toHaveAttribute('aria-busy', 'true');
  busy.unmount();
  // 印刷の画面を開いている（準備は終わった）：押せないが、`aria-busy` は付けない（待ちは、準備の間だけ）
  const opened = render(<ViewMenu pdf={{ show: true, running: true, building: false, title: '開いている', start }} />);
  fireEvent.click(byId('btn-view'));
  expect(byId('btn-pdf-menu')).toBeDisabled();
  expect(byId('btn-pdf-menu')).not.toHaveAttribute('aria-busy');
  opened.unmount();
  render(<ViewMenu />);
  fireEvent.click(byId('btn-view'));
  expect(document.getElementById('btn-pdf-menu')).toBeNull();
});

const DECK_WITH_JS = `${DECK_SRC}<script>document.title = "x"</script>`;

test('資料に、スクリプトがあったとき（取り除いた：`removed > 0`）だけ、「資料のスクリプトは、印刷では動かしません」を、トーストと札で知らせる。渡す HTML に、資料のスクリプトはない', async () => {
  await openPage(DECK_WITH_JS);
  fireEvent.click(btn() as HTMLButtonElement);
  await waitFor(() =>
    expect(byId('toast')).toHaveTextContent(
      '資料のスクリプトは、印刷では動かしません。JavaScript で描いた部分は、PDF に出ないことがあります',
    ),
  );
  expect(byId('toast')).not.toHaveClass('err');
  const f = printFrames()[0] as HTMLIFrameElement;
  const post = vi.spyOn(f.contentWindow as Window, 'postMessage');
  say(f, 'print-ready');
  const html = (post.mock.calls[0] as [{ html: string }])[0].html;
  expect(html).not.toContain('document.title = "x"');
  say(f, 'print-call');
  say(f, 'print-begin');
  expect(byId('pdf-opened').textContent).toContain('資料のスクリプトは、動かしていません');
  say(f, 'print-end');
  await waitFor(() => expect(btn()).toBeEnabled());
});

test('スクリプトのない資料では、知らせない（トースト・札の追記なし）', async () => {
  await openPage(DECK_SRC);
  fireEvent.click(btn() as HTMLButtonElement);
  const f = printFrames()[0] as HTMLIFrameElement;
  say(f, 'print-ready');
  say(f, 'print-begin');
  expect(document.getElementById('toast')?.textContent ?? '').toBe('');
  expect(byId('pdf-opened').textContent).not.toContain('スクリプト');
  fireEvent.click(byId('pdf-opened').querySelector('button') as HTMLButtonElement);
});

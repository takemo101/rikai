// @vitest-environment jsdom
// 「HTML を保存」（上のバー `#top`。F71）：押せる条件（本文が届くまで・本文の描画が終わるまで・作っている間は押せない）・対象の取り違え・通知（成功・画像を読めなかった・失敗）・並べて比べる画面では出さない。
// 書き出しの本体（`exportHtml`）は、差し替える（その中身は、`doc/export-*.test.ts`）。ここは、ボタンと、受け取った結果の扱い。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/web/App';
import { ExportError } from '../../src/web/doc/export/exportCommon';
import { exportHtml } from '../../src/web/doc/export/exportPage';
import { saveBlob } from '../../src/web/lib/download';
import { useDoc } from '../../src/web/store/doc';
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

vi.mock('../../src/web/doc/export/exportPage', async (orig) => {
  const actual = await orig<typeof import('../../src/web/doc/export/exportPage')>();
  return { ...actual, exportHtml: vi.fn() };
});
vi.mock('../../src/web/lib/download', async (orig) => {
  const actual = await orig<typeof import('../../src/web/lib/download')>();
  return { ...actual, saveBlob: vi.fn() };
});

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  vi.mocked(exportHtml).mockReset();
  vi.mocked(saveBlob).mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const htmlBtn = () => byId('btn-save-html') as HTMLButtonElement;
const pages: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '全体', parent: null, versions: 3, createdAt: '' },
    sub: { title: '子', parent: 'root', versions: 1, createdAt: '' },
  },
};
const md = (page: string, v: number): string => `# ${page} の v${v}\n\n作り物の本文です。\n`;

function server(): void {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pages) }) };
    const p = /^\/api\/page\/demo\/([^/]+)\/(\d+)$/.exec(req.path);
    if (p) return { body: { markdown: md(p[1] as string, Number(p[2])) } };
    return undefined;
  });
}
const ok = (size: number, failed = { images: [] as string[], frames: [] as string[] }) => ({
  blob: new Blob([new Uint8Array(size)], { type: 'text/html' }),
  failed,
});

test('置き場・名前：Markdown を保存の隣。アイコンだけ（iconbtn）・aria-label「HTML を保存」・title の先頭が名前', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  expect(htmlBtn()).toHaveClass('iconbtn');
  expect(htmlBtn()).toHaveAttribute('aria-label', 'HTML を保存');
  expect(htmlBtn().textContent).toBe('');
  expect(htmlBtn().getAttribute('title')).toMatch(/^HTML を保存：.*demo-v3\.html として保存します/);
  expect(htmlBtn().previousElementSibling).toBe(byId('btn-save-md'));
  expect(byId('top').contains(htmlBtn())).toBe(true);
});

test('押すと、いま見ているページ・版の本文で書き出して、<トピック>-<ページ>-v<版>.html で保存する。成功のトーストに大きさを出す', async () => {
  server();
  vi.mocked(exportHtml).mockResolvedValue(ok(12.3 * 1024 * 1024));
  location.hash = '#/demo/root/v1';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [view, markdown] = vi.mocked(exportHtml).mock.calls[0] as [
    { slug: string; page: string; version: number },
    string,
  ];
  expect([view.slug, view.page, view.version]).toEqual(['demo', 'root', 1]);
  expect(markdown).toBe(md('root', 1));
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1.html');
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（12.3 MB）'));
  expect(byId('toast')).not.toHaveClass('err');
});

test('画像・枠を読めなかったときは、保存したうえで、名前をトーストで知らせる（エラーの見た目）', async () => {
  server();
  vi.mocked(exportHtml).mockResolvedValue(ok(2048, { images: ['a.png', 'b.png'], frames: ['実行できる枠 1'] }));
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('2 KB'));
  expect(byId('toast')).toHaveTextContent('a.png、b.png、実行できる枠 1');
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).toHaveBeenCalledTimes(1);
});

test('失敗は、エラーのトースト（成功に見せない）：文言つきの失敗はその文言・それ以外は一般の文言。ファイルは保存しない。押せる状態に戻る', async () => {
  server();
  vi.mocked(exportHtml).mockRejectedValueOnce(
    new ExportError('図や数式の描画が終わらなかったため、保存できませんでした'),
  );
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('描画が終わらなかった'));
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).not.toHaveBeenCalled();
  await waitFor(() => expect(htmlBtn()).toBeEnabled());

  vi.mocked(exportHtml).mockRejectedValueOnce(new Error('内部の詳細：作り物'));
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存できませんでした'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
  expect(saveBlob).not.toHaveBeenCalled();
});

test('作っている間は、押せない（二重に書き出さない）。終われば、押せる', async () => {
  server();
  const gate = Promise.withResolvers<ReturnType<typeof ok>>();
  vi.mocked(exportHtml).mockReturnValue(gate.promise);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(htmlBtn()).toBeDisabled());
  expect(htmlBtn()).toHaveAttribute('aria-busy', 'true');
  expect(htmlBtn().getAttribute('title')).toBe('HTML を作成しています');
  fireEvent.click(htmlBtn());
  expect(exportHtml).toHaveBeenCalledTimes(1);
  await act(async () => gate.resolve(ok(10)));
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
});

test('本文の描画が終わるまで（DocModel が、いまのページ・版になるまで）押せない。理由は title', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  // 描画が終わっていない状態（描き終えた DocModel が、別のページのもの）
  act(() => useDoc.getState().setModel(null));
  await waitFor(() => expect(htmlBtn()).toBeDisabled());
  expect(htmlBtn().getAttribute('title')).toBe('本文を描画中です。終わると、押せます');
  fireEvent.click(htmlBtn());
  expect(exportHtml).not.toHaveBeenCalled();
});

test('版を切り替えた直後は、新しい版が描かれるまで押せない（前の版を、新しい版の名前で保存しない）', async () => {
  server();
  vi.mocked(exportHtml).mockResolvedValue(ok(10));
  location.hash = '#/demo/root/v3';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  act(() => {
    location.hash = '#/demo/root/v1';
  });
  await waitFor(() => expect(byId('article')).toHaveTextContent('root の v1'));
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1.html');
  expect(vi.mocked(exportHtml).mock.calls[0]?.[1]).toBe(md('root', 1));
});

test('並べて比べる画面では、出さない（左右のどちらの版か、決まらない）。閉じると、戻る', async () => {
  server();
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  fireEvent.click(byId('btn-compare'));
  await waitFor(() => expect(document.getElementById('compare')).not.toBeNull());
  expect(document.getElementById('btn-save-html')).toBeNull();
  expect(document.getElementById('btn-save-md')).toBeNull();
  fireEvent.click(document.querySelector('#docbar [data-mode="normal"]') as Element);
  await waitFor(() => expect(document.getElementById('compare')).toBeNull());
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
});

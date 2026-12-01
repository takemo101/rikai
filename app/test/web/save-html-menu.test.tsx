// @vitest-environment jsdom
// 完全な HTML のページの「HTML を保存」（上のバー `#top`）：**小さなメニュー**（隔離した枠で保存〔既定・安全〕／ページそのものを保存〔共有向け〕）。ボタンは、開閉のボタン（`aria-expanded`・名前は「HTML を保存」のまま）。
// 確かめること：押すと開く（焦点は最初の項目：安全な既定）・項目を選ぶと、それぞれの書き出し（`exportPageHtml`・`exportStandaloneHtml`）が、いま見ている版のソースで走り、名前（`-export.html`・`-page.html`）で保存する・
// Esc で閉じる（焦点はボタンへ）・外を押す／Tab で外へ出る、で閉じる・作っている間は押せない・失敗はエラーのトースト（文言つきの失敗は、その文言）・Markdown のページは、メニューにならない（従来どおり、押すとすぐ保存）。
// 書き出しの本体は、差し替える（中身は、`doc/export-page.test.ts`・`doc/export-standalone.test.ts`・e2e）。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/web/App';
import {
  ExportError,
  type ExportResult,
  exportHtml,
  exportPageHtml,
  exportStandaloneHtml,
} from '../../src/web/doc/export/exportPage';
import { saveBlob } from '../../src/web/lib/download';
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
  return { ...actual, exportHtml: vi.fn(), exportPageHtml: vi.fn(), exportStandaloneHtml: vi.fn() };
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
  for (const f of [exportHtml, exportPageHtml, exportStandaloneHtml, saveBlob]) vi.mocked(f).mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const btn = () => byId('btn-save-html') as HTMLButtonElement;
const SRC = '<!doctype html><title>図解</title><h1>題</h1>';
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '図解', parent: null, versions: 3, createdAt: '', kind: 'html' },
    plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  },
};
function server(): void {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path)) return { body: topicState({ meta: meta(pagesMeta) }) };
    const m = /^\/api\/page\/demo\/([^/]+)\/(\d+)$/.exec(req.path);
    if (m)
      return m[1] === 'root'
        ? { body: { kind: 'html', html: `${SRC}<!-- v${m[2]} -->` } }
        : { body: { markdown: '# 平文\n\n本文です。\n' } };
    return undefined;
  });
}
const ok = (size = 2048) => ({
  blob: new Blob([new Uint8Array(size)], { type: 'text/html' }),
  failed: { images: [] as string[], frames: [] as string[] },
});
async function openPage(hash = '#/demo/root'): Promise<void> {
  server();
  location.hash = hash;
  renderWithClient(<App />);
  await waitFor(() => expect(btn()).toBeEnabled());
}
const pop = () => document.querySelector<HTMLElement>('.savepop');
const frameItem = () => byId('btn-save-html-frame') as HTMLButtonElement;
const pageItem = () => byId('btn-save-html-page') as HTMLButtonElement;

test('メニュー：HTML のページの「HTML を保存」は、開閉のボタン。名前は変わらない・閉じている間は、項目がない・押すと開いて、焦点は最初の項目（隔離した枠＝既定・安全）', async () => {
  await openPage();
  expect(btn()).toHaveAttribute('aria-label', 'HTML を保存');
  expect(btn()).toHaveAttribute('aria-expanded', 'false');
  expect(btn()).toHaveClass('iconbtn');
  expect(btn().textContent).toBe('');
  expect(pop()).toBeNull();
  expect(byId('save-html-menu').contains(btn())).toBe(true);
  expect(byId('save-html-menu').previousElementSibling).toBe(byId('btn-save-md')); // 置き場は、これまでと同じ
  fireEvent.click(btn());
  expect(btn()).toHaveAttribute('aria-expanded', 'true');
  expect(btn().getAttribute('aria-controls')).toBe(pop()?.id);
  expect(document.activeElement).toBe(frameItem());
  // 名前と説明で、3 つ（元の HTML・隔離した枠・ページそのもの）を区別する
  expect(frameItem()).toHaveTextContent('隔離した枠で保存');
  expect(frameItem()).toHaveTextContent('既定・安全');
  expect(pageItem()).toHaveTextContent('ページそのものを保存');
  expect(pageItem()).toHaveTextContent('共有向け');
  expect(pageItem()).toHaveTextContent('スクリプトは、その文書の中で動きます');
  expect(frameItem().getAttribute('title')).toContain('demo-v3-export.html');
  expect(pageItem().getAttribute('title')).toContain('demo-v3-page.html');
  expect(byId('btn-save-md')).toHaveAttribute('aria-label', 'HTML のソースを保存'); // 元の HTML は、別のボタンのまま
  // 項目の名前に「HTML を保存」を含めない（開閉のボタンの名前と、取り違えない）
  expect(frameItem().textContent).not.toContain('HTML を保存');
  expect(pageItem().textContent).not.toContain('HTML を保存');
  fireEvent.click(btn()); // もう一度で、閉じる
  expect(pop()).toBeNull();
});

test('隔離した枠で保存：exportPageHtml が、いま見ている版のソースで走る。`<トピック>-v<版>-export.html` で保存・トースト・メニューは閉じる', async () => {
  vi.mocked(exportPageHtml).mockResolvedValue(ok(3 * 1024));
  await openPage('#/demo/root/v1');
  fireEvent.click(btn());
  fireEvent.click(frameItem());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [v, source] = vi.mocked(exportPageHtml).mock.calls[0] as [
    { slug: string; page: string; version: number },
    string,
  ];
  expect([v.slug, v.page, v.version]).toEqual(['demo', 'root', 1]);
  expect(source).toBe(`${SRC}<!-- v1 -->`);
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1-export.html');
  expect(exportStandaloneHtml).not.toHaveBeenCalled();
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（3 KB）'));
  expect(pop()).toBeNull();
});

test('ページそのものを保存：exportStandaloneHtml が、いま見ている版のソースで走る（隔離した枠の書き出しは、呼ばない）。`<トピック>-v<版>-page.html` で保存する', async () => {
  vi.mocked(exportStandaloneHtml).mockReturnValue(ok(5 * 1024));
  await openPage('#/demo/root/v2');
  fireEvent.click(btn());
  fireEvent.click(pageItem());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [v, source] = vi.mocked(exportStandaloneHtml).mock.calls[0] as [{ version: number; page: string }, string];
  expect([v.page, v.version]).toEqual(['root', 2]);
  expect(source).toBe(`${SRC}<!-- v2 -->`);
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v2-page.html');
  expect(exportPageHtml).not.toHaveBeenCalled();
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（5 KB）'));
  expect(byId('toast')).not.toHaveClass('err');
});

test('ページそのものの書き出しが、検査で拒まれたら、その文言のエラーのトースト（保存しない）。それ以外の失敗は、一般の文言（内部の詳細を出さない）', async () => {
  vi.mocked(exportStandaloneHtml).mockImplementationOnce(() => {
    throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  });
  await openPage();
  fireEvent.click(btn());
  fireEvent.click(pageItem());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('安全の検査に通らなかった'));
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).not.toHaveBeenCalled();
  await waitFor(() => expect(btn()).toBeEnabled());
  vi.mocked(exportStandaloneHtml).mockImplementationOnce(() => {
    throw new Error('内部の詳細：作り物');
  });
  fireEvent.click(btn());
  fireEvent.click(pageItem());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存できませんでした'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
});

test('Esc で閉じて、焦点はボタンへ戻る。変換中（IME）の Esc は、閉じない', async () => {
  await openPage();
  fireEvent.click(btn());
  expect(pop()).not.toBeNull();
  fireEvent.keyDown(frameItem(), { key: 'Escape', isComposing: true, keyCode: 229 });
  expect(pop()).not.toBeNull();
  fireEvent.keyDown(frameItem(), { key: 'Escape' });
  expect(pop()).toBeNull();
  expect(document.activeElement).toBe(btn());
  expect(btn()).toHaveAttribute('aria-expanded', 'false');
});

test('外を押す・Tab で外へ出る、で閉じる（焦点は、行った先のまま）。メニューの中を押しても、閉じない', async () => {
  await openPage();
  fireEvent.click(btn());
  fireEvent.pointerDown(pop() as HTMLElement);
  expect(pop()).not.toBeNull();
  fireEvent.pointerDown(byId('article'));
  expect(pop()).toBeNull();
  fireEvent.click(btn());
  act(() => byId('btn-theme').focus()); // Tab で外へ
  await waitFor(() => expect(pop()).toBeNull());
  expect(document.activeElement).toBe(byId('btn-theme'));
});

test('作っている間は、押せない（メニューも開かない）。終われば、押せる', async () => {
  const gate = Promise.withResolvers<ExportResult>();
  vi.mocked(exportPageHtml).mockReturnValue(gate.promise);
  await openPage();
  fireEvent.click(btn());
  fireEvent.click(frameItem());
  await waitFor(() => expect(btn()).toBeDisabled());
  expect(btn()).toHaveAttribute('aria-busy', 'true');
  expect(btn().getAttribute('title')).toBe('HTML を作成しています');
  expect(pop()).toBeNull();
  fireEvent.click(btn());
  expect(pop()).toBeNull();
  expect(exportPageHtml).toHaveBeenCalledTimes(1);
  await act(async () => gate.resolve(ok(10)));
  await waitFor(() => expect(btn()).toBeEnabled());
});

test('Markdown のページは、メニューにならない：ボタンを押すと、すぐ保存（従来どおり）。aria-expanded もない', async () => {
  vi.mocked(exportHtml).mockResolvedValue(ok(2048));
  await openPage('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です'));
  await waitFor(() => expect(btn()).toBeEnabled());
  expect(document.getElementById('save-html-menu')).toBeNull();
  expect(btn()).not.toHaveAttribute('aria-expanded');
  expect(btn().previousElementSibling).toBe(byId('btn-save-md'));
  fireEvent.click(btn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-plain-v1.html');
  expect(exportStandaloneHtml).not.toHaveBeenCalled();
});

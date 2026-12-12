// @vitest-environment jsdom
// 完全な HTML のページの「HTML を保存」（上のバー `#top`）：**ページそのもの**（枠なしの、ふつうのウェブページ）を、押すとすぐ保存する（Markdown のページと同じ流儀：メニューも、書き出しかたの選択もない）。
// 確かめること：ボタンは 1 つ（開閉でない：`aria-expanded`・ポップオーバーがない）・押すと `exportStandaloneHtml` が、いま見ている版のソースで走り、`<トピック>-v<版>-page.html` で保存・トースト・
// 検査で拒まれたら、その文言のエラーのトースト（それ以外の失敗は、一般の文言：内部の詳細を出さない）・Markdown のページは、これまでどおり（`exportHtml`・`…-v<版>.html`）。
// 書き出しの本体は、差し替える（中身は、`doc/export-standalone.test.ts`・e2e）。
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/web/App';
import { ExportError } from '../../src/web/doc/export/exportCommon';
import { exportHtml, exportStandaloneHtml } from '../../src/web/doc/export/exportPage';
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
  return { ...actual, exportHtml: vi.fn(), exportStandaloneHtml: vi.fn() };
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
  for (const f of [exportHtml, exportStandaloneHtml, saveBlob]) vi.mocked(f).mockReset();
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

test('HTML のページ：ボタンは 1 つ（メニューでない）。名前は「HTML を保存」・アイコンだけ・「HTML のソースを保存」の隣。説明に、できること・できないことがある', async () => {
  await openPage();
  expect(btn()).toHaveAttribute('aria-label', 'HTML を保存');
  expect(btn()).toHaveClass('iconbtn');
  expect(btn().textContent).toBe('');
  expect(btn()).not.toHaveAttribute('aria-expanded');
  expect(btn()).not.toHaveAttribute('aria-controls');
  expect(document.getElementById('save-html-menu')).toBeNull();
  expect(btn().previousElementSibling).toBe(byId('btn-save-md')); // 置き場は、Markdown のページと同じ
  expect(byId('btn-save-md')).toHaveAttribute('aria-label', 'HTML のソースを保存'); // 元の HTML は、別のボタンのまま
  const title = btn().getAttribute('title') ?? '';
  expect(title).toContain('ページそのもの');
  expect(title).toContain('スクリプトは、その文書の中で動きます');
  expect(title).toContain('ブラウザの保存領域は、止められません');
  expect(title).toContain('v3');
  fireEvent.click(btn());
  expect(document.querySelector('.savepop')).toBeNull();
});

test('押すと、すぐ、exportStandaloneHtml が、いま見ている版のソースで走る。`<トピック>-v<版>-page.html` で保存・トースト。隔離した枠の書き出しは、ない', async () => {
  vi.mocked(exportStandaloneHtml).mockReturnValue(ok(5 * 1024));
  await openPage('#/demo/root/v1');
  fireEvent.click(btn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [v, source] = vi.mocked(exportStandaloneHtml).mock.calls[0] as [
    { slug: string; page: string; version: number },
    string,
  ];
  expect([v.slug, v.page, v.version]).toEqual(['demo', 'root', 1]);
  expect(source).toBe(`${SRC}<!-- v1 -->`); // 過去の版は、その版のソース
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1-page.html');
  expect(exportHtml).not.toHaveBeenCalled();
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（5 KB）'));
  expect(byId('toast')).not.toHaveClass('err');
  await waitFor(() => expect(btn()).toBeEnabled());
});

test('検査で拒まれたら、その文言のエラーのトースト（保存しない）。それ以外の失敗は、一般の文言（内部の詳細を出さない）', async () => {
  vi.mocked(exportStandaloneHtml).mockImplementationOnce(() => {
    throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  });
  await openPage();
  fireEvent.click(btn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('安全の検査に通らなかった'));
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).not.toHaveBeenCalled();
  await waitFor(() => expect(btn()).toBeEnabled());
  vi.mocked(exportStandaloneHtml).mockImplementationOnce(() => {
    throw new Error('内部の詳細：作り物');
  });
  fireEvent.click(btn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存できませんでした'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
  expect(saveBlob).not.toHaveBeenCalled();
});

test('Markdown のページは、変わらない：exportHtml で、`<トピック>-<ページ>-v<版>.html`', async () => {
  vi.mocked(exportHtml).mockResolvedValue(ok(2048));
  await openPage('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です'));
  await waitFor(() => expect(btn()).toBeEnabled());
  expect(btn().previousElementSibling).toBe(byId('btn-save-md'));
  fireEvent.click(btn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-plain-v1.html');
  expect(exportStandaloneHtml).not.toHaveBeenCalled();
});

test('「HTML のソースを保存」が失敗したら、そのボタンの名前で、もう一度を案内する（HTML のページに無い「Markdown を保存」を、押させない）', async () => {
  await openPage();
  vi.mocked(saveBlob).mockImplementationOnce(() => {
    throw new Error('no blob');
  });
  fireEvent.click(byId('btn-save-md'));
  await waitFor(() => expect(byId('toast')).toHaveClass('err'));
  expect(byId('toast')).toHaveTextContent('「HTML のソースを保存」を押してください');
  expect(byId('toast')).not.toHaveTextContent('Markdown を保存');
});

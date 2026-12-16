// @vitest-environment jsdom
// ボードのページの保存（F80・BD4）：「ボード（JSON）を保存」「HTML を保存」の 2 つだけ（上のバー `#top`）。Markdown・HTML のソース・PowerPoint・PDF・フローの保存は、出さない。
// 確かめること：JSON は、保存してある原本と同じ文字・名前 `<トピック>-<ページ>-v<版>.board.json`（過去の版は、その版）／HTML は、`exportBoardHtml` が、その版の原本・ページの題・版で走る・名前 `<トピック>-v<版>.html`・成功のトースト・
// 画像を入れられなかったフレームがあれば、注意のトースト（黙って落とさない）・失敗（検査に拒まれた・内部の失敗）はエラーのトースト（内部の詳細は出さない・保存しない）・作っている間は押せない／Markdown のページは、これまでどおり。書き出しの本体は、差し替える（中身は `doc/export-board*.test.ts*`・e2e）。
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { type Board, serializeBoard } from '../../../src/shared/board';
import { App } from '../../../src/web/App';
import { type BoardExportResult, exportBoardHtml } from '../../../src/web/doc/export/exportBoard';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { boardFileName, saveBlob } from '../../../src/web/lib/download';
import {
  boardPage,
  byId,
  installDialog,
  installPointerCapture,
  mdPage,
  meta,
  renderWithClient,
  resetAll,
  serveTopic,
  topicState,
} from '../helpers';

vi.mock('../../../src/web/doc/export/exportBoard', async (orig) => {
  const actual = await orig<typeof import('../../../src/web/doc/export/exportBoard')>();
  return { ...actual, exportBoardHtml: vi.fn() };
});
vi.mock('../../../src/web/lib/download', async (orig) => {
  const actual = await orig<typeof import('../../../src/web/lib/download')>();
  return { ...actual, saveBlob: vi.fn() };
});

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  vi.mocked(exportBoardHtml).mockReset();
  vi.mocked(saveBlob).mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const boardOf = (v: number): Board => ({
  aspect: '4:3',
  frames: [
    {
      id: 'a',
      image: 'a.png',
      title: `一つ目 v${v}`,
      asset: { w: 8, h: 6, sha: '0123456789abcdef', rev: 1, hist: [] },
    },
    { id: 'b', image: 'b.png', title: '二つ目' },
  ],
});
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '画面遷移', parent: null, versions: 3, createdAt: '', kind: 'board' },
    plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  },
};
const server = () =>
  serveTopic({
    state: topicState({ meta: meta(pagesMeta) }),
    pages: { root: (v) => boardPage(boardOf(v)), plain: () => mdPage('# 平文\n\n本文です。\n') },
  });
const jsonBtn = () => byId('btn-save-board') as HTMLButtonElement;
const htmlBtn = () => byId('btn-save-html') as HTMLButtonElement;
const okBlob = (size = 2048, failed: string[] = []): BoardExportResult => ({
  blob: new Blob([new Uint8Array(size)], { type: 'text/html' }),
  failed,
});
async function openBoard(hash = '#/demo/root'): Promise<void> {
  server();
  location.hash = hash;
  renderWithClient(<App />);
  if (hash.includes('/plain')) return;
  await waitFor(() => expect(jsonBtn()).toBeEnabled());
}

test('保存の名前：<トピック>-<ページ>-v<版>.board.json（root ページは、ページ名を省く）', () => {
  expect(boardFileName('demo', 'root', 3)).toBe('demo-v3.board.json');
  expect(boardFileName('demo', 'flow-2', 1)).toBe('demo-flow-2-v1.board.json');
  expect(boardFileName('日本語/../x', 'root', 2)).toBe('x-v2.board.json'); // 区切り・日本語は、名前に持ち込まない
});

test('ボードのページ：保存は「ボード（JSON）を保存」と「HTML を保存」の 2 つだけ。Markdown・HTML のソース・PowerPoint・PDF・フローは出ない。アイコンだけ・説明に、できること', async () => {
  await openBoard();
  expect(jsonBtn()).toHaveAttribute('aria-label', 'ボード（JSON）を保存');
  expect(htmlBtn()).toHaveAttribute('aria-label', 'HTML を保存');
  for (const b of [jsonBtn(), htmlBtn()]) {
    expect(b).toHaveClass('iconbtn');
    expect(b.textContent).toBe('');
  }
  expect(jsonBtn().getAttribute('title')).toContain('demo-v3.board.json');
  expect(jsonBtn().getAttribute('title')).toContain('原本と同じ');
  expect(jsonBtn().getAttribute('title')).toContain('画像のファイルは含みません');
  expect(htmlBtn().getAttribute('title')).toContain('画像も入ります');
  expect(htmlBtn().getAttribute('title')).toContain('60 MB');
  for (const id of ['btn-save-md', 'btn-save-pdf', 'btn-save-pptx', 'btn-save-flow'])
    expect(document.getElementById(id), id).toBeNull();
  expect(document.querySelectorAll('#top .iconbtn[aria-label*="保存"], #top .iconbtn[aria-label*="PDF"]')).toHaveLength(
    2,
  );
});

test('JSON：保存してある原本と同じ文字（serializeBoard）を、`<トピック>-v<版>.board.json` で保存する。過去の版は、その版。成功のトーストは出さない', async () => {
  await openBoard('#/demo/root/v2');
  fireEvent.click(jsonBtn());
  expect(saveBlob).toHaveBeenCalledTimes(1);
  const [name, blob] = vi.mocked(saveBlob).mock.calls[0] as [string, Blob];
  expect(name).toBe('demo-v2.board.json');
  expect(blob.type).toContain('application/json');
  expect(await blob.text()).toBe(serializeBoard(boardOf(2)));
  expect(byId('toast')).not.toHaveClass('show');
  expect(exportBoardHtml).not.toHaveBeenCalled();
});

test('JSON が保存できなかったら、そのボタンの名前で、もう一度を案内する（エラーのトースト）', async () => {
  await openBoard();
  vi.mocked(saveBlob).mockImplementationOnce(() => {
    throw new Error('no blob');
  });
  fireEvent.click(jsonBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('「ボード（JSON）を保存」'));
  expect(byId('toast')).toHaveClass('err');
});

test('HTML：exportBoardHtml が、いま見ている版の原本・ページの題・版で走る。`<トピック>-v<版>.html` で保存・大きさのトースト', async () => {
  vi.mocked(exportBoardHtml).mockResolvedValue(okBlob(5 * 1024));
  await openBoard('#/demo/root/v1');
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [source, info, viewArg] = vi.mocked(exportBoardHtml).mock.calls[0] as [
    string,
    { title: string; version: number },
    { slug: string },
  ];
  expect(source).toBe(serializeBoard(boardOf(1)));
  expect(info).toEqual({ title: '画面遷移', version: 1 });
  expect(viewArg.slug).toBe('demo'); // 画像は、そのトピックの `/asset/…` から読む
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1.html');
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（5 KB）'));
  expect(byId('toast')).not.toHaveClass('err');
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
});

test('HTML：画像を入れられなかったフレームがあれば、注意のトースト（フレームの位置で知らせる：黙って落とさない）', async () => {
  vi.mocked(exportBoardHtml).mockResolvedValueOnce(okBlob(3 * 1024, ['フレーム 2']));
  await openBoard();
  fireEvent.click(htmlBtn());
  await waitFor(() =>
    expect(byId('toast')).toHaveTextContent(
      '画像を入れられなかったフレームは、「画像がありません」の札にしました：フレーム 2',
    ),
  );
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).toHaveBeenCalledTimes(1); // 札にして、保存はする
});

test('HTML：検査で拒まれた・画像が大きすぎるときは、その文言のエラーのトースト（保存しない）。それ以外の失敗は、一般の文言（内部の詳細を出さない）', async () => {
  await openBoard();
  vi.mocked(exportBoardHtml).mockRejectedValueOnce(
    new ExportError('画像が大きすぎるため、HTML を保存できません（60 MB まで）'),
  );
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('画像が大きすぎるため'));
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).not.toHaveBeenCalled();
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  vi.mocked(exportBoardHtml).mockRejectedValueOnce(new Error('内部の詳細：作り物'));
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('ボードの HTML を保存できませんでした'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
  expect(saveBlob).not.toHaveBeenCalled();
});

test('HTML：作っている間は、押せない（aria-busy・二重に始めない）', async () => {
  let done: (v: BoardExportResult) => void = () => {};
  vi.mocked(exportBoardHtml).mockReturnValue(new Promise((r) => (done = r)));
  await openBoard();
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(htmlBtn()).toBeDisabled());
  expect(htmlBtn()).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(htmlBtn());
  expect(exportBoardHtml).toHaveBeenCalledTimes(1);
  done(okBlob());
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  expect(saveBlob).toHaveBeenCalledTimes(1);
});

test('Markdown のページ（子ページ）は、これまでどおり：「Markdown を保存」「HTML を保存」。ボードの保存のボタンは出ない', async () => {
  await openBoard('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
  await waitFor(() => expect(byId('btn-save-md')).toBeEnabled());
  expect(byId('btn-save-md')).toHaveAttribute('aria-label', 'Markdown を保存');
  expect(htmlBtn()).toBeTruthy();
  expect(document.getElementById('btn-save-board')).toBeNull();
});

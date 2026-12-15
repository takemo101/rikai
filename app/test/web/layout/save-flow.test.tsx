// @vitest-environment jsdom
// フローのページの保存（F77・FL4）：「フロー（JSON）を保存」「HTML を保存」の 2 つだけ（上のバー `#top`）。Markdown・HTML のソース・PowerPoint・PDF は、出さない（始められたときは、案内のエラー）。
// 確かめること：JSON は、保存してある原本と同じ文字・名前 `<トピック>-<ページ>-v<版>.flow.json`（過去の版は、その版）／HTML は、`exportFlowHtml` が、その版の原本で走る・名前 `<トピック>-v<版>.html`・成功のトースト・
// 失敗（検査に拒まれた・内部の失敗）はエラーのトースト（内部の詳細は出さない・保存しない）・作っている間は押せない／並べて比べる画面では出さない／Markdown のページは、これまでどおり。書き出しの本体は、差し替える（中身は `doc/export-flow.test.ts`・e2e）。
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { type Flow, serializeFlow } from '../../../src/shared/flow';
import { App } from '../../../src/web/App';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { exportFlowHtml, type FlowExportResult } from '../../../src/web/doc/export/exportFlow';
import { startPdfSave } from '../../../src/web/layout/pdfSave';
import { startPptxSave } from '../../../src/web/layout/pptxSave';
import { saveBlob } from '../../../src/web/lib/download';
import { FLOW_NO_OTHER_EXPORT } from '../../../src/web/lib/messages';
import { buildView } from '../../../src/web/lib/view';
import { usePdfSave } from '../../../src/web/store/pdfSave';
import {
  byId,
  flowPage,
  installDialog,
  installPointerCapture,
  mdPage,
  meta,
  renderWithClient,
  resetAll,
  serveTopic,
  topicState,
} from '../helpers';

vi.mock('../../../src/web/doc/export/exportFlow', async (orig) => {
  const actual = await orig<typeof import('../../../src/web/doc/export/exportFlow')>();
  return { ...actual, exportFlowHtml: vi.fn() };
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
  vi.mocked(exportFlowHtml).mockReset();
  vi.mocked(saveBlob).mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const flowOf = (v: number): Flow => ({
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: `始まり v${v}` },
    { id: 'b', kind: 'end', title: '終わり', tone: 'good' },
  ],
  edges: [{ from: 'a', to: 'b', label: '次へ' }],
});
const pagesMeta: Parameters<typeof meta>[0] = {
  pages: {
    root: { title: '経費の申請', parent: null, versions: 3, createdAt: '', kind: 'flow' },
    plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
  },
};
const server = () =>
  serveTopic({
    state: topicState({ meta: meta(pagesMeta) }),
    pages: { root: (v) => flowPage(flowOf(v)), plain: () => mdPage('# 平文\n\n本文です。\n') },
  });
const jsonBtn = () => byId('btn-save-flow') as HTMLButtonElement;
const htmlBtn = () => byId('btn-save-html') as HTMLButtonElement;
const okBlob = (size = 2048, docs = { included: 0, omitted: 0, skipped: 0 }, failed: string[] = []) => ({
  blob: new Blob([new Uint8Array(size)], { type: 'text/html' }),
  docs,
  failed,
});
async function openFlow(hash = '#/demo/root'): Promise<void> {
  server();
  location.hash = hash;
  renderWithClient(<App />);
  if (hash.includes('/plain')) return;
  await waitFor(() => expect(jsonBtn()).toBeEnabled());
}

test('フローのページ：保存は「フロー（JSON）を保存」と「HTML を保存」の 2 つだけ。Markdown・HTML のソース・PowerPoint・PDF は出ない。アイコンだけ・説明に、できること', async () => {
  await openFlow();
  expect(jsonBtn()).toHaveAttribute('aria-label', 'フロー（JSON）を保存');
  expect(htmlBtn()).toHaveAttribute('aria-label', 'HTML を保存');
  for (const b of [jsonBtn(), htmlBtn()]) {
    expect(b).toHaveClass('iconbtn');
    expect(b.textContent).toBe('');
  }
  expect(jsonBtn().getAttribute('title')).toContain('demo-v3.flow.json');
  expect(jsonBtn().getAttribute('title')).toContain('原本と同じ');
  expect(htmlBtn().getAttribute('title')).toContain('全画面で拡大縮小');
  expect(htmlBtn().getAttribute('title')).toContain('子ページ');
  expect(document.getElementById('btn-save-md')).toBeNull();
  expect(document.getElementById('btn-save-pdf')).toBeNull();
  expect(document.getElementById('btn-save-pptx')).toBeNull();
  expect(document.querySelectorAll('#top .iconbtn[aria-label*="保存"], #top .iconbtn[aria-label*="PDF"]')).toHaveLength(
    2,
  );
});

test('JSON：保存してある原本と同じ文字（serializeFlow）を、`<トピック>-v<版>.flow.json` で保存する。過去の版は、その版。成功のトーストは出さない', async () => {
  await openFlow('#/demo/root/v2');
  fireEvent.click(jsonBtn());
  expect(saveBlob).toHaveBeenCalledTimes(1);
  const [name, blob] = vi.mocked(saveBlob).mock.calls[0] as [string, Blob];
  expect(name).toBe('demo-v2.flow.json');
  expect(blob.type).toContain('application/json');
  expect(await blob.text()).toBe(serializeFlow(flowOf(2)));
  expect(byId('toast')).not.toHaveClass('show');
  expect(exportFlowHtml).not.toHaveBeenCalled();
});

test('JSON が保存できなかったら、そのボタンの名前で、もう一度を案内する（エラーのトースト）', async () => {
  await openFlow();
  vi.mocked(saveBlob).mockImplementationOnce(() => {
    throw new Error('no blob');
  });
  fireEvent.click(jsonBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('「フロー（JSON）を保存」'));
  expect(byId('toast')).toHaveClass('err');
});

test('HTML：exportFlowHtml が、いま見ている版の原本・ページの題・版で走る。`<トピック>-v<版>.html` で保存・大きさのトースト', async () => {
  vi.mocked(exportFlowHtml).mockResolvedValue(okBlob(5 * 1024));
  await openFlow('#/demo/root/v1');
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  const [source, info, viewArg] = vi.mocked(exportFlowHtml).mock.calls[0] as [
    string,
    { title: string; version: number },
    { slug: string; pages: Record<string, { title: string }> },
  ];
  expect(source).toBe(serializeFlow(flowOf(1)));
  expect(info).toEqual({ title: '経費の申請', version: 1 });
  expect(viewArg.slug).toBe('demo'); // 子ページの題・種類・最新の版を、トピックから引く
  expect(viewArg.pages.plain?.title).toBe('平文');
  expect(vi.mocked(saveBlob).mock.calls[0]?.[0]).toBe('demo-v1.html');
  await waitFor(() => expect(byId('toast')).toHaveTextContent('HTML を保存しました（5 KB）'));
  expect(byId('toast')).not.toHaveClass('err');
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
});

test('HTML：子ページの件数を、トーストで知らせる。上限で含めなかった・Markdown でなくて含めなかった・読み込めなかったものがあれば、注意のトースト（黙って切らない）', async () => {
  vi.mocked(exportFlowHtml).mockResolvedValueOnce(okBlob(3 * 1024, { included: 2, omitted: 0, skipped: 0 }));
  await openFlow();
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('子ページ 2 件を含めました'));
  expect(byId('toast')).not.toHaveClass('err');
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  vi.mocked(exportFlowHtml).mockResolvedValueOnce(
    okBlob(3 * 1024, { included: 50, omitted: 3, skipped: 1 }, ['実行できる枠 1']),
  );
  fireEvent.click(htmlBtn());
  await waitFor(() =>
    expect(byId('toast')).toHaveTextContent('上限（50 ページ・5 MB）を超えた子ページ 3 件は、含めていません'),
  );
  expect(byId('toast')).toHaveTextContent('Markdown でない子ページ 1 件は、含めていません');
  expect(byId('toast')).toHaveTextContent('実行できる枠 1');
  expect(byId('toast')).toHaveClass('err');
});

test('HTML：検査で拒まれたら、その文言のエラーのトースト（保存しない）。それ以外の失敗は、一般の文言（内部の詳細を出さない）', async () => {
  await openFlow();
  vi.mocked(exportFlowHtml).mockRejectedValueOnce(
    new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした'),
  );
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('安全の検査に通らなかった'));
  expect(byId('toast')).toHaveClass('err');
  expect(saveBlob).not.toHaveBeenCalled();
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  vi.mocked(exportFlowHtml).mockRejectedValueOnce(new Error('内部の詳細：作り物'));
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(byId('toast')).toHaveTextContent('フローの HTML を保存できませんでした'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
  expect(saveBlob).not.toHaveBeenCalled();
});

test('HTML：作っている間は、押せない（aria-busy・二重に始めない）', async () => {
  let done: (v: FlowExportResult) => void = () => {};
  vi.mocked(exportFlowHtml).mockReturnValue(new Promise((r) => (done = r)));
  await openFlow();
  fireEvent.click(htmlBtn());
  await waitFor(() => expect(htmlBtn()).toBeDisabled());
  expect(htmlBtn()).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(htmlBtn());
  expect(exportFlowHtml).toHaveBeenCalledTimes(1);
  done(okBlob());
  await waitFor(() => expect(htmlBtn()).toBeEnabled());
  expect(saveBlob).toHaveBeenCalledTimes(1);
});

test('Markdown のページ（子ページ）は、これまでどおり：「Markdown を保存」「HTML を保存」。フローの保存のボタンは出ない', async () => {
  await openFlow('#/demo/plain');
  await waitFor(() => expect(byId('article')).toHaveTextContent('本文です。'));
  await waitFor(() => expect(byId('btn-save-md')).toBeEnabled());
  expect(byId('btn-save-md')).toHaveAttribute('aria-label', 'Markdown を保存');
  expect(htmlBtn()).toBeTruthy();
  expect(document.getElementById('btn-save-flow')).toBeNull();
});

test('PDF・PowerPoint は、フローでは始められない：案内のエラー（印刷の枠を作らない・成功に見せない）', async () => {
  await openFlow();
  const view = buildView(
    { slug: 'demo', page: 'root', version: null },
    { rev: 1, meta: meta(pagesMeta), threads: [], unsent: 0 },
  );
  if (!view) throw new Error('view');
  startPdfSave(view, serializeFlow(flowOf(3)));
  await waitFor(() => expect(byId('toast')).toHaveTextContent(FLOW_NO_OTHER_EXPORT));
  expect(byId('toast')).toHaveClass('err');
  expect(usePdfSave.getState().run).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  startPptxSave(view);
  await waitFor(() => expect(byId('toast')).toHaveTextContent(FLOW_NO_OTHER_EXPORT));
});

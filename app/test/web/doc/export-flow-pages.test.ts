// @vitest-environment jsdom
// フローの HTML の書き出し：子ページ（`cards[].page`）の集め方（`exportFlowPages.ts`）と、全体（`exportFlowHtml`）。
// 確かめること：最新の版の Markdown を取って、標準の書き出しと同じ手順で描く（見出し・表・コード・数式・画像は `data:`）／`page:` のリンクは、フローのカードの子ページなら、そのカードへのリンク・そうでなければ文字だけ／外へのリンクも、文字だけ／
// 実行できる枠は、入れない（代わりの文字・トーストで知らせる）／Markdown でないページ（HTML・フロー）は、本文を入れず、注記／**上限**（ページ数・大きさの合計）を超えた分は含めず、注記・件数で知らせる（黙って切らない）／
// 同じページを指すカードが複数でも、本文は 1 つ／取れない子ページ（通信の失敗）は、書き出さない（`ExportError`）／書き出した文書は、検査（`auditFlowExport`）を通る。資料は、作り物。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Flow, serializeFlow } from '../../../src/shared/flow';
import { pageKey } from '../../../src/web/api/queries';
import { queryClient } from '../../../src/web/api/queryClient';
import { auditFlowExport } from '../../../src/web/doc/export/auditFlowExport';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { docMetaOf, exportFlowHtml } from '../../../src/web/doc/export/exportFlow';
import { collectFlowPages, DOC_BYTES_MAX, DOC_PAGES_MAX } from '../../../src/web/doc/export/exportFlowPages';
import type { RenderedBody } from '../../../src/web/doc/export/exportPage';
import * as exportPage from '../../../src/web/doc/export/exportPage';

vi.mock('../../../src/web/doc/export/exportPage', async (orig) => {
  const actual = await orig<typeof import('../../../src/web/doc/export/exportPage')>();
  // 画像は、本物の通信をしない（`FileReader` が、jsdom の外の `Blob` を読めない）：`data:` の小さな PNG を返す
  return {
    ...actual,
    renderBody: vi.fn(actual.renderBody),
    imageLoader: () => async () => 'data:image/png;base64,iVBORw0KGgo=',
  };
});

const SLUG = 'demo';
const BT = '```';
type Pages = Record<
  string,
  { title: string; parent: string | null; versions: number; createdAt: string; kind?: 'md' | 'html' | 'flow' }
>;
const page = (title: string, over: Partial<Pages[string]> = {}): Pages[string] => ({
  title,
  parent: 'root',
  versions: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
});
const seed = (id: string, md: string, versions = 2): void => {
  queryClient.setQueryData(pageKey(SLUG, id, versions), md);
};

const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'a', kind: 'start', title: '始まり', page: 'intro' },
    { id: 'b', kind: 'step', title: '手順', page: 'detail' },
    { id: 'c', kind: 'step', title: '同じページ', page: 'detail' },
    { id: 'd', kind: 'end', title: '終わり', page: 'html-page' },
    { id: 'e', kind: 'step', title: '子ページなし' },
    { id: 'f', kind: 'step', title: '消えたページ', page: 'gone' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'd' },
    { from: 'd', to: 'e' },
    { from: 'e', to: 'f' },
  ],
};
const PAGES: Pages = {
  root: page('フロー', { parent: null, kind: 'flow', versions: 3 }),
  intro: page('はじめに'),
  detail: page('詳細'),
  'html-page': page('HTML のページ', { kind: 'html' }),
};
const INTRO = `# はじめに\n\n[詳細へ](page:detail) [別のページ](page:root) [外](https://example.com/) [無いページ](page:nothing)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n${BT}js\nconst x = 1;\n${BT}\n\n数式 $x^2$\n\n![図](assets/pic.png)\n\n${BT}html-app\n<p>枠</p>\n${BT}\n`;
const view = { slug: SLUG, pages: PAGES };

beforeEach(() => {
  queryClient.clear();
  vi.mocked(exportPage.renderBody).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

test('子ページの本文：カードの順・同じページを指すカードは 1 つ・最新の版を取る（versions）・HTML のページは注記・存在しないページは含めない', async () => {
  seed('intro', INTRO);
  seed('detail', '# 詳細\n\n本文です。\n');
  const r = await collectFlowPages(view, FLOW);
  expect(r.pages.map((p) => [p.page, p.title, !!p.body, p.note])).toEqual([
    ['intro', 'はじめに', true, null],
    ['detail', '詳細', true, null],
    ['html-page', 'HTML のページ', false, 'notmd'],
  ]);
  expect([r.omitted, r.skipped]).toEqual([0, 1]);
  expect(vi.mocked(exportPage.renderBody)).toHaveBeenCalledTimes(2);
});

test('標準の書き出しと同じ描画：見出し・表・コード・数式（KaTeX のフォントは 1 度だけ）・画像は data:（外への要求 0）。外へのリンク・カードのないページへのリンクは文字だけ・カードの子ページへのリンクは #card=', async () => {
  seed('intro', INTRO);
  seed('detail', '# 詳細\n\n$x^2$ と $y^2$\n');
  const r = await collectFlowPages(view, FLOW);
  const intro = r.pages[0]?.body as HTMLElement;
  expect(intro.querySelector('h1')?.textContent).toBe('はじめに');
  expect(intro.querySelectorAll('table th')).toHaveLength(2);
  expect(intro.querySelector('pre code')?.textContent).toContain('const x = 1;');
  expect(intro.querySelector('.katex')).not.toBeNull();
  expect(intro.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  expect(intro.querySelector('img')?.hasAttribute('data-rk-asset')).toBe(false);
  const links = [...intro.querySelectorAll('a')];
  expect(links.map((a) => [a.getAttribute('href'), a.textContent])).toEqual([['#card=b', '詳細へ']]); // `detail` を持つ最初のカードは b
  for (const t of ['別のページ', '外', '無いページ']) expect(intro.textContent).toContain(t);
  expect(intro.querySelector('[id], [name], [target], [data-page], .pagelink')).toBeNull();
  // 実行できる枠は、入れない：代わりの文字（トーストで知らせる）
  expect(intro.querySelector('iframe')).toBeNull();
  expect(intro.querySelector('.htmlapp')).toBeNull(); // 枠の置き場のクラス（画面の CSS に当たる）は、残さない
  expect([...intro.querySelectorAll('.img-blocked')].map((e) => e.textContent).join()).toContain('実行できる枠');
  expect(r.failed.frames).toEqual(['実行できる枠 1']);
  // フォントは、同じ面を 1 度だけ（子ページが 2 つあっても）
  const faces = r.fontCss.split('@font-face').slice(1);
  expect(new Set(faces).size).toBe(faces.length);
  for (const body of r.pages.flatMap((p) => (p.body ? [p.body] : []))) {
    expect(body.querySelectorAll('a[href]:not(.rk-cardlink), script, style, iframe')).toHaveLength(0);
  }
});

test('上限：ページ数（50）を超えた分は、含めない（注記・件数）。前から詰める。Markdown でないページも、数に入る', async () => {
  const pages: Pages = { root: PAGES.root as Pages[string] };
  const cards: Flow['cards'] = [];
  for (let i = 0; i < DOC_PAGES_MAX + 3; i++) {
    const id = `p${i}`;
    pages[id] = page(`ページ ${i}`);
    seed(id, `# ${i}\n`);
    cards.push({ id: `c${i}`, kind: 'step', title: `手順 ${i}`, page: id });
  }
  const flow: Flow = { direction: 'LR', cards, edges: [] };
  const r = await collectFlowPages({ slug: SLUG, pages }, flow);
  expect(r.pages).toHaveLength(DOC_PAGES_MAX + 3);
  expect(r.pages.filter((p) => p.body)).toHaveLength(DOC_PAGES_MAX);
  expect(r.omitted).toBe(3);
  expect(r.pages.slice(DOC_PAGES_MAX).map((p) => p.note)).toEqual(['omitted', 'omitted', 'omitted']);
  expect(r.pages.slice(0, DOC_PAGES_MAX).every((p) => p.body && !p.note)).toBe(true);
  expect(vi.mocked(exportPage.renderBody)).toHaveBeenCalledTimes(DOC_PAGES_MAX);
});

test('上限：本文の大きさの合計（5 MB）を超えた分は、含めない。超えたページから後ろは、すべて（前から詰める）', async () => {
  seed('intro', '# 一\n');
  seed('detail', '# 二\n');
  const big = (): Promise<RenderedBody> => {
    const body = document.createElement('div');
    body.textContent = 'あ'.repeat(Math.ceil(DOC_BYTES_MAX / 3) - 10);
    return Promise.resolve({ body, fontCss: '', failed: { images: [], frames: [] } });
  };
  vi.mocked(exportPage.renderBody).mockImplementationOnce(big).mockImplementationOnce(big);
  const r = await collectFlowPages(
    { slug: SLUG, pages: { ...PAGES, 'html-page': page('P', { kind: 'md' }) } },
    { ...FLOW, cards: FLOW.cards.slice(0, 2) },
  );
  // 1 つ目（約 5 MB より少し小さい）は入る・2 つ目は、合計が超えるので入らない
  expect(r.pages.map((p) => !!p.body)).toEqual([true, false]);
  expect(r.pages[1]?.note).toBe('omitted');
  expect(r.omitted).toBe(1);
});

test('取れない子ページ（通信の失敗）は、書き出さない：ExportError（成功に見える代用品を作らない）。メッセージに、子ページの題・本文を入れない', async () => {
  seed('intro', INTRO);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
  );
  const p = collectFlowPages(view, FLOW);
  await expect(p).rejects.toBeInstanceOf(ExportError);
  await expect(collectFlowPages(view, FLOW)).rejects.toThrow(/子ページを取得できなかった/);
  await expect(collectFlowPages(view, FLOW)).rejects.not.toThrow(/詳細|はじめに/);
});

test('サーバーが断った子ページ（404 など）も、書き出さない', async () => {
  seed('intro', INTRO);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: false, error: 'なし' }), { status: 404 })),
  );
  await expect(collectFlowPages(view, FLOW)).rejects.toBeInstanceOf(ExportError);
});

test('exportFlowHtml：原本の文字から、検査を通った HTML の Blob・子ページ・件数・書き出せなかったもの', async () => {
  seed('intro', INTRO);
  seed('detail', '# 詳細\n\n本文。\n');
  const source = serializeFlow(FLOW);
  const r = await exportFlowHtml(source, { title: 'フロー', version: 3 }, view);
  expect(r.blob.type).toBe('text/html;charset=utf-8');
  expect(r.docs).toEqual({ included: 2, omitted: 0, skipped: 1 });
  expect(r.failed).toEqual(['実行できる枠 1']);
  const html = await r.blob.text();
  const flow = FLOW;
  const pages = await collectFlowPages(view, flow);
  expect(auditFlowExport(html, flow, { title: 'フロー', version: 3 }, docMetaOf(pages.pages))).toEqual([]);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelectorAll('.fc')).toHaveLength(6);
  expect(doc.querySelector('.fc[data-card="b"]')?.getAttribute('data-page')).toBe('detail');
  expect(doc.querySelector('.fc[data-card="c"]')?.getAttribute('data-page')).toBe('detail');
  expect(doc.querySelectorAll('section[data-doc="detail"]')).toHaveLength(1); // 同じページは、1 つ
  expect(doc.querySelector('.fc[data-card="f"]')?.hasAttribute('data-page')).toBe(false); // 消えたページ
  expect(doc.querySelector('section[data-doc="html-page"] .rk-note')?.textContent).toContain('Markdown ではない');
  expect(doc.querySelectorAll('script')).toHaveLength(1);
});

test('exportFlowHtml：壊れた原本（JSON でない・検査に通らない）は、ExportError（保存しない）。子ページは、取りに行かない', async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  const info = { title: 't', version: 1 };
  await expect(exportFlowHtml('{', info, view)).rejects.toBeInstanceOf(ExportError);
  await expect(exportFlowHtml('{"cards":[{"id":"a"}]}', info, view)).rejects.toThrow(/壊れています/);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('子ページのない・子ページが Markdown でないだけのフローは、取りに行かない（通信 0）', async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  const flow: Flow = { direction: 'LR', cards: [{ id: 'a', kind: 'step', title: 'a', page: 'html-page' }], edges: [] };
  const r = await exportFlowHtml(serializeFlow(flow), { title: 't', version: 1 }, view);
  expect(r.docs).toEqual({ included: 0, omitted: 0, skipped: 1 });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('後始末（tidy）：AI が付けたクラスは、許可表の語だけ残る（文書の部品・画面の CSS のクラスは、落ちる）。`rk-app` の偽装は、クラスのない要素（文字）になる', async () => {
  seed(
    'intro',
    '<div class="rk-app fc turn-sr hidden">偽の面</div>\n\n<p class="rk-modal md">段落</p>\n\n- [x] 完了\n\n```js\nconst a = 1;\n```\n',
  );
  seed('detail', '# 詳細\n');
  const r = await collectFlowPages(view, FLOW);
  const intro = r.pages[0]?.body as HTMLElement;
  expect(intro.textContent).toContain('偽の面');
  expect(intro.querySelector('.rk-app, .fc, .turn-sr, .hidden, .rk-modal, .md')).toBeNull();
  expect(intro.innerHTML).not.toMatch(/rk-app|turn-sr|rk-modal|hidden/);
  // 本文が使うクラスは、残る
  expect(intro.querySelector('li.task-item .task-box')).not.toBeNull();
  expect(intro.querySelector('li.task-done')).not.toBeNull();
  expect(intro.querySelector('code.language-js')).not.toBeNull();
});

test('後始末（tidy）：動画・音声・地図は文字になる・SVG の画像・base64 でない data: の画像は、代わりの文字（書き出せなかったものに数える）。検査は、緩めない', async () => {
  seed(
    'intro',
    '<video src="data:video/mp4;base64,AAAA">動画の代わり</video>\n\n<map name="m"><area href="https://example.com/"></map>\n\n<img alt="図 A" src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">\n\n<img alt="図 B" src="data:image/svg+xml,%3Csvg/%3E">\n\n<img alt="図 C" src="data:image/png;base64,iVBORw0KGgo=">\n',
  );
  seed('detail', '# 詳細\n');
  const r = await collectFlowPages(view, FLOW);
  const intro = r.pages[0]?.body as HTMLElement;
  expect(intro.querySelector('video, audio, source, map, area')).toBeNull();
  expect(intro.textContent).toContain('動画の代わり');
  expect([...intro.querySelectorAll('img')].map((i) => i.getAttribute('alt'))).toEqual(['図 C']);
  expect(r.failed.images).toEqual(['図 A', '図 B']);
  expect([...intro.querySelectorAll('.img-blocked')].map((e) => e.textContent)).toEqual([
    '（画像を書き出せませんでした：図 A）',
    '（画像を書き出せませんでした：図 B）',
  ]);
  // 書き出した文書は、検査を通る
  const out = await exportFlowHtml(serializeFlow(FLOW), { title: 'フロー', version: 3 }, view);
  expect(out.failed).toEqual(expect.arrayContaining(['図 A', '図 B']));
});

test('子ページの検査に落ちたら、どの子ページか（ページの ID）を、利用者に知らせる。保存しない。メッセージに、本文は入れない', async () => {
  seed('intro', '# はじめに\n');
  seed('detail', '# 詳細\n');
  // 書き出しの手順の外で、許可外のものが入った状況：`renderBody` の結果に、スクリプトの要素を混ぜる
  vi.mocked(exportPage.renderBody).mockImplementationOnce(async () => {
    const body = document.createElement('div');
    body.innerHTML = '<p>まとも</p>';
    return { body, fontCss: '', failed: { images: [], frames: [] } };
  });
  vi.mocked(exportPage.renderBody).mockImplementationOnce(async () => {
    const body = document.createElement('div');
    body.append(document.createElement('iframe'));
    body.append('秘密の本文');
    return { body, fontCss: '', failed: { images: [], frames: [] } };
  });
  const err = await exportFlowHtml(serializeFlow(FLOW), { title: 'フロー', version: 3 }, view).catch((e: Error) => e);
  expect(err).toBeInstanceOf(ExportError);
  expect((err as Error).message).toContain('detail');
  expect((err as Error).message).not.toContain('intro');
  expect((err as Error).message).not.toContain('秘密の本文');
});

// @vitest-environment jsdom
// 書き出しのゴールデン（F77・FL4）：**フローの書き出しを足しても、フロー以外（Markdown・完全な HTML のページ・スライドのあるページ）の書き出しは、1 バイトも変わらない**。
// 決まった入力から作った文書の SHA-256 と、ファイル名の規則を、固定する（フローの前〔`main` の `a9c7713`〕の出力から求めた値）。書き出しの組み立て（`exportHtml.ts`・`exportStandaloneDoc.ts`・`exportCommon.ts` など）を、
// わざと変えるときは、変えた理由を確かめて、この値を更新する（**意図しない変更を見つけるための試験**：中身は、`export-html.test.ts`・`export-standalone*.test.ts` が見る）。
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { serialize } from '../../../src/web/doc/export/exportCommon';
import { HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import { buildDocument, finishBody } from '../../../src/web/doc/export/exportHtml';
import { buildStandaloneDocument } from '../../../src/web/doc/export/exportStandaloneDoc';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import { htmlFileName, markdownFileName, pptxFileName, standaloneFileName } from '../../../src/web/lib/download';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const PARTS = { title: 'ページ名', generator: 'rikai 0.0.0' };
const FOLLOW =
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>作り物</title><style>body{background:var(--color-bg);color:var(--color-ink)}</style></head><body><h1 id="top">題</h1><p>本文</p></body></html>';
const PLAIN =
  '<!doctype html><html><head><title>t</title><style>body{background:#fff;color:#111}section{height:100vh}</style></head><body><section id="s1">1</section><section id="s2">2</section></body></html>';
const DECK =
  '<!doctype html><html><head><title>t</title><style>body{background:#fff;color:#111}</style></head><body><section class="slide" id="a"><h2>一</h2></section><section class="slide" id="b"><h2>二</h2></section></body></html>';
const MD =
  '# 題\n\n本文と [子](page:child) と [外](https://example.com/a)。\n\n- 一\n- 二\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';

test('完全な HTML のページの書き出し：配色に従う資料・従わない資料・スライドのあるページ（バイト単位で変わらない）', () => {
  const standalone = (source: string, follows: boolean, deck = false): string =>
    serialize(buildStandaloneDocument(source, { ...PARTS, follows, ...(deck ? { deck } : {}) }));
  expect(sha(standalone(FOLLOW, true))).toBe('d0f3c6909768847c0d58a83cda039141883f99eb994cebf7af61b9fadb63b008');
  expect(sha(standalone(PLAIN, false))).toBe('3529b7381d8659b0db067ddb2d694328e91e5e5533e80b9dacee5ca92148d649');
  expect(sha(standalone(DECK, false, true))).toBe('c540c79c7f53e860e36a295942d8257f10682db2e2b869b53cb8a6a08a27407d');
});

test('Markdown の書き出し：本文・目次・外観（バイト単位で変わらない）', async () => {
  const a = document.createElement('article');
  a.append(mdToFragment(MD, { slug: 'demo', kind: 'doc' }));
  await finishBody(a, {
    imageData: async () => 'data:image/png;base64,AA==',
    frame: async () => ({ srcdoc: '', height: 1 }),
  });
  const doc = buildDocument(a, {
    title: '題',
    generator: 'rikai 0.0.0',
    csp: HOST_CSP,
    toc: [],
    md: { name: 'demo-v1.md', base64: '' },
  });
  expect(sha(serialize(doc))).toBe('15fb37b223eb334593842dda58bdb571c05bc80e21e74c545fd2863d4d2414ac');
});

test('保存のファイル名の規則（フローの名前を足しても、既存の名前は変わらない）', () => {
  expect(markdownFileName('demo', 'root', 3)).toBe('demo-v3.md');
  expect(htmlFileName('demo', 'sub-1', 2)).toBe('demo-sub-1-v2.html');
  expect(standaloneFileName('demo', 'root', 1)).toBe('demo-v1-page.html');
  expect(pptxFileName('demo', 'root', 1)).toBe('demo-v1.pptx');
});

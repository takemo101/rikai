// @vitest-environment jsdom
// where（shared/where.ts）の「ブロックの番号」が、画面の描画（blockId＝描いた DOM の最上位の要素の順）と、ずれていないこと。
// 画面の描画の実物（mdToFragment・markBlocks）と、字句解析から作った並びを、突き合わせる：どちらかの仕組みを変えて、ずれたら、ここが落ちる。
import { expect, test } from 'vitest';
import { parseDoc, whereOf } from '../../../src/shared/where';
import { blockAnchor, blockEls, markBlocks } from '../../../src/web/doc/render/blocks';
import { mdToFragment } from '../../../src/web/doc/render/markdown';

// 最上位に、見出し・段落・リスト（入れ子・タスク）・表・引用・アラート・コード・図・数式・html-app・区切り線・リンクの定義・setext・フロントマターを持つ、作り物の資料
const MD = [
  '---',
  'title: 作り物',
  '---',
  '',
  '# 題',
  '',
  '導入の段落。**強調**と[リンク](https://example.com)と `code`。',
  '',
  '- 項目 1',
  '- 項目 2',
  '  - 入れ子',
  '',
  '1. 番号つき',
  '2. 二つ目',
  '',
  '- [x] 完了',
  '- [ ] 未完了',
  '',
  '## 表と引用',
  '',
  '| 項目 | 値 |',
  '| --- | --- |',
  '| 有効期限 | 15分 |',
  '',
  '> 引用の段落',
  '',
  '> [!NOTE]',
  '> 注意書き',
  '',
  '[def]: https://example.com',
  '',
  '```mermaid',
  'flowchart LR',
  '  A-->B',
  '```',
  '',
  '$$',
  'x^2',
  '$$',
  '',
  '```html-app',
  '<p>枠</p>',
  '```',
  '',
  '---',
  '',
  'Setext の見出し',
  '===============',
  '',
  '```sh',
  '# 見出しではない',
  '```',
  '',
  '最後の段落。',
  '',
].join('\n');

test('字句解析から作った DOM ブロックの並び（種類・文字）が、画面の blockEls と同じ', () => {
  const frag = mdToFragment(MD, { slug: 'demo', kind: 'doc' });
  markBlocks(frag);
  const els = blockEls(frag);
  const doc = parseDoc(MD);
  expect(doc).not.toBeNull();
  expect(doc?.reliableUntil).toBe(Number.POSITIVE_INFINITY);
  expect(doc?.dom.length).toBe(els.length);
  expect(els.length).toBeGreaterThan(0); // 空なら、forEach の中の検査は、1 つも走らない
  els.forEach((el, i) => {
    const b = doc?.dom[i];
    expect(b?.tags, `b${i} の種類`).toContain(el.tagName);
    expect(el.dataset.bid).toBe(`b${i}`);
    // 画面が付ける anchor（blockId・blockTag・blockText）で、where が、そのブロックの行を返す（前付けは、位置を出さない）
    const w = doc ? whereOf(doc, { ...blockAnchor(el), quote: '' }, 1) : null;
    if (b?.top) expect(w, `b${i}`).not.toBeNull();
    else expect(w, `b${i}（前付け）`).toBeNull();
  });
});

test('画面の blockId から、元の文書の行が、そのまま取れる（見出し・段落・項目・表・コード・図）。コードの中の # は、見出しにならない', () => {
  const frag = mdToFragment(MD, { slug: 'demo', kind: 'doc' });
  markBlocks(frag);
  const els = blockEls(frag);
  const doc = parseDoc(MD);
  expect(doc).not.toBeNull();
  const lines = MD.split('\n');
  const first = (text: string) => lines.findIndex((l) => l.includes(text)) + 1;
  const at = (text: string) => {
    const el = els.find((e) => (e.textContent ?? '').includes(text) || (e.dataset.mermaid && text === 'mermaid'));
    return doc && el ? whereOf(doc, { ...blockAnchor(el), quote: '' }, 1) : null;
  };
  expect(at('導入の段落')?.lines).toEqual([first('導入の段落'), first('導入の段落')]);
  expect(at('項目 2')?.lines).toEqual([first('- 項目 2'), first('入れ子')]); // 入れ子を含む項目
  expect(at('有効期限')?.lines).toEqual([first('| 項目'), first('15分')]);
  expect(at('注意書き')?.lines).toEqual([first('[!NOTE]'), first('注意書き')]);
  expect(at('mermaid')?.lines).toEqual([first('```mermaid'), first('```mermaid') + 3]);
  expect(at('最後の段落')?.headings).toEqual(['Setext の見出し']);
  expect(at('最後の段落')?.block).toBe(2); // コードの中の # は、見出しにならない：コード（1）の次
});

test('最上位の HTML ブロックは、描いた要素の数がトークンの数と合わない：そこから先の blockId は、使わない（前は、合っている）', () => {
  const md = '# 題\n\n前の段落。\n\n<div>a</div>\n<div>b</div>\n\n後ろの段落。\n';
  const frag = mdToFragment(md, { slug: 'demo', kind: 'doc' });
  markBlocks(frag);
  const els = blockEls(frag);
  const doc = parseDoc(md);
  expect(doc?.dom.length).not.toBe(els.length); // 画面は、div を 2 つの要素にする
  expect(doc?.reliableUntil).toBe(2);
  for (let i = 0; i < 2; i++) expect(doc?.dom[i]?.tags).toContain((els[i] as HTMLElement).tagName);
  const after = els.find((e) => e.textContent === '後ろの段落。');
  expect(doc && after ? whereOf(doc, { ...blockAnchor(after), quote: '' }, 1) : 'x').toBeNull();
});

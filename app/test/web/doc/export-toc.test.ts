// @vitest-environment jsdom
// 「HTML を保存」の左サイドバーの目次（F71）：見出しの集め方（画面の目次〔F61〕と同じ規則）・`id`・サイドバーを出す条件・題と同じ H1 を省く・HTML の組み立て（文字のエスケープ・リンクが `id` を指す）・CSS の形。
import { expect, test } from 'vitest';
import { serialize } from '../../../src/web/doc/export/exportCommon';
import { TOC_CSS } from '../../../src/web/doc/export/exportCss';
import { HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import { buildDocument } from '../../../src/web/doc/export/exportHtml';
import { WIDE_MIN } from '../../../src/web/doc/export/exportScript';
import { prepareToc, type TocItem } from '../../../src/web/doc/export/exportToc';
import { mdToFragment } from '../../../src/web/doc/render/markdown';

const BT = '```';
const article = (md: string): HTMLElement => {
  const el = document.createElement('article');
  el.append(mdToFragment(md, { slug: 'demo', kind: 'doc' }));
  return el;
};
const doc = (md: string, title = '題'): { a: HTMLElement; toc: TocItem[] } => {
  const a = article(md);
  return { a, toc: prepareToc(a, title) };
};

test('見出し（H1〜H3）を、本文の順に集める。字下げは、題を省いた残りで、いちばん上の階層が 0。H4 以下・コードの中の # は、拾わない', () => {
  const { toc } = doc(
    `# 題\n\n## 一\n\n### 一の一\n\n#### 深い\n\n## 二\n\n${BT}md\n# コードの中\n## これも\n${BT}\n\n### 二の一\n`,
  );
  expect(toc.map((t) => [t.text, t.level])).toEqual([
    ['一', 0],
    ['一の一', 1],
    ['二', 0],
    ['二の一', 1],
  ]);
});

test('図・実行できる枠・引用符の中の見出し：ブロックの中身（図・枠・コード・表のセル）は対象外。引用・リストの中の見出しは、拾う（画面の目次と同じ）', () => {
  const { toc } = doc(
    `## 一\n\n<div class="htmlapp"><h2>枠の中</h2></div>\n\n> ## 引用の中\n\n- ## リストの中\n\n## 二\n`,
  );
  expect(toc.map((t) => t.text)).toEqual(['一', '引用の中', 'リストの中', '二']);
});

test('題と同じ H1（先頭）は、サイドバーの項目から省く。2 番目以降の H1・題と違う H1 は、残る。H1 のない資料は、H2 が 0 段', () => {
  expect(doc('# 題\n\n## A\n\n## B').toc.map((t) => [t.text, t.level])).toEqual([
    ['A', 0],
    ['B', 0],
  ]);
  expect(doc('# 題\n\n## A\n\n# 別の H1\n\n## B').toc.map((t) => [t.text, t.level])).toEqual([
    ['A', 1],
    ['別の H1', 0],
    ['B', 1],
  ]);
  expect(doc('# はじめに\n\n## A\n\n## B', '別の題').toc.map((t) => t.text)).toEqual(['はじめに', 'A', 'B']);
  expect(doc('## A\n\n### A1\n\n## B').toc.map((t) => [t.text, t.level])).toEqual([
    ['A', 0],
    ['A1', 1],
    ['B', 0],
  ]);
});

test('題は、全角半角・大文字小文字・記号の違いを無視して比べる（F61 と同じ）', () => {
  expect(doc('# Ａ１ 題！\n\n## x\n\n## y', 'a1 題').toc.map((t) => t.text)).toEqual(['x', 'y']);
});

test('省いたあとの見出しが 2 つ未満なら、サイドバーなし（空）。このとき、本文は、何も変わらない（id も付けない）', () => {
  for (const md of ['# 題\n\n本文だけ', '# 題\n\n## 1 つだけ', '## 1 つだけ', '本文だけ']) {
    const before = article(md).innerHTML;
    const { a, toc } = doc(md);
    expect(toc, md).toEqual([]);
    expect(a.innerHTML, md).toBe(before);
    expect(a.querySelector('[id]')).toBeNull();
  }
  expect(doc('## 二つ\n\n## ある').toc).toHaveLength(2);
});

test('見出しの id は h-<番号>（ASCII だけ）：日本語・同じ文字・記号だけ・長い見出しでも、衝突せず、安全。リンクの行き先は、その id', () => {
  const md = `# 題\n\n## 同じ\n\n## 同じ\n\n## ？！\n\n## ${'あ'.repeat(300)}\n\n### \`code\` と **太字**\n`;
  const { a, toc } = doc(md);
  const ids = [...a.querySelectorAll('h1, h2, h3')].map((h) => h.id);
  expect(ids).toEqual(['h-1', 'h-2', 'h-3', 'h-4', 'h-5', 'h-6']);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every((i) => /^h-\d+$/.test(i))).toBe(true);
  expect(toc.map((t) => t.id)).toEqual(['h-2', 'h-3', 'h-4', 'h-5', 'h-6']); // 題（h-1）は、項目にならない
  for (const t of toc) expect(a.querySelector(`#${t.id}`)?.textContent?.replace(/\s+/g, ' ').trim()).toBe(t.text);
  expect(toc.at(-1)?.text).toBe('code と 太字');
});

test('本文の別の要素が、同じ形の id（h-3・rk-…）を持っていたら、その id を外す（行き先を奪われない）。ほかの id（図の id など）は、残す', () => {
  const { a, toc } = doc(
    '## A\n\n<p id="h-2">偽の行き先</p>\n\n<p id="rk-toc">偽</p>\n\n<p id="keep">残す</p>\n\n## B\n',
  );
  expect(a.querySelectorAll('#h-2')).toHaveLength(1);
  expect((a.querySelector('#h-2') as HTMLElement).tagName).toBe('H2');
  expect(a.querySelector('#rk-toc')).toBeNull();
  expect(a.querySelector('#keep')).not.toBeNull();
  expect(toc.map((t) => t.id)).toEqual(['h-1', 'h-2']);
});

const items: TocItem[] = [
  { id: 'h-2', text: '一', level: 0 },
  { id: 'h-3', text: '一の一', level: 1 },
  { id: 'h-4', text: '二', level: 0 },
];
const build = (toc: TocItem[], title = '資料の題'): Document =>
  buildDocument(document.createElement('article'), {
    title,
    generator: 'rikai 0.0.0',
    csp: HOST_CSP,
    toc,
    md: { name: 'demo-v1.md', base64: '' },
  });

test('サイドバーの組み立て：nav（aria-label=目次）・題・項目のリンク（#id）・字下げの段・開閉のボタン（aria-controls・aria-expanded）・背景・本文へ移動。順序は、スキップ・ボタン 3 つ（目次・外観・Markdown）・nav・背景・本文・Markdown の template', () => {
  const d = build(items);
  const nav = d.querySelector('nav#rk-toc') as HTMLElement;
  expect(nav.getAttribute('aria-label')).toBe('目次');
  expect(nav.querySelector('.rk-toc-title')?.textContent).toBe('資料の題');
  expect([...nav.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent, a.dataset.lv])).toEqual([
    ['#h-2', '一', '0'],
    ['#h-3', '一の一', '1'],
    ['#h-4', '二', '0'],
  ]);
  const btn = d.querySelector('#rk-toc-toggle') as HTMLButtonElement;
  expect(btn.type).toBe('button');
  expect(btn.getAttribute('aria-label')).toBe('目次を開く');
  expect(btn.getAttribute('aria-controls')).toBe('rk-toc');
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  expect(d.documentElement.classList.contains('rk-has-toc')).toBe(true);
  expect([...d.body.children].map((e) => e.id || e.className)).toEqual([
    'rk-skip',
    'rk-toc-toggle',
    'rk-theme',
    'rk-md-btn',
    'rk-toc',
    'rk-backdrop',
    'rk-main',
    'rk-md',
  ]);
  expect(d.querySelector('a.rk-skip')?.getAttribute('href')).toBe('#rk-main');
  expect(d.querySelector('main')?.getAttribute('tabindex')).toBe('-1');
});

test('サイドバーなし（toc が空）：nav・目次のボタン・背景・スキップ・html の class・main の id が、ない（本文だけ：従来の形）', () => {
  const d = build([]);
  expect(d.querySelector('nav, #rk-toc-toggle, .rk-backdrop, .rk-skip')).toBeNull();
  expect(d.documentElement.className).toBe('');
  expect(d.querySelector('main')?.hasAttribute('id')).toBe(false);
  expect(d.querySelector('main')?.hasAttribute('tabindex')).toBe(false);
  expect([...d.body.children].map((e) => e.id || e.tagName)).toEqual(['rk-theme', 'rk-md-btn', 'MAIN', 'rk-md']);
});

test('見出しの文字・題は、エスケープされる（textContent）：タグの文字が、要素・属性にならない。検査も通る', () => {
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>"\'&';
  const d = build(
    [
      { id: 'h-2', text: evil, level: 0 },
      { id: 'h-3', text: 'b', level: 0 },
    ],
    evil,
  );
  const html = serialize(d);
  expect(html).not.toContain('<img src=x');
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  const re = new DOMParser().parseFromString(html, 'text/html');
  expect(re.querySelector('.rk-toc-a')?.textContent).toBe(evil);
  expect(re.querySelector('.rk-toc-title')?.textContent).toBe(evil);
  expect(re.querySelectorAll('img, script').length).toBe(1); // ホストのスクリプト 1 つだけ（文字の中の <script> は、文字）
  expect(re.querySelector('script')?.parentElement).toBe(re.head);
});

test('CSS：広い窓（WIDE_MIN）は左に固定・本文は右・閉じたら本文が中央。狭い窓＋スクリプトありは、閉じたドロワー。スクリプトなしは、本文の上に静的。強調は、太字＋左の線。印刷で隠す。見出しの scroll-margin・なめらかな移動は、動きを減らす設定のとき以外', () => {
  expect(TOC_CSS).toContain(`@media (min-width:${WIDE_MIN}px){.rk-has-toc .rk-toc{position:fixed;`);
  expect(TOC_CSS).toContain('.rk-has-toc main{margin-left:272px}');
  expect(TOC_CSS).toContain('.rk-has-toc.rk-toc-closed main{margin-left:0}');
  expect(TOC_CSS).toContain(`@media not all and (min-width:${WIDE_MIN}px){.rk-js .rk-toc{position:fixed;`);
  expect(TOC_CSS).toMatch(/\.rk-js \.rk-toc\{[^}]*transform:translateX\(-102%\);visibility:hidden\}/);
  expect(TOC_CSS).toMatch(/\.rk-toc\{max-width:720px;margin:0 auto 24px;[^}]*max-height:40vh;overflow:auto/); // スクリプトなし：箱
  expect(TOC_CSS).toMatch(/\.rk-toc-a\[aria-current=location\]\{[^}]*font-weight:600/);
  expect(TOC_CSS).toMatch(/\.rk-toc-a\[aria-current=location\]\{border-left-color:var\(--accent\)/);
  expect(TOC_CSS).toContain('@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}');
  expect(TOC_CSS).toContain('#article :is(h1,h2,h3){scroll-margin-top:64px}');
  expect(TOC_CSS).toMatch(/@media print\{\.rk-tocbtn,\.rk-toc,\.rk-backdrop,\.rk-skip\{display:none!important\}/);
  expect(TOC_CSS).toContain('.rk-toc-a:focus-visible{outline:2px solid var(--accent)');
  expect(TOC_CSS).toMatch(/\.rk-tocbtn\{[^}]*width:36px;height:36px/);
});

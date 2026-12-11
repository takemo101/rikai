// @vitest-environment jsdom
// スライドのあるページ（`hasDeck`）の書き出し（F73・SL5）：実行部（`STANDALONE_DECK_SCRIPT`）・CSS（`STANDALONE_DECK_STYLE`）・操作帯（`#rk-deck-bar`）と、その検査（`auditStandaloneExport` の deck）。
// **deck でないページの書き出しは、1 バイトも変わらない**（作り物の資料の書き出しの sha256：このファイルを足す前の実装で求めた値）。実行部は、jsdom で動かして、◀ ▶・段階・縦に並べる・端・キーボードを持たないこと・`data-no-deck` で動かないことを確かめる。
// 実際の Chrome（`file://`・スワイプ・印刷・外へ出られない）は `e2e/slide-export.spec.ts`。
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { describe, expect, test } from 'vitest';
import { serialize } from '../../../src/web/doc/export/exportCommon';
import { exportStandaloneHtml } from '../../../src/web/doc/export/exportPage';
import {
  auditStandaloneExport,
  buildStandaloneDocument,
  DECK_BAR_ID,
  STANDALONE_DECK_STYLE,
} from '../../../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_DECK_SCRIPT } from '../../../src/web/doc/export/exportStandaloneScript';
import type { View } from '../../../src/web/lib/view';

const PARTS = { title: 'ページ名', generator: 'rikai 0.0.0' };
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

const FOLLOW =
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>作り物</title><style>body{background:var(--color-bg);color:var(--color-ink)}</style></head><body><h1 id="top">題</h1><p>本文</p><script>window.__x=1</script></body></html>';
const PLAIN =
  '<!doctype html><html><head><title>t</title><style>body{background:#fff;color:#111}section{height:100vh}</style></head><body><section class="slide" id="s1">1</section><section class="slide" id="s2">2</section></body></html>';
const FRAG = '<h1>断片</h1><section class="slide">a</section><section class="slide">b</section>';
const DECK = `<!doctype html><html><head><meta charset="utf-8"><title>d</title><style>body{background:var(--color-bg)}</style></head><body><main>
<section class="slide" id="a"><h2>一</h2><p data-step="1">段 1</p><p data-step="2" data-anim="zoom">段 2</p></section>
<section class="slide" id="b"><h2>二</h2></section>
<section class="slide" id="c"><h2>三</h2><aside class="notes">解説</aside></section>
</main></body></html>`;

const build = (src: string, follows: boolean, deck?: boolean): string =>
  serialize(buildStandaloneDocument(src, { ...PARTS, follows, ...(deck === undefined ? {} : { deck }) }));

describe('deck でない書き出しは、1 バイトも変わらない（ゴールデン）', () => {
  test('作り物の 4 つ（スライドのあるソースでも、`deck` を渡さなければ同じ）', () => {
    expect(sha(build(FOLLOW, true))).toBe('0aa5fc14ad857d15aef249ea766600f63e9f612ebbef8dbc9a6da66c8ea53a5a');
    expect(sha(build(PLAIN, false))).toBe('24b7e2b4dcd214dc2c1728465d63c953d93061e13d26b28325d9f9d89bb0c545');
    expect(sha(build(FRAG, false))).toBe('a945a92b257280fbe1462adb569ab623cadd11ac45ff97fd12ff999be0714db4');
    expect(sha(build(FRAG, true))).toBe('c404219730b46acdd8b912b70cd581ce3df99f6149ebd17ac98229445596f251');
    expect(build(FOLLOW, true, false)).toBe(build(FOLLOW, true));
  });

  test('`exportStandaloneHtml`：規約のないページ（スライド 1 枚・`data-no-deck`）には、実行部も操作帯も入らない。2 枚以上なら入る', async () => {
    const view = { slug: 's', page: 'p', pages: { p: { title: 'T' } } } as unknown as View;
    const one =
      '<!doctype html><html><head><title>x</title></head><body><section class="slide">1</section></body></html>';
    const noDeck = DECK.replace('<body>', '<body data-no-deck>');
    for (const src of [one, noDeck]) {
      const html = await exportStandaloneHtml(view, src).blob.text();
      expect(html).not.toContain(DECK_BAR_ID);
      expect(html).not.toContain('rk-deck');
    }
    const html = await exportStandaloneHtml(view, DECK).blob.text();
    expect(html).toContain(`id="${DECK_BAR_ID}"`);
    expect(html).toContain('<style id="rk-deck">');
  });
});

describe('deck の書き出し：組み立てと検査', () => {
  for (const follows of [true, false]) {
    test(`組み立て（follows=${follows}）：外観の組の次に、<style id="rk-deck">・属性なしの <script>。操作帯は <body> の最後（外観のボタンがあれば、その手前）。検査が通る`, () => {
      const html = build(DECK, follows, true);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const kids = [...doc.head.children];
      const at = follows ? 4 : 2;
      expect(kids[at]?.tagName).toBe('STYLE');
      expect(kids[at]?.id).toBe('rk-deck');
      expect(kids[at]?.textContent).toBe(STANDALONE_DECK_STYLE);
      expect(kids[at + 1]?.tagName).toBe('SCRIPT');
      expect(kids[at + 1]?.textContent).toBe(STANDALONE_DECK_SCRIPT);
      expect(kids[at + 1]?.attributes.length).toBe(0);
      const last = doc.body.lastElementChild;
      expect(follows ? last?.id : last?.id).toBe(follows ? 'rk-theme' : DECK_BAR_ID);
      if (follows) expect(last?.previousElementSibling?.id).toBe(DECK_BAR_ID);
      expect(auditStandaloneExport(html, follows, true)).toEqual([]);
      // deck でないと言えば、deck の部品があるので、拒む
      expect(auditStandaloneExport(html, follows, false)).not.toEqual([]);
      // deck なのに、部品がない書き出しも拒む
      expect(auditStandaloneExport(build(DECK, follows), follows, true)).not.toEqual([]);
    });
  }

  test('改変を拒む：実行部の 1 字・追加の <script>（同じ文字の 2 つ目）・style の改変・操作帯の改変・欠け・位置', () => {
    const html = build(DECK, true, true);
    const bad = (mutate: (h: string) => string, label: string): void =>
      expect(auditStandaloneExport(mutate(html), true, true), label).not.toEqual([]);
    bad((h) => h.replace(STANDALONE_DECK_SCRIPT, `${STANDALONE_DECK_SCRIPT};fetch('http://x')`), '実行部に足す');
    bad((h) => h.replace(`'use strict';`, `'use strict';\n  var z = 1;`), '実行部の 1 か所');
    bad(
      (h) => h.replace('</head>', `<script>${STANDALONE_DECK_SCRIPT}</script></head>`),
      '同じ文字の <script> を、もう 1 つ',
    );
    bad((h) => {
      const tag = `<script>${STANDALONE_DECK_SCRIPT}</script>`;
      return h.replace(tag, '').replace('</body>', `${tag}</body>`);
    }, '実行部が、定数のまま、別の位置（body の最後）にある');
    bad((h) => {
      const tag = `<script>${STANDALONE_DECK_SCRIPT}</script>`;
      // 位置にあるスクリプトは別物・定数と同じ文字のものは、別の所に 1 つだけ（数だけでは、見抜けない）
      return h.replace(tag, '<script>alert(1)</script>').replace('</head>', `${tag}</head>`);
    }, '位置のスクリプトが別物（定数と同じものは、別の所に 1 つ）');
    bad((h) => h.replace(STANDALONE_DECK_STYLE, `${STANDALONE_DECK_STYLE}body{display:none}`), 'style の改変');
    bad((h) => h.replace('<style id="rk-deck">', '<style id="rk-deck" media="print">'), 'style の属性');
    bad((h) => h.replace('次へ ▶', '次へ ▷'), '操作帯の改変');
    bad((h) => h.replace(/<div id="rk-deck-bar"[\s\S]*?<\/div>/, ''), '操作帯の欠け');
    bad((h) => h.replace('id="rk-deck-count"', 'id="rk-deck-count" onclick="x()"'), '操作帯に属性');
  });

  test('検査は、資料自身の <script>・CSS を見ない（資料のもの）。ただし <base>・<link>・<script src> は、拒む', () => {
    const html = build(DECK.replace('<main>', '<main><script>window.mine=1</script>'), true, true);
    expect(auditStandaloneExport(html, true, true)).toEqual([]);
    expect(auditStandaloneExport(html.replace('</head>', '<script>alert(1)</script></head>'), true, true)).toEqual([]);
    const withBase = html.replace('<head>', '<head><base href="http://x/">');
    // `<base>` は、組み立てが除く：検査は、除かれていない書き出しを拒む
    expect(auditStandaloneExport(withBase, true, true)).not.toEqual([]);
  });

  test('CSS：外部の読み込みを持たない（@import・url(・http）。印刷は 1920×1080・1 ページ 1 スライド・全部の段階・操作帯と解説を出さない。動きは prefers-reduced-motion で止める', () => {
    expect(STANDALONE_DECK_STYLE).not.toMatch(/@import|url\(|https?:|expression/i);
    expect(STANDALONE_DECK_STYLE).toContain('@page{size:1920px 1080px;margin:0}');
    expect(STANDALONE_DECK_STYLE).toContain('break-after:page');
    expect(STANDALONE_DECK_STYLE).toMatch(/\[data-rk-hide\]\{opacity:1!important;visibility:visible!important\}/);
    expect(STANDALONE_DECK_STYLE).toMatch(
      /@media print\{[\s\S]*#rk-deck-bar,#rk-theme,html\[data-rk-deck\] aside\.notes\{display:none!important\}/,
    );
    expect(STANDALONE_DECK_STYLE).toContain('@media (prefers-reduced-motion:reduce)');
    expect(STANDALONE_DECK_SCRIPT).not.toMatch(
      /\beval\b|fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|keydown|keyup|keypress|\bnew Function/,
    );
  });
});

describe('実行部（jsdom で動かす）', () => {
  async function run(src: string): Promise<{ win: Window & typeof globalThis; doc: Document }> {
    const html = build(src, false, true);
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
    await new Promise<void>((r) => dom.window.addEventListener('load', () => r()));
    return { win: dom.window as unknown as Window & typeof globalThis, doc: dom.window.document };
  }
  const cur = (doc: Document): string => doc.querySelector('section.slide[data-rk-cur]')?.id ?? '';
  const click = (doc: Document, id: string): void => (doc.getElementById(id) as HTMLElement).click();
  const hidden = (doc: Document): string[] =>
    [...doc.querySelectorAll('[data-rk-hide]')].map((e) => e.textContent ?? '');

  test('動くと `data-rk-deck`・最初のスライドだけ `data-rk-cur`・最初の段階だけ出ている。「1 / 3（段階 1/2）」。◀ は押せない', async () => {
    const { doc } = await run(DECK);
    expect(doc.documentElement.hasAttribute('data-rk-deck')).toBe(true);
    expect(doc.querySelectorAll('[data-rk-cur]')).toHaveLength(1);
    expect(cur(doc)).toBe('a');
    expect(hidden(doc)).toEqual(['段 2']);
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3（段階 1/2）');
    expect((doc.getElementById('rk-deck-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((doc.getElementById('rk-deck-next') as HTMLButtonElement).disabled).toBe(false);
  });

  test('▶：段階を先に進め、出し終えたら次のスライドへ。最後で押せない。◀：段階を戻し、前のスライドへ（出し終えた状態）', async () => {
    const { doc } = await run(DECK);
    click(doc, 'rk-deck-next');
    expect(cur(doc)).toBe('a');
    expect(hidden(doc)).toEqual([]);
    expect(doc.querySelector('[data-step="2"]')?.getAttribute('data-rk-in')).toBe('zoom'); // 新しく出た部品だけ、入場の動き
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3（段階 2/2）');
    click(doc, 'rk-deck-next');
    expect(cur(doc)).toBe('b');
    click(doc, 'rk-deck-next');
    expect(cur(doc)).toBe('c');
    expect((doc.getElementById('rk-deck-next') as HTMLButtonElement).disabled).toBe(true);
    click(doc, 'rk-deck-next'); // 端：何も起きない
    expect(cur(doc)).toBe('c');
    click(doc, 'rk-deck-prev');
    click(doc, 'rk-deck-prev');
    expect(cur(doc)).toBe('a');
    expect(hidden(doc)).toEqual([]); // 戻ると、出し終えた状態
    click(doc, 'rk-deck-prev'); // 段階 2 → 1
    expect(hidden(doc)).toEqual(['段 2']);
    expect((doc.getElementById('rk-deck-prev') as HTMLButtonElement).disabled).toBe(true);
  });

  test('「全部を縦に並べる」：`data-rk-all`・現在の印なし・すべての段階が見える。もう一度で、1 枚表示へ戻る', async () => {
    const { doc } = await run(DECK);
    click(doc, 'rk-deck-all');
    expect(doc.documentElement.hasAttribute('data-rk-all')).toBe(true);
    expect(doc.querySelectorAll('[data-rk-cur]')).toHaveLength(0);
    expect(hidden(doc)).toEqual([]);
    expect(doc.getElementById('rk-deck-all')?.getAttribute('aria-pressed')).toBe('true');
    click(doc, 'rk-deck-all');
    expect(doc.documentElement.hasAttribute('data-rk-all')).toBe(false);
    expect(cur(doc)).toBe('a');
    expect(hidden(doc)).toEqual(['段 2']);
  });

  test('キーボードのショートカットを持たない：矢印キー・Space・PageDown では、動かない', async () => {
    const { doc, win } = await run(DECK);
    for (const key of ['ArrowRight', 'ArrowLeft', ' ', 'PageDown', 'n', 'p']) {
      doc.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true }));
      doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true }));
    }
    expect(cur(doc)).toBe('a');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3（段階 1/2）');
  });

  test('`data-no-deck`・スライド 1 枚：動かない（`data-rk-deck` が付かない：資料のまま縦に並ぶ）', async () => {
    const noDeck = await run(DECK.replace('<body>', '<body data-no-deck>'));
    expect(noDeck.doc.documentElement.hasAttribute('data-rk-deck')).toBe(false);
    expect(noDeck.doc.querySelectorAll('[data-rk-cur]')).toHaveLength(0);
  });

  test('入れ子の section.slide は外側だけ。200 枚を超える分は、数えない', async () => {
    const nested = await run(
      '<body><section class="slide" id="o1"><section class="slide" id="in">内</section></section><section class="slide" id="o2">2</section></body>',
    );
    click(nested.doc, 'rk-deck-next');
    expect(cur(nested.doc)).toBe('o2');
    expect(nested.doc.getElementById('rk-deck-count')?.textContent).toBe('2 / 2');
    const many = await run(
      `<body>${Array.from({ length: 205 }, (_, i) => `<section class="slide">${i}</section>`).join('')}</body>`,
    );
    expect(many.doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 200');
  });
});

// @vitest-environment jsdom
// スライドのあるページ（`hasDeck`）の書き出し（F73・SL5）：実行部（`STANDALONE_DECK_SCRIPT`）・CSS（`STANDALONE_DECK_STYLE`）・操作帯（`#rk-deck-bar`）と、その検査（`auditStandaloneExport` の deck）。
// **deck でないページの書き出しは、1 バイトも変わらない**（作り物の資料の書き出しの sha256：このファイルを足す前の実装で求めた値）。実行部は、jsdom で動かして、◀ ▶・縦に並べる（読み物：見出し行・解説を、カードの外へ移す・元に戻す・スクロールの追従）・端・矢印キー（1 枚ずつだけ）・`data-no-deck` で動かないことを確かめる。スライドは静止した 1 枚の絵：段階・動きはない（資料に `data-step`・`data-anim` が残っていても、ただの属性：最初から全部が見える）。
// 実際の Chrome（`file://`・スワイプ・印刷・外へ出られない）は `e2e/slide-export.spec.ts`。
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { describe, expect, test } from 'vitest';
import { RICH_DECK, RICH_N } from '../../../e2e/slide-export-samples';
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
// 資料に残っている `data-step`・`data-anim` は、ただの属性（無視される）：書き出しは、最初から全部を出し、◀ ▶ は次のスライドへ進む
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

  test('`exportStandaloneHtml`：複雑な 18 枚・2 枚だけ・解説がない・資料に残った `data-anim`（無視される属性）・`data-no-deck`・断片でも、検査が通る（deck の部品は 1 組だけ・`data-no-deck` は入らない）', async () => {
    const view = { slug: 's', page: 'p', pages: { p: { title: 'T' } } } as unknown as View;
    const two =
      '<!doctype html><html><head><title>x</title></head><body><section class="slide">1</section><section class="slide">2</section></body></html>';
    const anim = DECK.replace('data-step="2" data-anim="zoom"', 'data-step="2" data-anim="blur-in"').replace(
      '<p data-step="1">',
      '<p data-step="1" data-anim="nope">',
    );
    const frag = '<h1>断片</h1><section class="slide">a</section><section class="slide">b</section>';
    for (const [label, src, expected] of [
      ['18 枚', RICH_DECK, true],
      ['2 枚だけ', two, true],
      ['data-anim', anim, true],
      ['断片', frag, true],
      ['data-no-deck', DECK.replace('<body>', '<body data-no-deck>'), false],
    ] as const) {
      const html = await exportStandaloneHtml(view, src).blob.text();
      expect(html.includes('<style id="rk-deck">'), label).toBe(expected);
      expect(html.split(`<script>${STANDALONE_DECK_SCRIPT}</script>`).length - 1, label).toBe(expected ? 1 : 0);
    }
    expect((RICH_DECK.match(/<section class="slide/g) ?? []).length).toBe(RICH_N);
  });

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

  test('CSS：外部の読み込みを持たない（@import・url(・http）。印刷は 1920×1080・1 ページ 1 スライド・操作帯と解説を出さない・アニメーションを止める。段階・動き（`data-step`・`data-rk-hide`・`data-rk-in`・`@keyframes`・`prefers-reduced-motion`）は持たない', () => {
    expect(STANDALONE_DECK_STYLE).not.toMatch(/@import|url\(|https?:|expression/i);
    expect(STANDALONE_DECK_STYLE).toContain('@page{size:1920px 1080px;margin:0}');
    expect(STANDALONE_DECK_STYLE).toContain('break-after:page');
    expect(STANDALONE_DECK_STYLE).toMatch(
      /@media print\{[\s\S]*#rk-deck-bar,#rk-theme,html\[data-rk-deck\] aside\.notes\{display:none!important\}/,
    );
    expect(STANDALONE_DECK_STYLE).toContain('animation:none!important;transition:none!important'); // 印刷：資料自身の動きも止める
    for (const gone of [
      'data-step',
      'data-anim',
      'data-no-anim',
      'data-rk-hide',
      'data-rk-in',
      'data-rk-tr',
      '@keyframes',
      'prefers-reduced-motion',
    ]) {
      expect(STANDALONE_DECK_STYLE, gone).not.toContain(gone);
      expect(STANDALONE_DECK_SCRIPT, gone).not.toContain(gone);
    }
    expect(STANDALONE_DECK_SCRIPT).not.toMatch(
      /\beval\b|fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|keyup|keypress|\bnew Function/,
    );
    // ES5（アロー関数・let・const・テンプレート・スプレッドを使わない）
    expect(STANDALONE_DECK_SCRIPT).not.toMatch(/=>|\blet\b|\bconst\b|`|\.\.\.|\bclass\b/);
    // キーは、← → だけ
    expect([...STANDALONE_DECK_SCRIPT.matchAll(/'(Arrow\w+|PageDown|PageUp|Home|End)'/g)].map((m) => m[1])).toEqual([
      'ArrowRight',
      'ArrowLeft',
      'ArrowRight',
    ]);
  });

  test('CSS：縦に並べる（読み物）：カード（16:9・最大幅・overflow:hidden・枠・影）・解説は独立の枠・印刷で見出し行を出さない。1 枚表示は、資料自身の zoom を打ち消す', () => {
    const css = STANDALONE_DECK_STYLE;
    expect(css).toMatch(
      /html\[data-rk-all\] section\.slide\{[^}]*zoom:var\(--rk-kw,1\)!important[^}]*overflow:hidden!important/,
    );
    expect(css).toMatch(/html\[data-rk-all\] section\.slide\{[^}]*box-shadow:/);
    expect(css).toMatch(/section\.slide\[data-rk-cur\]\{[^}]*zoom:1!important/);
    expect(css).toContain('html[data-rk-all] aside.notes[data-rk-note]{');
    expect(css).toContain('解説（AI の補足）');
    expect(css).toMatch(/aside\.notes\[data-rk-note\]\{[^}]*font:400 16px\/1\.8/);
    expect(css).toMatch(/max-width:72ch/);
    expect(css).toMatch(/@media print\{[\s\S]*html\[data-rk-deck\] \[data-rk-head\]\{display:none!important\}/);
    // 画面の規則（@media screen）の中だけ：印刷には効かない
    const screen = css.slice(0, css.indexOf('#rk-deck-bar{'));
    expect(screen.startsWith('@media screen{')).toBe(true);
    expect(screen).toContain('[data-rk-head]');
    expect(css.slice(css.indexOf('@media print'))).not.toContain('--rk-kw');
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
  const rkAttrs = (doc: Document): number => doc.querySelectorAll('[data-rk-hide],[data-rk-in],[data-rk-tr]').length;

  test('動くと `data-rk-deck`・最初のスライドだけ `data-rk-cur`。資料に `data-step`・`data-anim` が残っていても、最初から全部が見える（段階も動きもない）。「1 / 3」。◀ は押せない', async () => {
    const { doc } = await run(DECK);
    expect(doc.documentElement.hasAttribute('data-rk-deck')).toBe(true);
    expect(doc.querySelectorAll('[data-rk-cur]')).toHaveLength(1);
    expect(cur(doc)).toBe('a');
    expect(rkAttrs(doc)).toBe(0);
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
    expect((doc.getElementById('rk-deck-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((doc.getElementById('rk-deck-next') as HTMLButtonElement).disabled).toBe(false);
  });

  test('▶：次のスライドへ（`data-step` のある 1 枚目でも止まらない）。最後で押せない。◀：前のスライドへ。資料の属性には、触れない', async () => {
    const { doc } = await run(DECK);
    const attrs = (): string[] => [...(doc.querySelector('[data-step="2"]')?.getAttributeNames() ?? [])].sort();
    const before = attrs();
    expect(before).toEqual(['data-anim', 'data-step']);
    click(doc, 'rk-deck-next');
    expect(cur(doc)).toBe('b');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('2 / 3');
    click(doc, 'rk-deck-next');
    expect(cur(doc)).toBe('c');
    expect((doc.getElementById('rk-deck-next') as HTMLButtonElement).disabled).toBe(true);
    click(doc, 'rk-deck-next'); // 端：何も起きない
    expect(cur(doc)).toBe('c');
    click(doc, 'rk-deck-prev');
    click(doc, 'rk-deck-prev');
    expect(cur(doc)).toBe('a');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
    expect((doc.getElementById('rk-deck-prev') as HTMLButtonElement).disabled).toBe(true);
    expect(rkAttrs(doc)).toBe(0); // 入場の動き・隠しの印は、付かない
    expect(attrs()).toEqual(before);
  });

  test('「全部を縦に並べる」：`data-rk-all`・現在の印なし。もう一度で、1 枚表示へ戻る', async () => {
    const { doc } = await run(DECK);
    click(doc, 'rk-deck-all');
    expect(doc.documentElement.hasAttribute('data-rk-all')).toBe(true);
    expect(doc.querySelectorAll('[data-rk-cur]')).toHaveLength(0);
    expect(rkAttrs(doc)).toBe(0);
    expect(doc.getElementById('rk-deck-all')?.getAttribute('aria-pressed')).toBe('true');
    click(doc, 'rk-deck-all');
    expect(doc.documentElement.hasAttribute('data-rk-all')).toBe(false);
    expect(cur(doc)).toBe('a');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
  });

  test('矢印キー：1 枚ずつの表示では ← → が ◀ ▶ と同じ。Space・PageDown・↑ ↓・n・p などでは動かない', async () => {
    const { doc, win } = await run(DECK);
    const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = doc.body): KeyboardEvent => {
      const e = new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(e);
      return e;
    };
    for (const k of [' ', 'PageDown', 'PageUp', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'n', 'p']) key(k);
    expect(cur(doc)).toBe('a');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
    expect(key('ArrowRight').defaultPrevented).toBe(true);
    expect(cur(doc)).toBe('b');
    key('ArrowRight');
    expect(cur(doc)).toBe('c');
    key('ArrowRight'); // 端
    expect(cur(doc)).toBe('c');
    key('ArrowLeft');
    expect(cur(doc)).toBe('b');
    key('ArrowLeft');
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
  });

  test('矢印キーを無視する：修飾キーつき・IME 中・入力欄・選択・contenteditable・video。縦に並べているときも、何もしない', async () => {
    const { doc, win } = await run(
      DECK.replace(
        '</main>',
        '<input id="q"><textarea id="ta"></textarea><select id="sel"><option>x</option></select><div id="ce" contenteditable="true"><b id="in">中</b></div><video id="v"></video></main>',
      ),
    );
    const press = (init: KeyboardEventInit, target: EventTarget = doc.body): boolean => {
      const e = new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    for (const init of [
      { shiftKey: true },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { isComposing: true },
      { keyCode: 229 },
    ])
      expect(press(init), JSON.stringify(init)).toBe(false);
    for (const id of ['q', 'ta', 'sel', 'ce', 'in', 'v'])
      expect(press({}, doc.getElementById(id) as Element), id).toBe(false);
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
    click(doc, 'rk-deck-all');
    expect(press({})).toBe(false);
    expect(doc.getElementById('rk-deck-count')?.textContent).toBe('1 / 3');
  });

  test('縦に並べる（読み物）：見出し行を、各カードの直前に・解説を、カードの直後に移す（元の位置に目印）。もう一度で、スライドの HTML が、1 文字も違わず戻る', async () => {
    const { doc } = await run(DECK);
    const html = (): string => [...doc.querySelectorAll('section.slide')].map((e) => e.outerHTML).join('');
    const body = (): string => doc.querySelector('main')?.innerHTML ?? '';
    const before = html();
    const mainBefore = body();
    click(doc, 'rk-deck-all');
    const heads = [...doc.querySelectorAll('[data-rk-head]')];
    expect(heads.map((h) => h.querySelector('b')?.textContent)).toEqual(['1 / 3', '2 / 3', '3 / 3']);
    expect(heads.map((h) => h.querySelector('span')?.textContent)).toEqual(['一', '二', '三']); // 題：data-title がなければ、見出し
    for (const [i, id] of ['a', 'b', 'c'].entries())
      expect(doc.getElementById(id)?.previousElementSibling).toBe(heads[i]);
    const note = doc.querySelector('aside.notes');
    expect(note?.hasAttribute('data-rk-note')).toBe(true);
    expect(note?.previousElementSibling?.id).toBe('c'); // カードの直後
    expect(doc.querySelectorAll('section.slide aside.notes')).toHaveLength(0);
    expect(doc.getElementById('rk-deck-all')?.textContent).toBe('1 枚ずつ見る');
    expect(doc.getElementById('rk-deck-all')?.getAttribute('aria-pressed')).toBe('true');
    expect(doc.getElementById('rk-deck-count')?.getAttribute('aria-live')).toBe('off');
    click(doc, 'rk-deck-all');
    expect(doc.querySelectorAll('[data-rk-head]')).toHaveLength(0);
    expect(doc.querySelectorAll('[data-rk-note]')).toHaveLength(0);
    expect(html()).toBe(before); // 解説は、元のスライドの中・属性も、同じ
    expect(body()).toBe(mainBefore);
    expect(doc.querySelector('section.slide aside.notes')).not.toBeNull();
    expect(doc.getElementById('rk-deck-all')?.textContent).toBe('全部を縦に並べる');
    expect(doc.getElementById('rk-deck-all')?.getAttribute('aria-pressed')).toBe('false');
    expect(doc.getElementById('rk-deck-count')?.getAttribute('aria-live')).toBe('polite');
    expect([...(doc.querySelector('main')?.childNodes ?? [])].some((n) => n.nodeType === 8)).toBe(false); // 目印のコメントは、残らない
  });

  test('縦に並べる：見出し行の「1 枚で見る」で、そのスライドを 1 枚ずつ表示。◀ ▶ は、前／次のスライドへスクロールし、「n / N」は、読む線にある見出し行で決まる', async () => {
    const { doc, win } = await run(DECK);
    click(doc, 'rk-deck-all');
    const count = (): string => doc.getElementById('rk-deck-count')?.textContent ?? '';
    expect(count()).toBe('1 / 3');
    const prevBtn = doc.getElementById('rk-deck-prev') as HTMLButtonElement;
    const nextBtn = doc.getElementById('rk-deck-next') as HTMLButtonElement;
    expect([prevBtn.disabled, nextBtn.disabled]).toEqual([true, false]);
    click(doc, 'rk-deck-next');
    expect(count()).toBe('2 / 3');
    click(doc, 'rk-deck-next');
    expect([count(), nextBtn.disabled]).toEqual(['3 / 3', true]);
    click(doc, 'rk-deck-next'); // 端
    expect(count()).toBe('3 / 3');
    click(doc, 'rk-deck-prev');
    expect(count()).toBe('2 / 3');
    // スクロール：見出し行の位置（jsdom には、配置がない：作り物の位置）。読む線（窓の高さの 4 割）より上にある、最後の見出し行
    const heads = [...doc.querySelectorAll<HTMLElement>('[data-rk-head]')];
    const tops = [-900, 100, 700];
    heads.forEach((h, i) => {
      h.getBoundingClientRect = () => ({ top: tops[i] }) as DOMRect;
    });
    Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 5000, configurable: true });
    Object.defineProperty(win, 'pageYOffset', { value: 300, configurable: true });
    win.dispatchEvent(new win.Event('scroll'));
    await new Promise((r) => win.requestAnimationFrame(() => r(null)));
    expect(count()).toBe('2 / 3');
    tops.splice(0, 3, -2000, -900, 100);
    Object.defineProperty(win, 'pageYOffset', { value: 900, configurable: true });
    win.dispatchEvent(new win.Event('scroll'));
    await new Promise((r) => win.requestAnimationFrame(() => r(null)));
    expect(count()).toBe('3 / 3');
    // 「1 枚で見る」
    (heads[1] as HTMLElement).querySelector('button')?.click();
    expect(doc.documentElement.hasAttribute('data-rk-all')).toBe(false);
    expect(cur(doc)).toBe('b');
    expect(count()).toBe('2 / 3');
    click(doc, 'rk-deck-all');
    doc.querySelector('[data-rk-head] button')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    expect(cur(doc)).toBe('a');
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

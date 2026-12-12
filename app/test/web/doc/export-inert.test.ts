// @vitest-environment jsdom
// 「PDF で保存」（F76）が印刷する文書は、**資料の JavaScript を、1 つも含まない**（印刷の枠は `allow-modals` つき：資料の JS を動かさない）：資料由来の `<script>`（`type`・`id` が何でも）・イベントハンドラ属性（`on*`）・
// `javascript:`／`data:text/html` の URL・枠（`iframe`・`object`・`embed`…）・`noscript`／`template` を取り除く。残してよいのは、**こちらが入れる実行部だけ**（書き出しの deck の実行部・外観のスクリプト：内容の完全一致・属性なし）。
// 取り除いたあとの文字列を、もう一度解釈して検査する（`activeContentProblems`：見つかれば `ExportError`＝印刷しない）。印刷の枠でできないこと自体は `e2e/slide-pdf.spec.ts`（実際の Chrome）。
import { describe, expect, test } from 'vitest';
import { ExportError } from '../../../src/web/doc/export/exportCommon';
import { exportPdfDocument } from '../../../src/web/doc/export/exportPdf';
import { auditStandaloneExport } from '../../../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_DECK_SCRIPT, STANDALONE_HOST_SCRIPT } from '../../../src/web/doc/export/exportStandaloneScript';
import { activeContentProblems, stripActiveContent } from '../../../src/web/doc/export/printInert';
import type { View } from '../../../src/web/lib/view';

const view = { slug: 't', page: 'p', version: 1, pages: { p: { title: 'T', kind: 'html' } } } as unknown as View;
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

const EVIL = `<!doctype html><html lang="ja" onload="window.__x=1"><head><meta charset="utf-8"><title>敵</title>
<script id="rk-deck">window.__x=2</script>
<script id="rk-deck-script">window.__x=3</script>
<script type="application/json" id="data">{"a":1}</script>
<script type="module">window.__x=4</script>
<script type="importmap">{"imports":{}}</script>
<script type="text/template"><p>t</p></script>
<script src="https://evil.example/x.js"></script>
<meta http-equiv="refresh" content="0;url=http://evil.example/">
<base href="http://evil.example/">
<link rel="prefetch" href="http://evil.example/">
<style>body{margin:0}</style></head>
<body onload="window.__x=5" onpageshow="1">
<section class="slide" id="a" onclick="alert(1)" onmouseover="alert(2)" ONFOCUS="alert(3)">
 <h2 onclick="x()">一</h2>
 <a href="javascript:alert(1)">1</a>
 <a href=" JaVa&#x09;Script:alert(1)">2</a>
 <a href="vbscript:x">3</a>
 <a href="data:text/html,<script>alert(1)</script>">4</a>
 <a href="data:application/xhtml+xml;base64,AAAA">5</a>
 <a href="https://example.com/ok">ふつうのリンク</a>
 <a href="x" ping="http://evil.example/ping">p</a>
 <iframe src="/api/topics"></iframe><iframe srcdoc="<script>parent.__x=1</script>"></iframe>
 <object data="x"></object><embed src="x"><applet code="x"></applet>
 <form action="http://evil.example/submit" method="post"><button formaction="javascript:alert(1)">送る</button></form>
 <svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><a xlink:href="javascript:alert(1)"><text>t</text></a>
  <set attributeName="href" to="javascript:alert(1)"/><animate attributeName="href" values="javascript:alert(1)"/>
  <foreignObject><div onclick="alert(1)"><script>alert(2)</script>中</div></foreignObject></svg>
 <noscript><p title="</noscript><img src=x onerror=alert(1)>">x</p></noscript>
 <template><script>alert(1)</script></template>
 <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" alt="図" onerror="alert(1)">
 <p>本文は、残る。</p>
</section>
<section class="slide" id="b"><p>二</p></section>
</body></html>`;

const scriptsOf = (doc: Document): string[] => [...doc.querySelectorAll('script')].map((s) => s.textContent ?? '');
const attrNames = (doc: Document): string[] => [...doc.querySelectorAll('*')].flatMap((e) => e.getAttributeNames());

describe('exportPdfDocument：資料の JS を含まない', () => {
  const r = exportPdfDocument(view, EVIL);
  const doc = parse(r.html);

  test('スクリプトは、こちらの実行部（deck）だけ：資料の `<script>` は、`type`・`id`・`src`・SVG の中・`foreignObject` の中でも、1 つも残らない（`rk-deck` の `id` を名乗っても）', () => {
    expect(scriptsOf(doc)).toEqual([STANDALONE_DECK_SCRIPT]);
    const [s] = doc.querySelectorAll('script');
    expect(s?.attributes.length).toBe(0);
    expect(s?.parentElement?.tagName).toBe('HEAD');
    expect(doc.querySelectorAll('#rk-deck-script, script#data, script[type], script[src]')).toHaveLength(0);
    expect(r.html).not.toContain('window.__x');
    expect(r.html).not.toContain('evil.example');
  });

  test('イベントハンドラ属性（`on*`：大文字も・`html`・`body`・SVG にも）・`ping`・`action`・`formaction` は、残らない', () => {
    expect(attrNames(doc).filter((n) => /^on/i.test(n) || ['ping', 'action', 'formaction'].includes(n))).toEqual([]);
  });

  test('`javascript:`・`vbscript:`・`data:text/html`・`data:application/xhtml+xml` の URL は、残らない（空白・タブ・大文字小文字で隠したものも）。ふつうのリンクと、画像の `data:image/svg+xml` は、残る', () => {
    const urls = [...doc.querySelectorAll('[href],[src],[action],[formaction],[data]')].flatMap((e) =>
      ['href', 'src', 'action', 'formaction', 'data', 'xlink:href'].map((a) => e.getAttribute(a) ?? ''),
    );
    expect(
      urls.filter((u) => /^(javascript|vbscript|data:text\/html|data:application\/xhtml)/i.test(u.replace(/\s/g, ''))),
    ).toEqual([]);
    expect(doc.querySelector('a[href="https://example.com/ok"]')).not.toBeNull();
    expect(doc.querySelector('img[src^="data:image/svg+xml"]')).not.toBeNull();
    expect(r.html.toLowerCase()).not.toContain('javascript:');
  });

  test('枠・埋め込み・`base`・`link`・`meta refresh`・`noscript`・`template`・SVG の `set`／`animate`（`javascript:`）は、残らない', () => {
    expect(
      doc.querySelectorAll('iframe,frame,frameset,object,embed,applet,base,link,noscript,template,portal,fencedframe'),
    ).toHaveLength(0);
    expect(doc.querySelectorAll('meta[http-equiv]')).toHaveLength(1); // こちらが入れる CSP の `<meta>` だけ
    expect(doc.querySelector('meta[http-equiv]')?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
    expect(doc.querySelectorAll('set,animate')).toHaveLength(0);
    expect(r.html).not.toMatch(/onerror|onload|onclick/i);
  });

  test('スライドの内容（文字・見出し・ふつうのリンク・SVG の絵・`foreignObject` の文字）は、残る。数は、取り除いた「動かすもの」の数（> 0）', () => {
    expect(doc.querySelectorAll('section.slide')).toHaveLength(2);
    expect(doc.querySelector('h2')?.textContent).toBe('一');
    expect(doc.body.textContent).toContain('本文は、残る。');
    expect(doc.querySelector('svg text')?.textContent).toBe('t');
    expect(doc.querySelector('foreignObject div')?.textContent).toBe('中');
    expect(r.removed).toBeGreaterThanOrEqual(15);
  });

  test('書き出しの検査（`auditStandaloneExport`）にも通り、スクリプトの検査（`activeContentProblems`）は、空', () => {
    expect(auditStandaloneExport(r.html, false, true)).toEqual([]);
    expect(activeContentProblems(r.html)).toEqual([]);
  });
});

describe('資料にスクリプトがなければ、書き出しと同じ（取り除いたものは 0）', () => {
  test('`removed` は 0・スクリプトは、こちらの実行部だけ。外観に対応する資料は、外観のスクリプトも残る', () => {
    const plain =
      '<!doctype html><title>x</title><style>body{background:#123}</style><section class="slide">1</section><section class="slide">2</section>';
    const a = exportPdfDocument(view, plain);
    expect(a.removed).toBe(0);
    expect(scriptsOf(parse(a.html))).toEqual([STANDALONE_DECK_SCRIPT]);
    const follows = plain.replace('background:#123', 'background:var(--color-bg)');
    const b = exportPdfDocument(view, follows);
    expect(b.removed).toBe(0);
    expect(scriptsOf(parse(b.html))).toEqual([STANDALONE_HOST_SCRIPT, STANDALONE_DECK_SCRIPT]);
    expect(auditStandaloneExport(b.html, true, true)).toEqual([]);
  });

  test('こちらの実行部と同じ文字の `<script>` を、資料が持っていると、書き出しの検査が、重複を拒む（`ExportError`：書き出さない。「HTML を保存」と同じ）', () => {
    const dup = `<!doctype html><title>x</title><script>${STANDALONE_DECK_SCRIPT}</script><section class="slide">1</section><section class="slide">2</section>`;
    expect(() => exportPdfDocument(view, dup)).toThrow(ExportError);
  });
});

describe('解釈し直すと現れるもの（mXSS）は、書き出さない（失敗側に倒す）', () => {
  const payloads = [
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
    '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
    '<form><math><mtext></form><form><mglyph><svg><mtext><style><path id="</style><img onerror=alert(1) src>">',
  ];
  for (const [i, p] of payloads.entries()) {
    test(`ペイロード ${i + 1}：書き出さない（\`ExportError\`）か、出した文書に、実行できるものがない`, () => {
      const src = `<!doctype html><title>x</title><section class="slide">${p}</section><section class="slide">2</section>`;
      try {
        const { html } = exportPdfDocument(view, src);
        const doc = parse(html);
        expect(doc.querySelectorAll('[onerror],script:not(:first-of-type)')).toHaveLength(0);
        expect(activeContentProblems(html)).toEqual([]);
      } catch (e) {
        expect(e).toBeInstanceOf(ExportError);
      }
    });
  }
});

describe('stripActiveContent・activeContentProblems', () => {
  test('取り除いた数を返す（動かすもの：スクリプト・`on*`・`javascript:`）。こちらのスクリプト（内容が完全一致・属性なし・HTML の `<head>` の中）だけを残す', () => {
    const doc = parse(
      `<!doctype html><head><script>${STANDALONE_DECK_SCRIPT}</script><script id="a">x</script></head><body><p onclick="x" title="t">a</p><a href="javascript:1">l</a><iframe></iframe></body>`,
    );
    const keep = new Set([STANDALONE_DECK_SCRIPT]);
    expect(stripActiveContent(doc, keep)).toBe(3); // `<script id=a>`・`onclick`・`javascript:`（`iframe` は、数えない）
    expect(scriptsOf(doc)).toEqual([STANDALONE_DECK_SCRIPT]);
    expect(doc.querySelector('p')?.getAttribute('title')).toBe('t');
    expect(doc.querySelector('iframe')).toBeNull();
  });

  test('こちらと同じ文字でも、属性がある・`<body>` の中・SVG の中の `<script>` は、残さない', () => {
    const keep = new Set([STANDALONE_DECK_SCRIPT]);
    const doc = parse(
      `<!doctype html><head><script type="module">${STANDALONE_DECK_SCRIPT}</script></head><body><script>${STANDALONE_DECK_SCRIPT}</script><svg><script>${STANDALONE_DECK_SCRIPT}</script></svg></body>`,
    );
    stripActiveContent(doc, keep);
    expect(scriptsOf(doc)).toEqual([]);
  });

  test('検査：残っているスクリプト・`on*`・`javascript:`・枠・`noscript` を、見つける（こちらの実行部は、問題にしない）', () => {
    const keep = new Set([STANDALONE_DECK_SCRIPT]);
    const ok = `<!doctype html><head><script>${STANDALONE_DECK_SCRIPT}</script></head><body><p>x</p></body>`;
    expect(activeContentProblems(ok, keep)).toEqual([]);
    for (const bad of [
      '<script>1</script>',
      '<p onclick="1">x</p>',
      '<a href="javascript:1">x</a>',
      '<a href=" java\tscript:1">x</a>',
      '<iframe></iframe>',
      '<object data="x"></object>',
      '<noscript>x</noscript>',
      '<svg><script>1</script></svg>',
      '<form action="x"></form>',
    ])
      expect(
        activeContentProblems(`<!doctype html><head></head><body>${bad}</body>`, keep).length,
        bad,
      ).toBeGreaterThan(0);
    expect(
      activeContentProblems(`<!doctype html><head><script id="x">${STANDALONE_DECK_SCRIPT}</script></head>`, keep)
        .length,
    ).toBeGreaterThan(0);
  });
});

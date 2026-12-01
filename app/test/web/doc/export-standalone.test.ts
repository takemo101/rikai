// @vitest-environment jsdom
// 完全な HTML のページ（`kind: 'html'`）の、**枠なしの「ページそのもの」**の書き出し（F71・F72）：文書の組み立て（`buildStandaloneDocument`）・検査（`auditStandaloneExport`）・外観のスクリプト（`STANDALONE_HOST_SCRIPT`：書き出すものと同じ文字列を、そのまま実行する）・
// 全体（`exportStandaloneHtml`）・ファイル名。確かめること：**CSP の `<meta>` が、`<head>` の最初の子**（完全な文書・断片・`<head>` なし・`</head>` を含む文字列・資料自身の CSP・`<base>`・`<meta>`・`<script>` を、先頭・途中・末尾に置いても）／
// CSP は、サーバーの `APP_CSP` から（`sandbox`・`frame-ancestors` を除いた）／除くもの（`<meta refresh>`・`<base>`・`<link>`・`<script src>`）／配色への対応を示すページだけ、土台・スクリプト・ボタン（示さないページは、入らない）／
// 検査が、CSP の改変・最初の子でない・スクリプトの改変・2 つ・土台の改変・ボタンの欠け・`<base>` などを、拒む／巨大・敵対的な入力で、固まらない・構造が壊れない／スクリプトの動き。資料は、作り物。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { APP_CSP } from '../../../src/shared/htmlapp-csp';
import { BASE_STYLE } from '../../../src/shared/htmlapp-theme';
import { PAGE_HTML_MAX } from '../../../src/shared/htmlpage-bridge';
import { serialize } from '../../../src/web/doc/export/exportHtml';
import { exportStandaloneHtml, MAX_BYTES } from '../../../src/web/doc/export/exportPage';
import { THEME_BUTTON_ID, THEME_KEY } from '../../../src/web/doc/export/exportScript';
import {
  auditStandaloneExport,
  BASE_STYLE_ID,
  buildStandaloneDocument,
  STANDALONE_CSP,
  STANDALONE_STYLE,
} from '../../../src/web/doc/export/exportStandaloneDoc';
import { STANDALONE_HOST_SCRIPT } from '../../../src/web/doc/export/exportStandaloneScript';
import { htmlFileName, pageExportFileName, standaloneFileName } from '../../../src/web/lib/download';
import type { View } from '../../../src/web/lib/view';

const PARTS = { title: 'ページ名', generator: 'rikai 0.0.0' };
/** 配色への対応を示す資料（橋の色変数を使う） */
const FOLLOW =
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>作り物</title><style>body{background:var(--color-bg);color:var(--color-ink)}</style></head><body><h1 id="top">題</h1><p>本文</p><script>window.__ran=1</script></body></html>';
/** 示さない資料（自分で全部書いた：スライドなど） */
const PLAIN =
  '<!doctype html><html><head><title>t</title><style>body{background:#fff;color:#111}section{height:100vh}</style></head><body><section id="s1">1</section><section id="s2">2</section></body></html>';

const build = (source: string, follows: boolean): { html: string; doc: Document } => {
  const doc = buildStandaloneDocument(source, { ...PARTS, follows });
  return { html: serialize(doc), doc };
};
const reparse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');
const audited = (source: string, follows: boolean): string[] =>
  auditStandaloneExport(build(source, follows).html, follows);

// ---- CSP ----

test('CSP：サーバーの APP_CSP から、`<meta>` で効かない指示（sandbox・frame-ancestors）だけを除いたもの。通信・画像・フォント・フレーム・base・form を止める', () => {
  const server = APP_CSP.split(';').map((d) => d.trim());
  const meta = STANDALONE_CSP.split('; ');
  expect(meta).toEqual(server.filter((d) => !/^(sandbox|frame-ancestors)\b/.test(d)));
  expect(STANDALONE_CSP).toBe(
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  );
  expect(STANDALONE_CSP).not.toMatch(/sandbox|frame-ancestors|report-/);
});

// ---- 文書の組み立て ----

test('組み立て（対応を示すページ）：head の 1 番目が CSP・2 番目が文字コード・3 番目がスクリプト（定数）・4 番目が土台の style。body の最後が外観のボタン。資料は、そのまま', () => {
  const { html, doc } = build(FOLLOW, true);
  expect(
    html.startsWith(
      '<!doctype html>\n<html lang="ja"><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\';',
    ),
  ).toBe(true);
  const kids = [...doc.head.children];
  expect(kids[0]?.outerHTML).toBe(`<meta http-equiv="Content-Security-Policy" content="${STANDALONE_CSP}">`);
  expect(kids[1]?.outerHTML).toBe('<meta charset="utf-8">');
  expect(kids[2]?.tagName).toBe('SCRIPT');
  expect(kids[2]?.textContent).toBe(STANDALONE_HOST_SCRIPT);
  expect(kids[2]?.attributes).toHaveLength(0);
  expect(kids[3]?.id).toBe(BASE_STYLE_ID);
  expect(kids[3]?.textContent).toBe(STANDALONE_STYLE);
  expect(STANDALONE_STYLE.startsWith(BASE_STYLE)).toBe(true); // 土台は、サーバーが枠に差し込むものと、同じ定数
  const last = doc.body.lastElementChild;
  expect(last?.id).toBe(THEME_BUTTON_ID);
  expect(last?.tagName).toBe('BUTTON');
  // 資料：そのまま（題・見出し・資料自身のスクリプト・スタイル）
  expect(doc.title).toBe('作り物');
  expect(doc.getElementById('top')?.textContent).toBe('題');
  expect([...doc.scripts].map((s) => s.textContent)).toEqual([STANDALONE_HOST_SCRIPT, 'window.__ran=1']);
  expect(html).toContain('background:var(--color-bg)');
  expect(auditStandaloneExport(html, true)).toEqual([]);
});

test('組み立て（示さないページ）：土台・スクリプト・ボタンは、入らない（いつもライト：枠の書き出し・画面と同じ）。CSP と文字コードは、入る。viewport・generator も', () => {
  const { html, doc } = build(PLAIN, false);
  expect(doc.querySelector('script')).toBeNull();
  expect(doc.getElementById(BASE_STYLE_ID)).toBeNull();
  expect(doc.getElementById(THEME_BUTTON_ID)).toBeNull();
  expect(html).not.toContain(':where(');
  expect(doc.documentElement.hasAttribute('data-theme')).toBe(false);
  expect([...doc.head.children].slice(0, 2).map((e) => e.outerHTML)).toEqual([
    `<meta http-equiv="Content-Security-Policy" content="${STANDALONE_CSP}">`,
    '<meta charset="utf-8">',
  ]);
  expect(doc.querySelector('meta[name=viewport]')?.getAttribute('content')).toBe('width=device-width, initial-scale=1');
  expect(doc.querySelector('meta[name=generator]')?.getAttribute('content')).toBe('rikai 0.0.0');
  expect(doc.querySelectorAll('section')).toHaveLength(2); // 100vh の節は、そのまま
  expect(html).toContain('height:100vh');
  expect(auditStandaloneExport(html, false)).toEqual([]);
});

test('組み立て：資料に viewport・題があれば、足さない（資料の題を使う）。なければ、足す（題は、ページ名）', () => {
  const own = build('<!doctype html><title>資料の題</title><meta name="viewport" content="width=800"><p>x</p>', false);
  expect(own.doc.querySelectorAll('meta[name=viewport]')).toHaveLength(1);
  expect(own.doc.querySelector('meta[name=viewport]')?.getAttribute('content')).toBe('width=800');
  expect(own.doc.title).toBe('資料の題');
  const none = build('<p>断片だけ</p>', false);
  expect(none.doc.title).toBe('ページ名');
  expect(none.doc.querySelectorAll('title')).toHaveLength(1);
});

test('断片・`<head>` なし・空：どれも、CSP が head の最初の子。断片の中身は、body に残る', () => {
  for (const [src, follows] of [
    ['<h1 id="a">断片</h1><script>1</script>', false],
    ['<script>var a=1</script><style>p{}</style><p id="a">x</p>', false],
    ['<body><p id="a">body だけ</p>', true],
    ['', false],
    ['   \n  ', true],
    ['<!-- 先頭のコメント --><p id="a">x</p>', true],
  ] as const) {
    const { html, doc } = build(src, follows);
    expect(doc.head.firstElementChild?.getAttribute('http-equiv'), src).toBe('Content-Security-Policy');
    expect(doc.head.firstChild, src).toBe(doc.head.firstElementChild);
    expect(auditStandaloneExport(html, follows), src).toEqual([]);
    if (src.includes('id="a"')) expect(doc.getElementById('a')?.parentElement, src).toBe(doc.body);
  }
});

// 資料が、書き出した文書の構造を壊そうとする文字（`</head>`・`<meta>`・`<base>`・`<script>`・CSP）を、先頭・途中・末尾に置く
const HOSTILE: Array<[string, string]> = [
  [
    '先頭に CSP を緩める meta・base・refresh',
    '<meta http-equiv="Content-Security-Policy" content="default-src *; script-src *; connect-src *"><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example/"><!doctype html><html><head></head><body><p id="x">本文</p></body></html>',
  ],
  [
    '`</head>` を、文字列・属性に持つ',
    '<!doctype html><html><head><title>a</head><meta http-equiv=Content-Security-Policy content="default-src *"></title><meta name="d" content="</head><body><script>1</script>"></head><body><p id="x" title="</head><meta http-equiv=refresh content=0;url=//e>">本文</p></body></html>',
  ],
  [
    '`</body></html>` のあとの meta・script・base',
    '<!doctype html><html><head></head><body><p id="x">本文</p></body></html><meta http-equiv="Content-Security-Policy" content="default-src *"><script src="https://evil.example/a.js"></script><base href="//e"><link rel="stylesheet" href="https://evil.example/x.css">',
  ],
  [
    '途中に外のスクリプト・link・refresh（noscript の中も）',
    '<!doctype html><html><head><link rel="prefetch" href="https://evil.example/p"><script src="https://evil.example/b.js" type="module"></script><noscript><meta http-equiv="refresh" content="0;url=https://evil.example/n"><link rel=stylesheet href=https://evil.example/n.css></noscript></head><body><p id="x">本文</p><script src=data:text/javascript,1></script></body></html>',
  ],
  [
    '同じ大文字小文字違い・属性の細工',
    '<!doctype html><html><head><META HTTP-EQUIV="REFRESH" CONTENT="0;url=https://evil.example/"><BASE HREF="//e"><LINK REL=stylesheet HREF=//e/x.css></head><body><p id="x">本文</p><SCRIPT SRC="//e/s.js"></SCRIPT></body></html>',
  ],
  [
    '<html> の属性が大きい・html を 2 つ',
    `<!doctype html><html lang="ja" data-x="${'あ'.repeat(200)}"><head></head><html lang="en" class="b"><body><p id="x">本文</p></body></html>`,
  ],
];

test.each(HOSTILE)(
  '敵対的な資料（%s）：CSP が head の最初の子のまま・除くものは除かれる・検査が通る・本文は残る',
  (_name, src) => {
    for (const follows of [true, false]) {
      const { html, doc } = build(src, follows);
      expect(doc.head.firstChild).toBe(doc.head.firstElementChild);
      expect(doc.head.firstElementChild?.outerHTML).toBe(
        `<meta http-equiv="Content-Security-Policy" content="${STANDALONE_CSP}">`,
      );
      expect(doc.querySelectorAll('base, link, script[src]')).toHaveLength(0);
      expect(doc.querySelectorAll('meta[http-equiv="refresh" i]')).toHaveLength(0);
      expect(doc.getElementById('x')?.textContent).toBe('本文');
      // 再解釈（読む側の読み方）でも、同じ
      const again = reparse(html);
      expect(again.head.firstElementChild?.getAttribute('content')).toBe(STANDALONE_CSP);
      expect(again.head.firstChild).toBe(again.head.firstElementChild);
      expect(again.querySelectorAll('base, link, script[src]')).toHaveLength(0);
      expect(auditStandaloneExport(html, follows), src).toEqual([]);
    }
  },
);

test('資料自身の CSP の meta は、残る（2 番目以降：ポリシーは交差する：厳しい側が勝つ）。先頭の CSP は、定数のまま', () => {
  const own = "default-src 'self'";
  const { doc } = build(`<head><meta http-equiv="Content-Security-Policy" content="${own}"></head><p>x</p>`, false);
  const csps = [...doc.querySelectorAll('meta[http-equiv]')];
  expect(csps.map((m) => m.getAttribute('content'))).toEqual([STANDALONE_CSP, own]);
});

test('巨大・敵対的な入力（2MB・深い入れ子・大量の要素・NUL・制御文字）：固まらず、構造は壊れず、検査が通る', () => {
  const rows = '<p>作り物の行 &amp; "x" <b>強調</b></p>'.repeat(40000);
  const big = `<!doctype html><html><head><title>大</title></head><body>${rows}<script>var s="</scr"+"ipt>";</script></body></html>`;
  expect(big.length).toBeLessThan(PAGE_HTML_MAX);
  const t0 = performance.now();
  const r = build(big, true);
  expect(auditStandaloneExport(r.html, true)).toEqual([]);
  expect(performance.now() - t0).toBeLessThan(15_000);
  const nest = `${'<div>'.repeat(5000)}深い${'</div>'.repeat(5000)}`;
  expect(audited(nest, false)).toEqual([]);
  expect(audited(`<p>\u0000制御\u0001文字\u2028\u2029\uFEFF</p><script>\u0000</script>`, true)).toEqual([]);
  expect(
    audited(
      `<!doctype html>${'<span>'.repeat(30)}<table><tr><td></table><svg><style></style></svg><math><mi></mi></math><template><script>1</script></template>`,
      true,
    ),
  ).toEqual([]);
});

test('mXSS の形：`<noscript>`・`<svg><style>` の中の属性は、構造を壊さず通る。シリアライズ → 再解釈で、DOM が変わる形（`<math><mtext><table><mglyph><style><!--`）は、検査が拒む（書き出さない）', () => {
  for (const src of [
    '<p id="x"><noscript><p title="</noscript><img src=x onerror=1>"></noscript></p>',
    '<svg><style><a title="</style><script>1</script>"></style></svg>',
  ]) {
    const { html, doc } = build(src, true);
    expect(auditStandaloneExport(html, true), src).toEqual([]);
    expect(reparse(html).querySelectorAll('script'), src).toHaveLength(doc.querySelectorAll('script').length);
  }
  const mutating =
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">';
  expect(audited(mutating, true).length).toBeGreaterThan(0);
});

// ---- 検査 ----

type Tamper = [string, (h: string) => string, string | RegExp];
const csp = `<meta http-equiv="Content-Security-Policy" content="${STANDALONE_CSP}">`;
const TAMPER: Tamper[] = [
  ['CSP を緩める（connect-src *）', (h) => h.replace("connect-src 'none'", 'connect-src *'), /CSP/],
  ['CSP の指示を 1 つ落とす（frame-src）', (h) => h.replace("frame-src 'none'; ", ''), /CSP/],
  ['CSP を空にする', (h) => h.replace(`content="${STANDALONE_CSP}"`, 'content=""'), /CSP/],
  ['CSP を消す', (h) => h.replace(csp, ''), /CSP/],
  [
    'CSP を最初の子でなくする（別の meta を前に）',
    (h) => h.replace('<head>', '<head><meta name="x" content="y">'),
    /CSP/,
  ],
  [
    'CSP を後ろへ（文字コードの後ろ）',
    (h) => h.replace(`${csp}<meta charset="utf-8">`, `<meta charset="utf-8">${csp}`),
    /CSP|文字コード/,
  ],
  ['CSP の meta に属性を足す', (h) => h.replace(csp, csp.replace('<meta ', '<meta id="a" ')), /CSP/],
  [
    'スクリプトを改変',
    (h) => h.replace(STANDALONE_HOST_SCRIPT, `${STANDALONE_HOST_SCRIPT}\nfetch("https://e.example")`),
    /スクリプト/,
  ],
  ['スクリプトに属性', (h) => h.replace('<script>', '<script type="module">'), /スクリプト/],
  [
    'スクリプトを 2 つ（同じ文字を、body にも）',
    (h) => h.replace('</body>', `<script>${STANDALONE_HOST_SCRIPT}</script></body>`),
    /スクリプト/,
  ],
  ['スクリプトを消す', (h) => h.replace(`<script>${STANDALONE_HOST_SCRIPT}</script>`, ''), /スクリプト/],
  ['土台を改変', (h) => h.replace(':where(a)', ':where(abbr)'), /土台/],
  ['土台の id を外す', (h) => h.replace(`id="${BASE_STYLE_ID}"`, ''), /土台/],
  ['ボタンを消す', (h) => h.replace(/<button [^>]*id="rk-theme".*?<\/button>/s, ''), /ボタン/],
  ['ボタンに属性', (h) => h.replace('<button ', '<button onclick="1" '), /ボタン/],
  ['ボタンを最後の子でなくする', (h) => h.replace('</body>', '<p>後ろ</p></body>'), /ボタン/],
  ['<base> を足す', (h) => h.replace('</head>', '<base href="https://e.example/"></head>'), /base/],
  ['<link> を足す', (h) => h.replace('</head>', '<link rel="prefetch" href="https://e.example/"></head>'), /link/],
  [
    '<script src> を足す',
    (h) => h.replace('</body>', '<script src="https://e.example/a.js"></script></body>'),
    /script src/,
  ],
  [
    '<meta refresh> を足す',
    (h) => h.replace('</head>', '<meta http-equiv="refresh" content="0;url=https://e.example/"></head>'),
    /refresh/,
  ],
  ['文字コードを消す', (h) => h.replace('<meta charset="utf-8">', ''), /文字コード/],
];

test.each(TAMPER)('検査：%s → 拒む', (_name, edit, expected) => {
  const good = build(FOLLOW, true).html;
  expect(auditStandaloneExport(good, true)).toEqual([]);
  const bad = edit(good);
  expect(bad).not.toBe(good);
  const problems = auditStandaloneExport(bad, true);
  expect(problems.length).toBeGreaterThan(0);
  expect(problems.join('\n')).toMatch(expected);
  expect(problems.join('\n')).not.toContain('作り物'); // 説明に、文書の中身を入れない（N6）
});

test('検査：示さないページに、外観のスクリプトがある・示すページに、ない → 拒む（`follows` と、文書の形の、食い違い）', () => {
  expect(auditStandaloneExport(build(FOLLOW, true).html, false)).not.toEqual([]);
  expect(auditStandaloneExport(build(PLAIN, false).html, true)).not.toEqual([]);
});

test('検査：資料の <html> の属性が大きく、文字コードの meta が、ファイルの先頭の 1024 バイトを超えるときは、拒む（文字化けを、書き出さない）', () => {
  const html = build(`<!doctype html><html data-x="${'a'.repeat(1500)}"><body><p>x</p></body></html>`, false).html;
  expect(auditStandaloneExport(html, false).join()).toMatch(/1024/);
  // 日本語の属性は、バイトで数える（1 字 3 バイト）
  const jp = build(`<!doctype html><html data-x="${'あ'.repeat(400)}"><body><p>x</p></body></html>`, false).html;
  expect(auditStandaloneExport(jp, false).join()).toMatch(/1024/);
  const ok = build(`<!doctype html><html data-x="${'a'.repeat(300)}"><body><p>x</p></body></html>`, false).html;
  expect(auditStandaloneExport(ok, false)).toEqual([]);
});

test('検査：資料自身のスクリプト・イベント属性・外へ読みに行く参照・フォーム・iframe は、見ない（資料のもの：CSP が止める）。ただし、除くもの（base・link・script src・refresh）は、見る', () => {
  const src =
    '<p onclick="x()"><img src="https://evil.example/a.png"><form action="https://evil.example/f"><input></form><iframe src="https://evil.example/"></iframe><style>@import url(https://evil.example/x.css);</style><script>fetch("https://evil.example/")</script>';
  expect(audited(src, false)).toEqual([]);
});

// ---- 外観のスクリプト（STANDALONE_HOST_SCRIPT：書き出すものと、同じ文字列を実行する） ----

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
const added: Listener[] = [];
let osDark = false;
const osListeners = new Set<() => void>();
const setOs = (dark: boolean): void => {
  osDark = dark;
  for (const l of osListeners) l();
};

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
  osDark = false;
  osListeners.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => ({
      get matches() {
        return osDark;
      },
      addEventListener: (_: string, l: () => void) => osListeners.add(l),
    }),
  });
  const orig = document.addEventListener.bind(document) as (t: string, l: EventListenerOrEventListenerObject) => void;
  vi.spyOn(document, 'addEventListener').mockImplementation(((t: string, l: EventListenerOrEventListenerObject) => {
    added.push([document, t, l]);
    orig(t, l);
  }) as typeof document.addEventListener);
});
afterEach(() => {
  for (const [t, type, l] of added) t.removeEventListener(type, l);
  added.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-theme');
});

/** 書き出した文書の body（ボタン）を、この文書に置いて、スクリプトを実行する */
function host(): HTMLButtonElement {
  const { doc } = build(FOLLOW, true);
  document.body.replaceChildren(...Array.from(doc.body.childNodes, (n) => document.importNode(n, true)));
  new Function(STANDALONE_HOST_SCRIPT)();
  return document.getElementById(THEME_BUTTON_ID) as HTMLButtonElement;
}
const theme = (): string | null => document.documentElement.getAttribute('data-theme');

test('スクリプト：初期の外観は、OS の設定（ライト／ダーク）で data-theme に付く（描く前：資料のスクリプトより前）', () => {
  host();
  expect(theme()).toBe('light');
  document.documentElement.removeAttribute('data-theme');
  osDark = true;
  host();
  expect(theme()).toBe('dark');
});

test('スクリプト：保存した選びが、OS の設定より優先する。保存の値が不正なら、OS の設定', () => {
  osDark = true;
  localStorage.setItem(THEME_KEY, 'light');
  host();
  expect(theme()).toBe('light');
  localStorage.setItem(THEME_KEY, 'neon');
  host();
  expect(theme()).toBe('dark');
});

test('スクリプト：ボタンで切り替わり、選びが保存される。選んだあとは、OS の設定の変化に従わない。選ぶ前は、従う', () => {
  const button = host();
  expect(theme()).toBe('light');
  setOs(true); // 選ぶ前：OS に従う
  expect(theme()).toBe('dark');
  button.click(); // ダーク → ライト
  expect(theme()).toBe('light');
  expect(localStorage.getItem(THEME_KEY)).toBe('light');
  setOs(false);
  setOs(true); // 選んだあと：従わない
  expect(theme()).toBe('light');
  button.click();
  expect(theme()).toBe('dark');
  expect(localStorage.getItem(THEME_KEY)).toBe('dark');
});

test('スクリプト：localStorage が使えない（読み・書きが投げる）環境でも、動く（切り替わる・例外を出さない）', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const button = host();
  expect(theme()).toBe('light');
  button.click();
  expect(theme()).toBe('dark');
});

test('スクリプト：matchMedia がない環境でも、動く（ライト）', () => {
  Object.defineProperty(window, 'matchMedia', { value: undefined, configurable: true, writable: true });
  const button = host();
  expect(theme()).toBe('light');
  button.click();
  expect(theme()).toBe('dark');
});

test('スクリプト：通信・eval・HTML の組み立て・外の参照を、文字として含まない', () => {
  for (const word of [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'sendBeacon',
    'eval(',
    'new Function',
    'innerHTML',
    'outerHTML',
    'document.write',
    'http://',
    'https://',
    'window.open',
    'location',
    '</script',
    '<!--',
  ])
    expect(STANDALONE_HOST_SCRIPT, word).not.toContain(word);
});

// ---- 全体・ファイル名 ----

const view: View = {
  slug: 'demo',
  page: 'root',
  version: 2,
  latest: 2,
  isLatest: true,
  readOnly: false,
  key: 'demo/root/2',
  topic: {} as View['topic'],
  pages: { root: { title: '図解の名前', parent: null, versions: 2, createdAt: '', kind: 'html' } },
};

function textOf(blob: Blob): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsText(blob);
  return promise;
}

test('全体：`exportStandaloneHtml` は、取得せず（fetch を呼ばない）、すぐ Blob（text/html;charset=utf-8）を返す。中身は、検査に通る文書', async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  const { blob, failed } = exportStandaloneHtml(view, FOLLOW);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(blob.type).toBe('text/html;charset=utf-8');
  expect(failed).toEqual({ images: [], frames: [] });
  const html = await textOf(blob);
  expect(auditStandaloneExport(html, true)).toEqual([]);
  expect(reparse(html).title).toBe('作り物'); // 資料の題
  const plain = await textOf(exportStandaloneHtml(view, '<p>題なし</p>').blob);
  expect(reparse(plain).title).toBe('図解の名前'); // 資料に題がなければ、ページ名
});

test('全体：配色への対応は、ソースで決まる（橋の色変数・color-scheme の meta）：示す → 土台つき・示さない → 土台なし', async () => {
  const withVar = await textOf(exportStandaloneHtml(view, '<p style="color:var(--color-ink)">x</p>').blob);
  expect(withVar).toContain(`id="${BASE_STYLE_ID}"`);
  const withMeta = await textOf(
    exportStandaloneHtml(view, '<meta name="color-scheme" content="light dark"><p>x</p>').blob,
  );
  expect(withMeta).toContain(`id="${BASE_STYLE_ID}"`);
  const own = await textOf(
    exportStandaloneHtml(view, '<style>:root{--color-ink:#000}</style><p style="color:var(--color-ink)">x</p>').blob,
  );
  expect(own).not.toContain(`id="${BASE_STYLE_ID}"`); // 同じ名前を、自分で定義する資料は、対応を示さない
});

test('全体：上限（MAX_BYTES）を超える文書は、ExportError（保存しない）', () => {
  const huge = `<p>${'a'.repeat(MAX_BYTES + 10)}</p>`;
  expect(() => exportStandaloneHtml(view, huge)).toThrow(/大きすぎます/);
});

test('ファイル名：`<トピック>-<ページ>-v<版>-page.html`。元のソース・隔離した枠の書き出しと重ならない。英数字とハイフンだけ', () => {
  expect(standaloneFileName('demo', 'root', 2)).toBe('demo-v2-page.html');
  expect(standaloneFileName('demo', 'sub', 3)).toBe('demo-sub-v3-page.html');
  expect(
    new Set([
      htmlFileName('demo', 'sub', 3),
      pageExportFileName('demo', 'sub', 3),
      standaloneFileName('demo', 'sub', 3),
    ]).size,
  ).toBe(3);
  expect(standaloneFileName('../x/あ', 'a b', 1)).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*-page\.html$/);
});

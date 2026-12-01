// @vitest-environment jsdom
// 完全な HTML のページ（`kind: 'html'`）の書き出し（F71）：文書の組み立て（`buildPageDocument`）・検査（`auditPageExport`）・ホストのスクリプト（`PAGE_HOST_SCRIPT`：書き出すものと同じ文字列を、そのまま実行する）・全体の流れ（`exportPageHtml`）。
// 確かめること：隔離した `iframe`（`sandbox="allow-scripts"`・`srcdoc`・CSP の `<meta>`）で包む／資料の HTML（`</body>` のあとの `<script>`・自前の CSP の `<meta>`・`<base>`・`</template>`・`</script>`・`"`・`&`）が、
// 書き出した文書の構造を壊さない（`srcdoc` の属性の値）／検査が、改変・追加のスクリプト・緩んだ `sandbox`・`srcdoc` の CSP の欠け・枠が 2 つ・Markdown の書き出しの部品を、拒む／ソースのダウンロードがバイト単位で元のとおり／
// 巨大・測れないページ（高さは代わりの値で、固まらない）／Markdown の書き出しの検査（`auditExport`）は、このページの文書を通さない（互いに通さない）。資料は、作り物。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MIN_HEIGHT } from '../../../src/shared/htmlapp-resize';
import { PAGE_HTML_MAX, PAGE_MAX_HEIGHT } from '../../../src/shared/htmlpage-bridge';
import { frameBlock, frameSrcdoc, HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import { auditExport, serialize } from '../../../src/web/doc/export/exportHtml';
import {
  type ExportResult,
  exportPageHtml,
  MAX_BYTES,
  PAGE_FALLBACK_HEIGHT,
} from '../../../src/web/doc/export/exportPage';
import { auditPageExport, buildPageDocument } from '../../../src/web/doc/export/exportPageDoc';
import { PAGE_HOST_SCRIPT, SRC_BUTTON_ID, SRC_TEMPLATE_ID } from '../../../src/web/doc/export/exportPageScript';
import { HOST_SCRIPT, THEME_BUTTON_ID, THEME_KEY } from '../../../src/web/doc/export/exportScript';
import type { View } from '../../../src/web/lib/view';

/** 枠の応答の CSP（サーバーの `APP_CSP` と同じ：`sandbox`・`frame-ancestors` は、`<meta>` で効かない：除かれる） */
const APP_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const BRIDGE_DOC = '<!doctype html>\n<meta charset="utf-8">\n<script>/*橋*/</script>\n';
const NAME = 'demo-v1.html';

// 資料の HTML（敵意のある：書き出した文書の構造を壊そうとする文字を、すべて持つ）
const HOSTILE = [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="default-src *; script-src *">',
  '<base href="https://evil.example/">',
  '</head><body><h1 id="top">作り物の題 "引用" &amp; &lt;タグ&gt;</h1>',
  '<script>var a="</script>";</script></template><!-- -->',
  '</iframe></body></html>',
  '<script>document.body.append("後ろの script")</script>',
  '<template id="rk-src"></template><button id="rk-src-btn"></button>',
].join('\n');

const b64 = (s: string): string => {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
};

/** 書き出す文書（文字列）：`srcdoc` は、橋の文書に CSP の `<meta>` を足したものに、資料の HTML を続ける */
function exported(source: string, over: { srcdoc?: string; height?: number; follows?: boolean; name?: string } = {}) {
  const srcdoc = over.srcdoc ?? frameSrcdoc(BRIDGE_DOC, "default-src 'none'; connect-src 'none'") + source;
  const frame = frameBlock(0, srcdoc, over.height ?? 400, over.follows ?? false, true, 'ページ');
  const doc = buildPageDocument({
    title: '題',
    generator: 'rikai 0.0.0',
    csp: HOST_CSP,
    frame,
    source: { name: over.name ?? NAME, base64: b64(source) },
  });
  return { html: serialize(doc), doc, srcdoc };
}
/** 正規の `srcdoc`（サーバーの応答の CSP から、`metaCsp` が作るもの） */
const goodSrcdoc = (source: string): string => frameSrcdoc(BRIDGE_DOC, APP_CSP_META) + source;
const APP_CSP_META = APP_CSP.split(';')
  .map((d) => d.trim())
  .filter((d) => !/^(sandbox|frame-ancestors)\b/.test(d))
  .join('; ');

// ---- 文書の組み立て ----

test('組み立て：資料の HTML は、`srcdoc`（属性の値）の中だけ。書き出した文書の構造（スクリプト 1 つ・枠 1 つ・template 1 つ）は、壊れない。再解釈しても、`srcdoc` は、元のまま', () => {
  const { html } = exported(HOSTILE, { srcdoc: goodSrcdoc(HOSTILE) });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect([...doc.querySelectorAll('script')].map((s) => s.textContent)).toEqual([PAGE_HOST_SCRIPT]);
  expect(doc.querySelectorAll('iframe')).toHaveLength(1);
  expect(doc.querySelectorAll('template')).toHaveLength(1);
  expect(doc.querySelectorAll('base, link, form, object, embed')).toHaveLength(0);
  expect(doc.querySelectorAll('meta[http-equiv]')).toHaveLength(1); // ホストの CSP だけ（資料の meta は、srcdoc の中）
  expect(doc.querySelector('meta[http-equiv]')?.getAttribute('content')).toBe(HOST_CSP);
  const f = doc.querySelector('iframe') as HTMLIFrameElement;
  expect(f.getAttribute('srcdoc')).toBe(goodSrcdoc(HOSTILE));
  expect(f.getAttribute('sandbox')).toBe('allow-scripts');
  expect(f.hasAttribute('src')).toBe(false);
  // 書き出した文字列は、資料の `</script>`・`</template>` を、そのまま持たない（属性の中：`"` は `&quot;`）
  expect(auditPageExport(html)).toEqual([]);
  // 資料の `</body>` 後の script・自前の CSP の meta・base は、枠の文書の中（`srcdoc` を、別に解釈したときだけ現れる）
  const inner = new DOMParser().parseFromString(f.getAttribute('srcdoc') as string, 'text/html');
  expect(inner.querySelectorAll('script').length).toBeGreaterThan(2);
  expect(inner.querySelector('base')?.getAttribute('href')).toBe('https://evil.example/');
});

test('組み立て：枠は #article.htmlpage の中に 1 つ（自動の高さ）。外観のボタン・ソースのボタンがある。目次・Markdown の部品・コメントの印は、ない', () => {
  const { doc } = exported('<h1>題</h1>');
  const art = doc.querySelector('main > #article.htmlpage') as HTMLElement;
  expect(art.querySelectorAll('iframe[data-auto]')).toHaveLength(1);
  expect(art.querySelector('.appview > .appscale > iframe.appframe')).not.toBeNull();
  expect(doc.getElementById(THEME_BUTTON_ID)).not.toBeNull();
  expect(doc.getElementById(SRC_BUTTON_ID)?.getAttribute('title')).toContain('スクリプトを含みます');
  expect(doc.querySelector('#rk-toc, #rk-md, #rk-md-btn, [data-rk-asset], .rk-tocbtn')).toBeNull();
  expect(doc.querySelector('mark, .hl, .bno, .blk, [data-bid], [data-tid]')).toBeNull();
  expect(doc.title).toBe('題');
});

test('組み立て：ファイル名の形が違う（パス・拡張子・空）と、組み立てない', () => {
  for (const name of ['../x.html', 'a/b.html', 'x.md', 'x.html.exe', '', '.html', '-a.html', 'a b.html'])
    expect(() => exported('<p>x</p>', { name }), name).toThrow(/ファイル名/);
});

test('ソースのダウンロード用の base64 は、元の HTML と、バイト単位で一致する（BOM・CRLF・NUL・絵文字・`</script>` を含んでも）', () => {
  const src = '\uFEFF<p>日本語 😀</p>\r\n<script>x</script>\0</template>';
  const { doc } = exported(src);
  const tpl = doc.getElementById(SRC_TEMPLATE_ID) as HTMLTemplateElement;
  const bin = atob(tpl.content.textContent ?? '');
  expect(Array.from(bin, (c) => c.charCodeAt(0))).toEqual(Array.from(new TextEncoder().encode(src))); // バイト単位（BOM も）
  expect(tpl.getAttribute('data-filename')).toBe(NAME);
});

// ---- 検査 ----

const good = (): string => exported('<h1>題</h1>', { srcdoc: goodSrcdoc('<h1>題</h1>') }).html;
const tamper = (f: (html: string) => string): string[] => auditPageExport(f(good()));

test('検査：正しい書き出しは、通る', () => {
  expect(auditPageExport(good())).toEqual([]);
});

test('検査：ホストのスクリプトの改変・追加・属性・位置・2 つ目は、通さない', () => {
  const script = `<script>${PAGE_HOST_SCRIPT}</script>`;
  expect(good()).toContain(script);
  const bad: [string, (h: string) => string][] = [
    ['改変', (h) => h.replace(script, `<script>${PAGE_HOST_SCRIPT}\nfetch("https://e.example")</script>`)],
    ['追加', (h) => h.replace('</body>', '<script>1</script></body>')],
    ['属性', (h) => h.replace(script, `<script type="module">${PAGE_HOST_SCRIPT}</script>`)],
    ['外のスクリプト', (h) => h.replace(script, '<script src="https://e.example/x.js"></script>')],
    ['body の中', (h) => h.replace(script, '').replace('<main', `${script}<main`)],
    ['Markdown のスクリプト', (h) => h.replace(PAGE_HOST_SCRIPT, HOST_SCRIPT)],
    ['なし', (h) => h.replace(script, '')],
  ];
  for (const [label, f] of bad) expect(tamper(f).join('|'), label).toMatch(/スクリプト/);
});

test('検査：枠の sandbox（allow-same-origin など）・src・srcdoc なし・2 つ目の枠は、通さない', () => {
  expect(
    tamper((h) => h.replace('sandbox="allow-scripts"', 'sandbox="allow-scripts allow-same-origin"')).join('|'),
  ).toContain('sandbox');
  expect(
    tamper((h) => h.replace('sandbox="allow-scripts"', 'sandbox="allow-scripts allow-top-navigation"')).join('|'),
  ).toContain('sandbox');
  expect(tamper((h) => h.replace('sandbox="allow-scripts"', '')).join('|')).toContain('sandbox');
  expect(tamper((h) => h.replace('<iframe ', '<iframe src="https://e.example/" ')).join('|')).toContain('srcdoc だけ');
  expect(
    tamper((h) => h.replace('</article>', '<iframe sandbox="allow-scripts" srcdoc="x"></iframe></article>')).join('|'),
  ).toContain('枠が、1 つではありません');
  expect(tamper((h) => h.replace(/<iframe[\s\S]*?<\/iframe>/, '')).join('|')).toContain('枠が、1 つではありません');
  expect(tamper((h) => h.replace(' data-auto=""', '')).join('|')).toContain('枠の置き場');
});

test('検査：`srcdoc` の CSP の <meta> が、外へ出る道のどれか 1 つでも止めていなければ、通さない。中身のスクリプトより後ろの CSP も、通さない', () => {
  const needed = [
    'default-src',
    'img-src',
    'font-src',
    'frame-src',
    'object-src',
    'base-uri',
    'form-action',
    'connect-src',
  ];
  for (const name of needed) {
    const csp = APP_CSP_META.split('; ')
      .filter((d) => !d.startsWith(`${name} `))
      .join('; ');
    const { html } = exported('<p>x</p>', { srcdoc: `${frameSrcdoc(BRIDGE_DOC, csp)}<p>x</p>` });
    expect(auditPageExport(html).join('|'), name).toContain('CSP');
  }
  // 緩い値（`img-src *`・`frame-src http:`）
  for (const loose of ['img-src *', 'frame-src http://e.example', 'default-src *']) {
    const csp = APP_CSP_META.split('; ')
      .filter((d) => !d.startsWith(`${loose.split(' ')[0]} `))
      .concat(loose)
      .join('; ');
    const { html } = exported('<p>x</p>', { srcdoc: `${frameSrcdoc(BRIDGE_DOC, csp)}<p>x</p>` });
    expect(auditPageExport(html).join('|'), loose).toContain('CSP');
  }
  // CSP が、スクリプトの後ろ
  const late = `<!doctype html>\n<meta charset="utf-8"><script>1</script><meta http-equiv="Content-Security-Policy" content="${APP_CSP_META}">`;
  expect(auditPageExport(exported('', { srcdoc: late }).html).join('|')).toContain('CSP');
  // CSP なし
  expect(auditPageExport(exported('', { srcdoc: '<!doctype html><p>x</p>' }).html).join('|')).toContain('CSP');
});

test('検査：ソースの <template>・ボタンの欠け・形の崩れ・base64 でない中身は、通さない', () => {
  expect(tamper((h) => h.replace(/<template[\s\S]*?<\/template>/, '')).join('|')).toContain('template');
  expect(tamper((h) => h.replace('<template ', '<template data-zipname="a.zip" ')).join('|')).toContain('template');
  expect(tamper((h) => h.replace('data-filename="demo-v1.html"', 'data-filename="../x.html"')).join('|')).toContain(
    'ファイル名',
  );
  expect(tamper((h) => h.replace(/(<template[^>]*>)/, '$1<img src="https://e.example/x.png">')).join('|')).toMatch(
    /template|base64/,
  );
  expect(tamper((h) => h.replace(`id="${SRC_BUTTON_ID}"`, 'id="x"')).join('|')).toContain('ボタン');
  expect(tamper((h) => h.replace('<main>', '<template id="rk-md"></template><main>')).join('|')).toContain('template');
});

test('検査：外を読む参照・イベント属性・<link>・<base>・CSP の改変・想定外の meta は、通さない（ホストの文書）', () => {
  const bad: [string, (h: string) => string][] = [
    ['img', (h) => h.replace('<main>', '<img src="https://e.example/x.png"><main>')],
    ['onclick', (h) => h.replace('<main>', '<main onclick="1">')],
    ['link', (h) => h.replace('<main>', '<link rel="stylesheet" href="https://e.example/x.css"><main>')],
    ['base', (h) => h.replace('<main>', '<base href="https://e.example/"><main>')],
    ['form', (h) => h.replace('<main>', '<form action="https://e.example/"></form><main>')],
    [
      'meta refresh',
      (h) => h.replace('<title>', '<meta http-equiv="refresh" content="0;url=https://e.example/"><title>'),
    ],
    ['CSP なし', (h) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')],
    ['CSP 緩い', (h) => h.replace(HOST_CSP, `${HOST_CSP}; script-src *`)],
    ['a href', (h) => h.replace('<main>', '<a href="javascript:1">x</a><main>')],
    ['style url', (h) => h.replace('<main>', '<style>@import "https://e.example/x.css";</style><main>')],
  ];
  for (const [label, f] of bad) expect(tamper(f).length, label).toBeGreaterThan(0);
});

test('検査：Markdown の書き出し（auditExport）と、この書き出し（auditPageExport）は、互いの文書を通さない。説明に、資料の中身を入れない', () => {
  expect(auditExport(good()).length).toBeGreaterThan(0);
  const md = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><script>${HOST_SCRIPT}</script></head><body><main><article id="article" class="md"><p>x</p></article></main><button id="rk-md-btn"></button><template id="rk-md" data-filename="demo-v1.md"></template></body></html>`;
  expect(auditExport(md)).toEqual([]);
  expect(auditPageExport(md).length).toBeGreaterThan(0);
  const secret = '作り物の秘密の文字';
  const html = exported(`<p onclick="${secret}">${secret}</p><img src="https://${secret}.example/x.png">`).html.replace(
    '<main>',
    `<img src="https://${secret}.example/x.png"><main onclick="${secret}">`,
  );
  const problems = auditPageExport(html);
  expect(problems.length).toBeGreaterThan(0);
  expect(problems.join('')).not.toContain(secret);
});

// ---- ホストのスクリプト（PAGE_HOST_SCRIPT：書き出すものと、同じ文字列を実行する） ----

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
const added: Listener[] = [];

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.className = '';
  localStorage.clear();
  for (const target of [window, document] as const) {
    const orig = target.addEventListener.bind(target) as (t: string, l: EventListenerOrEventListenerObject) => void;
    vi.spyOn(target, 'addEventListener').mockImplementation(((t: string, l: EventListenerOrEventListenerObject) => {
      added.push([target, t, l]);
      orig(t, l);
    }) as typeof window.addEventListener);
  }
});
afterEach(() => {
  for (const [t, type, l] of added) t.removeEventListener(type, l);
  added.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'matchMedia', { value: undefined, configurable: true, writable: true });
  document.body.replaceChildren();
});

/** 書き出した文書の body を、この文書に置いて、スクリプトを実行する */
function host(src = '<p>x</p>'): { auto: HTMLIFrameElement; other: HTMLIFrameElement } {
  const { doc } = exported(src);
  document.body.replaceChildren(...Array.from(doc.body.childNodes, (n) => document.importNode(n, true)));
  const other = document.createElement('iframe');
  other.id = 'other';
  other.setAttribute('data-auto', '');
  other.setAttribute('height', '300');
  document.body.append(other);
  new Function(PAGE_HOST_SCRIPT)();
  return { auto: document.querySelector('#article iframe') as HTMLIFrameElement, other };
}
const send = (source: MessageEventSource | null, data: unknown): void => {
  window.dispatchEvent(new MessageEvent('message', { data, source }));
};
const resize = (height: unknown): unknown => ({ __rikai: 1, type: 'resize', height });

test('スクリプト：自動の高さの枠の知らせだけで、その枠の高さが変わる（上限は PAGE_MAX_HEIGHT：html-app の 2400 を超える）。別の窓・形の違う・数でない知らせは、無視する', () => {
  const { auto, other } = host();
  send(auto.contentWindow, resize(5000));
  expect(auto.getAttribute('height')).toBe('5000');
  expect(other.getAttribute('height')).toBe('300'); // 別の枠は、別の枠だけ
  send(auto.contentWindow, resize(1e12));
  expect(auto.getAttribute('height')).toBe(String(PAGE_MAX_HEIGHT));
  send(auto.contentWindow, resize(1));
  expect(auto.getAttribute('height')).toBe(String(MIN_HEIGHT));
  send(auto.contentWindow, resize(700.4));
  expect(auto.getAttribute('height')).toBe('700');
  const stranger = document.createElement('iframe');
  document.body.append(stranger);
  for (const source of [window, stranger.contentWindow, null]) send(source, resize(999));
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -5, 0, '400', null, {}, []])
    send(auto.contentWindow, resize(bad));
  send(auto.contentWindow, { __rikai: 2, type: 'resize', height: 400 });
  send(auto.contentWindow, { __rikai: 1, type: 'state', height: 400 });
  send(auto.contentWindow, { type: 'resize', height: 400 });
  expect(auto.getAttribute('height')).toBe('700');
  // 固定の高さの枠（data-auto なし）は、変えない
  auto.removeAttribute('data-auto');
  send(auto.contentWindow, resize(900));
  expect(auto.getAttribute('height')).toBe('700');
});

test('スクリプト：外観のボタンで data-theme を切り替え（保存）、枠へ、画面と同じ知らせを送る。保存した外観で始まる。localStorage が使えなくても動く', () => {
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn(() => ({ matches: false })),
    configurable: true,
    writable: true,
  });
  localStorage.setItem(THEME_KEY, 'dark');
  const { auto } = host();
  const root = document.documentElement;
  expect(root.getAttribute('data-theme')).toBe('dark'); // 保存した外観
  expect(root.classList.contains('rk-js')).toBe(true);
  const sent: unknown[] = [];
  Object.defineProperty(auto, 'contentWindow', {
    value: { postMessage: (d: unknown, o: string) => sent.push([d, o]) },
    configurable: true,
  });
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(root.getAttribute('data-theme')).toBe('light');
  expect(localStorage.getItem(THEME_KEY)).toBe('light');
  expect(sent).toContainEqual([{ __rikai: 1, type: 'theme', mode: 'light', by: 'auto' }, '*']);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('denied');
  });
  (document.getElementById(THEME_BUTTON_ID) as HTMLElement).click();
  expect(root.getAttribute('data-theme')).toBe('dark'); // 保存できなくても、切り替わる
});

test('スクリプト：ソースのダウンロードは、元の HTML を、バイト単位で、そのままのファイル名で保存する（通信しない）', async () => {
  const src = '\uFEFF<!doctype html><p>日本語 😀</p>\r\n<script>1</script></template>\0';
  host(src);
  const blobs: Blob[] = [];
  Object.assign(URL, {
    createObjectURL: (b: Blob) => {
      blobs.push(b);
      return `blob:x/${blobs.length}`;
    },
    revokeObjectURL: () => {},
  });
  let name = '';
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    name = this.download;
  });
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  (document.getElementById(SRC_BUTTON_ID) as HTMLElement).click();
  expect(blobs).toHaveLength(1);
  const blob = blobs[0] as Blob;
  expect(blob.type).toBe('text/html;charset=utf-8');
  expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(new TextEncoder().encode(src)));
  expect(name).toBe(NAME);
  expect(fetchSpy).not.toHaveBeenCalled();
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
    'importScripts',
    'http://',
    'https://',
    'window.open',
    'location.',
  ]) {
    expect(PAGE_HOST_SCRIPT, word).not.toContain(word);
  }
});

// ---- 全体の流れ（取得だけ差し替える） ----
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

/** 枠の文書を配るサーバーの代わり。`body`：枠の文書の本文・`csp`：応答の CSP ヘッダー（null：ヘッダーなし） */
function stubServer(body: string, csp: string | null = APP_CSP, status = 200): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(String(url));
      return {
        ok: status === 200,
        status,
        headers: new Headers(csp === null ? {} : { 'Content-Security-Policy': csp }),
        text: async () => body,
      };
    }),
  );
  return urls;
}

/**
 * `exportPageHtml` を流す。高さを測る見えない枠（`measureFrameHeight`：jsdom は iframe を読み込まない）に、枠の窓から、高さを知らせる（`height` が null：知らせない＝測れない）。
 * 待ち（最後の知らせから 0.6 秒・全体で 4 秒）は、偽のタイマーで進める（`setTimeout` だけ偽にする：`FileReader` は、実際のまま）
 */
async function runExport(source: string, height: number | null): Promise<{ ok: ExportResult } | { error: Error }> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const settled = exportPageHtml(view, source).then(
      (ok) => ({ ok }),
      (error: Error) => ({ error }),
    );
    const f = document.querySelector<HTMLIFrameElement>('iframe[aria-hidden="true"]'); // 取得と測りは、同時に始まる（同期で、枠が付く）
    if (f && height !== null) send(f.contentWindow, resize(height));
    await vi.advanceTimersByTimeAsync(5000);
    return await settled;
  } finally {
    vi.useRealTimers();
  }
}
const okOf = async (source: string, height: number | null) => {
  const r = await runExport(source, height);
  if (!('ok' in r)) throw r.error;
  return r.ok;
};

test('全体：枠の文書を CSP つきの srcdoc に・高さを測って・題はページ名・検査に通る。取るのは /appframe/…/page だけ。ファイル名・ソースは元のとおり', async () => {
  const urls = stubServer(`${BRIDGE_DOC}${HOSTILE}`);
  const { blob, failed } = await okOf(HOSTILE, 4321);
  const html = await textOf(blob);
  expect(failed).toEqual({ images: [], frames: [] });
  expect(urls).toEqual(['/appframe/demo/root/2/page']);
  expect(auditPageExport(html)).toEqual([]);
  const d = new DOMParser().parseFromString(html, 'text/html');
  expect(d.title).toBe('図解の名前');
  const f = d.querySelector('iframe') as HTMLIFrameElement;
  expect(f.getAttribute('height')).toBe('4321'); // html-app の上限 2400 を超えて測れる
  expect(f.getAttribute('sandbox')).toBe('allow-scripts');
  expect(f.getAttribute('data-mode')).toBe('light'); // 配色への対応を示さない資料：常にライト
  const srcdoc = f.getAttribute('srcdoc') as string;
  expect(srcdoc.indexOf('Content-Security-Policy')).toBeLessThan(srcdoc.indexOf('<script>')); // CSP が、橋・資料のスクリプトより前
  expect(srcdoc).toContain("connect-src 'none'");
  expect(srcdoc).not.toContain('sandbox allow-scripts'); // sandbox・frame-ancestors は、meta で効かない：除かれる
  expect(srcdoc.endsWith(HOSTILE)).toBe(true);
  expect(html).toContain('#article.htmlpage{max-width:1280px');
  expect(html.match(/@media print/g)).toHaveLength(1);
  const tpl = d.getElementById(SRC_TEMPLATE_ID) as HTMLTemplateElement;
  expect(atob(tpl.content.textContent ?? '')).toBe(String.fromCharCode(...new TextEncoder().encode(HOSTILE)));
  expect(tpl.getAttribute('data-filename')).toBe('demo-v2.html');
});

test('全体：配色への対応を示した資料は、枠に data-mode を付けない（OS・ボタンの外観に従う）', async () => {
  const source = '<!doctype html><style>body{color:var(--color-ink)}</style><h1>題</h1>';
  stubServer(BRIDGE_DOC + source);
  const html = await textOf((await okOf(source, 500)).blob);
  expect(new DOMParser().parseFromString(html, 'text/html').querySelector('iframe')?.hasAttribute('data-mode')).toBe(
    false,
  );
});

test('全体：高さが測れない（巨大・遅い・止まったページ：知らせが来ない）ときは、4 秒で打ち切り、代わりの高さ（見えなくならない）で書き出す', async () => {
  stubServer(`${BRIDGE_DOC}<h1>題</h1>`);
  const { blob } = await okOf('<h1>題</h1>', null);
  const f = new DOMParser()
    .parseFromString(await textOf(blob), 'text/html')
    .querySelector('iframe') as HTMLIFrameElement;
  expect(f.getAttribute('height')).toBe(String(PAGE_FALLBACK_HEIGHT));
  expect(Number(f.getAttribute('height'))).toBeGreaterThanOrEqual(MIN_HEIGHT);
  expect(document.querySelector('iframe[aria-hidden="true"]')).toBeNull(); // 測る枠は、必ず片づける
});

test('全体：巨大なページ（上限の 2MB）も書き出せる。ソースは 2 か所（srcdoc・template）に入るので、約 2 倍＋base64。検査も通る', async () => {
  const filler = '<p>作り物の行 &amp; "x" </p>\n';
  const big = `<!doctype html><body>${filler.repeat(Math.floor((PAGE_HTML_MAX - 100) / filler.length))}</body>`;
  expect(big.length).toBeLessThanOrEqual(PAGE_HTML_MAX);
  stubServer(BRIDGE_DOC + big);
  const { blob } = await okOf(big, 29999);
  expect(blob.size).toBeGreaterThan(big.length * 2);
  expect(blob.size).toBeLessThan(MAX_BYTES);
  const html = await textOf(blob);
  expect(auditPageExport(html)).toEqual([]);
  const f = new DOMParser().parseFromString(html, 'text/html').querySelector('iframe') as HTMLIFrameElement;
  expect((f.getAttribute('srcdoc') as string).endsWith(big)).toBe(true);
  expect(f.getAttribute('height')).toBe('29999'); // PAGE_MAX_HEIGHT（30000）の内側
});

test('全体：枠の文書を読めない（404）・応答の CSP がない・通信を止めていないときは、保存しない（ExportError）。測る枠は、片づく', async () => {
  for (const [csp, status] of [
    [APP_CSP, 404],
    [null, 200],
    ["default-src 'none'", 200],
  ] as const) {
    stubServer(`${BRIDGE_DOC}<p>x</p>`, csp, status);
    const r = await runExport('<p>x</p>', 300);
    expect('error' in r && r.error.message, `${csp}/${status}`).toMatch(/読み込めなかった/);
    expect(document.querySelector('iframe[aria-hidden="true"]')).toBeNull();
  }
});

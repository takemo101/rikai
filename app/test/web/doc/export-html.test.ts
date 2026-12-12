// @vitest-environment jsdom
// 「HTML を保存」の組み立て（F71）：描いた本文を、1 つで完結する HTML にする純粋な部分と、全体の流れ（取得を差し替えて）。
// 見るもの：コメントの印・差分の印が入らない／子ページへのリンクが文字・外部リンクが残る／画像が `data:`・取れなければ代わりの文字／題・名前のエスケープ／スクリプトが 1 つもない（枠の `srcdoc` の中を除く）／
// 枠は隔離のまま（`sandbox="allow-scripts"`・`srcdoc`・CSP の `<meta>`）／書き出した文字列の検査（`auditExport`）。資料は作り物。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAX_BYTES, serialize } from '../../../src/web/doc/export/exportCommon';
import { HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import {
  auditExport,
  buildDocument,
  type ExportDeps,
  type Failed,
  finishBody,
  pairThemes,
} from '../../../src/web/doc/export/exportHtml';
import { exportHtml, RENDER_TIMEOUT_MS } from '../../../src/web/doc/export/exportPage';
import { HOST_SCRIPT } from '../../../src/web/doc/export/exportScript';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import * as mermaid from '../../../src/web/doc/render/mermaid';
import type { View } from '../../../src/web/lib/view';

// Mermaid の描画だけ、差し替えられる（既定は本物。描画が終わらない状態を作るときだけ、`mockImplementationOnce`）
vi.mock('../../../src/web/doc/render/mermaid', async (orig) => {
  const actual = await orig<typeof import('../../../src/web/doc/render/mermaid')>();
  return { ...actual, fillMermaid: vi.fn(actual.fillMermaid) };
});

const BT = '```';
const MD = { name: 'demo-v1.md', base64: '' };
const MD_PARTS = '<button id="rk-md-btn"></button><template id="rk-md" data-filename="demo-v1.md"></template>';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const SRCDOC =
  '<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'"><p id="x">枠</p>';

const article = (md: string): HTMLElement => {
  const el = document.createElement('article');
  el.append(mdToFragment(md, { slug: 'demo', kind: 'doc' }));
  return el;
};
const deps = (over: Partial<ExportDeps> = {}): ExportDeps => ({
  imageData: async () => PNG,
  frame: async (_n, fixed) => ({ srcdoc: SRCDOC, height: fixed ?? 333 }),
  ...over,
});
const docOf = (md: string, d = deps(), title = '題'): Promise<{ html: string; doc: Document; failed: Failed }> =>
  (async () => {
    const a = article(md);
    const failed = await finishBody(a, d);
    const doc = buildDocument(a, { title, generator: 'rikai 0.0.0', csp: HOST_CSP, toc: [], md: MD });
    const html = serialize(doc);
    return { html, doc, failed };
  })();

afterEach(() => vi.unstubAllGlobals());

test('子ページへのリンク（page:）は、ふつうの文字になる。外部リンク（http・mailto）は、rel つきで残る', async () => {
  const { doc } = await docOf('[子へ](page:child) と [外](https://example.com/a) と [メール](mailto:a@example.com)');
  const art = doc.querySelector('#article') as HTMLElement;
  expect(art.textContent).toContain('子へ と 外 と メール');
  expect(art.querySelector('a[data-page], a.pagelink')).toBeNull();
  expect(art.innerHTML).not.toContain('#/demo/child'); // トピックの内部の ID を、持ち出さない
  const links = [...art.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.getAttribute('rel')]);
  expect(links).toEqual([
    ['https://example.com/a', 'noopener noreferrer'],
    ['mailto:a@example.com', 'noopener noreferrer'],
  ]);
});

test('画像：assets の画像は、data: になる（alt・title は残す）。外部の画像は、元から表示しない扱いのまま', async () => {
  const seen: string[] = [];
  const { doc, failed, html } = await docOf(
    '![縞の画像](assets/a.png "縞のタイトル")\n\n![外](https://example.com/x.png)',
    deps({
      imageData: async (src) => {
        seen.push(src);
        return PNG;
      },
    }),
  );
  const img = doc.querySelector('#article img') as HTMLImageElement;
  expect(img.getAttribute('src')).toBe(PNG);
  expect(img.getAttribute('alt')).toBe('縞の画像');
  expect(img.getAttribute('title')).toBe('縞のタイトル');
  expect(seen).toEqual(['/asset/demo/a.png']);
  expect(failed).toEqual({ images: [], frames: [] });
  expect(doc.querySelectorAll('#article img')).toHaveLength(1); // 外部の画像は、`<img>` にならない
  expect(doc.querySelector('.img-blocked')?.textContent).toContain('外部画像は表示しません');
  expect(html).not.toContain('/asset/'); // assets の元の名前・パスを、持ち出さない
});

test('画像を取れなかったら、壊れた画像を残さず、代わりの文字（alt つき）にして、名前を知らせる', async () => {
  const { doc, failed } = await docOf(
    '![ない画像](assets/missing.png)\n\n![](assets/nameless.png)',
    deps({
      imageData: async () => {
        throw new Error('404');
      },
    }),
  );
  expect(doc.querySelectorAll('#article img')).toHaveLength(0);
  const texts = [...doc.querySelectorAll('#article .img-blocked')].map((e) => e.textContent);
  expect(texts).toEqual(['（画像を読み込めませんでした：ない画像）', '（画像を読み込めませんでした：画像）']);
  expect(failed.images).toEqual(['missing.png', 'nameless.png']); // 名前は、トーストで。文書には、入れない
  expect(doc.documentElement.outerHTML).not.toContain('missing.png');
});

test('画像の変換は、順に行う（同時に何枚も、読まない）', async () => {
  let running = 0;
  let peak = 0;
  await docOf(
    '![a](assets/1.png)\n\n![b](assets/2.png)\n\n![c](assets/3.png)',
    deps({
      imageData: async () => {
        peak = Math.max(peak, ++running);
        await Promise.resolve(); // 同時に走る呼び出しがあれば、ここで、重なる
        running--;
        return PNG;
      },
    }),
  );
  expect(peak).toBe(1);
});

test('画面の内部の印（図・数式・枠のソースの data-*・tabindex・loading）は、持ち出さない。アラートの種類（data-alert）は、残す', async () => {
  const { doc, html } = await docOf(
    `> [!NOTE]\n> 注意\n\n${BT}mermaid\ngraph TD; A-->B\n${BT}\n\n文中 $x^2$ です\n\n![a](assets/a.png)`,
  );
  expect(doc.querySelector('blockquote[data-alert="note"]')).not.toBeNull();
  expect(html).not.toMatch(/data-(mermaid|drawio|math|src|n|h|bid|bhash|tid)=/);
  expect(html).not.toContain('loading=');
  expect(doc.querySelector('#article')?.innerHTML).not.toContain('tabindex'); // 本文の中（スクリプトの文字は、別）
});

test('実行できる枠（html-app）：隔離したまま入る（sandbox は allow-scripts だけ・srcdoc・src なし）。固定の高さはそのまま・自動は測った高さ', async () => {
  const asked: Array<[number, number | null]> = [];
  const { doc, failed } = await docOf(
    `${BT}html-app height=240\n<p>一</p>\n${BT}\n\n${BT}html-app\n<p>二</p>\n${BT}`,
    deps({
      frame: async (n, fixed) => {
        asked.push([n, fixed]);
        return { srcdoc: SRCDOC, height: fixed ?? 333 };
      },
    }),
  );
  expect(asked).toEqual([
    [0, 240],
    [1, null],
  ]);
  const frames = [...doc.querySelectorAll<HTMLIFrameElement>('#article .htmlapp iframe')];
  expect(frames.map((f) => f.getAttribute('height'))).toEqual(['240', '333']);
  for (const f of frames) {
    expect(f.getAttribute('sandbox')).toBe('allow-scripts');
    expect(f.hasAttribute('src')).toBe(false);
    expect(f.getAttribute('srcdoc')).toBe(SRCDOC);
    expect(f.getAttribute('allow')).toBe('');
    expect(f.getAttribute('referrerpolicy')).toBe('no-referrer');
  }
  expect(doc.querySelector('.htmlapp .cap, .htmlapp .appsrc, .htmlapp button, .htmlapp .apptools')).toBeNull(); // 画面の道具・ソースは、持ち込まない
  for (const cap of doc.querySelectorAll('.htmlapp .appcap')) expect(cap.children.length).toBe(0); // 見出しの帯は、名前の文字だけ（枠の名前。子も属性もない）
  expect(doc.querySelector('.htmlapp .appcap')?.textContent).toBe('実行できる枠 1');
  expect(failed.frames).toEqual([]);
});

test('枠の中身を取れなかったら、空の枠を残さず、代わりの文字にして、知らせる', async () => {
  const { doc, failed } = await docOf(
    `${BT}html-app height=200\n<p>一</p>\n${BT}`,
    deps({
      frame: async () => {
        throw new Error('413');
      },
    }),
  );
  expect(doc.querySelector('iframe')).toBeNull();
  expect(doc.querySelector('.htmlapp')?.textContent).toContain('実行できる枠を書き出せませんでした');
  expect(failed.frames).toEqual(['実行できる枠 1']);
});

test('ホストの文書のスクリプトは、定数（HOST_SCRIPT）の 1 つだけ（枠の srcdoc の中は、属性の文字）。資料に書かれた <script>・イベント属性は入らない', async () => {
  const { html, doc } = await docOf(
    `<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n\n<a href="javascript:alert(3)">js</a>\n\n${BT}html-app height=200\n<script>1</script>\n${BT}`,
  );
  expect([...doc.querySelectorAll('script')].map((s) => s.textContent)).toEqual([HOST_SCRIPT]);
  expect(auditExport(html)).toEqual([]);
  const reparsed = new DOMParser().parseFromString(html, 'text/html');
  expect([...reparsed.querySelectorAll('script')].map((s) => s.textContent)).toEqual([HOST_SCRIPT]);
  expect(reparsed.querySelector('script')?.parentElement).toBe(reparsed.head);
  expect(html).not.toContain('alert(1)');
  expect(html).not.toMatch(/\son[a-z]+=/i);
  expect(html).not.toContain('javascript:');
});

test('題・名前は、エスケープされる（textContent）：タグの文字が、要素にならない', async () => {
  const evil = '</title><script>alert(1)</script><img src=x onerror=alert(2)>';
  const { html, doc } = await docOf('# 本文', deps(), evil);
  expect(doc.title).toBe(evil);
  expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;');
  const reparsed = new DOMParser().parseFromString(html, 'text/html');
  expect(reparsed.title).toBe(evil);
  expect(reparsed.querySelectorAll('img[onerror]')).toHaveLength(0);
  expect(reparsed.querySelectorAll('script')).toHaveLength(1); // 定数のスクリプトだけ（題の中の <script> は、文字）
  expect(reparsed.querySelector('script')?.textContent).toBe(HOST_SCRIPT);
  expect(auditExport(html)).toEqual([]);
});

test('文書の形：文字コード・ホストの CSP・viewport・generator が、先頭。保存した日時・合言葉・ポート・パスは入らない。印刷の CSS は、ボタンを隠す 1 つだけ', async () => {
  const { html, doc } = await docOf('# 題\n\n本文');
  expect(
    html.startsWith(
      '<!doctype html>\n<html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"',
    ),
  ).toBe(true);
  const metas = [...doc.head.querySelectorAll('meta')].map(
    (m) => m.getAttribute('name') ?? m.getAttribute('http-equiv') ?? 'charset',
  );
  expect(metas).toEqual(['charset', 'Content-Security-Policy', 'viewport', 'generator']);
  // スクリプトは、generator の直後（CSS・本文より前：保存した外観を、描く前に付ける）。外観のボタンは、本文の前
  expect(doc.querySelector('meta[name="generator"]')?.nextElementSibling?.tagName).toBe('SCRIPT');
  const btn = doc.querySelector('body > button#rk-theme') as HTMLButtonElement;
  expect(btn.getAttribute('aria-label')).toBe('ライトとダークを切り替える');
  expect(btn.getAttribute('title')).toBe('ライトとダークを切り替える');
  expect(btn.type).toBe('button');
  expect(btn.querySelectorAll('svg')).toHaveLength(2);
  expect(btn.nextElementSibling?.id).toBe('rk-md-btn'); // 外観のボタンの隣に、Markdown のダウンロード
  expect(doc.querySelector('meta[name="generator"]')?.getAttribute('content')).toBe('rikai 0.0.0');
  expect(doc.querySelector('meta[http-equiv]')?.getAttribute('content')).toBe(HOST_CSP);
  expect(html).not.toMatch(/\b(127\.0\.0\.1|localhost|rikai_t_|\?t=|\/tmp\/|\.rikai)/);
  expect(doc.querySelector('#article')?.getAttribute('style')).toBeNull(); // 画面の外の置き場の位置を、持ち込まない
  expect(doc.querySelector('#article')?.hasAttribute('inert')).toBe(false);
});

test('ライト・ダークの図：対にして、rk-light・rk-dark を付ける。描画に失敗した図は、1 つだけ（失敗の表示のまま）', () => {
  const mk = (cls: string, text: string) => {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    return el;
  };
  const host = document.createElement('div');
  const l1 = mk('mermaid-block', '図1');
  const l2 = mk('mermaid-block mermaid-error', '失敗');
  host.append(l1, l2);
  const d1 = mk('mermaid-block', '図1-dark');
  const d2 = mk('mermaid-block mermaid-error', '失敗');
  pairThemes([l1, l2], [d1, d2]);
  expect([...host.children].map((e) => `${e.className}|${e.textContent}`)).toEqual([
    'mermaid-block rk-light|図1',
    'mermaid-block rk-dark|図1-dark',
    'mermaid-block mermaid-error|失敗',
  ]);
});

// ---- 検査（書き出した文字列を、もう一度解釈して調べる） ----
const wrap = (body: string, head = `<script>${HOST_SCRIPT}</script>`, csp = HOST_CSP): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${head}</head><body>${MD_PARTS}${body}</body></html>`;

test('検査：安全な文書は、問題なし。スクリプト・イベント属性・外を読む要素・属性・CSS・緩んだ枠は、拾う', () => {
  expect(
    auditExport(
      wrap(
        '<p>ok</p><img src="data:image/png;base64,AA"><a href="https://e.com">x</a><svg><use href="#a"></use></svg>',
      ),
    ),
  ).toEqual([]);
  const bad: Array<[string, string]> = [
    ['<script>1</script>', 'スクリプトが、1 つではありません'],
    ['<p onclick="1">x</p>', 'イベント属性'],
    ['<img src="https://e.com/a.png">', '外を読みに行く src'],
    ['<img src="/asset/x/a.png">', '外を読みに行く src'],
    ['<img srcset="https://e.com/a.png 2x" src="data:image/png;base64,AA">', '外を読みに行く srcset'],
    ['<svg><image href="https://e.com/a.png"></image></svg>', 'SVG が、外を読みに行きます'],
    ['<a href="javascript:alert(1)">x</a>', '許可していない形のリンク'],
    ['<p style="background:url(https://e.com/a.png)">x</p>', 'style が、外を読みに行きます'],
    ['<style>@import "https://e.com/a.css"</style>', 'CSS が、外を読みに行きます'],
    ['<link rel="stylesheet" href="https://e.com/a.css">', '<link>'],
    [
      '<iframe sandbox="allow-scripts allow-same-origin" srcdoc="x"></iframe>',
      '枠の sandbox が、allow-scripts だけではありません',
    ],
    ['<iframe srcdoc="x"></iframe>', '枠の sandbox が、allow-scripts だけではありません'],
    ['<iframe sandbox="allow-scripts" src="https://e.com/"></iframe>', '枠が、srcdoc だけではありません'],
    ['<object data="https://e.com/a"></object>', '<object>'],
    ['<form action="https://e.com/"></form>', '<form>'],
    ['<base href="https://e.com/">', '<base>'],
  ];
  for (const [body, expected] of bad) {
    const problems = auditExport(wrap(body));
    expect(problems.join('|'), body).toContain(expected);
  }
  expect(auditExport('<!doctype html><p>CSP なし</p>')).toContain('CSP の <meta> がありません');
  expect(
    auditExport(wrap('<p>x</p>', '<meta http-equiv="refresh" content="0;url=https://e.com">')).join('|'),
  ).toContain('想定外の <meta>');
});

test('検査：ホストの CSP の <meta> は、<head> の中に 1 つだけ・内容は HOST_CSP と完全に一致。内容が違う・緩い・body の中・2 つ以上・別の http-equiv は、拒む', () => {
  const same = 'CSP の <meta> が、定数と一致しません';
  const bad: Array<[string, string, string]> = [
    ['内容が x', wrap('<p>ok</p>', undefined, 'x'), same],
    ['内容が空', wrap('<p>ok</p>', undefined, ''), same],
    ['緩い CSP（通信・外の読み込みを許す）', wrap('<p>ok</p>', undefined, 'default-src *; connect-src *'), same],
    ['HOST_CSP に 1 指示を足す', wrap('<p>ok</p>', undefined, `${HOST_CSP}; script-src *`), same],
    [
      'HOST_CSP から connect-src を除く',
      wrap('<p>ok</p>', undefined, HOST_CSP.replace(" connect-src 'none';", '')),
      same,
    ],
    [
      'head の CSP が緩く、body に正しい CSP',
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="x"><script>${HOST_SCRIPT}</script></head><body><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"></body></html>`,
      same,
    ],
    [
      'CSP が body の中だけ',
      `<!doctype html><html><head><meta charset="utf-8"><script>${HOST_SCRIPT}</script></head><body><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><p>x</p></body></html>`,
      'CSP の <meta> が、<head> の中にありません',
    ],
    [
      'CSP が 2 つ（どちらも正しい）',
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><script>${HOST_SCRIPT}</script></head><body><p>x</p></body></html>`,
      'CSP の <meta> が、2 つ以上あります',
    ],
    [
      'charset と別の http-equiv を、1 つの <meta> に持つ',
      wrap(
        '<p>x</p>',
        `<meta charset="utf-8" http-equiv="refresh" content="0;url=https://e.com"><script>${HOST_SCRIPT}</script>`,
      ),
      '想定外の <meta>',
    ],
  ];
  for (const [label, html, expected] of bad) expect(auditExport(html).join('|'), label).toContain(expected);
  // 大文字・小文字の違い（http-equiv の値）は、ブラウザと同じく、区別しない
  expect(auditExport(wrap('<p>x</p>').replace('Content-Security-Policy', 'content-security-policy'))).toEqual([]);
});

test("検査：枠（srcdoc）の中の CSP の <meta> は、通信を止める（connect-src 'none'）・中身のスクリプトより前・head の中。ないもの・緩いもの・あとに置いたものは、拒む", () => {
  const frame = (srcdoc: string): string =>
    wrap(`<iframe sandbox="allow-scripts" srcdoc="${srcdoc.replace(/"/g, '&quot;')}"></iframe>`);
  const meta = (c: string): string => `<meta http-equiv="Content-Security-Policy" content="${c}">`;
  const head = '<!doctype html>\n<meta charset="utf-8">';
  const none = '枠の CSP の <meta> が、通信を止めていません';
  expect(
    auditExport(frame(`${head}${meta("default-src 'none'; connect-src 'none'")}<script>1</script><p>枠</p>`)),
  ).toEqual([]);
  const bad: Array<[string, string]> = [
    ['CSP なし', `${head}<p>枠</p>`],
    ['内容が x', `${head}${meta('x')}<p>枠</p>`],
    ['connect-src が none でない', `${head}${meta("default-src 'none'; connect-src *")}<p>枠</p>`],
    ['connect-src を持たない', `${head}${meta("default-src 'none'")}<p>枠</p>`],
    ['スクリプトのあと', `${head}<script>1</script>${meta("connect-src 'none'")}<p>枠</p>`],
    ['body の中', `${head}<p>枠</p>${meta("connect-src 'none'")}`],
  ];
  for (const [label, srcdoc] of bad) expect(auditExport(frame(srcdoc)).join('|'), label).toContain(none);
});

test('検査：スクリプトは、定数と完全に一致する 1 つだけ。改変・追加・2 つ以上・属性つき（src・type=module・defer）・head の外・ないとき、は拒む', () => {
  expect(auditExport(wrap('<p>ok</p>'))).toEqual([]);
  const same = 'スクリプトが、定数と一致しません';
  const one = 'スクリプトが、1 つではありません';
  const cases: Array<[string, string, string]> = [
    ['改変（末尾に 1 文字）', wrap('<p>x</p>', `<script>${HOST_SCRIPT};</script>`), same],
    ['改変（先頭に 1 文字）', wrap('<p>x</p>', `<script> ${HOST_SCRIPT}</script>`), same],
    ['別の中身', wrap('<p>x</p>', '<script>alert(1)</script>'), same],
    ['src つき', wrap('<p>x</p>', '<script src="https://e.com/a.js"></script>'), same],
    ['type=module', wrap('<p>x</p>', `<script type="module">${HOST_SCRIPT}</script>`), same],
    ['defer', wrap('<p>x</p>', `<script defer>${HOST_SCRIPT}</script>`), same],
    ['2 つ（定数を 2 回）', wrap('<p>x</p>', `<script>${HOST_SCRIPT}</script><script>${HOST_SCRIPT}</script>`), one],
    ['定数 ＋ 別のスクリプト', wrap('<script>alert(1)</script>'), one],
    ['body の中の定数', wrap(`<script>${HOST_SCRIPT}</script>`, ''), same],
    ['ない', wrap('<p>x</p>', ''), one],
  ];
  for (const [label, html, expected] of cases) expect(auditExport(html).join('|'), label).toContain(expected);
  // body の中の定数（head ではない）
  expect(
    auditExport(wrap(`<script>${HOST_SCRIPT}</script>`, `<script>${HOST_SCRIPT}</script>`)).length,
  ).toBeGreaterThan(0);
});

test('検査の説明は、文書の中身を含まない（ログ・例外に出ても、資料の文字を漏らさない：N6）', () => {
  const problems = auditExport(
    wrap('<img src="https://secret.example/作り物の中身.png"><p onclick="作り物の中身">x</p>'),
  );
  expect(problems.length).toBeGreaterThan(0);
  expect(problems.join('')).not.toContain('作り物の中身');
  expect(problems.join('')).not.toContain('secret.example');
});

// ---- 全体の流れ（取得だけ差し替え。描画・無害化・数式・図・CSS は、本物） ----
const view: View = {
  slug: 'demo',
  page: 'root',
  version: 2,
  latest: 2,
  isLatest: true,
  readOnly: false,
  key: 'demo/root/2',
  topic: {} as View['topic'],
  pages: { root: { title: '全体の名前', parent: null, versions: 2, createdAt: '' } },
};

/** `Blob` の中身を、文字で読む */
function textOf(blob: Blob): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsText(blob);
  return promise;
}

function stubNetwork(over: { asset?: () => Promise<Response | object> } = {}): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(String(url));
      if (String(url).startsWith('/asset/')) {
        if (over.asset) return over.asset();
        return { ok: true, status: 200, blob: async () => new Blob(['PNGDATA'], { type: 'image/png' }) };
      }
      if (String(url).startsWith('/appframe/'))
        return {
          ok: true,
          status: 200,
          headers: new Headers({
            'Content-Security-Policy':
              "sandbox allow-scripts; default-src 'none'; connect-src 'none'; frame-ancestors 'self'",
          }),
          text: async () => '<!doctype html>\n<meta charset="utf-8">\n<script>1</script>\n<p>枠</p>',
        };
      return { ok: false, status: 404 };
    }),
  );
  return urls;
}

beforeEach(() => document.body.replaceChildren());

test('全体：題は最初の H1・なければページ名。コメントの印・差分の印・番号は入らない。画像は data:・枠は CSP つきの srcdoc。数式は描画済み。失敗した図は、失敗の表示のまま', async () => {
  const urls = stubNetwork();
  const md = `# 資料の題 <b>x</b>\n\n本文 $x^2$ です。[子](page:child)\n\n![絵](assets/p.png "題")\n\n${BT}mermaid\nthis is not a diagram\n${BT}\n\n${BT}html-app height=150\n<p>枠</p>\n${BT}\n`;
  const { blob, failed } = await exportHtml(view, md);
  const html = await textOf(blob);
  expect(failed).toEqual({ images: [], frames: [] });
  expect(urls).toEqual(['/asset/demo/p.png', '/appframe/demo/root/2/0']);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.title).toBe('資料の題 x'); // 見出しの文字（textContent）
  expect([...doc.querySelectorAll('script')].map((s) => s.textContent)).toEqual([HOST_SCRIPT]);
  expect(
    doc.querySelector('mark, .hl, .bno, .blk, .blk-thread, .diffbox, [data-bid], [data-tid], .changed'),
  ).toBeNull();
  expect(doc.querySelector('#article img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  expect(doc.querySelector('#article .math-inline .katex')).not.toBeNull(); // 数式は、描画済み
  expect(doc.querySelector('#article .mermaid-error .mm-err')?.textContent).toBe('図を描画できませんでした');
  const f = doc.querySelector<HTMLIFrameElement>('#article iframe') as HTMLIFrameElement;
  expect(f.getAttribute('sandbox')).toBe('allow-scripts');
  const srcdoc = f.getAttribute('srcdoc') as string;
  expect(srcdoc).toContain(
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'">',
  ); // sandbox・frame-ancestors は、meta で効かない：除く
  expect(srcdoc.indexOf('Content-Security-Policy')).toBeLessThan(srcdoc.indexOf('<script>')); // CSP が、中身のスクリプトより前
  expect(auditExport(html)).toEqual([]);
  expect(html).toContain('prefers-color-scheme:dark'); // OS の設定に従う
  expect(html.match(/@media print/g)).toHaveLength(1); // 印刷の CSS は、外観のボタンを隠す 1 つだけ
  expect(html).toContain('@media print{.rk-theme,.rk-mdbtn{display:none!important}}');
});

test('全体：H1 がなければ、ページ名が題', async () => {
  stubNetwork();
  const { blob } = await exportHtml(view, '本文だけ');
  const html = await textOf(blob);
  expect(new DOMParser().parseFromString(html, 'text/html').title).toBe('全体の名前');
});

test('全体：assets の画像を取れなかったら、書き出しは続き、代わりの文字と名前が返る（成功に見せない：呼ぶ側が、トーストで知らせる）', async () => {
  stubNetwork({ asset: async () => ({ ok: false, status: 404 }) });
  const { failed } = await exportHtml(view, '![ない](assets/gone.png)');
  expect(failed.images).toEqual(['gone.png']);
});

test('全体：描画が終わらないとき（上限を超えたとき）は、保存せず、エラー', async () => {
  stubNetwork();
  vi.useFakeTimers();
  try {
    // 図の描画（Mermaid の読み込み）が、返ってこない状態
    vi.mocked(mermaid.fillMermaid).mockImplementationOnce(() => new Promise<void>(() => {}));
    const caught = exportHtml(view, `${BT}mermaid\ngraph TD; A-->B\n${BT}`).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(RENDER_TIMEOUT_MS + 10);
    const e = await caught;
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toContain('描画が終わらなかった');
  } finally {
    vi.useRealTimers();
  }
});

test('全体：ファイル全体の上限（50 MB）を超えたら、保存せず、エラー', async () => {
  // 大きな画像（上限を超える 1 枚）。1 つ 5MB 超でも、そのまま埋め込む（警告ではなく）：合計が上限を超えたときだけ、拒む
  const big = new Blob([new Uint8Array(MAX_BYTES + 1024)], { type: 'image/png' });
  stubNetwork({ asset: async () => ({ ok: true, status: 200, blob: async () => big }) });
  await expect(exportHtml(view, '![大](assets/big.png)')).rejects.toThrow(/大きすぎます/);
});

test('全体：5MB を超える画像 1 枚は、そのまま埋め込む（上限の内側なら、保存できる）', async () => {
  const big = new Blob([new Uint8Array(6 * 1024 * 1024)], { type: 'image/png' });
  stubNetwork({ asset: async () => ({ ok: true, status: 200, blob: async () => big }) });
  const { blob, failed } = await exportHtml(view, '![大](assets/big.png)');
  expect(failed.images).toEqual([]);
  expect(blob.size).toBeGreaterThan(8 * 1024 * 1024); // base64 で、約 1.33 倍
  expect(blob.size).toBeLessThan(MAX_BYTES);
});

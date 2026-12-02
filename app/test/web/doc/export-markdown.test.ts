// @vitest-environment jsdom
// 「Markdown をダウンロード」（書き出した HTML に、元の Markdown を埋め込む：F71）：埋め込み（base64 の `<template>`）がバイト単位で元のとおり・悪性の入力で、HTML として解釈されない・
// `auditExport` が固定の `<template>` を許し、悪性の形を拒む・ファイル名・ボタンの動作（HOST_SCRIPT を、そのまま実行して）。資料は作り物。
import { afterEach, expect, test, vi } from 'vitest';
import { serialize } from '../../../src/web/doc/export/exportCommon';
import { HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import { auditExport, buildDocument } from '../../../src/web/doc/export/exportHtml';
import { exportHtml } from '../../../src/web/doc/export/exportPage';
import { HOST_SCRIPT, MD_BUTTON_ID, MD_TEMPLATE_ID } from '../../../src/web/doc/export/exportScript';
import type { View } from '../../../src/web/lib/view';

const view = (page = 'root', version = 2): View => ({
  slug: 'demo',
  page,
  version,
  latest: version,
  isLatest: true,
  readOnly: false,
  key: `demo/${page}/${version}`,
  topic: {} as View['topic'],
  pages: {
    root: { title: '全体', parent: null, versions: 2, createdAt: '' },
    sub: { title: '子', parent: 'root', versions: 1, createdAt: '' },
  },
});

const textOf = (blob: Blob): Promise<string> => {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsText(blob);
  return promise;
};
const bytesOf = (blob: Blob): Promise<Uint8Array> => {
  const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
  const r = new FileReader();
  r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
  r.onerror = () => reject(r.error);
  r.readAsArrayBuffer(blob);
  return promise;
};

/** 書き出した HTML を、読む側と同じ読み方で解釈して、`<template>` から、元のバイト列を取り出す */
function embedded(html: string): { bytes: Buffer; name: string | null } {
  const d = new DOMParser().parseFromString(html, 'text/html');
  const t = d.getElementById(MD_TEMPLATE_ID) as HTMLTemplateElement;
  return { bytes: Buffer.from(t.content.textContent ?? '', 'base64'), name: t.getAttribute('data-filename') };
}
const utf8 = (s: string): Buffer => Buffer.from(new TextEncoder().encode(s));

afterEach(() => vi.unstubAllGlobals());

const NASTY: Array<[string, string]> = [
  ['BOM・CRLF・末尾の空白・改行なし', '\uFEFF# 題\r\n\r\n本文です。  \r\n\t末尾の空白  '],
  ['HTML の特殊文字', '& < > " \' &amp; &lt;b&gt; &#13; &#0;'],
  ['テンプレート・スクリプトの閉じ', '</template><script>alert(1)</script>\n</script>\n<!--\n-->\n<![CDATA[x]]>'],
  ['イベント属性つきの画像', '<img src=x onerror="document.title=1">\n<svg onload=alert(1)></svg>'],
  ['CR だけ・LF だけ・CRLF', 'a\rb\nc\r\nd'],
  ['NUL・制御文字', 'a\u0000b\u0001c\u001fd\u007fe'],
  ['絵文字・結合文字・サロゲートペア', '😀👨‍👩‍👧‍👦🇯🇵é\u0301𠮷'],
  ['孤立したサロゲート（UTF-8 では U+FFFD になる：保存と同じ）', 'a\ud800b\udc00c'],
  ['日本語・全角空白・特殊な空白', '日本語　全角\u00a0\u2028\u2029\u200b'],
  ['空', ''],
];

for (const [label, md] of NASTY) {
  test(`埋め込み：${label}：書き出した HTML を再解釈して取り出した中身が、元の Markdown の UTF-8 と、バイト単位で一致する。検査も通る`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    const { blob } = await exportHtml(view(), md);
    const html = await textOf(blob);
    const got = embedded(html);
    expect(got.bytes.equals(utf8(md))).toBe(true);
    expect(got.name).toBe('demo-v2.md');
    expect(auditExport(html)).toEqual([]);
    // 資料の文字が、HTML として解釈されない：スクリプトは定数の 1 つだけ・イベント属性なし・template は 1 つ
    const d = new DOMParser().parseFromString(html, 'text/html');
    expect([...d.querySelectorAll('script')].map((s) => s.textContent)).toEqual([HOST_SCRIPT]);
    expect(d.querySelectorAll('template')).toHaveLength(1);
    expect(d.querySelector('[onerror], [onload]')).toBeNull();
  });
}

test('Markdown の文字は、そのままの形では、HTML の中に現れない（base64 の文字だけ）：</template>・</script>・<img onerror> が、字句解析の対象にならない', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 404 })),
  );
  const { blob } = await exportHtml(view(), '</template><script>alert(1)</script><img src=x onerror=alert(2)>');
  const html = await textOf(blob);
  const tpl = html.slice(html.indexOf('<template'), html.indexOf('</template>') + 11);
  expect(tpl).toMatch(/^<template id="rk-md" data-filename="demo-v2\.md">[A-Za-z0-9+/]+={0,2}<\/template>$/);
  expect(html.match(/<\/template>/g)).toHaveLength(1);
});

test('巨大（数 MB）：埋め込めて、バイト単位で一致する。HTML 全体の大きさ（上限の判定）に含まれる', () => {
  const md = `# 巨大\n\n${'日本語の段落です。😀\r\n'.repeat(250_000)}`; // 約 5 MB
  const d = buildDocument(document.createElement('article'), {
    title: '題',
    generator: 'rikai 0.0.0',
    csp: HOST_CSP,
    toc: [],
    md: { name: 'demo-v1.md', base64: utf8(md).toString('base64') },
  });
  const html = serialize(d);
  expect(html.length).toBeGreaterThan(6_000_000); // base64（約 1.33 倍）が、含まれている
  expect(embedded(html).bytes.equals(utf8(md))).toBe(true);
  expect(auditExport(html)).toEqual([]);
});

test('ファイル名：<トピック>-<ページ>-v<版>.md（F50 と同じ規則）。root はページ名なし', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 404 })),
  );
  for (const [v, name] of [
    [view('root', 3), 'demo-v3.md'],
    [view('sub', 1), 'demo-sub-v1.md'],
  ] as const) {
    const html = await textOf((await exportHtml(v, '本文')).blob);
    expect(embedded(html).name).toBe(name);
  }
});

test('ボタン：右上のダウンロード（aria-label・title にファイル名）・template は、body の直下。画像がない資料は .md・画像はあるが zip に入らない資料は「画像は含まれません」', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 404 })),
  );
  const d = new DOMParser().parseFromString(await textOf((await exportHtml(view(), '本文')).blob), 'text/html');
  const b = d.getElementById(MD_BUTTON_ID) as HTMLButtonElement;
  expect(b.type).toBe('button');
  expect(b.getAttribute('aria-label')).toBe('Markdown をダウンロード');
  expect(b.title).toContain('demo-v2.md');
  expect(b.title).not.toContain('画像');
  expect(d.getElementById(MD_TEMPLATE_ID)?.hasAttribute('data-zipname')).toBe(false);
  expect(b.previousElementSibling?.id).toBe('rk-theme'); // 外観のボタンの隣
  expect(d.getElementById(MD_TEMPLATE_ID)?.parentElement).toBe(d.body);
});

// ---- 検査 ----
const B64 = Buffer.from('# x').toString('base64');
const doc = (o: { tpl?: string; button?: boolean; extra?: string } = {}): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><script>${HOST_SCRIPT}</script></head><body>${
    o.button === false ? '' : `<button id="${MD_BUTTON_ID}"></button>`
  }${o.tpl ?? `<template id="rk-md" data-filename="demo-v1.md">${B64}</template>`}<main>${o.extra ?? ''}</main></body></html>`;

test('検査：固定の template（body の直下・id と data-filename だけ・中身は base64 の文字だけ）とボタンが、1 つずつ。空の Markdown（中身が空）も通る', () => {
  expect(auditExport(doc())).toEqual([]);
  expect(auditExport(doc({ tpl: '<template id="rk-md" data-filename="demo-v1.md"></template>' }))).toEqual([]);
});

test('検査：悪性・不正の形は、拒む（2 つ・id 違い・子要素あり・タグ・属性の追加・body の外・base64 でない・ファイル名の不正・ボタンなし・template なし）', () => {
  const t = (inner: string, attrs = 'id="rk-md" data-filename="demo-v1.md"'): string =>
    `<template ${attrs}>${inner}</template>`;
  const bad: Array<[string, string]> = [
    ['2 つ', doc({ tpl: t(B64) + t(B64) })],
    ['別の id', doc({ tpl: t(B64, 'id="rk-x" data-filename="demo-v1.md"') })],
    ['子要素あり', doc({ tpl: t('<b>x</b>') })],
    ['スクリプトが入っている', doc({ tpl: t('<script>alert(1)</script>') })],
    ['画像とイベント属性', doc({ tpl: t('<img src=x onerror=alert(1)>') })],
    ['文字に tag の形', doc({ tpl: t(`${B64}<`) })],
    ['base64 でない文字', doc({ tpl: t('# 元の Markdown') })],
    ['base64 の長さが不正', doc({ tpl: t('QUJD=') })],
    ['属性の追加（onclick）', doc({ tpl: t(B64, 'id="rk-md" data-filename="demo-v1.md" onclick="alert(1)"') })],
    ['属性の追加（data-x）', doc({ tpl: t(B64, 'id="rk-md" data-filename="demo-v1.md" data-x="1"') })],
    ['ファイル名がない', doc({ tpl: t(B64, 'id="rk-md"') })],
    ['ファイル名にパス', doc({ tpl: t(B64, 'id="rk-md" data-filename="../x.md"') })],
    ['ファイル名に空白', doc({ tpl: t(B64, 'id="rk-md" data-filename="a b.md"') })],
    ['ファイル名の拡張子', doc({ tpl: t(B64, 'id="rk-md" data-filename="demo.html"') })],
    ['ファイル名が隠しファイル', doc({ tpl: t(B64, 'id="rk-md" data-filename=".md"') })],
    ['main の中（body の直下でない）', doc({ tpl: '', extra: t(B64) })],
    ['template がない（ボタンだけ）', doc({ tpl: '' })],
    ['ボタンがない（template だけ）', doc({ button: false })],
    ['ボタンが 2 つ', doc({ extra: `<button id="${MD_BUTTON_ID}"></button>` })],
  ];
  for (const [label, html] of bad) expect(auditExport(html), label).not.toEqual([]);
});

// ---- ボタンの動作（HOST_SCRIPT を、そのまま実行する） ----

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];

function setup(
  b64: string,
  name = 'demo-v1.md',
  withTemplate = true,
): { blobs: Blob[]; revoked: string[]; clicks: HTMLAnchorElement[]; teardown: () => void } {
  document.body.innerHTML = `<button id="${MD_BUTTON_ID}" title="元"></button>${
    withTemplate ? `<template id="rk-md" data-filename="${name}">${b64}</template>` : ''
  }`;
  const blobs: Blob[] = [];
  const revoked: string[] = [];
  const clicks: HTMLAnchorElement[] = [];
  Object.assign(URL, {
    createObjectURL: (b: Blob) => {
      blobs.push(b);
      return `blob:fake/${blobs.length}`;
    },
    revokeObjectURL: (u: string) => revoked.push(u),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    clicks.push(this.cloneNode() as HTMLAnchorElement);
  });
  const added: Listener[] = [];
  for (const target of [window, document] as const) {
    const orig = target.addEventListener.bind(target) as (t: string, l: EventListenerOrEventListenerObject) => void;
    vi.spyOn(target, 'addEventListener').mockImplementation(((t: string, l: EventListenerOrEventListenerObject) => {
      added.push([target, t, l]);
      orig(t, l);
    }) as typeof window.addEventListener);
  }
  new Function(HOST_SCRIPT)();
  return {
    blobs,
    revoked,
    clicks,
    teardown: () => {
      for (const [t, type, l] of added) t.removeEventListener(type, l);
      vi.restoreAllMocks();
    },
  };
}

test('ボタン：template の base64 を、Blob（text/markdown;charset=utf-8）にして、<a download=ファイル名> を押す。バイト単位で、元のとおり（CRLF・BOM・NUL・絵文字・</script>）。URL は、あとで解く', async () => {
  vi.useFakeTimers();
  const md = '\uFEFF# 題\r\n</script></template>\u0000😀\r\n末尾  ';
  const s = setup(utf8(md).toString('base64'), 'demo-sub-v3.md');
  try {
    (document.getElementById(MD_BUTTON_ID) as HTMLElement).click();
    expect(s.blobs).toHaveLength(1);
    expect(s.blobs[0]?.type).toBe('text/markdown;charset=utf-8');
    vi.useRealTimers();
    expect(Buffer.from(await bytesOf(s.blobs[0] as Blob)).equals(utf8(md))).toBe(true);
    expect(s.clicks).toHaveLength(1);
    expect(s.clicks[0]?.getAttribute('download')).toBe('demo-sub-v3.md');
    expect(s.clicks[0]?.getAttribute('href')).toBe('blob:fake/1');
    expect(document.querySelector('a')).toBeNull(); // 一時の <a> は、残さない
  } finally {
    s.teardown();
  }
});

test('ボタン：Blob の URL は、少し遅らせて解く（ダウンロードを、始める前に、切らない）。空の Markdown は、0 バイトのファイル', async () => {
  vi.useFakeTimers();
  const s = setup('');
  try {
    (document.getElementById(MD_BUTTON_ID) as HTMLElement).click();
    expect(s.revoked).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(s.revoked).toEqual(['blob:fake/1']);
    expect((s.blobs[0] as Blob).size).toBe(0);
  } finally {
    vi.useRealTimers();
    s.teardown();
  }
});

test('ボタン：読めない中身（base64 が壊れている）は、何も保存せず、ボタンの title で知らせる。template がなければ、何もしない（壊れない）', () => {
  const s = setup('***not base64***');
  try {
    (document.getElementById(MD_BUTTON_ID) as HTMLElement).click();
    expect(s.blobs).toHaveLength(0);
    expect(document.getElementById(MD_BUTTON_ID)?.getAttribute('title')).toBe('ダウンロードできませんでした');
  } finally {
    s.teardown();
  }
  const t = setup('', 'x.md', false);
  try {
    (document.getElementById(MD_BUTTON_ID) as HTMLElement).click();
    expect(t.blobs).toHaveLength(0);
  } finally {
    t.teardown();
  }
});

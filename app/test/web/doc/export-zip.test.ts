// @vitest-environment jsdom
// 「Markdown ＋ 画像の zip」（F71）：zip を作る部品（`ZIP_SOURCE`：書き出した HTML のスクリプトに、そのまま入る文字列）を、**同じ文字列のまま実行して**、zip のバイト列を作り、
// 実際の `unzip -t`・`unzip -p`・Python の `zipfile` で、壊れていない・中身が元とバイト単位で一致することを確かめる。画像の名前の規則（書き出し側 TS と スクリプトの同名の関数）・`auditExport`・書き出し・ボタンの動作。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { isSafeAssetName } from '../../../src/shared/assetName';
import { HOST_CSP } from '../../../src/web/doc/export/exportFrames';
import { auditExport, type ExportDeps, finishBody } from '../../../src/web/doc/export/exportHtml';
import { exportHtml } from '../../../src/web/doc/export/exportPage';
import { HOST_SCRIPT, MD_BUTTON_ID, MD_TEMPLATE_ID } from '../../../src/web/doc/export/exportScript';
import { ZIP_SOURCE } from '../../../src/web/doc/export/exportZip';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import type { View } from '../../../src/web/lib/view';

interface Entry {
  name: string;
  data: Uint8Array;
}
interface Zip {
  crc32(b: Uint8Array): number;
  buildZip(e: Entry[]): Uint8Array;
  isSafeAssetName(n: unknown): boolean;
  dataUrlBytes(s: string): Uint8Array | null;
}
/** スクリプトと同じ文字列を、実行して、部品を取り出す */
const zip = new Function(
  `${ZIP_SOURCE}; return { crc32: crc32, buildZip: buildZip, isSafeAssetName: isSafeAssetName, dataUrlBytes: dataUrlBytes };`,
)() as Zip;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-zip-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
afterEach(() => vi.unstubAllGlobals());

/** zip のファイル名の一覧（Python の zipfile：UTF-8 の名前を、そのまま読む） */
const pyNames = (file: string): string[] =>
  JSON.parse(
    execFileSync(
      'python3',
      ['-c', 'import zipfile,sys,json\nprint(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))', file],
      { encoding: 'utf8' },
    ),
  ) as string[];

const u8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const rand = (n: number, seed = 1): Uint8Array => {
  const b = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    b[i] = x >> 16;
  }
  return b;
};

/** zip を、ファイルに書いて、実際の `unzip` で検査・展開する */
function unzip(bytes: Uint8Array, name = 'a.zip'): { test: ReturnType<typeof spawnSync>; dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(tmp, 'x-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  const t = spawnSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' });
  spawnSync('/usr/bin/unzip', ['-o', '-q', file, '-d', path.join(dir, 'out')]);
  return { test: t, dir: path.join(dir, 'out'), file };
}

test('crc32：標準の値（"123456789" → 0xCBF43926・空 → 0）。Python の zlib と、乱数のバイト列でも一致', () => {
  expect(zip.crc32(u8('123456789'))).toBe(0xcbf43926);
  expect(zip.crc32(new Uint8Array(0))).toBe(0);
  const data = rand(100_000, 7);
  const py = execFileSync('python3', ['-c', 'import sys,zlib;print(zlib.crc32(sys.stdin.buffer.read()))'], {
    input: Buffer.from(data),
  })
    .toString()
    .trim();
  expect(zip.crc32(data)).toBe(Number(py));
});

test('実際の unzip -t：壊れていない。展開すると、Markdown と assets の画像が、元とバイト単位で一致する（日本語・絵文字を含む Markdown・複数の画像・空のファイル・数 MB の画像）', () => {
  const md = '\uFEFF# 題 😀\r\n![a](assets/c-1.png)\r\n日本語　末尾  ';
  const entries: Entry[] = [
    { name: 'demo-v1.md', data: u8(md) },
    { name: 'assets/c-1.png', data: rand(300, 1) },
    { name: 'assets/c-2.jpg', data: rand(70_000, 2) },
    { name: 'assets/empty.gif', data: new Uint8Array(0) },
    { name: 'assets/big.webp', data: rand(4_500_000, 3) },
  ];
  const r = unzip(zip.buildZip(entries));
  expect(r.test.status, String(r.test.stdout) + String(r.test.stderr)).toBe(0);
  expect(String(r.test.stdout)).toContain('No errors detected');
  for (const e of entries)
    expect(Buffer.from(fs.readFileSync(path.join(r.dir, e.name))).equals(Buffer.from(e.data)), e.name).toBe(true);
  // ファイル数（ディレクトリは、ファイルのパスから作られる）
  const list = execFileSync('/usr/bin/unzip', ['-Z1', r.file], { encoding: 'utf8' }).trim().split('\n');
  expect(list).toEqual(entries.map((e) => e.name));
});

test('Python の zipfile：testzip が None（CRC が合う）・ファイル名は UTF-8（汎用ビット 11）・圧縮なし（STORE）・更新日時は固定（1980-01-01 00:00:00）・内容が一致', () => {
  const entries: Entry[] = [
    { name: 'x-v1.md', data: u8('# 本文\n') },
    { name: 'assets/c-9.png', data: rand(5000, 9) },
  ];
  const f = unzip(zip.buildZip(entries), 'p.zip').file;
  const out = execFileSync(
    'python3',
    [
      '-c',
      `import zipfile,sys,json
z=zipfile.ZipFile(sys.argv[1])
print(json.dumps({'bad':z.testzip(),'info':[[i.filename,i.flag_bits,i.compress_type,list(i.date_time),i.file_size,i.CRC] for i in z.infolist()]}))`,
      f,
    ],
    { encoding: 'utf8' },
  );
  const j = JSON.parse(out) as { bad: string | null; info: Array<[string, number, number, number[], number, number]> };
  expect(j.bad).toBeNull();
  expect(j.info.map((i) => i[0])).toEqual(['x-v1.md', 'assets/c-9.png']);
  for (const [i, e] of j.info.map((i, k) => [i, entries[k] as Entry] as const)) {
    expect(i[1] & 0x800, '汎用ビット 11（UTF-8）').toBe(0x800);
    expect(i[2], 'STORE').toBe(0);
    expect(i[3], '更新日時は固定').toEqual([1980, 1, 1, 0, 0, 0]);
    expect(i[4]).toBe(e.data.length);
    expect(i[5]).toBe(zip.crc32(e.data));
  }
});

test('同じ入力からは、同じバイト列（書き出した日時・乱数を入れない：N6）', () => {
  const e: Entry[] = [
    { name: 'a.md', data: u8('x') },
    { name: 'assets/b.png', data: rand(10) },
  ];
  expect(Buffer.from(zip.buildZip(e)).equals(Buffer.from(zip.buildZip(e)))).toBe(true);
});

test('CRC を壊した zip は、unzip -t が失敗する（検査の道具が、本当に CRC を見ている）', () => {
  const z = zip.buildZip([{ name: 'a.md', data: u8('hello world') }]);
  const bad = new Uint8Array(z);
  bad[30 + 'a.md'.length] ^= 0xff; // データの 1 バイトを壊す（CRC は、そのまま）
  expect(unzip(bad).test.status).not.toBe(0);
  expect(unzip(z).test.status).toBe(0);
});

// ---- 名前の規則（許可リストは shared/assetName.ts：test/shared/assetName.test.ts が、一覧で試す） ----

test('画像の名前：zip のスクリプトの関数は、shared の許可リストと同じ結果（日本語・空白は通る。区切り・..・予約名・制御文字は、通らない）', () => {
  for (const n of ['a.png', '設計 図.png', '😀 絵文字.png', "図 #1 (最終) 'v2'.png"]) {
    expect(isSafeAssetName(n), n).toBe(true);
    expect(zip.isSafeAssetName(n), `script ${n}`).toBe(true);
  }
  for (const n of [
    '',
    '..',
    '../x.png',
    'a/b.png',
    'a\\b.png',
    'CON.png',
    'a\u0000b.png',
    '設計/図.png',
    'a.',
    '.hidden',
    null,
  ])
    expect(zip.isSafeAssetName(n), `script ${String(n)}`).toBe(false);
});

test('dataUrlBytes：data:image/…;base64 だけ。バイト列が、元と一致する。ほかの形・壊れた base64 は、null', () => {
  const png = rand(1000, 5);
  const url = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
  expect(Buffer.from(zip.dataUrlBytes(url) as Uint8Array).equals(Buffer.from(png))).toBe(true);
  for (const bad of [
    '',
    'data:text/html;base64,AAAA',
    'data:image/png,AAAA',
    'https://example.com/a.png',
    '/asset/x/a.png',
    'data:image/png;base64,***',
    null as unknown as string,
  ])
    expect(zip.dataUrlBytes(bad), String(bad)).toBeNull();
});

// ---- 書き出し：画像に名前を付ける・zip の名前・検査 ----

const PNG = `data:image/png;base64,${Buffer.from(rand(64, 4)).toString('base64')}`;
const deps = (): ExportDeps => ({ imageData: async () => PNG, frame: async () => ({ srcdoc: '', height: 200 }) });
const article = (md: string, slug = 'demo'): HTMLElement => {
  const el = document.createElement('article');
  el.append(mdToFragment(md, { slug, kind: 'doc' }));
  return el;
};

test('finishBody：assets の画像に、元の名前（data-rk-asset）を付ける。安全でない名前・サブディレクトリ・生の HTML が持つ data-rk-asset は、付けない／外す', async () => {
  const a = article(
    [
      '![a](assets/c-1.png)',
      '![b](assets/sub/c-2.png)',
      '![c](assets/CON.png)',
      '![d](assets/a..b.png)',
      '<img src="assets/c-3.png" data-rk-asset="../../evil.png">',
      '<img src="data:image/png;base64,AAAA" data-rk-asset="inline.png">',
    ].join('\n\n'),
  );
  await finishBody(a, deps());
  const marks = [...a.querySelectorAll('img')].map((i) => i.getAttribute('data-rk-asset'));
  expect(marks).toEqual(['c-1.png', null, null, null, 'c-3.png', null]);
  expect(a.innerHTML).not.toContain('evil');
});

const view = (): View => ({
  slug: 'demo',
  page: 'root',
  version: 3,
  latest: 3,
  isLatest: true,
  readOnly: false,
  key: 'demo/root/3',
  topic: {} as View['topic'],
  pages: { root: { title: '全体', parent: null, versions: 3, createdAt: '' } },
});
const stub = (assets: Record<string, Uint8Array>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const name = decodeURIComponent(String(url).split('/').slice(3).join('/'));
      const data = assets[name];
      return data
        ? { ok: true, status: 200, blob: async () => new Blob([data as BlobPart], { type: 'image/png' }) }
        : { ok: false, status: 404 };
    }),
  );
const textOf = (blob: Blob): Promise<string> => {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsText(blob);
  return promise;
};
const tplOf = (html: string): HTMLTemplateElement =>
  new DOMParser().parseFromString(html, 'text/html').getElementById(MD_TEMPLATE_ID) as HTMLTemplateElement;

test('画像がある資料：template に data-zipname（<名前>.zip）・ボタンの title に zip と取得できなかった画像の数。画像がない・取得できない資料は、.md だけ', async () => {
  stub({ 'c-1.png': rand(50, 1), 'c-2.png': rand(60, 2) });
  const md = '![a](assets/c-1.png)\n\n![b](assets/c-2.png)\n\n![c](assets/c-1.png)\n\n![x](assets/missing.png)';
  const html = await textOf((await exportHtml(view(), md)).blob);
  const t = tplOf(html);
  expect(t.getAttribute('data-filename')).toBe('demo-v3.md');
  expect(t.getAttribute('data-zipname')).toBe('demo-v3.zip');
  const d = new DOMParser().parseFromString(html, 'text/html');
  const title = (d.getElementById(MD_BUTTON_ID) as HTMLElement).title;
  expect(title).toContain('demo-v3.zip');
  expect(title).toContain('読み込めなかった画像 1 枚は含まれません');
  expect(auditExport(html)).toEqual([]);
  // 取得できない画像だけ → 代わりの文字になる → zip なし
  const only = await textOf((await exportHtml(view(), '![x](assets/missing.png)')).blob);
  expect(tplOf(only).hasAttribute('data-zipname')).toBe(false);
  expect(auditExport(only)).toEqual([]);
  // 安全でない名前の画像だけ → zip なし・title に「画像は含まれません」
  stub({ 'CON.png': rand(5) });
  const unsafe = await textOf((await exportHtml(view(), '![x](assets/CON.png)')).blob);
  expect(tplOf(unsafe).hasAttribute('data-zipname')).toBe(false);
  expect(
    (new DOMParser().parseFromString(unsafe, 'text/html').getElementById(MD_BUTTON_ID) as HTMLElement).title,
  ).toContain('画像は含まれません');
});

test('画像は、HTML に 1 回だけ（二重に埋め込まない）：同じ画像を 3 回参照しても、zip 用の別のコピーは、ない', async () => {
  const bytes = rand(20_000, 8);
  stub({ 'c-1.png': bytes });
  const html = await textOf((await exportHtml(view(), '![a](assets/c-1.png)\n\n![b](assets/c-1.png)')).blob);
  const b64 = Buffer.from(bytes).toString('base64');
  // 本文の img 2 つ（同じ画像の参照 2 回）の src の data: だけ。ほかの場所（template・属性）に、増えていない
  expect(html.split(b64).length - 1).toBe(2);
});

// ---- 検査：悪性の data-rk-asset ----

const B64 = Buffer.from('# x').toString('base64');
const docWith = (o: { img?: string; tpl?: string } = {}): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HOST_CSP}"><script>${HOST_SCRIPT}</script></head><body><button id="${MD_BUTTON_ID}"></button>${
    o.tpl ?? `<template id="rk-md" data-filename="demo-v1.md" data-zipname="demo-v1.zip">${B64}</template>`
  }<main>${o.img ?? `<img src="${PNG}" data-rk-asset="c-1.png">`}</main></body></html>`;

test('検査：data-rk-asset が、安全な名前・img・data: の画像のときだけ通る。zip の名前は、画像があるときだけ・Markdown の名前の .zip', () => {
  expect(auditExport(docWith())).toEqual([]);
  const noZip = `<template id="rk-md" data-filename="demo-v1.md">${B64}</template>`;
  expect(auditExport(docWith({ img: '<p>画像なし</p>', tpl: noZip }))).toEqual([]);
  const bad: Array<[string, string]> = [
    ['../x', docWith({ img: `<img src="${PNG}" data-rk-asset="../x.png">` })],
    ['a/b', docWith({ img: `<img src="${PNG}" data-rk-asset="a/b.png">` })],
    ['空', docWith({ img: `<img src="${PNG}" data-rk-asset="">` })],
    ['長い', docWith({ img: `<img src="${PNG}" data-rk-asset="${'a'.repeat(129)}">` })],
    ['制御文字', docWith({ img: `<img src="${PNG}" data-rk-asset="a&#1;b.png">` })],
    ['予約名', docWith({ img: `<img src="${PNG}" data-rk-asset="NUL.png">` })],
    ['img 以外', docWith({ img: `<p data-rk-asset="c-1.png">x</p><img src="${PNG}" data-rk-asset="c-1.png">` })],
    ['data: でない src', docWith({ img: `<img src="https://e.com/a.png" data-rk-asset="c-1.png">` })],
    ['画像でない data:', docWith({ img: `<img src="data:text/html;base64,AAAA" data-rk-asset="c-1.png">` })],
    ['zip の名前があるのに、画像がない', docWith({ img: '<p>x</p>' })],
    ['画像があるのに、zip の名前がない', docWith({ tpl: noZip })],
    [
      'zip の名前が違う',
      docWith({ tpl: `<template id="rk-md" data-filename="demo-v1.md" data-zipname="other.zip">${B64}</template>` }),
    ],
    [
      'zip の名前に パス',
      docWith({
        tpl: `<template id="rk-md" data-filename="demo-v1.md" data-zipname="../demo-v1.zip">${B64}</template>`,
      }),
    ],
  ];
  for (const [label, html] of bad) expect(auditExport(html), label).not.toEqual([]);
});

// ---- ボタン：zip のダウンロード（HOST_SCRIPT を、そのまま実行する） ----

test('ボタン：画像がある資料は、<名前>.zip（application/zip）を押す。中身は、unzip で展開して、Markdown と画像が元とバイト一致。同じ名前は 1 つ・安全でない名前・data: でない画像は入らない', async () => {
  const md = '# 題 😀\r\n![a](assets/c-1.png)\r\n</script>';
  const imgA = rand(3000, 11);
  const imgB = rand(5000, 12);
  const b64 = (b: Uint8Array): string => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
  document.body.innerHTML = `<button id="${MD_BUTTON_ID}"></button><template id="rk-md" data-filename="demo-v3.md" data-zipname="demo-v3.zip">${Buffer.from(md).toString('base64')}</template><main>
    <img src="${b64(imgA)}" data-rk-asset="c-1.png"><img src="${b64(imgA)}" data-rk-asset="c-1.png">
    <img src="${b64(imgB)}" data-rk-asset="c-2.png"><img src="${b64(imgA)}" data-rk-asset="設計 図.png">
    <img src="${b64(imgB)}" data-rk-asset="../evil.png"><img src="${b64(imgB)}" data-rk-asset="a/b.png"><img src="${b64(imgB)}" data-rk-asset="NUL.png">
    <img src="https://example.com/x.png" data-rk-asset="remote.png"><img src="${b64(imgB)}"></main>`;
  const blobs: Blob[] = [];
  Object.assign(URL, {
    createObjectURL: (b: Blob) => {
      blobs.push(b);
      return `blob:fake/${blobs.length}`;
    },
    revokeObjectURL: () => {},
  });
  const clicks: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    clicks.push(this.getAttribute('download') ?? '');
  });
  new Function(HOST_SCRIPT)();
  (document.getElementById(MD_BUTTON_ID) as HTMLElement).click();
  expect(clicks).toEqual(['demo-v3.zip']);
  expect(blobs[0]?.type).toBe('application/zip');
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blobs[0] as Blob);
  });
  const r = unzip(bytes);
  expect(r.test.status).toBe(0);
  const list = execFileSync('/usr/bin/unzip', ['-Z1', r.file], { encoding: 'utf8' }).trim().split('\n');
  expect(pyNames(r.file)).toEqual(['demo-v3.md', 'assets/c-1.png', 'assets/c-2.png', 'assets/設計 図.png']);
  expect(list).toHaveLength(4);
  expect(fs.readFileSync(path.join(r.dir, 'demo-v3.md')).equals(Buffer.from(md))).toBe(true);
  expect(fs.readFileSync(path.join(r.dir, 'assets/c-1.png')).equals(Buffer.from(imgA))).toBe(true);
  expect(fs.readFileSync(path.join(r.dir, 'assets/c-2.png')).equals(Buffer.from(imgB))).toBe(true);
  // 日本語・空白の名前：実際の展開（Apple の ditto）で、そのままの名前のファイルになる
  const dd = `${r.file}.ditto`;
  expect(spawnSync('/usr/bin/ditto', ['-x', '-k', r.file, dd]).status).toBe(0);
  expect(fs.readFileSync(path.join(dd, 'assets', '設計 図.png')).equals(Buffer.from(imgA))).toBe(true);
  // 外へ書かれていない（zip slip）
  expect(fs.existsSync(path.join(r.dir, '..', 'evil.png'))).toBe(false);
  expect(fs.existsSync(path.join(r.dir, 'evil.png'))).toBe(false);
  vi.restoreAllMocks();
});

// ---- 日本語・空白を含む画像名（0.2.3）：参照 → 取得の URL → 名前（zip の中のファイル名） ----

test('日本語・空白の名前：zip のファイル名は UTF-8（Python の zipfile・unzip -t・ditto が、そのままの名前で読む）', () => {
  const names = ['設計 図.png', '😀 絵文字.png', "図 #1 (最終) 'v2'.png", '100%.png', 'か\u3099.png'];
  const entries: Entry[] = [
    { name: 'demo-v1.md', data: u8('# 題\n') },
    ...names.map((n, i) => ({ name: `assets/${n}`, data: rand(100 + i, i + 1) })),
  ];
  const r = unzip(zip.buildZip(entries), 'j.zip');
  expect(r.test.status, String(r.test.stdout) + String(r.test.stderr)).toBe(0);
  expect(pyNames(r.file)).toEqual(entries.map((e) => e.name));
  const dd = `${r.file}.ditto`;
  expect(spawnSync('/usr/bin/ditto', ['-x', '-k', r.file, dd]).status).toBe(0);
  for (const e of entries.slice(1))
    expect(fs.readFileSync(path.join(dd, e.name)).equals(Buffer.from(e.data)), e.name).toBe(true);
});

test('書き出し：日本語・空白の名前の画像（<> ・%20・%XX・生の文字の参照）を、1 回だけデコードした名前で取得し、data-rk-asset に、元の名前を付ける。zip になる', async () => {
  const fetched: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(String(url));
      const name = decodeURIComponent(String(url).split('/').slice(3).join('/'));
      return name === '設計 図.png' || name === '設計.png'
        ? { ok: true, status: 200, blob: async () => new Blob([rand(40, 3) as BlobPart], { type: 'image/png' }) }
        : { ok: false, status: 404 };
    }),
  );
  const md = [
    '![a](<assets/設計 図.png>)',
    '![b](assets/設計%20図.png)',
    '![c](assets/%E8%A8%AD%E8%A8%88.png)',
    '![d](assets/設計.png)',
  ].join('\n\n');
  const out = await exportHtml(view(), md);
  expect(out.failed).toEqual({ images: [], frames: [] });
  const html = await textOf(out.blob);
  expect(tplOf(html).getAttribute('data-zipname')).toBe('demo-v3.zip');
  expect(auditExport(html)).toEqual([]);
  const d = new DOMParser().parseFromString(html, 'text/html');
  expect([...d.querySelectorAll('img')].map((i) => i.getAttribute('data-rk-asset'))).toEqual([
    '設計 図.png',
    '設計 図.png',
    '設計.png',
    '設計.png',
  ]);
  expect(fetched.every((u) => !u.includes('%25'))).toBe(true); // 二重にエンコードしない
});

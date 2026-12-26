// @vitest-environment jsdom
// ボードの「HTML を保存」（F80）：書き出した文書（`buildBoardDocument`・`assembleBoardDoc`）と、その検査（`auditBoardExport`）・画像を読む部品（`loadBoardImages`）・上限・`exportBoardHtml`（`fetch` は差し替え）。
// 確かめること：文書の骨組み（CSP が最初の子・スクリプトは定数 1 つ・CSP は、そのスクリプトの SHA-256 だけを許す・`<img>` なし・`data:` は、画像の `<style>` だけ・外への参照 0）／
// フレームの数・順序・`id`・題・説明・メモ・変更の説明・画像の名前は、ボードと一致（画面の `FrameCard` などと同じ作りは `export-board-parity.test.tsx`）／同じ名前の画像は、データを 1 回だけ入れる／
// AI の文字は、文字として出る（`<img onerror>`・`</style>`・`</title>`・引用符・`&` が、要素・属性にならない）／**検査が、壊した文書（スクリプトの書き換え・足したスクリプト・イベント属性・外への参照・SVG の `data:`・形式の偽装・CSP の書き換え・
// コメント・フレームの欠け・並べ替え・文字の改変・クラスの改変・許可していない要素・画像の番号のずれ）を、1 つ残らず拒む**。資料は、作り物。
import { createHash } from 'node:crypto';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { type Board, normBoard, readBoard, serializeBoard } from '../../../src/shared/board';
import boardCss from '../../../src/web/board/board.css?raw';
import { auditBoardExport } from '../../../src/web/doc/export/auditBoardExport';
import {
  BOARD_EXPORT_BYTES_MAX,
  BOARD_JSON_LABEL,
  boardHtmlSaved,
  boardTooLarge,
} from '../../../src/web/doc/export/boardExportText';
import {
  assembleBoardDoc,
  exportBoardHtml,
  type LoadedImage,
  loadBoardImages,
} from '../../../src/web/doc/export/exportBoard';
import { buildBoardDocument, embedPlan } from '../../../src/web/doc/export/exportBoardDom';
import { BOARD_SCRIPT_SHA256, STANDALONE_BOARD_SCRIPT } from '../../../src/web/doc/export/exportBoardScript';
import {
  BOARD_CSP,
  BOARD_IMAGES_STYLE_ID,
  BOARD_STYLE,
  imagesCss,
  parseImagesCss,
  sniffImageKind,
} from '../../../src/web/doc/export/exportBoardStyle';
import { assertExportable, ExportError, serialize } from '../../../src/web/doc/export/exportCommon';
import type { View } from '../../../src/web/lib/view';

const EVIL = '<img src=x onerror=alert(1)>';
/** `exportBoardHtml` が読む分の view（動画の状態なし） */
const viewOf = (slug: string) => ({ slug, page: 'root', topic: { frames: undefined } }) as unknown as View;
const asset = (rev: number, hist: Array<{ image: string; rev: number }> = [], w = 800, h = 600) => ({
  w,
  h,
  sha: '0123456789abcdef',
  rev,
  hist: hist.map((x) => ({ ...x, w, h, sha: '0000000000000001' })),
});
const BOARD: Board = {
  aspect: '4:3',
  frames: [
    { id: 'a', image: 'a.png', title: '一つ目', caption: '説明 1', note: 'メモ 1', asset: asset(1) },
    {
      id: 'b',
      image: 'b2.jpg',
      title: `二つ目 ${EVIL}`,
      caption: '<script>alert(2)</script>',
      note: '音：なし "&\' <b>',
      change: '</style><img src=y onerror=alert(3)>',
      asset: asset(2, [{ image: 'b1.jpg', rev: 1 }], 1200, 900),
    },
    { id: 'c', image: 'c.png', title: '三つ目 </title><b>x</b>' }, // 画像がまだない（asset なし）
    { id: 'd', image: 'a.png', title: '四つ目（一つ目と同じ画像）', asset: asset(1) },
  ],
};
const INFO = { title: '画面遷移 <&>"', version: 3 };

/** 先頭のバイトが、その形式の、作り物の画像（中身は、検査に通るだけの大きさ） */
const MAGIC = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff, 0xe0],
  gif: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
  webp: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
} as const;
const bytesOf = (kind: keyof typeof MAGIC, size = 64): Uint8Array => {
  const out = new Uint8Array(size);
  out.set(MAGIC[kind]);
  return out;
};
const b64Of = (kind: keyof typeof MAGIC, size = 64): string => Buffer.from(bytesOf(kind, size)).toString('base64');
const IMAGES = new Map<string, LoadedImage>([
  ['a.png', { kind: 'png', b64: b64Of('png') }],
  ['b2.jpg', { kind: 'jpeg', b64: b64Of('jpeg') }],
]);

const build = (board: Board = BOARD, images: ReadonlyMap<string, LoadedImage> = IMAGES) =>
  assembleBoardDoc(board, INFO, images);
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');
const audit = (html: string, board: Board = BOARD): string[] => auditBoardExport(html, board, INFO);
const $ = (doc: Document, sel: string): Element => {
  const el = doc.querySelector(sel);
  if (!el) throw new Error(`見つかりません：${sel}`);
  return el;
};
/** 書き出した文書を、DOM で壊して、文字列に戻す */
const broken = (fn: (doc: Document) => void): string => {
  const doc = parse(build().html);
  fn(doc);
  return `<!doctype html>\n${doc.documentElement.outerHTML}\n`;
};

let HTML = '';
beforeAll(() => {
  HTML = build().html;
});

// ---- 骨組み・安全 ----

test('正しい文書は、検査を通る（画像あり・画像なし〔札〕・同じ画像の 2 回・全部なし）', () => {
  const { html, problems, lost } = build();
  expect(problems).toEqual([]);
  expect(lost).toEqual([3]); // 画像がまだない 3 つ目だけ、札
  expect(build(BOARD, new Map()).problems).toEqual([]);
  expect(build(BOARD, new Map()).lost).toEqual([1, 2, 3, 4]);
  expect(html.startsWith('<!doctype html>')).toBe(true);
});

test('骨組み：<head> の子は 9 つ（CSP が最初・文字コードは先頭 1024 バイト以内）・スクリプトは定数 1 つ・<img>・<link>・<base>・<iframe>・<form> はない・コメントなし', () => {
  const doc = parse(HTML);
  expect(doc.head.children).toHaveLength(9);
  expect(doc.head.firstElementChild?.getAttribute('content')).toBe(BOARD_CSP);
  expect(new TextEncoder().encode(HTML.slice(0, HTML.indexOf('<meta charset="utf-8">') + 22)).length).toBeLessThan(
    1024,
  );
  expect(doc.querySelectorAll('script')).toHaveLength(1);
  expect($(doc, 'script').textContent).toBe(STANDALONE_BOARD_SCRIPT);
  expect($(doc, 'script').attributes).toHaveLength(0);
  expect(
    doc.querySelectorAll('img, link, base, iframe, form, object, embed, canvas, video, audio, input, textarea'),
  ).toHaveLength(0);
  expect(doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT).nextNode()).toBeNull();
});

test('CSP：すべてを止め、スクリプトは、定数のスクリプトの SHA-256 だけ。通信・フレーム・フォーム・base・object は止まる。画像・フォントは data: だけ', () => {
  expect(BOARD_CSP).toBe(
    `default-src 'none'; script-src 'sha256-${BOARD_SCRIPT_SHA256}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`,
  );
  expect(BOARD_CSP).not.toContain('connect-src');
  expect(BOARD_CSP).not.toMatch(/https?:/);
});

test('スクリプトの SHA-256 は、定数のスクリプトから求めた値と一致する（スクリプトを変えたら、BOARD_SCRIPT_SHA256 も変える）', () => {
  const hash = createHash('sha256').update(STANDALONE_BOARD_SCRIPT, 'utf8').digest('base64');
  expect(BOARD_SCRIPT_SHA256, `正しい値：${hash}`).toBe(hash);
});

test('スクリプトに、AI の文字・外への通信・eval・innerHTML・動的 import がない（通信 API を使わない）', () => {
  const s = STANDALONE_BOARD_SCRIPT;
  expect(s).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval|importScripts|Function)\b/);
  expect(s).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|dangerouslySetInnerHTML/);
  expect(s).not.toMatch(/https?:\/\//);
  expect(s).not.toContain('import(');
  expect(s).toMatch(/^[\x20-\x7e\n]*$/); // 日本語を直に置かない（ASCII だけ）
  for (const f of BOARD.frames) expect(s).not.toContain(f.id === 'a' ? '一つ目' : f.title);
});

test('定数の <style>：画面の board.css をそのまま含む・外への url()・@import・data: を持たない（data: は、画像の <style> だけ）', () => {
  expect(BOARD_STYLE.startsWith(boardCss)).toBe(true);
  expect(BOARD_STYLE).not.toMatch(/@import|url\(|expression\(|javascript:|image-set\(/i);
  expect(boardCss.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/transition|animation|@keyframes/); // 書き出しと、動きの差を作らない（画面の CSS の決まり：コメントは除く）
});

test('data: は、画像の <style> の `.rk-im-<番号>{background-image:…}` だけ。同じ画像は 1 回だけ（a.png を 2 つのフレームが使う）', () => {
  const doc = parse(HTML);
  const css = $(doc, `#${BOARD_IMAGES_STYLE_ID}`).textContent ?? '';
  expect(css.split('\n')).toHaveLength(2); // a.png・b2.jpg の 2 つ
  expect(css.match(/data:image/g)).toHaveLength(2);
  expect(HTML.split('data:image')).toHaveLength(3);
  // フレーム 1・4 は、同じ番号の画像
  const used = [...doc.querySelectorAll('ul.bd-grid > li.bd-card > .bd-im > .bd-fimg')].map((e) =>
    [...e.classList].find((c) => /^rk-im-\d+$/.test(c)),
  );
  expect(used).toEqual(['rk-im-1', 'rk-im-2', undefined, 'rk-im-1']);
  expect(embedPlan(BOARD, [true, true, false, true])).toEqual([1, 2, null, 1]);
});

// ---- 中身は、ボードと一致 ----

test('フレームの数・順序・id・題・説明・メモ・変更の説明・画像の名前（札）が、ボードと一致する', () => {
  const doc = parse(HTML);
  const cards = [...doc.querySelectorAll('ul.bd-grid > li.bd-card')];
  expect(cards.map((c) => c.getAttribute('data-frame'))).toEqual(['a', 'b', 'c', 'd']);
  expect([...doc.querySelectorAll('.bd-card .bd-tt')].map((e) => e.textContent)).toEqual(
    BOARD.frames.map((f) => f.title),
  );
  expect([...doc.querySelectorAll('.bd-card .bd-cp')].map((e) => e.textContent)).toEqual(
    BOARD.frames.map((f) => f.caption ?? ''),
  );
  expect([...doc.querySelectorAll('.bd-card .bd-nt span:last-child')].map((e) => e.textContent)).toEqual([
    'メモ 1',
    BOARD.frames[1]?.note,
    '（メモなし）',
    '（メモなし）',
  ]);
  // 解説・窓・フィルム・左の一覧は、フレームごとに 1 つ
  for (const sel of ['.bd-cap', '.bd-world', '.bd-si', '.bd-item'])
    expect(doc.querySelectorAll(sel), sel).toHaveLength(4);
  expect([...doc.querySelectorAll('.bd-cap')].map((e) => e.getAttribute('data-frame'))).toEqual(['a', 'b', 'c', 'd']);
  expect(doc.querySelectorAll('.bd-cap[hidden]')).toHaveLength(3);
  expect($(doc, '.bd-cap[data-frame=b] .bd-change').textContent).toBe(`AI の変更の説明${BOARD.frames[1]?.change}`);
  // 画像がまだないフレームは、画面と同じ札（名前つき）
  expect($(doc, 'li.bd-card[data-frame=c] .bd-imgmsg').textContent).toBe('画像がありません（assets/c.png）');
  // 舞台の窓の大きさ：asset のある画像は、その大きさ・ないものは、枠の縦横比の仮の大きさ
  expect(([...doc.querySelectorAll('.bd-world')] as HTMLElement[]).map((w) => `${w.dataset.w}x${w.dataset.h}`)).toEqual(
    ['800x600', '1200x900', '1200x900', '800x600'],
  );
  // フレーム 2 は、画像が新しくなった（v2）：札が出る。1 は出ない
  expect($(doc, 'li.bd-card[data-frame=b] .bd-chip').textContent).toBe('v2');
  expect(doc.querySelectorAll('li.bd-card[data-frame=a] .bd-chip')).toHaveLength(0);
  expect($(doc, '.bd-cap[data-frame=b] .bd-chip').textContent).toBe('v2');
});

test('AI の文字は、文字として出る（要素・属性・スクリプトにならない）：<img onerror>・<script>・</style>・</title>・引用符・&', () => {
  const doc = parse(HTML);
  expect(doc.querySelectorAll('img, script')).toHaveLength(1); // スクリプトは、定数の 1 つだけ
  expect($(doc, 'li.bd-card[data-frame=b] .bd-tt').textContent).toBe(`二つ目 ${EVIL}`);
  expect($(doc, 'li.bd-card[data-frame=b] .bd-cp').textContent).toBe('<script>alert(2)</script>');
  expect($(doc, '.bd-cap[data-frame=c] h5').textContent).toBe('3三つ目 </title><b>x</b>');
  expect(doc.querySelectorAll('b')).toHaveLength(1); // 「AI の変更の説明」の見出しだけ
  expect(doc.title).toBe(INFO.title);
  expect($(doc, 'li.bd-card[data-frame=b] .bd-card-main').getAttribute('aria-label')).toBe(
    `フレーム 2：二つ目 ${EVIL}`,
  );
  expect([...doc.querySelectorAll('*')].some((e) => e.getAttributeNames().some((n) => n.startsWith('on')))).toBe(false);
  expect(audit(HTML)).toEqual([]);
});

test('画面と同じ view・操作の部品だけが入る：切り替えは 3 つ（グリッド・ストリップ・フォーカス）。比較・書き込みの道具・コメント・印・画像の版の切り替えは、ない', () => {
  const doc = parse(HTML);
  expect([...doc.querySelectorAll('.bd-seg [data-view]')].map((b) => b.getAttribute('data-view'))).toEqual([
    'grid',
    'strip',
    'draw',
  ]);
  expect($(doc, '.bd-seg [data-view=grid]').getAttribute('aria-pressed')).toBe('true');
  expect(doc.querySelectorAll('.bd-vseg, .bd-div, .bd-cmp, [data-view=compare], .bd-toolbar')).toHaveLength(0);
  expect(doc.querySelectorAll('textarea, input')).toHaveLength(0);
  expect($(doc, '#article').getAttribute('data-view')).toBe('grid');
  expect($(doc, '#rk-stage').hasAttribute('hidden')).toBe(true); // 初めは、グリッド（スクリプトなしでも、グリッドで読める）
  expect($(doc, '#rk-grid').hasAttribute('hidden')).toBe(false);
  // 外観のアイコンは 1 つ（タブにしない）
  expect(doc.querySelectorAll('#rk-theme')).toHaveLength(1);
  expect($(doc, '#rk-theme').getAttribute('aria-label')).toBe('ライトとダークを切り替える');
});

test('画像は、いまの画像だけ（asset.hist の前の画像は、入れない）', () => {
  expect(HTML).not.toContain('b1.jpg');
  expect(Object.keys(Object.fromEntries(IMAGES)).sort()).toEqual(['a.png', 'b2.jpg']);
});

// ---- 検査（壊して確認：1 つずつ） ----

const REJECTS: Array<[string, (doc: Document) => void]> = [
  ['スクリプトを足す', (d) => d.body.append(Object.assign(d.createElement('script'), { textContent: 'alert(1)' }))],
  ['定数のスクリプトを書き換える', (d) => ($(d, 'script').textContent = `${STANDALONE_BOARD_SCRIPT};alert(1)`)],
  ['スクリプトに属性を付ける', (d) => $(d, 'script').setAttribute('async', '')],
  ['イベント属性', (d) => $(d, '.bd-card-main').setAttribute('onclick', 'alert(1)')],
  [
    '<img> を足す',
    (d) => $(d, '.bd-top').append(Object.assign(d.createElement('img'), { src: 'https://example.com/x.png' })),
  ],
  ['<iframe> を足す', (d) => d.body.append(d.createElement('iframe'))],
  [
    '<link> を足す',
    (d) =>
      d.head.append(Object.assign(d.createElement('link'), { rel: 'stylesheet', href: 'https://example.com/a.css' })),
  ],
  ['<base> を足す', (d) => d.head.append(Object.assign(d.createElement('base'), { href: 'https://example.com/' }))],
  [
    '<meta refresh> を足す',
    (d) =>
      d.head.append(
        Object.assign(d.createElement('meta'), { httpEquiv: 'refresh', content: '0;url=https://example.com' }),
      ),
  ],
  ['CSP を書き換える', (d) => $(d, 'meta[http-equiv]').setAttribute('content', BOARD_CSP.replace("'none'", "'self'"))],
  ['CSP を消す', (d) => $(d, 'meta[http-equiv]').remove()],
  ['CSP の位置を変える', (d) => d.head.append($(d, 'meta[http-equiv]'))],
  ['<title> を変える', (d) => ($(d, 'title').textContent = '別の題')],
  [
    '定数の <style> を書き換える',
    (d) => ($(d, '#rk-board-style').textContent += '.x{background:url(https://example.com/a.png)}'),
  ],
  [
    '画面から取った規則に、外への url()',
    (d) => ($(d, '#rk-board-screen').textContent = '.a{background:url(https://example.com/a.png)}'),
  ],
  [
    '画面から取った規則に、@import',
    (d) => ($(d, '#rk-board-screen').textContent = '@import "https://example.com/a.css";'),
  ],
  ['<style> を足す', (d) => d.head.append(d.createElement('style'))],
  ['コメントを足す', (d) => d.body.firstElementChild?.append(d.createComment('x'))],
  ['<body> の属性', (d) => d.body.setAttribute('onload', 'alert(1)')],
  ['<html> の属性', (d) => d.documentElement.setAttribute('onclick', 'x')],
  [
    '画像の <style>：SVG の data:',
    (d) =>
      ($(d, '#rk-board-images').textContent =
        `.rk-im-1{background-image:url(data:image/svg+xml;base64,${b64Of('png')})}\n.rk-im-2{background-image:url(data:image/jpeg;base64,${b64Of('jpeg')})}`),
  ],
  [
    '画像の <style>：形式の偽装（png と宣言して、中身は jpeg）',
    (d) =>
      ($(d, '#rk-board-images').textContent =
        `.rk-im-1{background-image:url(data:image/png;base64,${b64Of('jpeg')})}\n.rk-im-2{background-image:url(data:image/jpeg;base64,${b64Of('jpeg')})}`),
  ],
  [
    '画像の <style>：base64 でない',
    (d) =>
      ($(d, '#rk-board-images').textContent =
        `.rk-im-1{background-image:url(data:image/png;base64,!!!!)}\n.rk-im-2{background-image:url(data:image/jpeg;base64,${b64Of('jpeg')})}`),
  ],
  [
    '画像の <style>：外への url()',
    (d) =>
      ($(d, '#rk-board-images').textContent =
        '.rk-im-1{background-image:url(https://example.com/a.png)}\n.rk-im-2{background-image:url(https://example.com/b.png)}'),
  ],
  [
    '画像の <style>：番号が 1 から順でない',
    (d) =>
      ($(d, '#rk-board-images').textContent =
        `.rk-im-2{background-image:url(data:image/png;base64,${b64Of('png')})}\n.rk-im-3{background-image:url(data:image/jpeg;base64,${b64Of('jpeg')})}`),
  ],
  [
    '画像の <style>：規則を足す',
    (d) =>
      ($(d, '#rk-board-images').textContent +=
        `\n.rk-im-3{background-image:url(data:image/png;base64,${b64Of('png')})}`),
  ],
  ['画像の <style>：別の宣言を足す', (d) => ($(d, '#rk-board-images').textContent += '\n.x{color:red}')],
  [
    '画像の <style>：規則を 1 つ減らす',
    (d) => ($(d, '#rk-board-images').textContent = ($(d, '#rk-board-images').textContent ?? '').split('\n')[0] ?? ''),
  ],
  ['カードを消す', (d) => $(d, 'li.bd-card[data-frame=c]').remove()],
  ['カードを並べ替える', (d) => $(d, 'ul.bd-grid').append($(d, 'li.bd-card[data-frame=a]'))],
  ['題を変える', (d) => ($(d, '.bd-card[data-frame=a] .bd-tt').textContent = '別の題')],
  ['説明に、要素を入れる', (d) => ($(d, '.bd-card[data-frame=a] .bd-cp').innerHTML = '<b>説明</b>')],
  ['メモを変える', (d) => ($(d, '.bd-cap[data-frame=a] .bd-memo span').textContent = '別のメモ')],
  [
    '変更の説明を足す',
    (d) =>
      $(d, '.bd-cap[data-frame=a] .bd-c1').append(
        Object.assign(d.createElement('p'), { className: 'bd-change', textContent: '足した説明' }),
      ),
  ],
  ['クラスを変える', (d) => $(d, '.bd-card[data-frame=a]').classList.add('evil')],
  ['属性を足す', (d) => $(d, '.bd-card[data-frame=a]').setAttribute('data-x', '1')],
  ['フレームの id を変える', (d) => $(d, '.bd-card[data-frame=a]').setAttribute('data-frame', 'zzz')],
  [
    '画像の番号を変える（同じ画像を、別の番号に）',
    (d) => $(d, '.bd-card[data-frame=d] .bd-fimg').classList.replace('rk-im-1', 'rk-im-2'),
  ],
  [
    '札の画像を、画像に変える（番号が、画像の数と合わない）',
    (d) => {
      $(d, '.bd-card[data-frame=c] .bd-fimg').replaceWith(
        Object.assign(d.createElement('span'), { className: 'bd-fimg rk-im rk-im-3' }),
      );
    },
  ],
  [
    '画像を、札に変える（画像の数と合わない）',
    (d) => {
      $(d, '.bd-card[data-frame=b] .bd-fimg').replaceWith(
        Object.assign(d.createElement('span'), { className: 'bd-fimg bd-fimg-missing' }),
      );
    },
  ],
  [
    'view を、書き込み・比較に変える',
    (d) => $(d, '.bd-seg').append(Object.assign(d.createElement('button'), { className: 'iconbtn' })),
  ],
  ['文字（空白でない）を、<body> に足す', (d) => d.body.append('stray')],
  ['<main> を 2 つにする', (d) => d.body.append(d.createElement('main'))],
  ['舞台の窓の大きさを変える', (d) => $(d, '.bd-world[data-frame=a]').setAttribute('style', 'width:1px;height:1px')],
  ['舞台のボタンに、onclick', (d) => $(d, '#rk-in').setAttribute('onclick', 'alert(1)')],
  ['<noscript> を足す', (d) => $(d, '.rk-app').append(d.createElement('noscript'))],
  [
    '<form> を足す',
    (d) => $(d, '.rk-app').append(Object.assign(d.createElement('form'), { action: 'https://example.com' })),
  ],
  [
    '<a href> を足す',
    (d) =>
      $(d, '.bd-top').append(Object.assign(d.createElement('a'), { href: 'https://example.com', textContent: 'x' })),
  ],
];

/** 拒む理由（検査の説明に含まれる語）：どの検査が働いたか。書いていないものは、本文の突き合わせ（本文が、ボードと一致しません） */
const WHY: Array<[RegExp, string]> = [
  [/^(スクリプト|定数のスクリプト)/, 'スクリプト'],
  [/^CSP/, 'CSP'],
  [/^<title>/, '<title>'],
  [/^定数の <style>/, '定数の <style>'],
  [/^画面から取った規則/, '規則の <style>'],
  [/^<(link|base|meta refresh)>/, '<base>・<link>・<meta refresh>'],
  [/^<style> を足す/, '<style> の数'],
  [/^コメント/, 'コメント'],
  [/^<body> の属性/, '<body> の属性'],
  [/^<html> の属性/, '<html> の属性'],
  [/^画像の <style>：(SVG|形式|base64|外への|番号|別の)/, '画像の'],
  [/^画像の <style>：規則を/, '画像の数'],
  [/^(札の画像|画像を、札)/, '画像の数'],
  [/^(文字|<main>|<iframe>)/, '骨組み'],
];

test.each(REJECTS)('検査が拒む：%s', (name, mutate) => {
  const problems = audit(broken(mutate));
  expect(problems.length).toBeGreaterThan(0);
  const why = WHY.find(([re]) => re.test(name))?.[1] ?? '本文が、ボードと一致しません';
  expect(
    problems.some((p) => p.includes(why)),
    `${name}：${problems.join(' / ')}`,
  ).toBe(true);
  for (const p of problems) {
    // 説明に、資料の中身（題・説明・メモ）を入れない（N6）
    expect(p).not.toContain('一つ目');
    expect(p).not.toContain('説明 1');
    expect(p).not.toContain('メモ 1');
    expect(p).not.toContain(EVIL);
  }
});

test('ボードを替えると、検査が拒む（別のボードの文書）', () => {
  const other: Board = { ...BOARD, frames: BOARD.frames.slice(0, 2) };
  expect(audit(HTML, other).length).toBeGreaterThan(0);
  expect(audit(HTML, { ...BOARD, aspect: '16:9' }).length).toBeGreaterThan(0);
  expect(auditBoardExport(HTML, BOARD, { ...INFO, version: 4 }).length).toBeGreaterThan(0);
});

test.each([
  ['viewport の内容', (d: Document) => $(d, 'meta[name=viewport]').setAttribute('content', 'width=1200')],
  ['generator の内容', (d: Document) => $(d, 'meta[name=generator]').setAttribute('content', 'rikai 1 2')],
  [
    '文字コードの要素',
    (d: Document) => {
      const div = d.createElement('div');
      div.setAttribute('charset', 'utf-8');
      $(d, 'meta[charset]').replaceWith(div);
    },
  ],
])('検査：<head> の <meta> を壊すと落ちる：%s', (_name, fn) => {
  expect(audit(broken(fn)).length).toBeGreaterThan(0);
});

test('検査の、順序を変える・版を変える：<head> の子の順序・個数', () => {
  const swapped = broken((d) => d.head.insertBefore($(d, 'script'), $(d, 'title')));
  expect(audit(swapped).length).toBeGreaterThan(0);
  const extra = broken((d) => d.head.append(d.createElement('meta')));
  expect(audit(extra).length).toBeGreaterThan(0);
});

// ---- 画像の形式・画像の <style> ----

test('sniffImageKind：先頭のバイトで決める（PNG・JPEG・GIF・WebP）。SVG・HTML・不明・短すぎるものは null', () => {
  for (const kind of ['png', 'jpeg', 'gif', 'webp'] as const) expect(sniffImageKind(bytesOf(kind))).toBe(kind);
  const text = (s: string): Uint8Array => new TextEncoder().encode(s);
  expect(sniffImageKind(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
  expect(sniffImageKind(text('<!doctype html><script>alert(1)</script>'))).toBeNull();
  expect(sniffImageKind(text('<?xml version="1.0"?><svg/>'))).toBeNull();
  expect(sniffImageKind(new Uint8Array([0x89, 0x50]))).toBeNull();
  expect(sniffImageKind(new Uint8Array())).toBeNull();
  const riffWave = bytesOf('webp');
  riffWave.set(text('WAVE'), 8);
  expect(sniffImageKind(riffWave)).toBeNull(); // RIFF でも、WebP でない
});

test('imagesCss・parseImagesCss：書いたものを、読み戻せる（番号・形式）。空は、空', () => {
  const css = imagesCss([
    { k: 1, kind: 'png', b64: b64Of('png') },
    { k: 2, kind: 'webp', b64: b64Of('webp') },
  ]);
  expect(parseImagesCss(css)).toEqual({
    images: [
      { k: 1, kind: 'png' },
      { k: 2, kind: 'webp' },
    ],
    error: null,
  });
  expect(parseImagesCss('')).toEqual({ images: [], error: null });
  expect(parseImagesCss(`${css}\n`).error).not.toBeNull(); // 空の行
  expect(parseImagesCss(css.replace('base64,', 'base64,%')).error).not.toBeNull();
});

// ---- 画像を読む・上限 ----

const loader =
  (sizes: Record<string, number | null>) =>
  async (_slug: string, name: string): Promise<LoadedImage | null> => {
    const n = sizes[name];
    return n == null ? null : { kind: 'png', b64: 'A'.repeat(n) };
  };

test('loadBoardImages：名前ごとに 1 回だけ読む（同じ画像の 2 フレーム）・読めなかったものは入らない', async () => {
  const calls: string[] = [];
  const out = await loadBoardImages('demo', BOARD, async (_s, name) => {
    calls.push(name);
    return name === 'c.png' ? null : { kind: 'png', b64: 'AAAA' };
  });
  expect(calls.sort()).toEqual(['a.png', 'b2.jpg', 'c.png']);
  expect([...out.keys()].sort()).toEqual(['a.png', 'b2.jpg']);
});

test('上限：画像の base64 の合計が BOARD_EXPORT_BYTES_MAX を超えたら、ExportError（黙って、一部を落とさない）。上限ちょうど付近は通る', async () => {
  const big = Math.floor(BOARD_EXPORT_BYTES_MAX / 2);
  await expect(loadBoardImages('demo', BOARD, loader({ 'a.png': big, 'b2.jpg': big, 'c.png': big }))).rejects.toThrow(
    ExportError,
  );
  await expect(loadBoardImages('demo', BOARD, loader({ 'a.png': big, 'b2.jpg': big, 'c.png': big }))).rejects.toThrow(
    boardTooLarge(),
  );
  const ok = await loadBoardImages('demo', BOARD, loader({ 'a.png': 1000, 'b2.jpg': 1000, 'c.png': null }));
  expect(ok.size).toBe(2);
  expect(boardTooLarge()).toContain('60 MB');
  expect(boardTooLarge()).toContain(BOARD_JSON_LABEL); // JSON は、画像を含まないので、保存できる：案内する
});

const LIMIT = { bytes: BOARD_EXPORT_BYTES_MAX, tooLarge: boardTooLarge };
test('assertExportable（ボードの上限）：検査に通らなければ ExportError（文書の中身を入れない）・上限を超える HTML も ExportError', () => {
  expect(() => assertExportable('<p>ok</p>', [], LIMIT)).not.toThrow();
  const e = (() => {
    try {
      assertExportable('x', [`題「${EVIL}」が危険`], LIMIT);
    } catch (err) {
      return err as Error;
    }
    return null;
  })();
  expect(e).toBeInstanceOf(ExportError);
  expect(e?.message).not.toContain(EVIL);
  expect(() => assertExportable('x'.repeat(BOARD_EXPORT_BYTES_MAX + 1), [], LIMIT)).toThrow(ExportError);
  expect(() => assertExportable('x'.repeat(BOARD_EXPORT_BYTES_MAX), [], LIMIT)).not.toThrow();
});

test('boardHtmlSaved：画像を入れられなかったフレームがあれば、注意のトースト（フレームの位置だけ。題は入れない）。なければ、ふつうのトースト', () => {
  expect(boardHtmlSaved('12 KB', [])).toEqual({ text: 'HTML を保存しました（12 KB）', warn: false });
  const w = boardHtmlSaved('12 KB', ['フレーム 3', 'フレーム 4']);
  expect(w.warn).toBe(true);
  expect(w.text).toContain('フレーム 3・フレーム 4');
  expect(w.text).toContain('画像がありません');
  expect(
    boardHtmlSaved(
      '1 KB',
      Array.from({ length: 8 }, (_, i) => `フレーム ${i + 1}`),
    ).text,
  ).toContain('ほか 3 件');
});

// ---- exportBoardHtml（fetch は差し替え） ----

const respond = (body: Uint8Array | string, ok = true): Response =>
  ({
    ok,
    blob: async () => new Blob([body as BlobPart]),
  }) as Response;

afterEach(() => vi.unstubAllGlobals());

test('exportBoardHtml：画像を /asset/<トピック>/<名前> から読んで入れる。読めない・SVG・HTML は、札にして、フレームの位置を知らせる。HTML は、検査を通る', async () => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) => {
      urls.push(u);
      if (u.endsWith('/a.png')) return respond(bytesOf('png'));
      if (u.endsWith('/b2.jpg'))
        return respond('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(99)</script></svg>'); // 偽装：SVG
      return respond('', false); // c.png：ない
    }),
  );
  const r = await exportBoardHtml(serializeBoard(BOARD), INFO, viewOf('demo'));
  expect(urls.sort()).toEqual(['/asset/demo/a.png', '/asset/demo/b2.jpg', '/asset/demo/c.png']);
  expect(r.failed).toEqual(['フレーム 2', 'フレーム 3']);
  const html = await r.blob.text();
  expect(r.blob.type).toContain('text/html');
  expect(html).not.toContain('alert(99)'); // 偽装した SVG の中身は、入らない
  expect(html.split('data:image')).toHaveLength(2); // a.png だけ
  expect(audit(html)).toEqual([]);
});

test('exportBoardHtml：原本が壊れていれば、ExportError（保存しない）。何も読みに行かない', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await expect(exportBoardHtml('{壊れた', INFO, viewOf('demo'))).rejects.toThrow(ExportError);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('exportBoardHtml：トピック名は、URL として安全に組み立てる（assetSrcOfRef）・画像の名前の区切りは、そのまま読む', async () => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) => {
      urls.push(u);
      return respond('', false);
    }),
  );
  const board = readBoard(
    serializeBoard({ aspect: '1:1', frames: [{ id: 'x', image: '設計 図.png', title: 't' }] }),
  ) as Board;
  await exportBoardHtml(serializeBoard(board), INFO, viewOf('my-topic'));
  expect(urls).toEqual(['/asset/my-topic/%E8%A8%AD%E8%A8%88%20%E5%9B%B3.png']);
});

test('1 フレームのボード・100 フレームのボードでも、組み立てられ、検査を通る（フレームの上限）', () => {
  const frames = Array.from({ length: 100 }, (_, i) => ({
    id: `f${i}`,
    image: `i${i % 7}.png`,
    title: `題 ${i}`,
    asset: asset(1),
  }));
  const big = normBoard({ aspect: '16:9', frames: frames.map(({ asset: _a, ...f }) => f) }, 'board', [], {
    lenient: true,
  }) as Board;
  const withAssets: Board = { ...big, frames: big.frames.map((f) => ({ ...f, asset: asset(1) })) };
  const images = new Map<string, LoadedImage>(
    Array.from({ length: 7 }, (_, i) => [`i${i}.png`, { kind: 'png', b64: b64Of('png') }]),
  );
  const r = build(withAssets, images);
  expect(r.problems).toEqual([]);
  expect(r.html.split('data:image')).toHaveLength(8); // 7 種類の画像だけ（100 フレームで、7 回）
  const one: Board = { aspect: '4:3', frames: [{ id: 'only', image: 'a.png', title: '1 つだけ', asset: asset(1) }] };
  const doc = buildBoardDocument(one, INFO, { ks: [1], css: '' });
  expect(serialize(doc)).toContain('1 / 1');
  expect(auditBoardExport(build(one).html, one, INFO)).toEqual([]);
});

test('書き出しには、書き込みがない：カードのボタン・上のバーの 3 つ目の view は「大きく見る」（拡大の絵）。「書き込み」の名前・鉛筆の絵は出ない。検査は、新しい名前を見る', () => {
  const doc = parse(HTML);
  const quick = $(doc, 'li.bd-card[data-frame=a] .bd-quick button');
  expect(quick.textContent).toBe('大きく見る');
  expect(quick.getAttribute('title')).toBe('このフレームを、大きく見ます（ダブルクリック・Enter でも開けます）');
  const view = $(doc, '.bd-seg [data-view=draw]');
  expect(view.getAttribute('aria-label')).toBe('大きく見る');
  expect(view.getAttribute('title')).toContain('大きく見る');
  for (const btn of [quick, view]) {
    expect(btn.querySelector('svg path')?.getAttribute('d')).toBe('M15 3h6v6'); // lucide maximize-2（鉛筆は M21.174 …）
  }
  expect(doc.body.textContent).not.toContain('書き込み');
  expect(doc.body.innerHTML).not.toContain('M21.174');
  expect(audit(HTML)).toEqual([]);
  // 古い名前（画面の「書き込み」）に戻した文書は、拒む
  const old = broken((d) => {
    $(d, '.bd-seg [data-view=draw]').setAttribute('aria-label', '書き込み');
  });
  expect(audit(old).length).toBeGreaterThan(0);
  const oldCard = broken((d) => {
    ($(d, 'li.bd-card[data-frame=a] .bd-quick button span') as HTMLElement).textContent = '書き込み';
  });
  expect(audit(oldCard).length).toBeGreaterThan(0);
});

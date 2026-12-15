// @vitest-environment jsdom
// フローの「HTML を保存」（F77・FL4）：書き出した文書（`buildFlowDocument`）と、その検査（`auditFlowExport`）。
// 確かめること：文書の骨組み（CSP が最初の子・`<script>` 0・外への参照 0）／配置は画面と同じ（カード・線・線の札の位置は `layoutFlow` の結果・矢じりは画面の `marker` と同じ形）／
// AI の文字は、文字として出る（`<img onerror>`・`</style>`・`</title>`・引用符・`&` が、要素・属性にならない）／検査が、壊した文書（スクリプト・`on*`・リンク・画像・フレーム・`url(`・`@import`・CSP の改変・
// コメント・カードの欠け・重複・文字の改変・クラスの改変・許可していない要素）を、1 つ残らず拒む／`exportFlowHtml` の全体（壊れた原本・上限）。資料は、作り物。
import { expect, test } from 'vitest';
import { type Flow, normFlow, serializeFlow } from '../../../src/shared/flow';
import { auditFlowExport } from '../../../src/web/doc/export/auditFlowExport';
import { ExportError, serialize } from '../../../src/web/doc/export/exportCommon';
import {
  arrowHead,
  buildFlowDocument,
  exportFlowHtml,
  type FlowExportInfo,
  flowHtml,
} from '../../../src/web/doc/export/exportFlow';
import { FLOW_CSP, FLOW_STYLE } from '../../../src/web/doc/export/exportFlowParts';
import { edgePath } from '../../../src/web/flow/edgePath';
import { layoutFlow } from '../../../src/web/flow/layout';

const EVIL = '<img src=x onerror=alert(1)>';
const FLOW: Flow = {
  direction: 'LR',
  cards: [
    { id: 'apply', kind: 'start', title: '申請する', summary: '申請者が、金額を入力する', tag: '申請者' },
    { id: 'check', kind: 'decision', title: `金額は？ ${EVIL}`, summary: '</style><script>alert(2)</script>' },
    {
      id: 'boss',
      kind: 'step',
      title: '上長が "承認" する & 判断',
      tone: 'info',
      tag: "上長's",
      page: 'boss-approval',
    },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good' },
    { id: 'reject', kind: 'end', title: '</title><b>差し戻す</b>', tone: 'bad' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000 && "x" < url(http://a)' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', condition: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
};
const INFO: FlowExportInfo = { title: '経費の申請 <&>"', version: 3 };

const layout = layoutFlow(FLOW);
const build = (flow: Flow = FLOW, info: FlowExportInfo = INFO) => flowHtml(flow, layoutFlow(flow), info);
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');
const audit = (html: string, flow: Flow = FLOW, info: FlowExportInfo = INFO): string[] =>
  auditFlowExport(html, flow, info);
/** 書き出した文書を、DOM で壊して、文字列に戻す */
const broken = (fn: (doc: Document) => void): string => {
  const doc = parse(build().html);
  fn(doc);
  return serialize(doc);
};
/** 要素の文字を置き換える */
const setText = (doc: Document, sel: string, text: string): void => {
  $(doc, sel).textContent = text;
};
const $ = (doc: Document, sel: string): Element => {
  const el = doc.querySelector(sel);
  if (!el) throw new Error(`見つかりません：${sel}`);
  return el;
};

// ---- 文書の骨組み ----

test('骨組み：head の順は CSP・文字コード・viewport・generator・題・スタイル。CSP は定数・スクリプトなし・リンクなし・外への参照なし。検査を通る', () => {
  const { html, problems } = build();
  expect(problems).toEqual([]);
  expect(
    html.startsWith(
      `<!doctype html>\n<html lang="ja"><head><meta http-equiv="Content-Security-Policy" content="${FLOW_CSP}"><meta charset="utf-8">`,
    ),
  ).toBe(true);
  const doc = parse(html);
  expect([...doc.head.children].map((e) => e.localName)).toEqual(['meta', 'meta', 'meta', 'meta', 'title', 'style']);
  expect(doc.title).toBe(INFO.title);
  expect(doc.querySelector('style')?.textContent).toBe(FLOW_STYLE);
  expect(doc.querySelectorAll('script, link, base, iframe, img, a, form, foreignObject, [href], [src]')).toHaveLength(
    0,
  );
  expect([...doc.querySelectorAll('*')].flatMap((e) => e.getAttributeNames()).filter((n) => /^on/i.test(n))).toEqual(
    [],
  );
  expect(FLOW_STYLE).not.toMatch(/url\(|@import/);
  expect(FLOW_CSP).toBe("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  const top = html.slice(0, html.indexOf('<main')); // 骨組み（head・スタイル）には、外への参照・外のスキームがない（本文の文字には、書いてあってよい）
  expect(top).not.toMatch(/https?:|\/\/|data:/);
});

test('外観：prefers-color-scheme に従う（ライト・ダークの変数）。外観を切り替えるボタン・スクリプトは持たない', () => {
  expect(FLOW_STYLE).toContain('@media (prefers-color-scheme:dark)');
  expect(FLOW_STYLE).toContain('color-scheme:light dark');
  expect(parse(build().html).querySelector('button')).toBeNull();
});

// ---- 配置：画面と同じ ----

test('配置は画面と同じ関数：カード・線の札の位置は layoutFlow の結果（外接の左上を原点に）・線の形は edgePath と同じ', () => {
  const doc = parse(build().html);
  const { bounds } = layout;
  for (const c of layout.cards) {
    const el = $(doc, `[data-card="${c.card.id}"]`) as HTMLElement;
    expect(el.style.left).toBe(`${c.x - bounds.x}px`);
    expect(el.style.top).toBe(`${c.y - bounds.y}px`);
    expect(el.style.width).toBe(`${c.w}px`);
    expect(el.style.height).toBe(`${c.h}px`);
  }
  const svg = $(doc, 'svg.rk-edges');
  const r1 = (n: number): number => Math.round(n * 10) / 10;
  expect(svg.getAttribute('viewBox')).toBe(`${r1(bounds.x)} ${r1(bounds.y)} ${r1(bounds.w)} ${r1(bounds.h)}`);
  for (const e of layout.edges) {
    const g = $(doc, `g[data-edge="${e.id}"]`);
    expect(g.querySelector('.fe-line')?.getAttribute('d')).toBe(edgePath(e.points));
    expect(g.querySelector('.fe-arrow')?.getAttribute('d')).toBe(arrowHead(e.points));
    if (e.label) {
      const l = $(doc, `[data-edge-label="${e.id}"]`) as HTMLElement;
      expect(l.style.left).toBe(`${r1(e.label.x - bounds.x)}px`);
    }
  }
  expect(doc.querySelectorAll('.fc')).toHaveLength(FLOW.cards.length);
  expect(doc.querySelectorAll('g.fe')).toHaveLength(FLOW.edges.length);
  expect(doc.querySelectorAll('.fe-label')).toHaveLength(5); // label か condition のある線
});

test('向き TB でも、同じ作り（検査を通る）。カード 1 枚・線 0 本の最小のフローも', () => {
  const tb: Flow = { ...FLOW, direction: 'TB' };
  expect(build(tb).problems).toEqual([]);
  const one: Flow = { direction: 'LR', cards: [{ id: 'a', kind: 'step', title: '1 枚' }], edges: [] };
  const r = build(one);
  expect(r.problems).toEqual([]);
  expect(parse(r.html).querySelectorAll('.fc')).toHaveLength(1);
});

test('種類は形：判断だけ svg の六角形・カードの種類・色調のクラス・種類の名前の文字（色だけにしない）', () => {
  const doc = parse(build().html);
  expect(doc.querySelectorAll('.fc svg.fc-shape polygon')).toHaveLength(1);
  expect($(doc, '[data-card="apply"]').classList.contains('k-start')).toBe(true);
  expect($(doc, '[data-card="boss"]').className).toBe('fc k-step t-info');
  expect($(doc, '[data-card="check"] .fc-kind').textContent).toBe('判断');
  expect($(doc, '[data-card="pay"] .fc-kind').textContent).toBe('終了');
  expect($(doc, '[data-card="boss"] .fc-tag').textContent).toBe("上長's");
});

test('矢じり：画面の marker（先端は終点の 1 先・底は 9 手前の両側 4）と同じ。向きは最後の線分。重なった点は飛ばす・点が 1 つ・全部重なりなら描かない', () => {
  expect(
    arrowHead([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]),
  ).toBe('M101 0L91 -4L91 4z');
  expect(
    arrowHead([
      { x: 0, y: 0 },
      { x: 0, y: 50 },
    ]),
  ).toBe('M0 51L4 41L-4 41z');
  expect(
    arrowHead([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 0 },
    ]),
  ).toBe('M101 0L91 -4L91 4z');
  expect(arrowHead([{ x: 5, y: 5 }])).toBe('');
  expect(
    arrowHead([
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ]),
  ).toBe('');
  expect(arrowHead([])).toBe('');
});

// ---- AI の文字は、文字として出る ----

test('AI の文字（`<img onerror>`・`</style><script>`・`</title><b>`・引用符・&）は、要素・属性にならない：文字のまま、元の文字と一致する。title 属性は、題とあらすじ', () => {
  const { html } = build();
  const doc = parse(html);
  expect(doc.querySelectorAll('script, img, b')).toHaveLength(0);
  expect($(doc, '[data-card="check"] .fc-title').textContent).toBe(`金額は？ ${EVIL}`);
  expect($(doc, '[data-card="check"] .fc-sum').textContent).toBe('</style><script>alert(2)</script>');
  expect($(doc, '[data-card="check"]').getAttribute('title')).toBe(
    `金額は？ ${EVIL}\n</style><script>alert(2)</script>`,
  );
  expect($(doc, '[data-card="boss"] .fc-title').textContent).toBe('上長が "承認" する & 判断');
  expect($(doc, '[data-card="reject"] .fc-title').textContent).toBe('</title><b>差し戻す</b>');
  expect($(doc, '[data-edge-label="check>boss"] .fe-ct').textContent).toBe(FLOW.edges[1]?.condition);
  expect(doc.title).toBe(INFO.title);
  expect($(doc, 'h1').textContent).toBe(INFO.title);
});

test('読み上げ用の線の一覧（見えない）：始点 → 終点（label）。図の線は aria-hidden', () => {
  const doc = parse(build().html);
  const items = [...doc.querySelectorAll('ul.rk-links li')].map((e) => e.textContent);
  expect(items).toHaveLength(FLOW.edges.length);
  expect(items[1]).toBe(`金額は？ ${EVIL} → 上長が "承認" する & 判断（はい）`);
  expect(items[3]).toBe('上長が "承認" する & 判断 → 支払う');
  expect($(doc, 'svg.rk-edges').getAttribute('aria-hidden')).toBe('true');
});

// ---- 検査：壊すと落ちる ----

test('検査：作った文書は通る', () => {
  expect(audit(build().html)).toEqual([]);
});

const BREAKS: Array<[string, (doc: Document) => void]> = [
  [
    '<script> を足す',
    (d) => {
      const s = d.createElement('script');
      s.textContent = 'alert(1)';
      $(d, 'main').append(s);
    },
  ],
  [
    '<head> に <script> を足す',
    (d) => {
      d.head.append(d.createElement('script'));
    },
  ],
  ['on* 属性を足す', (d) => $(d, '.fc').setAttribute('onclick', 'alert(1)')],
  ['onerror を svg に', (d) => $(d, 'svg.rk-edges').setAttribute('onload', 'alert(1)')],
  [
    '<a href> を足す',
    (d) => {
      const a = d.createElement('a');
      a.setAttribute('href', 'https://example.com/');
      $(d, '.fc-title').append(a);
    },
  ],
  [
    '<img src> を足す',
    (d) => {
      const i = d.createElement('img');
      i.setAttribute('src', 'https://example.com/x.png');
      $(d, '.rk-stage').append(i);
    },
  ],
  [
    '<iframe> を足す',
    (d) => {
      $(d, '.rk-stage').append(d.createElement('iframe'));
    },
  ],
  [
    '<link> を足す',
    (d) => {
      const l = d.createElement('link');
      l.setAttribute('rel', 'stylesheet');
      l.setAttribute('href', 'https://example.com/x.css');
      d.head.append(l);
    },
  ],
  [
    '<base> を足す',
    (d) => {
      const b = d.createElement('base');
      b.setAttribute('href', 'https://example.com/');
      d.head.append(b);
    },
  ],
  [
    '<foreignObject> を svg に',
    (d) => {
      $(d, 'svg.rk-edges').append(d.createElementNS('http://www.w3.org/2000/svg', 'foreignObject'));
    },
  ],
  [
    'svg に <script>（SVG の名前空間）',
    (d) => {
      $(d, 'svg.rk-edges').append(d.createElementNS('http://www.w3.org/2000/svg', 'script'));
    },
  ],
  [
    '<image href> を svg に',
    (d) => {
      const i = d.createElementNS('http://www.w3.org/2000/svg', 'image');
      i.setAttribute('href', 'https://example.com/x.png');
      $(d, 'svg.rk-edges').append(i);
    },
  ],
  ['style 属性に url(', (d) => $(d, '.fc').setAttribute('style', 'left:0px;background:url(https://example.com/x)')],
  ['style 属性に expression', (d) => $(d, '.fc').setAttribute('style', 'left:0px;top:expression(1)')],
  [
    '<style> に @import',
    (d) => setText(d, 'style', `${$(d, 'style').textContent ?? ''}@import "https://example.com/x.css";`),
  ],
  [
    '<style> に url(',
    (d) => setText(d, 'style', `${$(d, 'style').textContent ?? ''}body{background:url(https://example.com/x)}`),
  ],
  ['<style> の文字を 1 つ変える', (d) => setText(d, 'style', `${$(d, 'style').textContent} `)],
  [
    'CSP を緩める',
    (d) => $(d, 'meta[http-equiv]').setAttribute('content', "default-src *; script-src 'unsafe-inline'"),
  ],
  ['CSP を消す', (d) => $(d, 'meta[http-equiv]').remove()],
  [
    'meta refresh を足す',
    (d) => {
      const m = d.createElement('meta');
      m.setAttribute('http-equiv', 'refresh');
      m.setAttribute('content', '0;url=https://example.com/');
      d.head.append(m);
    },
  ],
  [
    'コメントを足す',
    (d) => {
      $(d, 'main').append(d.createComment('x'));
    },
  ],
  ['カードを 1 枚消す', (d) => $(d, '[data-card="pay"]').remove()],
  [
    'カードを 1 枚増やす',
    (d) => {
      $(d, '[data-card="pay"]').after($(d, '[data-card="pay"]').cloneNode(true));
    },
  ],
  ['カードの題を変える', (d) => setText(d, '[data-card="apply"] .fc-title', '改ざん')],
  ['カードの title 属性を変える', (d) => $(d, '[data-card="apply"]').setAttribute('title', '改ざん')],
  ['カードの種類のクラスを変える', (d) => $(d, '[data-card="apply"]').classList.replace('k-start', 'k-end')],
  ['カードの色調を変える', (d) => $(d, '[data-card="boss"]').classList.replace('t-info', 't-bad')],
  ['カードの id を変える', (d) => $(d, '[data-card="apply"]').setAttribute('data-card', 'other')],
  ['許可していないクラスを足す', (d) => $(d, '.fc').classList.add('evil')],
  ['線を 1 本消す', (d) => $(d, 'g.fe').remove()],
  ['線の id を変える', (d) => $(d, 'g.fe').setAttribute('data-edge', 'x>y')],
  ['線の札の文字を変える', (d) => setText(d, '.fe-lt', '改ざん')],
  ['線の札を消す', (d) => $(d, '.fe-label').remove()],
  ['線の一覧を変える', (d) => setText(d, '.rk-links li', '改ざん')],
  ['見出しを変える', (d) => setText(d, 'h1', '改ざん')],
  ['<title> を変える', (d) => setText(d, 'title', '改ざん')],
  ['説明の行を変える', (d) => setText(d, '.rk-meta', 'v99')],
  ['d に文字を入れる', (d) => $(d, '.fe-line').setAttribute('d', 'M0 0 <script>')],
  ['要素に未知の属性', (d) => $(d, 'main').setAttribute('data-x', '1')],
  ['div に href', (d) => $(d, '.fc').setAttribute('href', 'javascript:alert(1)')],
  ['<html> に属性', (d) => d.documentElement.setAttribute('onload', 'alert(1)')],
  ['<body> に属性', (d) => d.body.setAttribute('onload', 'alert(1)')],
  [
    'body に要素を足す',
    (d) => {
      d.body.append(d.createElement('div'));
    },
  ],
];

test.each(BREAKS)('検査：壊すと落ちる：%s', (_name, fn) => {
  const problems = audit(broken(fn));
  expect(problems.length, '検査が、壊した文書を通しました').toBeGreaterThan(0);
  // 説明に、文書の中身（題・文）を入れない（N6）
  for (const p of problems) {
    expect(p).not.toContain('申請する');
    expect(p).not.toContain('改ざん');
  }
});

test('検査：<!doctype html> がない文書・フローと違う文書（別のフロー）・版の違う説明は、落ちる', () => {
  const { html } = build();
  expect(audit(html.replace('<!doctype html>', '')).length).toBeGreaterThan(0);
  const other: Flow = { ...FLOW, cards: FLOW.cards.slice(0, 3), edges: [] };
  expect(audit(html, other).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, { ...INFO, version: 4 }).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, { ...INFO, title: '別の題' }).length).toBeGreaterThan(0);
});

test('検査：文字を直接 HTML に差し込む書き方（エスケープなし）の文書は、落ちる', () => {
  const { html } = build();
  const raw = html.replaceAll('&lt;script&gt;alert(2)&lt;/script&gt;', '<script>alert(2)</script>');
  expect(raw).not.toBe(html);
  expect(audit(raw).length).toBeGreaterThan(0);
});

// ---- 全体 ----

test('exportFlowHtml：原本の文字（serializeFlow）から、検査を通った HTML の Blob。配置は動的に読む', async () => {
  const errs: string[] = [];
  const flow = normFlow(FLOW, 'flow', errs);
  expect(errs).toEqual([]);
  const { blob } = await exportFlowHtml(serializeFlow(flow as Flow), INFO);
  expect(blob.type).toBe('text/html;charset=utf-8');
  const html = await blob.text();
  expect(audit(html, flow as Flow)).toEqual([]);
  expect(parse(html).querySelectorAll('.fc')).toHaveLength(5);
});

test('exportFlowHtml：壊れた原本（JSON でない・検査に通らない）は、ExportError（保存しない）', async () => {
  await expect(exportFlowHtml('{', INFO)).rejects.toBeInstanceOf(ExportError);
  await expect(exportFlowHtml('{"cards":[{"id":"a"}]}', INFO)).rejects.toThrow(/壊れています/);
});

test('buildFlowDocument：同じ入力は、同じ文書（決定的）', () => {
  expect(serialize(buildFlowDocument(FLOW, layout, INFO))).toBe(
    serialize(buildFlowDocument(FLOW, layoutFlow(FLOW), INFO)),
  );
});

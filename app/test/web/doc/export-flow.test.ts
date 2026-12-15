// @vitest-environment jsdom
// フローの「HTML を保存」（F77）：書き出した文書（`buildFlowDocument`）と、その検査（`auditFlowExport`）。
// 確かめること：文書の骨組み（CSP が最初の子・スクリプトは定数 1 つ・CSP は、そのスクリプトの SHA-256 だけを許す・外への参照 0）／配置は画面と同じ（カード・線・線の札の位置は `layoutFlow` の結果・矢じりは画面の `marker` と同じ形）／
// AI の文字は、文字として出る（`<img onerror>`・`</style>`・`</title>`・引用符・`&` が、要素・属性にならない）／子ページ（Markdown を描いた HTML）の面・注記・`page:` のリンク／
// **検査が、壊した文書（スクリプトの書き換え・足したスクリプト・イベント属性・外へのリンク・子ページの `<script>`・`onerror`・`javascript:`・CSP の書き換え・コメント・カードの欠け・文字の改変・クラスの改変・許可していない要素）を、1 つ残らず拒む**。資料は、作り物。
import { createHash } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { type Flow, normFlow, serializeFlow } from '../../../src/shared/flow';
import { auditFlowExport, type FlowDocMeta } from '../../../src/web/doc/export/auditFlowExport';
import { serialize } from '../../../src/web/doc/export/exportCommon';
import { docMetaOf, flowHtml } from '../../../src/web/doc/export/exportFlow';
import {
  ARROW_SIZE,
  arrowHead,
  buildFlowDocument,
  type FlowExportInfo,
} from '../../../src/web/doc/export/exportFlowDom';
import type { FlowDocPage } from '../../../src/web/doc/export/exportFlowPages';
import { DOC_NOTES, FLOW_CSP, FLOW_STYLE } from '../../../src/web/doc/export/exportFlowParts';
import { FLOW_SCRIPT_SHA256, STANDALONE_FLOW_SCRIPT } from '../../../src/web/doc/export/exportFlowScript';
import { renderBody } from '../../../src/web/doc/export/exportPage';
import { edgePath, isBackEdge } from '../../../src/web/flow/edgePath';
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
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good', page: 'pay-note' },
    { id: 'reject', kind: 'end', title: '</title><b>差し戻す</b>', tone: 'bad', page: 'gone-page' },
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
const BT = '```';
/** 子ページの Markdown：見出し・段落・フローのカードへのリンク（`page:pay-note`）・外へのリンク・表・コード・数式・タスク・アラート・画像 */
const MD = `# 上長の承認\n\n本文 [支払い](page:pay-note) [外](https://example.com/a) [別のページ](page:elsewhere) と **太字**。式 $x^2$。\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n${BT}js\nconst a = 1;\n${BT}\n\n- [ ] 確認\n\n> [!NOTE]\n> 注意\n\n![図](assets/x.png)\n`;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const CARD_OF = new Map([['pay-note', 'pay']]);

/** 子ページの本文を、書き出しと同じ手順で作る（`renderBody`：`page:` のリンクは、フローのカードへ） */
async function body(md: string = MD): Promise<HTMLElement> {
  const r = await renderBody(
    'demo',
    md,
    {
      imageData: async () => PNG,
      frame: async () => {
        throw new Error('枠は入れない');
      },
    },
    (b) => {
      for (const a of b.querySelectorAll<HTMLAnchorElement>('a[data-page]')) {
        const card = CARD_OF.get(a.dataset.page ?? '');
        if (card === undefined) continue;
        for (const n of a.getAttributeNames()) a.removeAttribute(n);
        a.className = 'rk-cardlink';
        a.setAttribute('href', `#card=${card}`);
      }
    },
  );
  for (const a of r.body.querySelectorAll('a'))
    if (!a.classList.contains('rk-cardlink')) a.replaceWith(...a.childNodes);
  for (const img of r.body.querySelectorAll('img[data-rk-asset]')) img.removeAttribute('data-rk-asset');
  return r.body;
}

const layout = layoutFlow(FLOW);
let pages: FlowDocPage[] = [];
let META: FlowDocMeta[] = [];
const build = (flow: Flow = FLOW, info: FlowExportInfo = INFO, docs: FlowDocPage[] = pages) =>
  flowHtml(flow, layoutFlow(flow), info, docs);
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');
const audit = (html: string, flow: Flow = FLOW, info: FlowExportInfo = INFO, docs: FlowDocMeta[] = META): string[] =>
  auditFlowExport(html, flow, info, docs);
const $ = (doc: Document, sel: string): Element => {
  const el = doc.querySelector(sel);
  if (!el) throw new Error(`見つかりません：${sel}`);
  return el;
};
/** 書き出した文書を、DOM で壊して、文字列に戻す */
const broken = (fn: (doc: Document) => void): string => {
  const doc = parse(build().html);
  fn(doc);
  return serialize(doc);
};
const setText = (doc: Document, sel: string, text: string): void => {
  $(doc, sel).textContent = text;
};

beforeAll(async () => {
  pages = [
    { page: 'boss-approval', title: '上長の承認', body: await body(), note: null },
    { page: 'pay-note', title: '支払いの注意', body: null, note: 'omitted' },
    { page: 'gone-page', title: '消えたページ', body: null, note: 'notmd' },
  ];
  META = docMetaOf(pages);
});

// ---- 文書の骨組み・スクリプト・CSP ----

test('骨組み：head の順は CSP・文字コード・viewport・generator・題・スクリプト・規則・定数のスタイル。検査を通る。外への参照・リンクなし', () => {
  const { html, problems } = build();
  expect(problems).toEqual([]);
  expect(
    html.startsWith(
      `<!doctype html>\n<html lang="ja"><head><meta http-equiv="Content-Security-Policy" content="${FLOW_CSP}"><meta charset="utf-8">`,
    ),
  ).toBe(true);
  const doc = parse(html);
  expect([...doc.head.children].map((e) => e.localName)).toEqual([
    'meta',
    'meta',
    'meta',
    'meta',
    'title',
    'script',
    'style',
    'style',
  ]);
  expect(doc.title).toBe(INFO.title);
  expect(doc.querySelector('#rk-flow-style')?.textContent).toBe(FLOW_STYLE);
  expect(doc.querySelectorAll('link, base, iframe, form, foreignObject, object, embed')).toHaveLength(0);
  expect(doc.querySelectorAll('script')).toHaveLength(1);
  // リンクは、子ページの中の、カードへの `#card=` だけ
  expect([...doc.querySelectorAll('[href]')].map((e) => e.getAttribute('href'))).toEqual(['#card=pay']);
  expect([...doc.querySelectorAll('*')].flatMap((e) => e.getAttributeNames()).filter((n) => /^on/i.test(n))).toEqual(
    [],
  );
  const top = html.slice(0, html.indexOf('<script')).replace(FLOW_CSP, ''); // 先頭の骨組み（CSP 以外）には、外への参照がない
  expect(top).not.toMatch(/https?:\/\/|data:/);
});

test('CSP：すべてを止め、スクリプトは、定数のスクリプトの SHA-256 だけ。通信・フレーム・フォーム・base・object は止まる。画像・フォントは data: だけ', () => {
  expect(FLOW_CSP).toBe(
    `default-src 'none'; script-src 'sha256-${FLOW_SCRIPT_SHA256}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`,
  );
  expect(FLOW_CSP).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline|connect-src|\*/);
});

test('スクリプトの SHA-256 は、定数のスクリプトから求めた値と一致する（スクリプトを変えたら、FLOW_SCRIPT_SHA256 も変える）', () => {
  const hash = createHash('sha256').update(STANDALONE_FLOW_SCRIPT, 'utf8').digest('base64');
  expect(FLOW_SCRIPT_SHA256, `正しい値：${hash}`).toBe(hash);
});

test('スクリプトは定数：AI の文字を含まない・ASCII だけ（ハッシュの対象と、書き出す文字が一致）・</script や <!-- を含まない・eval・通信・innerHTML を使わない', () => {
  const s = STANDALONE_FLOW_SCRIPT;
  expect([...s].every((c) => c.charCodeAt(0) < 0x80)).toBe(true);
  expect(s).not.toMatch(/<\/script|<!--/i);
  expect(s).not.toMatch(
    /\beval\b|new Function|innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts|sessionStorage|indexedDB|document\.cookie/,
  );
  // 保存は、外観の選び 1 つだけ（標準の書き出しと同じキー：読む・書く・消すだけ）
  const uses = s.match(/localStorage[^(]*\(/g) ?? [];
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) expect(u).toMatch(/^localStorage\.(?:getItem|setItem|removeItem)\($/);
  expect(s.match(/(?:getItem|setItem|removeItem)\(([^)]*)\)/g)?.every((c) => /\((?:KEY|KEY, mode)\)$/.test(c))).toBe(
    true,
  );
  // 書き出した文書の中のスクリプトは、定数と同じ文字
  const { html } = build();
  expect(parse(html).querySelector('script')?.textContent).toBe(s);
  // AI の文字（題・あらすじ・子ページ）は、スクリプトの中に、1 字も入っていない
  for (const t of ['申請する', '承認', '上長', EVIL, 'alert(2)', 'boss-approval']) expect(s).not.toContain(t);
});

test('定数のスタイルに、外を読みに行く記述（@import・url(）がない。画面のフローの CSS（flow.css）を、そのまま含む', () => {
  expect(FLOW_STYLE).not.toMatch(/@import|url\(|expression\(|javascript:/i);
  expect(FLOW_STYLE).toContain('.fc.k-end');
  expect(FLOW_STYLE).toContain('.fe-label-sel');
  expect(FLOW_STYLE).toContain('prefers-color-scheme');
  expect(FLOW_STYLE).toContain('prefers-reduced-motion');
});

test('定数のスタイル：モーダル（幅 min(960px, 92vw)・高さ最大 88vh・中でスクロール・読みやすい幅 72ch・狭い窓は全面）・外観の選び（data-theme が、OS の設定より先）・印刷はライト・動きを減らす', () => {
  expect(FLOW_STYLE).toContain('width:min(960px,92vw)');
  expect(FLOW_STYLE).toContain('max-height:88vh');
  expect(FLOW_STYLE).toContain('max-width:72ch');
  expect(FLOW_STYLE).toMatch(/\.rk-pane-scroll\{[^}]*overflow:auto/);
  expect(FLOW_STYLE).toMatch(/@media \(max-width:760px\)\{[^@]*\.rk-pane\{width:100%;height:100%;max-height:none/);
  // モーダルは、スクリプトが動くときだけ（動かないときは、図の下に並ぶ）：幕・位置の指定は、html.rk-js の下
  for (const line of FLOW_STYLE.split('\n').filter((l) => /position:fixed;inset:0;z-index:50/.test(l)))
    expect(line.startsWith('html.rk-js .rk-modal')).toBe(true);
  // 外観：選びがあれば（data-theme）、OS の設定より優先。ライト・ダークの両方で描いた図も
  expect(FLOW_STYLE).toContain(':root[data-theme=light]{color-scheme:light}');
  expect(FLOW_STYLE).toContain(':root[data-theme=dark]{color-scheme:dark}');
  expect(FLOW_STYLE).toContain(
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light{display:none}:root:not([data-theme=light]) .rk-dark{display:block}}',
  );
  expect(FLOW_STYLE).toContain(':root[data-theme=dark] .rk-light{display:none}');
  // 印刷：選びに関わらず、ライト（`light-dark()` の切り替えの変数も）・ライトの図
  expect(FLOW_STYLE).toMatch(
    /@media print\{:root,:root\[data-theme\]\{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: \}/,
  );
  expect(FLOW_STYLE).toContain('.rk-light{display:block!important}.rk-dark{display:none!important}');
  expect(FLOW_STYLE).toContain(
    '@media (prefers-reduced-motion:reduce){.fc,.rk-pane,.rk-modal{transition:none!important;animation:none!important}}',
  );
  expect(FLOW_STYLE).toContain('@media (prefers-reduced-motion:no-preference){html.rk-js .rk-modal{animation:rk-fade');
  // スクリプトが動かないとき：外観の選び・ボタンは出さない（効かない）
  expect(FLOW_STYLE).toContain('html:not(.rk-js) .flowbar :is(button,.fb-pct,.fb-theme){display:none}');
});

test('外観の選び：自動｜ライト｜ダークの 3 つのボタン（標準の書き出しと同じ文言「ライトとダークを切り替える」）。静的な押した状態はない（スクリプトが付ける）・ボタンは type=button', () => {
  const doc = parse(build().html);
  const group = $(doc, '#rk-appearance');
  expect(group.getAttribute('role')).toBe('group');
  expect(group.getAttribute('title')).toBe('ライトとダークを切り替える');
  expect(
    [...group.querySelectorAll('button')].map((b) => [
      b.getAttribute('data-mode'),
      b.textContent,
      b.getAttribute('type'),
    ]),
  ).toEqual([
    ['auto', '自動', 'button'],
    ['light', 'ライト', 'button'],
    ['dark', 'ダーク', 'button'],
  ]);
  expect(group.querySelectorAll('[aria-pressed]')).toHaveLength(0);
  expect(doc.documentElement.hasAttribute('data-theme')).toBe(false); // 保存した選びは、スクリプトが付ける（文書には、埋め込まない）
});

test('モーダルの骨組み：幕（div.rk-modal）の中に、詳細（section.rk-pane）。role・aria-modal は、静的に持たない（スクリプトが動くときだけ宣言する）・図と並ぶ（body の 2 つめ）', () => {
  const doc = parse(build().html);
  const modal = $(doc, '#rk-modal');
  expect(modal.localName).toBe('div');
  expect(modal.parentElement?.id).toBe('rk-body');
  expect([...modal.children].map((e) => e.id)).toEqual(['rk-pane']);
  const pane = $(doc, '#rk-pane');
  expect(pane.localName).toBe('section');
  for (const n of ['role', 'aria-modal', 'tabindex', 'hidden']) expect(pane.hasAttribute(n), n).toBe(false);
  expect(modal.hasAttribute('role')).toBe(false);
  expect($(doc, '#rk-pane-close').getAttribute('aria-label')).toBe('閉じる');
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
  const svg = $(doc, 'svg.flowedges');
  const r1 = (n: number): number => Math.round(n * 10) / 10;
  expect(svg.getAttribute('viewBox')).toBe(`${r1(bounds.x)} ${r1(bounds.y)} ${r1(bounds.w)} ${r1(bounds.h)}`);
  for (const e of layout.edges) {
    const g = $(doc, `g[data-edge="${e.id}"]`);
    expect(g.querySelector('.fe-line')?.getAttribute('d')).toBe(edgePath(e.points, layout.direction));
    expect(g.querySelector('.fe-arrow')?.getAttribute('d')).toBe(arrowHead(e.points, ARROW_SIZE));
    expect(g.classList.contains('fe-back')).toBe(isBackEdge(e.points, layout.direction));
    expect([g.getAttribute('data-from'), g.getAttribute('data-to')]).toEqual([e.edge.from, e.edge.to]);
    if (e.label) {
      const l = $(doc, `[data-edge-label="${e.id}"]`) as HTMLElement;
      expect(l.style.left).toBe(`${r1(e.label.x - bounds.x)}px`);
    }
  }
  expect(doc.querySelectorAll('.fc')).toHaveLength(FLOW.cards.length);
  expect(doc.querySelectorAll('g.fe')).toHaveLength(FLOW.edges.length);
  expect(doc.querySelectorAll('.fe-label')).toHaveLength(5); // label か condition のある線
});

test('向き TB でも、同じ作り（検査を通る）。カード 1 枚・線 0 本・子ページなしの最小のフローも', () => {
  const tb: Flow = { ...FLOW, direction: 'TB' };
  expect(build(tb, INFO, pages).problems).toEqual([]);
  expect($(parse(build(tb).html), '#rk-vp').getAttribute('data-direction')).toBe('TB');
  const one: Flow = { direction: 'LR', cards: [{ id: 'a', kind: 'step', title: '1 枚' }], edges: [] };
  const r = build(one, INFO, []);
  expect(r.problems).toEqual([]);
  expect(parse(r.html).querySelectorAll('.fc')).toHaveLength(1);
  expect(parse(r.html).querySelectorAll('section.rk-doc')).toHaveLength(0);
});

test('種類は形：判断だけ svg の六角形・カードの種類・色調のクラス・種類の名前の文字（色だけにしない）。カードは button（Tab で届く）', () => {
  const doc = parse(build().html);
  expect(doc.querySelectorAll('.fc svg.fc-shape polygon')).toHaveLength(1);
  expect($(doc, '[data-card="apply"]').classList.contains('k-start')).toBe(true);
  expect($(doc, '[data-card="boss"]').className).toBe('fc k-step t-info');
  expect($(doc, '[data-card="check"] .fc-kind').textContent).toBe('判断');
  expect($(doc, '[data-card="pay"] .fc-kind').textContent).toBe('終了');
  expect($(doc, '[data-card="boss"] .fc-tag').textContent).toBe("上長's");
  expect(
    [...doc.querySelectorAll('.fc')].every((e) => e.localName === 'button' && e.getAttribute('type') === 'button'),
  ).toBe(true);
});

test('矢じり：画面の marker（10×10 の絵を、大きさ size に拡大：先端は終点の 1 先・底は 9 手前の両側 4）と同じ。向きは最後の線分。重なった点は飛ばす・点が 1 つ・全部重なりなら描かない', () => {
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
  // 画面の marker の大きさ（12）：1.2 倍
  expect(
    arrowHead(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      12,
    ),
  ).toBe('M101.2 0L89.2 -4.8L89.2 4.8z');
});

// ---- AI の文字は、文字として出る ----

test('AI の文字（`<img onerror>`・`</style><script>`・`</title><b>`・引用符・&）は、要素・属性にならない：文字のまま、元の文字と一致する。title 属性は、題とあらすじ', () => {
  const { html } = build();
  const doc = parse(html);
  expect(doc.querySelectorAll('.rk-app b, .rk-app .fc img, .rk-app .fc script')).toHaveLength(0);
  expect(doc.querySelectorAll('script')).toHaveLength(1); // 定数のスクリプトだけ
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
  expect($(doc, 'svg.flowedges').getAttribute('aria-hidden')).toBe('true');
});

// ---- 子ページ ----

test('子ページ：子ページを持つカードに data-page としるし（`fc-page`）・Markdown が描かれる・`page:` は、フローのカードへのリンク（`#card=`）・外へのリンク・カードのないページは文字だけ', () => {
  const doc = parse(build().html);
  expect($(doc, '[data-card="boss"]').getAttribute('data-page')).toBe('boss-approval');
  expect($(doc, '[data-card="pay"]').getAttribute('data-page')).toBe('pay-note');
  expect($(doc, '[data-card="reject"]').getAttribute('data-page')).toBe('gone-page');
  expect($(doc, '[data-card="apply"]').hasAttribute('data-page')).toBe(false);
  expect(doc.querySelectorAll('.fc-page')).toHaveLength(3);
  const art = $(doc, 'section[data-doc="boss-approval"] article.md');
  expect(art.querySelector('h1')?.textContent).toBe('上長の承認');
  expect(art.querySelectorAll('table th')).toHaveLength(2);
  expect(art.querySelector('pre code')?.textContent).toContain('const a = 1;');
  expect(art.querySelector('.katex')).not.toBeNull();
  expect(art.querySelector('blockquote[data-alert="note"]')).not.toBeNull();
  expect(art.querySelector('img')?.getAttribute('src')).toBe(PNG);
  expect(art.querySelector('.task-box')).not.toBeNull();
  // リンク：フローのカードの `page` に当たるものだけ
  const links = [...art.querySelectorAll('a')];
  expect(links).toHaveLength(1);
  expect(links[0]?.getAttribute('href')).toBe('#card=pay');
  expect(links[0]?.textContent).toBe('支払い');
  expect(art.textContent).toContain('外'); // 外へのリンクは、文字だけ
  expect(art.textContent).toContain('別のページ'); // カードのないページへのリンクも、文字だけ
  // 本文を入れなかったページ：注記だけ
  expect($(doc, 'section[data-doc="pay-note"] .rk-note').textContent).toBe(DOC_NOTES.omitted);
  expect($(doc, 'section[data-doc="gone-page"] .rk-note').textContent).toBe(DOC_NOTES.notmd);
  expect(doc.querySelectorAll('section[data-doc="pay-note"] article')).toHaveLength(0);
});

test('子ページを持たないフローでも、面の枠はある（スクリプトが、「子ページはありません」を出す）。子ページの置き場の `article` は、画面の外の置き場の属性（位置・inert）を持たない', () => {
  const doc = parse(build().html);
  expect($(doc, '#rk-nodoc').textContent).toBe('このカードに、子ページはありません');
  const art = $(doc, 'section[data-doc="boss-approval"] article');
  expect(art.getAttributeNames()).toEqual(['class']);
  expect(art.className).toBe('md');
});

// ---- 検査：壊すと落ちる ----

test('検査：作った文書は通る（子ページあり・なし・本文の図・数式あり）', () => {
  expect(audit(build().html)).toEqual([]);
  expect(audit(build(FLOW, INFO, []).html, FLOW, INFO, [])).toEqual([]);
});

const svgNs = 'http://www.w3.org/2000/svg';
const docBody = (d: Document): Element => $(d, 'section[data-doc="boss-approval"] article.md');
const BREAKS: Array<[string, (doc: Document) => void]> = [
  // ---- スクリプト・CSP ----
  ['スクリプトの文字を 1 字足す', (d) => setText(d, 'head script', `${$(d, 'head script').textContent} `)],
  [
    'スクリプトの内容を書き換える',
    (d) => setText(d, 'head script', $(d, 'head script').textContent?.replace('rk-js', 'rk-xx') ?? ''),
  ],
  ['スクリプトに属性（type=module）', (d) => $(d, 'head script').setAttribute('type', 'module')],
  ['スクリプトに src', (d) => $(d, 'head script').setAttribute('src', 'https://example.com/x.js')],
  [
    'スクリプトを 1 つ足す（head）',
    (d) => {
      const s = d.createElement('script');
      s.textContent = 'alert(1)';
      d.head.append(s);
    },
  ],
  [
    'スクリプトを 1 つ足す（本文）',
    (d) => {
      const s = d.createElement('script');
      s.textContent = $(d, 'head script').textContent;
      $(d, 'main').append(s);
    },
  ],
  ['スクリプトを消す', (d) => $(d, 'head script').remove()],
  [
    'CSP を緩める（unsafe-inline）',
    (d) =>
      $(d, 'meta[http-equiv]').setAttribute(
        'content',
        FLOW_CSP.replace(/script-src [^;]+/, "script-src 'unsafe-inline'"),
      ),
  ],
  [
    'CSP のハッシュを変える',
    (d) => $(d, 'meta[http-equiv]').setAttribute('content', FLOW_CSP.replace('sha256-', 'sha256-A')),
  ],
  [
    'CSP を緩める（default-src *）',
    (d) => $(d, 'meta[http-equiv]').setAttribute('content', "default-src *; script-src 'unsafe-inline'"),
  ],
  ['CSP を消す', (d) => $(d, 'meta[http-equiv]').remove()],
  [
    'CSP を 2 番目に動かす',
    (d) => {
      const m = $(d, 'meta[http-equiv]');
      m.remove();
      $(d, 'meta[charset]').after(m);
    },
  ],
  // ---- フローの領域 ----
  ['on* 属性を足す（カード）', (d) => $(d, '.fc').setAttribute('onclick', 'alert(1)')],
  ['onload を svg に', (d) => $(d, 'svg.flowedges').setAttribute('onload', 'alert(1)')],
  [
    '<a href> を足す（カードの中）',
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
      $(d, '#rk-world').append(i);
    },
  ],
  [
    '<iframe> を足す',
    (d) => {
      $(d, '#rk-world').append(d.createElement('iframe'));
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
      $(d, 'svg.flowedges').append(d.createElementNS(svgNs, 'foreignObject'));
    },
  ],
  [
    'svg に <script>（SVG の名前空間）',
    (d) => {
      $(d, 'svg.flowedges').append(d.createElementNS(svgNs, 'script'));
    },
  ],
  [
    '<image href> を svg に',
    (d) => {
      const i = d.createElementNS(svgNs, 'image');
      i.setAttribute('href', 'https://example.com/x.png');
      $(d, 'svg.flowedges').append(i);
    },
  ],
  ['style 属性に url(', (d) => $(d, '.fc').setAttribute('style', 'left:0px;background:url(https://example.com/x)')],
  ['style 属性に expression', (d) => $(d, '.fc').setAttribute('style', 'left:0px;top:expression(1)')],
  [
    '定数の <style> に @import',
    (d) =>
      setText(d, '#rk-flow-style', `${$(d, '#rk-flow-style').textContent ?? ''}@import "https://example.com/x.css";`),
  ],
  ['定数の <style> の文字を 1 つ変える', (d) => setText(d, '#rk-flow-style', `${$(d, '#rk-flow-style').textContent} `)],
  ['規則の <style> に @import', (d) => setText(d, '#rk-flow-screen', '@import "https://example.com/x.css";')],
  ['規則の <style> に url(', (d) => setText(d, '#rk-flow-screen', 'body{background:url(https://example.com/x)}')],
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
    'コメントを足す（フロー）',
    (d) => {
      $(d, 'main').append(d.createComment('x'));
    },
  ],
  [
    'コメントを足す（子ページ）',
    (d) => {
      docBody(d).append(d.createComment('x'));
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
  ['カードの data-page を変える', (d) => $(d, '[data-card="boss"]').setAttribute('data-page', 'pay-note')],
  ['カードの data-page を消す', (d) => $(d, '[data-card="boss"]').removeAttribute('data-page')],
  ['カードの data-page を足す', (d) => $(d, '[data-card="apply"]').setAttribute('data-page', 'boss-approval')],
  [
    'カードの大きさを変える',
    (d) => $(d, '[data-card="apply"]').setAttribute('style', 'left:0px;top:0px;width:999px;height:108px'),
  ],
  ['許可していないクラスを足す', (d) => $(d, '.fc').classList.add('evil')],
  ['選びの印（sel）を足す', (d) => $(d, '.fc').classList.add('sel')],
  [
    'カードを div にする',
    (d) => {
      const c = $(d, '[data-card="apply"]');
      const div = d.createElement('div');
      for (const n of c.getAttributeNames().filter((x) => x !== 'type')) div.setAttribute(n, c.getAttribute(n) ?? '');
      div.append(...c.childNodes);
      c.replaceWith(div);
    },
  ],
  ['線を 1 本消す', (d) => $(d, 'g.fe').remove()],
  ['線の id を変える', (d) => $(d, 'g.fe').setAttribute('data-edge', 'x>y')],
  ['線の端点を変える', (d) => $(d, 'g.fe').setAttribute('data-from', 'pay')],
  ['線の札の文字を変える', (d) => setText(d, '.fe-lt', '改ざん')],
  ['線の札を消す', (d) => $(d, '.fe-label').remove()],
  ['線の一覧を変える', (d) => setText(d, '.rk-links li', '改ざん')],
  ['見出しを変える', (d) => setText(d, 'h1', '改ざん')],
  ['<title> を変える', (d) => setText(d, 'title', '改ざん')],
  ['説明の行を変える', (d) => setText(d, '.rk-meta', 'v99')],
  ['d に文字を入れる', (d) => $(d, '.fe-line').setAttribute('d', 'M0 0 <script>')],
  ['要素に未知の属性', (d) => $(d, 'main').setAttribute('data-x', '1')],
  ['操作帯にボタンを足す', (d) => $(d, '.flowbar').append(d.createElement('button'))],
  ['ボタンの文言を変える', (d) => $(d, '#rk-fit').setAttribute('title', '改ざん')],
  ['面の枠に要素を足す', (d) => $(d, '#rk-pane-scroll').append(d.createElement('div'))],
  ['面に属性を足す', (d) => $(d, '#rk-pane').setAttribute('onclick', 'alert(1)')],
  // ---- モーダルの骨組み（幕・詳細の枠）・外観の選び：書き換え・偽装 ----
  ['モーダルの幕に onclick', (d) => $(d, '#rk-modal').setAttribute('onclick', 'alert(1)')],
  [
    'モーダルの幕に style（外を覆う位置の指定）',
    (d) => $(d, '#rk-modal').setAttribute('style', 'position:fixed;inset:0'),
  ],
  ['モーダルの幕に、静的な role=dialog', (d) => $(d, '#rk-modal').setAttribute('role', 'dialog')],
  [
    'モーダルの詳細に、静的な aria-modal（動かないときに、背景を隠す宣言）',
    (d) => $(d, '#rk-pane').setAttribute('aria-modal', 'true'),
  ],
  ['モーダルの詳細に、静的な role=dialog', (d) => $(d, '#rk-pane').setAttribute('role', 'dialog')],
  ['モーダルの詳細に、tabindex', (d) => $(d, '#rk-pane').setAttribute('tabindex', '0')],
  ['モーダルの詳細に hidden', (d) => $(d, '#rk-pane').setAttribute('hidden', '')],
  ['モーダルの幕の class を変える', (d) => $(d, '#rk-modal').setAttribute('class', 'rk-modal evil')],
  ['モーダルの幕の id を変える', (d) => $(d, '#rk-modal').setAttribute('id', 'other')],
  [
    'モーダルの幕を外して、詳細だけにする',
    (d) => {
      const m = $(d, '#rk-modal');
      m.replaceWith(...m.childNodes);
    },
  ],
  [
    'モーダルの幕を、2 重にする',
    (d) => {
      const m = $(d, '#rk-modal');
      const outer = d.createElement('div');
      outer.className = 'rk-modal';
      m.replaceWith(outer);
      outer.append(m);
    },
  ],
  ['モーダルの幕に、要素を足す（偽の詳細）', (d) => $(d, '#rk-modal').append(d.createElement('div'))],
  [
    'モーダルの詳細を、aside にする',
    (d) => {
      const p = $(d, '#rk-pane');
      const a = d.createElement('aside');
      for (const n of p.getAttributeNames()) a.setAttribute(n, p.getAttribute(n) ?? '');
      a.append(...p.childNodes);
      p.replaceWith(a);
    },
  ],
  ['モーダルの閉じるボタンの文言を変える', (d) => $(d, '#rk-pane-close').setAttribute('aria-label', '改ざん')],
  ['モーダルの閉じるボタンを submit にする', (d) => $(d, '#rk-pane-close').setAttribute('type', 'submit')],
  ['モーダルの題の見出しを変える', (d) => setText(d, '#rk-pane-title', '改ざん')],
  ['モーダルの詳細を、図の外（body の直下）へ出す', (d) => d.body.append($(d, '#rk-modal'))],
  ['外観の選びのボタンの data-mode を変える', (d) => $(d, '[data-mode="dark"]').setAttribute('data-mode', 'evil')],
  [
    '外観の選びのボタンを 1 つ増やす',
    (d) => $(d, '[data-mode="dark"]').after($(d, '[data-mode="dark"]').cloneNode(true)),
  ],
  ['外観の選びのボタンを 1 つ消す', (d) => $(d, '[data-mode="auto"]').remove()],
  ['外観の選びのボタンの文言を変える', (d) => $(d, '[data-mode="dark"]').lastChild?.replaceWith('改ざん')],
  ['外観の選びのボタンに onclick', (d) => $(d, '[data-mode="dark"]').setAttribute('onclick', 'alert(1)')],
  ['外観の選びのボタンを submit にする', (d) => $(d, '[data-mode="dark"]').setAttribute('type', 'submit')],
  ['外観の選びのボタンに、静的な aria-pressed', (d) => $(d, '[data-mode="dark"]').setAttribute('aria-pressed', 'true')],
  ['外観の選びの群に、data-unsaved', (d) => $(d, '#rk-appearance').setAttribute('data-unsaved', '')],
  ['外観の選びの群の説明を変える', (d) => $(d, '#rk-appearance').setAttribute('title', '改ざん')],
  ['外観の選びの群を消す', (d) => $(d, '#rk-appearance').remove()],
  [
    '標準の書き出しの外観ボタン（#rk-theme）を、足す（偽装）',
    (d) => {
      const b = d.createElement('button');
      b.id = 'rk-theme';
      b.className = 'rk-theme';
      $(d, '.flowbar').append(b);
    },
  ],
  ['外観の選びの絵を、画像に差し替える', (d) => $(d, '[data-mode="dark"] svg').replaceWith(d.createElement('img'))],
  ['html に、data-theme を埋め込む（保存した選びを装う）', (d) => d.documentElement.setAttribute('data-theme', 'dark')],
  ['<html> に属性', (d) => d.documentElement.setAttribute('onload', 'alert(1)')],
  ['<body> に属性', (d) => d.body.setAttribute('onload', 'alert(1)')],
  [
    'body に要素を足す',
    (d) => {
      d.body.append(d.createElement('div'));
    },
  ],
  ['注記の文を変える', (d) => setText(d, 'section[data-doc="pay-note"] .rk-note', '改ざん')],
  ['子ページの題を変える', (d) => setText(d, 'section[data-doc="boss-approval"] .rk-doc-title', '改ざん')],
  ['子ページの data-doc を変える', (d) => $(d, 'section[data-doc="boss-approval"]').setAttribute('data-doc', 'other')],
  ['子ページを消す', (d) => $(d, 'section[data-doc="gone-page"]').remove()],
  // ---- 子ページの領域 ----
  [
    '子ページに <script>',
    (d) => {
      const s = d.createElement('script');
      s.textContent = 'alert(1)';
      docBody(d).append(s);
    },
  ],
  [
    '子ページの <script>（定数と同じ文字）',
    (d) => {
      const s = d.createElement('script');
      s.textContent = $(d, 'head script').textContent;
      docBody(d).append(s);
    },
  ],
  [
    '子ページの要素に onerror',
    (d) => $(d, 'section[data-doc="boss-approval"] img').setAttribute('onerror', 'alert(1)'),
  ],
  ['子ページの要素に onclick', (d) => docBody(d).querySelector('p')?.setAttribute('onclick', 'alert(1)')],
  [
    '子ページに <img src=外>',
    (d) => {
      const i = d.createElement('img');
      i.setAttribute('src', 'https://example.com/x.png');
      docBody(d).append(i);
    },
  ],
  [
    '子ページの img の src を外へ',
    (d) => $(d, 'section[data-doc="boss-approval"] img').setAttribute('src', 'https://example.com/x.png'),
  ],
  [
    '子ページの img に srcset',
    (d) => $(d, 'section[data-doc="boss-approval"] img').setAttribute('srcset', 'https://example.com/x.png 2x'),
  ],
  [
    '子ページに <a href=外>',
    (d) => {
      const a = d.createElement('a');
      a.setAttribute('href', 'https://example.com/');
      a.textContent = '外';
      docBody(d).append(a);
    },
  ],
  [
    '子ページに <a href=javascript:>',
    (d) => {
      const a = d.createElement('a');
      a.setAttribute('href', 'javascript:alert(1)');
      a.className = 'rk-cardlink';
      docBody(d).append(a);
    },
  ],
  [
    '子ページのリンクを、行き先のないカードへ',
    (d) => $(d, 'section[data-doc="boss-approval"] a.rk-cardlink').setAttribute('href', '#card=apply'),
  ],
  [
    '子ページのリンクを、存在しないカードへ',
    (d) => $(d, 'section[data-doc="boss-approval"] a.rk-cardlink').setAttribute('href', '#card=nope'),
  ],
  [
    '子ページのリンクを、# だけへ',
    (d) => $(d, 'section[data-doc="boss-approval"] a.rk-cardlink').setAttribute('href', '#'),
  ],
  [
    '子ページのリンクに target',
    (d) => $(d, 'section[data-doc="boss-approval"] a.rk-cardlink').setAttribute('target', '_blank'),
  ],
  [
    '子ページに <iframe>',
    (d) => {
      docBody(d).append(d.createElement('iframe'));
    },
  ],
  [
    '子ページに <form>',
    (d) => {
      docBody(d).append(d.createElement('form'));
    },
  ],
  [
    '子ページに <button>',
    (d) => {
      docBody(d).append(d.createElement('button'));
    },
  ],
  [
    '子ページに <object>',
    (d) => {
      docBody(d).append(d.createElement('object'));
    },
  ],
  [
    '子ページに <style>',
    (d) => {
      docBody(d).append(d.createElement('style'));
    },
  ],
  [
    '子ページに <link>',
    (d) => {
      docBody(d).append(d.createElement('link'));
    },
  ],
  [
    '子ページの svg に <script>',
    (d) => {
      const s = d.createElementNS(svgNs, 'svg');
      s.append(d.createElementNS(svgNs, 'script'));
      docBody(d).append(s);
    },
  ],
  [
    '子ページの svg に <foreignObject>（図の外）',
    (d) => {
      const s = d.createElementNS(svgNs, 'svg');
      s.append(d.createElementNS(svgNs, 'foreignObject'));
      docBody(d).append(s);
    },
  ],
  [
    '子ページの svg の <use href=外>',
    (d) => {
      const s = d.createElementNS(svgNs, 'svg');
      const u = d.createElementNS(svgNs, 'use');
      u.setAttribute('href', 'https://example.com/x.svg#a');
      s.append(u);
      docBody(d).append(s);
    },
  ],
  [
    '子ページの style 属性に url(外)',
    (d) => docBody(d).querySelector('p')?.setAttribute('style', 'background:url(https://example.com/x)'),
  ],
  [
    '子ページの style 属性に expression',
    (d) => docBody(d).querySelector('p')?.setAttribute('style', 'width:expression(1)'),
  ],
  ['子ページの要素に id（文書の部品と重なる）', (d) => docBody(d).querySelector('p')?.setAttribute('id', 'rk-pane')],
  ['子ページの要素に name', (d) => docBody(d).querySelector('p')?.setAttribute('name', 'x')],
  [
    '子ページに許可していない無害化の外の属性（本文の無害化が落とすもの）',
    (d) => docBody(d).querySelector('p')?.setAttribute('formaction', 'x'),
  ],
  [
    '子ページに、本文の無害化が落とす要素（<dialog>）',
    (d) => {
      docBody(d).append(d.createElement('dialog'));
    },
  ],
  [
    '子ページの数式を書き換える',
    (d) => $(d, 'section[data-doc="boss-approval"] .math-out .katex-html').setAttribute('onclick', 'alert(1)'),
  ],
  [
    '子ページの数式に、許可していない style',
    (d) =>
      $(
        d,
        'section[data-doc="boss-approval"] .math-out .katex-html .strut, section[data-doc="boss-approval"] .math-out .katex-strut',
      ).setAttribute('style', 'background:url(https://example.com/x)'),
  ],
  ['子ページの article に属性', (d) => docBody(d).setAttribute('onclick', 'alert(1)')],
  // ---- 独立レビューの指摘（FlowExportSec）：先に落ちることを確かめた穴 ----
  [
    '子ページに <area href=外>',
    (d) => {
      const map = d.createElement('map');
      const a = d.createElement('area');
      a.setAttribute('href', 'https://example.com/');
      map.append(a);
      docBody(d).append(map);
    },
  ],
  [
    '子ページの svg の <a xlink:href=外>',
    (d) => {
      const s = d.createElementNS(svgNs, 'svg');
      const a = d.createElementNS(svgNs, 'a');
      a.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', 'https://example.com/');
      s.append(a);
      docBody(d).append(s);
    },
  ],
  [
    '子ページに <video src=data:>',
    (d) => {
      const v = d.createElement('video');
      v.setAttribute('src', 'data:video/mp4;base64,AAAA');
      docBody(d).append(v);
    },
  ],
  [
    '子ページの <img src=data:image/svg+xml;base64>',
    (d) => {
      const i = d.createElement('img');
      i.setAttribute('src', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
      docBody(d).append(i);
    },
  ],
  [
    '子ページの img の src を data:image/svg+xml に',
    (d) =>
      $(d, 'section[data-doc="boss-approval"] img').setAttribute('src', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),
  ],
  [
    '子ページに class="rk-app" の偽の面（文書の部品の名前）',
    (d) => {
      const x = d.createElement('div');
      x.className = 'rk-app';
      x.textContent = '偽';
      docBody(d).append(x);
    },
  ],
  [
    '子ページの要素に、画面の CSS に当たるクラス（fc）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'fc'),
  ],
  ['子ページの要素に、任意のクラス', (d) => docBody(d).querySelector('p')?.setAttribute('class', 'hidden')],
  [
    '子ページに class="rk-modal" の偽の幕（窓いっぱいに覆う）',
    (d) => {
      const x = d.createElement('div');
      x.className = 'rk-modal';
      x.textContent = '偽';
      docBody(d).append(x);
    },
  ],
  [
    '子ページの要素に、class="fb-theme"（外観の選びの偽装）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'fb-theme'),
  ],
  [
    '子ページの要素に、class="fb-th"（外観の選びのボタンの偽装）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'fb-th'),
  ],
  [
    '子ページの要素に、class="rk-pane-scroll"',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'rk-pane-scroll'),
  ],
  [
    '子ページに、外観の選びの id（rk-appearance）を持つ要素',
    (d) => docBody(d).querySelector('p')?.setAttribute('id', 'rk-appearance'),
  ],
  [
    '子ページに、モーダルの id（rk-modal）を持つ要素',
    (d) => docBody(d).querySelector('p')?.setAttribute('id', 'rk-modal'),
  ],
  [
    '子ページに、data-mode を持つ偽のボタン（外観の選びの偽装）',
    (d) => {
      const b = d.createElement('button');
      b.setAttribute('data-mode', 'dark');
      docBody(d).append(b);
    },
  ],
  [
    '子ページの図の中に、文書の部品のクラス（rk-modal）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('class', 'rk-modal');
      s.append(g);
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '子ページの図の中に、外観の選びのクラス（fb-theme）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('class', 'fb-theme');
      s.append(g);
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '子ページの図の中に、文書の部品のクラス（rk-pane）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('class', 'rk-pane');
      s.append(g);
      b.append(s);
      docBody(d).append(b);
    },
  ],
  ...(
    [
      ['image-set()', 'svg{background:image-set("https://example.com/x.png" 1x)}'],
      ['-webkit-image-set()', 'svg{background:-webkit-image-set("https://example.com/x.png" 1x)}'],
      ['src()', 'svg{background:src("https://example.com/x.png")}'],
      ['image()', 'svg{background:image("https://example.com/x.png")}'],
      ['cross-fade()', 'svg{background:cross-fade("https://example.com/x.png",none)}'],
      ['エスケープした url(', 'svg{background:u\\72l(https://example.com/x.png)}'],
      ['エスケープした @import', '@\\69mport "https://example.com/x.css";'],
      ['エスケープした image-set(', 'svg{background:image\\2d set("https://example.com/x.png" 1x)}'],
    ] as const
  ).map(([name, css]): [string, (doc: Document) => void] => [
    `図の <style> に ${name}`,
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const st = d.createElementNS(svgNs, 'style');
      st.textContent = css;
      s.append(st);
      b.append(s);
      docBody(d).append(b);
    },
  ]),
  [
    '図の要素の style 属性に image-set(',
    (d) => {
      const b = d.createElement('div');
      b.className = 'drawio-block';
      const s = d.createElementNS(svgNs, 'svg');
      s.setAttribute('style', 'background:image-set("https://example.com/x.png" 1x)');
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '図の要素の style 属性にエスケープした url(',
    (d) => {
      const b = d.createElement('div');
      b.className = 'drawio-block';
      const s = d.createElementNS(svgNs, 'svg');
      s.setAttribute('style', 'background:u\\72l(https://example.com/x.png)');
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '子ページの注記の段落に、要素を足す',
    (d) => {
      $(d, 'section[data-doc="pay-note"] .rk-note').append(d.createElement('b'));
    },
  ],
];

test.each(BREAKS)('検査：壊すと落ちる：%s', (_name, fn) => {
  const problems = audit(broken(fn));
  expect(problems.length, '検査が、壊した文書を通しました').toBeGreaterThan(0);
  // 説明に、文書の中身（題・文・子ページ）を入れない（N6）
  for (const p of problems) {
    expect(p).not.toContain('申請する');
    expect(p).not.toContain('改ざん');
    expect(p).not.toContain('上長の承認');
    expect(p).not.toContain('alert');
  }
});

test('検査：<!doctype html> がない文書・フローと違う文書（別のフロー）・版・題の違う説明・子ページの一覧の違いは、落ちる', () => {
  const { html } = build();
  expect(audit(html.replace('<!doctype html>', '')).length).toBeGreaterThan(0);
  const other: Flow = { ...FLOW, cards: FLOW.cards.slice(0, 3), edges: [] };
  expect(audit(html, other).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, { ...INFO, version: 4 }).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, { ...INFO, title: '別の題' }).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, INFO, []).length).toBeGreaterThan(0);
  expect(audit(html, FLOW, INFO, META.slice(1)).length).toBeGreaterThan(0);
  expect(
    audit(
      html,
      FLOW,
      INFO,
      META.map((m) => ({ ...m, title: '別の題' })),
    ).length,
  ).toBeGreaterThan(0);
});

test('検査：文字を直接 HTML に差し込む書き方（エスケープなし）の文書は、落ちる', () => {
  const { html } = build();
  const raw = html.replaceAll('&lt;script&gt;alert(2)&lt;/script&gt;', '<script>alert(2)</script>');
  expect(raw).not.toBe(html);
  expect(audit(raw).length).toBeGreaterThan(0);
});

test('検査：子ページの `<script>` を、直列化の文字に書き込んだ文書（パーサーの解釈の違いを狙う `<noscript>`・`<math>` の中の `<style>`）も、落ちる', () => {
  const { html } = build();
  const evil = html.replace(
    '<h1>上長の承認</h1>',
    '<h1>上長の承認</h1><math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math><noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  );
  expect(evil).not.toBe(html);
  expect(audit(evil).length).toBeGreaterThan(0);
});

// ---- 全体：書き出しの文字列を、作り直して比べる ----

test('buildFlowDocument：同じ入力は、同じ文書（決定的）', () => {
  expect(serialize(buildFlowDocument(FLOW, layout, INFO, pages))).toBe(
    serialize(buildFlowDocument(FLOW, layoutFlow(FLOW), INFO, pages)),
  );
});

test('原本の文字（serializeFlow）から読み直したフローでも、書き出した文書は、検査を通る', () => {
  const errs: string[] = [];
  const flow = normFlow(FLOW, 'flow', errs) as Flow;
  expect(errs).toEqual([]);
  expect(serializeFlow(flow)).toContain('boss-approval');
  expect(auditFlowExport(build(flow).html, flow, INFO, META)).toEqual([]);
});

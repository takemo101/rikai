// @vitest-environment jsdom
// フローの「HTML を保存」（F77）：書き出した文書（`buildFlowDocument`）と、その検査（`auditFlowExport`）。
// 確かめること：文書の骨組み（CSP が最初の子・スクリプトは定数 1 つ・CSP は、そのスクリプトの SHA-256 だけを許す・外への参照 0）／配置は画面と同じ（カード・線・線の札の位置は `layoutFlow` の結果・矢じりは画面の `marker` と同じ形）／
// AI の文字は、文字として出る（`<img onerror>`・`</style>`・`</title>`・引用符・`&` が、要素・属性にならない）／子ページ（Markdown を描いた HTML）の面・注記・`page:` のリンク／
// **検査が、壊した文書（スクリプトの書き換え・足したスクリプト・イベント属性・外へのリンク・子ページの `<script>`・`onerror`・`javascript:`・CSP の書き換え・コメント・カードの欠け・文字の改変・クラスの改変・許可していない要素）を、1 つ残らず拒む**。資料は、作り物。
import { createHash } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { type Flow, normFlow, serializeFlow } from '../../../src/shared/flow';
import { auditFlowExport, type FlowDocMeta } from '../../../src/web/doc/export/auditFlowExport';
import { serialize, themeButton } from '../../../src/web/doc/export/exportCommon';
import { docMetaOf, flowHtml } from '../../../src/web/doc/export/exportFlow';
import {
  ARROW_SIZE,
  ARROW_SIZE_SEL,
  arrowHead,
  buildFlowDocument,
  type FlowExportInfo,
} from '../../../src/web/doc/export/exportFlowDom';
import type { FlowDocPage } from '../../../src/web/doc/export/exportFlowPages';
import { DOC_NOTES, FLOW_CSP, FLOW_STYLE } from '../../../src/web/doc/export/exportFlowParts';
import {
  FLOW_SCRIPT_SHA256,
  SIDE_WIDE_MIN,
  STANDALONE_FLOW_SCRIPT,
} from '../../../src/web/doc/export/exportFlowScript';
import { renderBody } from '../../../src/web/doc/export/exportPage';
import { edgePath, isBackEdge } from '../../../src/web/flow/edgePath';
import flowCss from '../../../src/web/flow/flow.css?raw';
import flowModalCss from '../../../src/web/flow/flow-modal.css?raw';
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
  // リンクは、`#card=` だけ：子ページの中の、カードへのリンクと、左の一覧の「子ページを開く」（そのカードの詳細まで開く）
  expect([...doc.querySelectorAll('.rk-docs [href]')].map((e) => e.getAttribute('href'))).toEqual(['#card=pay']);
  expect([...doc.querySelectorAll('#side [href]')].map((e) => e.getAttribute('href'))).toEqual([
    '#card=boss&detail',
    '#card=pay&detail',
    '#card=reject&detail',
  ]);
  expect(
    [...doc.querySelectorAll('[href]')].every((e) =>
      /^#card=[A-Za-z0-9_.:-]+(?:&detail)?$/.test(e.getAttribute('href') ?? ''),
    ),
  ).toBe(true);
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
  // 保存は、外観の切り替え 1 つだけ（標準の書き出しと同じキー：読む・書く・消すだけ）
  const uses = s.match(/localStorage[^(]*\(/g) ?? [];
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) expect(u).toMatch(/^localStorage\.(?:getItem|setItem)\($/);
  expect(s).not.toContain('removeItem'); // 選びを消す操作は、ない（標準の書き出しと同じ）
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

test('定数のスタイル：画面のモーダル・操作帯の CSS（flow-modal.css）をそのまま含む・開いている間だけ出す・外観の選び（data-theme が、OS の設定より先）・印刷はライト・動きを減らす・左の一覧は広い窓で並べ、狭い窓で重ねる', () => {
  // 画面のモーダル（幅 min(960px, 92vw)・高さ最大 88vh・中でスクロール・狭い窓は全面）と、図の下の操作帯を、そのまま
  expect(FLOW_STYLE).toContain(flowModalCss);
  expect(FLOW_STYLE).toContain(flowCss);
  expect(FLOW_STYLE).toContain('width: min(960px, 92vw)');
  expect(FLOW_STYLE).toContain('max-height: 88vh');
  expect(FLOW_STYLE).toContain('.flowstrip');
  // モーダルは、スクリプトが動くときだけ出す・開いていない間は見えない（動かないときは、図の下に、ふつうの区画として並ぶ）
  expect(FLOW_STYLE).toContain('html.rk-js #rk-modal:not([data-open]){display:none}');
  expect(FLOW_STYLE).toContain('html:not(.rk-js) .flmodal-back{position:static;');
  // 外観：選びがあれば（data-theme）、OS の設定より優先。ライト・ダークの両方で描いた図も
  expect(FLOW_STYLE).toContain(':root[data-theme=light]{color-scheme:light}');
  expect(FLOW_STYLE).toContain(':root[data-theme=dark]{color-scheme:dark}');
  expect(FLOW_STYLE).toContain(
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light{display:none}:root:not([data-theme=light]) .rk-dark{display:block}}',
  );
  expect(FLOW_STYLE).toContain(':root[data-theme=dark] .rk-light{display:none}');
  // 印刷：選びに関わらず、ライト（`light-dark()` の切り替えの変数も）・ライトの図・左の一覧と操作帯は出さない
  expect(FLOW_STYLE).toMatch(
    /@media print\{:root,:root\[data-theme\]\{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: \}/,
  );
  expect(FLOW_STYLE).toContain('.rk-light{display:block!important}.rk-dark{display:none!important}');
  expect(FLOW_STYLE).toContain('#side,.flowstrip{display:none!important}');
  expect(FLOW_STYLE).toContain(
    '@media (prefers-reduced-motion:reduce){.fc,.flmodal,.flmodal-back{transition:none!important;animation:none!important}}',
  );
  // 左の一覧：広い窓（1101px 以上）は並べる・狭い窓は重ねて出す（ドロワー：既定は見えない）
  expect(FLOW_STYLE).toContain(`@media (min-width:${SIDE_WIDE_MIN}px){.rk-app[data-side=closed] #side{display:none}}`);
  expect(FLOW_STYLE).toContain(
    `@media (max-width:${SIDE_WIDE_MIN - 1}px){html.rk-js #side{position:absolute;top:0;bottom:0;left:0;z-index:40;visibility:hidden;`,
  );
  // スクリプトが動かないとき：外観の選び・ボタン・左の一覧・操作帯は出さない（効かない）
  expect(FLOW_STYLE).toContain('html:not(.rk-js) .flowtop :is(button,.fb-pct){display:none}');
  expect(FLOW_STYLE).toContain(
    'html:not(.rk-js) :is(#side,.rk-bar>button,.flowstrip,.fb-hint,.flm-close,[data-detail]){display:none}',
  );
});

test('外観の切り替え：アイコンのボタン 1 つ（標準の書き出しの themeButton と同じ：#rk-theme・太陽と月・aria-label・title「ライトとダークを切り替える」）。上のバーの右端・button.iconbtn（画面の上のバーと同じ）。静的な押した状態・data-theme はない', () => {
  const doc = parse(build().html);
  const btn = $(doc, 'header.rk-bar > #rk-theme');
  expect(btn.localName).toBe('button');
  expect(btn.getAttribute('type')).toBe('button');
  expect(btn.className).toBe('iconbtn rk-theme');
  expect(btn.getAttribute('aria-label')).toBe('ライトとダークを切り替える');
  expect(btn.getAttribute('title')).toBe('ライトとダークを切り替える');
  expect(btn.lastElementChild?.previousElementSibling?.getAttribute('class')).toBe('rk-sun');
  expect(btn.lastElementChild?.getAttribute('class')).toBe('rk-moon');
  expect(btn.textContent).toBe(''); // 文字はない（アイコンだけ）
  expect(btn.nextElementSibling).toBeNull(); // 右端
  // 標準の書き出し（Markdown・スライド）と、同じ部品から作る
  const std = themeButton(doc);
  expect(btn.innerHTML).toBe(std.innerHTML);
  expect(btn.getAttribute('aria-label')).toBe(std.getAttribute('aria-label'));
  // 3 つ並びの選び（自動｜ライト｜ダーク）は、もうない
  expect(doc.querySelectorAll('#rk-appearance, .fb-theme, .fb-th, [data-mode], [aria-pressed]')).toHaveLength(0);
  expect(doc.querySelector('.flowtop .fb-extra')).toBeNull();
  expect(doc.documentElement.hasAttribute('data-theme')).toBe(false); // 保存した選びは、スクリプトが付ける（文書には、埋め込まない）
  // アイコンの出し分け：ライト＝太陽・ダーク（選び・OS）＝月
  expect(FLOW_STYLE).toContain('.rk-moon{display:none}');
  expect(FLOW_STYLE).toContain(
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-sun{display:none}:root:not([data-theme=light]) .rk-moon{display:block}}',
  );
  expect(FLOW_STYLE).toContain(':root[data-theme=dark] .rk-sun{display:none}');
  expect(FLOW_STYLE).toContain(':root[data-theme=dark] .rk-moon{display:block}');
  expect(FLOW_STYLE).not.toMatch(/fb-th\b|fb-theme/);
});

test('モーダルの骨組み：幕（div.flmodal-back）の中に、窓（div.flmodal）：画面と同じ作り。role・aria-modal は、静的に持たない（スクリプトが動くときだけ宣言する）・図の列と並ぶ（main の 3 つめ）', () => {
  const doc = parse(build().html);
  const main = $(doc, 'main.rk-app');
  expect([...main.children].map((e) => e.className)).toEqual([
    'rk-bar',
    'rk-cols',
    'flmodal-back rk-modal',
    'rk-links',
  ]);
  const modal = $(doc, '#rk-modal');
  expect(modal.localName).toBe('div');
  expect(modal.parentElement).toBe(main);
  expect([...modal.children].map((e) => e.id)).toEqual(['rk-pane']);
  const pane = $(doc, '#rk-pane');
  expect(pane.localName).toBe('div');
  expect(pane.className).toBe('flmodal');
  for (const n of ['role', 'aria-modal', 'tabindex', 'hidden', 'aria-label'])
    expect(pane.hasAttribute(n), n).toBe(false);
  expect(modal.hasAttribute('role')).toBe(false);
  const close = $(doc, '#rk-pane-close');
  expect(close.getAttribute('aria-label')).toBe('閉じる');
  expect(close.getAttribute('title')).toBe('閉じる');
  expect(close.className).toBe('iconbtn flm-close');
  // 画面の「ページとして開く」「コメント」は、書き出しでは出さない（フッターもない）
  expect(pane.querySelector('footer, .flm-foot, button.primary, button.ghost')).toBeNull();
  expect(pane.textContent).not.toContain('ページとして開く');
  expect(pane.textContent).not.toContain('コメント');
});

test('詳細は、すべてのカード・線について、書き出すときに作ってある（[data-detail]：画面の CardBody・Links・EdgeBody と同じ文言）。実行部は、見せるものを選ぶだけ', () => {
  const doc = parse(build().html);
  const details = [...doc.querySelectorAll('#rk-pane-scroll > [data-detail]')];
  expect(details).toHaveLength(FLOW.cards.length + FLOW.edges.length);
  const boss = $(doc, '[data-detail="card:boss"]');
  expect(boss.getAttribute('data-label')).toBe('カードの詳細：上長が "承認" する & 判断');
  expect(boss.getAttribute('data-name')).toBe('上長が "承認" する & 判断');
  expect([...boss.querySelectorAll('.flm-chips .flm-chip')].map((e) => e.textContent)).toEqual([
    '手順',
    "上長's",
    '色：情報',
  ]);
  expect($(doc, '[data-detail="card:boss"] h2.flm-title').getAttribute('tabindex')).toBe('-1');
  expect($(doc, '[data-detail="card:apply"] .flm-sum').textContent).toBe('申請者が、金額を入力する');
  expect($(doc, '[data-detail="card:pay"] .flm-nosum').textContent).toBe('あらすじは、書かれていません。');
  // つながる線：出る線・入る線（図の向き LR：右向き・左向きの矢印）。行は、行き先のカードの題・ラベル。押すと、そのカードの詳細へ・「線」で、線の詳細
  const outs = boss.querySelector('section[aria-label="出る線（このあと）"]');
  const ins = boss.querySelector('section[aria-label="入る線（このまえ）"]');
  expect(
    [...(outs?.querySelectorAll('button.flm-link') ?? [])].map((b) => [b.getAttribute('data-go'), b.textContent]),
  ).toEqual([
    ['pay', '支払う'],
    ['reject', '</title><b>差し戻す</b>却下'],
  ]);
  expect(
    [...(ins?.querySelectorAll('button.flm-link') ?? [])].map((b) => [b.getAttribute('data-go'), b.textContent]),
  ).toEqual([['check', `金額は？ ${EVIL}はい`]]);
  expect([...(outs?.querySelectorAll('button.flm-linkedge') ?? [])].map((b) => b.getAttribute('data-go-edge'))).toEqual(
    ['boss>pay', 'boss>reject'],
  );
  expect($(doc, '[data-detail="card:boss"] button.flm-linkedge').getAttribute('aria-label')).toBe(
    '線の詳細：上長が "承認" する & 判断 から 支払う',
  );
  expect(outs?.querySelectorAll('svg.lucide')).toHaveLength(1);
  // 線の詳細：「線」の札・ラベル（なければ「（ラベルなし）」）・両端のカード・条件（なければ「条件は、書かれていません。」）
  const e1 = $(doc, '[data-detail="edge:check>boss"]');
  expect(e1.getAttribute('data-label')).toBe('線の詳細：はい');
  expect(e1.querySelector('.flm-kind')?.textContent).toBe('線');
  expect(e1.querySelector('h2.flm-title')?.textContent).toBe('はい');
  expect([...e1.querySelectorAll('button.flm-end')].map((b) => b.getAttribute('data-go'))).toEqual(['check', 'boss']);
  expect(e1.querySelector('.flm-cond')?.textContent).toBe(FLOW.edges[1]?.condition);
  const e0 = $(doc, '[data-detail="edge:apply>check"]');
  expect(e0.querySelector('h2.flm-title')?.textContent).toBe('（ラベルなし）');
  expect(e0.querySelector('.flm-nosum')?.textContent).toBe('条件は、書かれていません。');
  expect(e0.getAttribute('data-name')).toBe(`申請する → 金額は？ ${EVIL}`);
  expect($(doc, '[data-detail="edge:retry"]').getAttribute('data-name')).toContain('（再申請）');
});

test('つながる線は、12 本まで並べて、あとは「ほか n 本」（画面と同じ）。向き TB は、下向き・上向きの矢印', () => {
  const many: Flow = {
    direction: 'TB',
    cards: [
      { id: 'hub', kind: 'step', title: 'ハブ' },
      ...Array.from({ length: 14 }, (_, i) => ({ id: `n${i}`, kind: 'step' as const, title: `先 ${i}` })),
    ],
    edges: Array.from({ length: 14 }, (_, i) => ({ from: 'hub', to: `n${i}` })),
  };
  const r = build(many, INFO, []);
  expect(r.problems).toEqual([]);
  const sec = $(parse(r.html), '[data-detail="card:hub"] section[aria-label="出る線（このあと）"]');
  expect(sec.querySelectorAll('button.flm-link')).toHaveLength(12);
  expect(sec.querySelector('li.flm-more')?.textContent).toBe('ほか 2 本');
  expect(sec.querySelector('h3 svg path')?.getAttribute('d')).toBe('M12 5v14'); // 下向き（ArrowDown）
});

test('図の上の操作帯：画面の FlowBar と同じ並び（縮小・倍率・拡大・全体に合わせる・向き・数・一覧の案内）。外観の選びは、右端（画面の変更の見出しと同じ置き場）', () => {
  const doc = parse(build().html);
  const top = $(doc, '.flowtop');
  const bar = $(doc, '.flowtop > .flowbar');
  expect(bar.getAttribute('role')).toBe('toolbar');
  expect(bar.getAttribute('aria-label')).toBe('フローの表示');
  expect([...bar.children].map((e) => e.className)).toEqual([
    'iconbtn',
    'fb-pct',
    'iconbtn',
    'fb-fit',
    'fb-info',
    'fb-info',
    'fb-hint',
  ]);
  expect([...bar.children].map((e) => e.getAttribute('aria-label') ?? e.textContent)).toEqual([
    '縮小',
    '100%',
    '拡大',
    '全体に合わせる',
    '向き：左から右',
    'カード 5・線 6',
    '一覧（☰）から、カードを選べます',
  ]);
  expect($(doc, '#rk-fit').textContent).toBe('全体に合わせる');
  expect(top.querySelector('#rk-theme')).toBeNull(); // 外観の切り替えは、上のバーの右端（操作帯には置かない）
  expect($(doc, 'header.rk-bar #rk-side-btn').getAttribute('aria-label')).toBe('左の一覧を、しまう／出す');
  expect($(doc, 'header.rk-bar #rk-side-btn').getAttribute('aria-expanded')).toBe('true');
  expect($(doc, 'header.rk-bar .rk-ver').textContent).toBe('v3');
});

test('左のカード一覧：画面の CardList と同じ作り（aside#side・nav.toc.fl-list・節の見出し「カード」・1 枚 1 行：種類の絵・題・子ページのしるし）。Tab の止まりは先頭の 1 つ', () => {
  const doc = parse(build().html);
  const side = $(doc, 'aside#side');
  const nav = $(doc, '#side > nav.toc.fl-list');
  expect(nav.getAttribute('aria-label')).toBe('フローのカードの一覧');
  expect(side.querySelector('.side-h .side-hb')?.getAttribute('aria-expanded')).toBe('true');
  expect(side.querySelector('.side-hb')?.getAttribute('title')).toBe('「カード」を畳む');
  expect(side.querySelector('.side-hn')?.hasAttribute('hidden')).toBe(true);
  const rows = [...nav.querySelectorAll('ul > li.toc-row')];
  expect(rows).toHaveLength(FLOW.cards.length);
  const items = rows.map((r) => r.querySelector('button.toc-item.fl-item') as HTMLElement);
  expect(items.map((b) => b.getAttribute('data-card'))).toEqual(FLOW.cards.map((c) => c.id));
  expect(items.map((b) => b.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1']);
  expect(items.map((b) => b.getAttribute('aria-label'))).toEqual([
    '開始：申請する',
    `判断：金額は？ ${EVIL}`,
    '手順：上長が "承認" する & 判断',
    '終了：支払う',
    '終了：</title><b>差し戻す</b>',
  ]);
  expect(items[0]?.getAttribute('title')).toBe('申請する\n申請者が、金額を入力する');
  expect(items.map((b) => b.querySelector('.t')?.textContent)).toEqual(FLOW.cards.map((c) => c.title));
  expect(
    items.every((b) => b.getAttribute('data-lv') === '0' && b.querySelectorAll('svg.lucide.fl-kind').length === 1),
  ).toBe(true);
  // 子ページのしるし：その詳細を開く（Tab の止まりにしない：矢印キーの ← →）
  const open = [...nav.querySelectorAll('a.toc-nb.fl-open')];
  expect(open.map((a) => a.getAttribute('href'))).toEqual([
    '#card=boss&detail',
    '#card=pay&detail',
    '#card=reject&detail',
  ]);
  expect(open.map((a) => a.getAttribute('tabindex'))).toEqual(['-1', '-1', '-1']);
  expect(open[0]?.getAttribute('aria-label')).toBe('子ページ「上長の承認」を開く');
});

test('図の下の操作帯：画面の FlowStrip と同じ（案内・「✓ 選択中」・種類・題・「詳細を見る」・「外す」）。「コメント」はない。選んでいるものの部品は、最初は隠れている', () => {
  const doc = parse(build().html);
  const strip = $(doc, 'section#rk-strip.flowstrip');
  expect(strip.getAttribute('aria-label')).toBe('選んだカード・線の操作');
  expect($(doc, '#rk-strip .fs-hint').textContent).toBe(
    'カード・線を押すと選べます。選んだものをもう一度押す（ダブルクリック）と、詳細を見られます。',
  );
  expect($(doc, '#rk-strip .fs-sel').textContent).toBe('選択中');
  expect($(doc, '#rk-strip-detail').textContent).toBe('詳細を見る');
  expect($(doc, '#rk-strip-off').textContent).toBe('外す');
  expect($(doc, '#rk-strip-off').getAttribute('aria-label')).toBe('選択を外す');
  expect($(doc, '#rk-strip-off').getAttribute('title')).toBe('選択を外す（図の背景を押しても外れます）');
  expect([...strip.children].filter((e) => e.hasAttribute('hidden')).map((e) => e.getAttribute('data-fs'))).toEqual([
    'sel',
    'sel',
    'sel',
    'sel',
    'sel',
  ]);
  expect(strip.textContent).not.toContain('コメント');
  expect(strip.getAttribute('data-l-card')).toBe('選んだカード：');
  expect(strip.getAttribute('data-l-edge')).toBe('選んだ線：');
});

test('線は、押せる太い透明の線（fe-hit）と、選んだときの大きい矢じり（fe-arrow-sel：画面の marker の大きさ 15）を持つ。カード・線の札は Tab の止まりにしない（画面と同じ）', () => {
  const doc = parse(build().html);
  for (const e of layout.edges) {
    const g = $(doc, `g[data-edge="${e.id}"]`);
    expect(g.querySelector('.fe-hit')?.getAttribute('d')).toBe(edgePath(e.points, layout.direction));
    expect(g.querySelector('.fe-arrow-sel')?.getAttribute('d')).toBe(arrowHead(e.points, ARROW_SIZE_SEL));
    expect([...g.children].map((c) => c.getAttribute('class'))).toEqual([
      'fe-line',
      'fe-arrow',
      'fe-arrow-sel',
      'fe-hit',
    ]);
  }
  expect(ARROW_SIZE_SEL).toBe(15);
  expect([...doc.querySelectorAll('.fc, .fe-label')].every((e) => e.getAttribute('tabindex') === '-1')).toBe(true);
  expect([...doc.querySelectorAll('.fe-label')].every((e) => e.localName === 'button')).toBe(true);
});

// ---- 配置：画面と同じ ----

test('配置は画面と同じ関数：カード・線の札の位置は layoutFlow の結果（外接の左上を原点に）・線の形は edgePath と同じ', () => {
  const doc = parse(build().html);
  const { bounds } = layout;
  for (const c of layout.cards) {
    const el = $(doc, `.fc[data-card="${c.card.id}"]`) as HTMLElement;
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
  expect($(doc, '.fc[data-card="apply"]').classList.contains('k-start')).toBe(true);
  expect($(doc, '.fc[data-card="boss"]').className).toBe('fc k-step t-info');
  expect($(doc, '.fc[data-card="check"] .fc-kind').textContent).toBe('判断');
  expect($(doc, '.fc[data-card="pay"] .fc-kind').textContent).toBe('終了');
  expect($(doc, '.fc[data-card="boss"] .fc-tag').textContent).toBe("上長's");
  expect(
    [...doc.querySelectorAll('.fc')].every(
      (e) => e.localName === 'button' && e.getAttribute('type') === 'button' && e.getAttribute('tabindex') === '-1',
    ),
  ).toBe(true); // Tab の止まりにしない（画面と同じ：キーボードは、左のカード一覧）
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
  expect($(doc, '.fc[data-card="check"] .fc-title').textContent).toBe(`金額は？ ${EVIL}`);
  expect($(doc, '.fc[data-card="check"] .fc-sum').textContent).toBe('</style><script>alert(2)</script>');
  expect($(doc, '.fc[data-card="check"]').getAttribute('title')).toBe(
    `金額は？ ${EVIL}\n</style><script>alert(2)</script>`,
  );
  expect($(doc, '.fc[data-card="boss"] .fc-title').textContent).toBe('上長が "承認" する & 判断');
  expect($(doc, '.fc[data-card="reject"] .fc-title').textContent).toBe('</title><b>差し戻す</b>');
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
  expect($(doc, '.fc[data-card="boss"]').getAttribute('data-page')).toBe('boss-approval');
  expect($(doc, '.fc[data-card="pay"]').getAttribute('data-page')).toBe('pay-note');
  expect($(doc, '.fc[data-card="reject"]').getAttribute('data-page')).toBe('gone-page');
  expect($(doc, '.fc[data-card="apply"]').hasAttribute('data-page')).toBe(false);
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

test('子ページの区画：そのカードの子ページの見出し（「子ページ「題」」）と本文（article.flm-md.md）。置き場の `article` は、画面の外の置き場の属性（位置・inert）を持たない。子ページのないフローは、区画がない', () => {
  const doc = parse(build().html);
  const sec = $(doc, 'section[data-doc="boss-approval"]');
  expect(sec.className).toBe('flm-child rk-doc');
  expect(sec.getAttribute('aria-label')).toBe('子ページ「上長の承認」');
  expect(sec.querySelector('h3.flm-h')?.textContent).toBe('子ページ「上長の承認」');
  const art = $(doc, 'section[data-doc="boss-approval"] article');
  expect(art.getAttributeNames()).toEqual(['class']);
  expect(art.className).toBe('flm-md md');
  expect(parse(build(FLOW, INFO, []).html).querySelectorAll('.rk-docs > *')).toHaveLength(0);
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
  ['カードを 1 枚消す', (d) => $(d, '.fc[data-card="pay"]').remove()],
  [
    'カードを 1 枚増やす',
    (d) => {
      $(d, '.fc[data-card="pay"]').after($(d, '.fc[data-card="pay"]').cloneNode(true));
    },
  ],
  ['カードの題を変える', (d) => setText(d, '.fc[data-card="apply"] .fc-title', '改ざん')],
  ['カードの title 属性を変える', (d) => $(d, '.fc[data-card="apply"]').setAttribute('title', '改ざん')],
  ['カードの種類のクラスを変える', (d) => $(d, '.fc[data-card="apply"]').classList.replace('k-start', 'k-end')],
  ['カードの色調を変える', (d) => $(d, '.fc[data-card="boss"]').classList.replace('t-info', 't-bad')],
  ['カードの id を変える', (d) => $(d, '.fc[data-card="apply"]').setAttribute('data-card', 'other')],
  ['カードの data-page を変える', (d) => $(d, '.fc[data-card="boss"]').setAttribute('data-page', 'pay-note')],
  ['カードの data-page を消す', (d) => $(d, '.fc[data-card="boss"]').removeAttribute('data-page')],
  ['カードの data-page を足す', (d) => $(d, '.fc[data-card="apply"]').setAttribute('data-page', 'boss-approval')],
  [
    'カードの大きさを変える',
    (d) => $(d, '.fc[data-card="apply"]').setAttribute('style', 'left:0px;top:0px;width:999px;height:108px'),
  ],
  ['許可していないクラスを足す', (d) => $(d, '.fc').classList.add('evil')],
  ['選びの印（sel）を足す', (d) => $(d, '.fc').classList.add('sel')],
  [
    'カードを div にする',
    (d) => {
      const c = $(d, '.fc[data-card="apply"]');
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
  ['向きの説明を変える', (d) => setText(d, '.flowbar .fb-info', '向き：改ざん')],
  ['版の札を変える', (d) => setText(d, '.rk-ver', 'v99')],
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
  ['モーダルの題の見出しを変える', (d) => setText(d, '[data-detail="card:apply"] .flm-title', '改ざん')],
  ['モーダルの詳細を、図の外（body の直下）へ出す', (d) => d.body.append($(d, '#rk-modal'))],
  ['外観の切り替えの文言（aria-label）を変える', (d) => $(d, '#rk-theme').setAttribute('aria-label', '改ざん')],
  ['外観の切り替えの説明（title）を変える', (d) => $(d, '#rk-theme').setAttribute('title', '改ざん')],
  ['外観の切り替えに onclick', (d) => $(d, '#rk-theme').setAttribute('onclick', 'alert(1)')],
  ['外観の切り替えを submit にする', (d) => $(d, '#rk-theme').setAttribute('type', 'submit')],
  ['外観の切り替えに、静的な aria-pressed', (d) => $(d, '#rk-theme').setAttribute('aria-pressed', 'true')],
  ['外観の切り替えに、data-unsaved', (d) => $(d, '#rk-theme').setAttribute('data-unsaved', '')],
  ['外観の切り替えの class を変える', (d) => $(d, '#rk-theme').setAttribute('class', 'rk-theme')],
  ['外観の切り替えの id を変える', (d) => $(d, '#rk-theme').setAttribute('id', 'other')],
  ['外観の切り替えを消す', (d) => $(d, '#rk-theme').remove()],
  ['外観の切り替えを、2 つにする', (d) => $(d, '#rk-theme').after($(d, '#rk-theme').cloneNode(true))],
  ['外観の切り替えを、操作帯へ移す', (d) => $(d, '.flowbar').append($(d, '#rk-theme'))],
  [
    '外観の切り替えの絵（太陽）を、画像に差し替える',
    (d) => $(d, '#rk-theme .rk-sun').replaceWith(d.createElement('img')),
  ],
  ['外観の切り替えの絵（月）を消す', (d) => $(d, '#rk-theme .rk-moon').remove()],
  ['外観の切り替えに、文字を足す', (d) => $(d, '#rk-theme').append('ダーク')],
  [
    '外観の選び（3 つ並び）を、足す（昔の形の偽装）',
    (d) => {
      const g = d.createElement('div');
      g.id = 'rk-appearance';
      g.className = 'fb-theme';
      const b = d.createElement('button');
      b.setAttribute('data-mode', 'dark');
      g.append(b);
      $(d, '.flowtop').append(g);
    },
  ],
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
  ['子ページの題を変える', (d) => setText(d, 'section[data-doc="boss-approval"] .flm-h', '改ざん')],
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
    '子ページの要素に、class="rk-theme"（外観のボタンの偽装）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'rk-theme'),
  ],
  [
    '子ページの要素に、class="iconbtn"（アイコンのボタンの偽装）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'iconbtn'),
  ],
  [
    '子ページの要素に、class="rk-sun"（外観のボタンの絵の偽装）',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'rk-sun'),
  ],
  [
    '子ページの要素に、class="rk-pane-scroll"',
    (d) => docBody(d).querySelector('p')?.setAttribute('class', 'rk-pane-scroll'),
  ],
  [
    '子ページに、外観のボタンの id（rk-theme）を持つ要素',
    (d) => docBody(d).querySelector('p')?.setAttribute('id', 'rk-theme'),
  ],
  [
    '子ページに、モーダルの id（rk-modal）を持つ要素',
    (d) => docBody(d).querySelector('p')?.setAttribute('id', 'rk-modal'),
  ],
  [
    '子ページに、外観のボタンそっくりの偽のボタン（iconbtn・rk-theme）',
    (d) => {
      const b = d.createElement('button');
      b.setAttribute('class', 'iconbtn rk-theme');
      b.setAttribute('aria-label', 'ライトとダークを切り替える');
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
    '子ページの図の中に、外観のボタンのクラス（rk-theme）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('class', 'rk-theme');
      s.append(g);
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '子ページの図の中に、アイコンのボタンのクラス（iconbtn）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('class', 'iconbtn');
      s.append(g);
      b.append(s);
      docBody(d).append(b);
    },
  ],
  [
    '子ページの図の中に、外観のボタンの id（rk-theme）',
    (d) => {
      const b = d.createElement('div');
      b.className = 'mermaid-block';
      const s = d.createElementNS(svgNs, 'svg');
      const g = d.createElementNS(svgNs, 'g');
      g.setAttribute('id', 'rk-theme');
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
  // ---- 左の一覧・上のバー・図の下の操作帯・詳細（カード・線）・線の押せる部分：新しい DOM ----
  ['左の一覧の題を変える', (d) => setText(d, '#side .fl-item[data-card="apply"] .t', '改ざん')],
  [
    '左の一覧の読み上げの名前を変える',
    (d) => $(d, '#side .fl-item[data-card="apply"]').setAttribute('aria-label', '改ざん'),
  ],
  ['左の一覧の行を 1 つ消す', (d) => $(d, '#side .toc-row').remove()],
  [
    '左の一覧の行を入れ替える',
    (d) => {
      const rows = d.querySelectorAll('#side .toc-row');
      rows[0]?.before(rows[1] as Element);
    },
  ],
  ['左の一覧の、Tab の止まりを増やす', (d) => $(d, '#side .fl-item[data-card="boss"]').setAttribute('tabindex', '0')],
  ['左の一覧の、選びの印（cur）を足す', (d) => $(d, '#side .toc-row').classList.add('cur')],
  ['左の一覧の、aria-current を足す', (d) => $(d, '#side .fl-item').setAttribute('aria-current', 'true')],
  [
    '左の一覧の、子ページのしるしの行き先を変える',
    (d) => $(d, '#side a.fl-open').setAttribute('href', 'https://example.com/'),
  ],
  [
    '左の一覧の、子ページのしるしを、別のカードへ向ける',
    (d) => $(d, '#side a.fl-open').setAttribute('href', '#card=apply&detail'),
  ],
  ['左の一覧の、子ページのしるしを消す', (d) => $(d, '#side a.fl-open').remove()],
  ['左の一覧に onclick', (d) => $(d, '#side').setAttribute('onclick', 'alert(1)')],
  ['左の一覧の id を変える', (d) => $(d, '#side').setAttribute('id', 'other')],
  ['左の一覧の見出しの説明を変える', (d) => $(d, '#side .side-hb').setAttribute('title', '改ざん')],
  ['左の一覧に、要素を足す', (d) => $(d, '#side nav').append(d.createElement('div'))],
  ['左の一覧を、図の列の外へ出す', (d) => d.body.append($(d, '#side'))],
  ['上のバーの開閉ボタンの文言を変える', (d) => $(d, '#rk-side-btn').setAttribute('aria-label', '改ざん')],
  ['上のバーの開閉ボタンの aria-controls を変える', (d) => $(d, '#rk-side-btn').setAttribute('aria-controls', 'other')],
  ['上のバーの版の札を変える', (d) => setText(d, '.rk-ver', 'v1')],
  ['図の上の操作帯に、リンクを足す', (d) => $(d, '.flowtop').append(d.createElement('a'))],
  ['図の上の操作帯の、一覧の案内を変える', (d) => setText(d, '.fb-hint', '改ざん')],
  ['図の上の操作帯の、数の表示を変える', (d) => setText(d, '.fb-info:nth-of-type(2)', 'カード 999・線 999')],
  ['図の下の操作帯の案内を変える', (d) => setText(d, '#rk-strip .fs-hint', '改ざん')],
  ['図の下の操作帯の、選んだ名前の接頭を変える', (d) => $(d, '#rk-strip').setAttribute('data-l-card', '改ざん')],
  ['図の下の操作帯に、選びの印（data-sel-bar）を足す', (d) => $(d, '#rk-strip').setAttribute('data-sel-bar', '')],
  ['図の下の操作帯の、「詳細を見る」の文言を変える', (d) => $(d, '#rk-strip-detail').lastChild?.replaceWith('改ざん')],
  ['図の下の操作帯の、「外す」を消す', (d) => $(d, '#rk-strip-off').remove()],
  ['図の下の操作帯の、隠れている部品を、見せる', (d) => $(d, '#rk-strip-kind').removeAttribute('hidden')],
  ['図の下の操作帯に、「コメント」を足す', (d) => $(d, '#rk-strip').append(d.createElement('button'))],
  ['詳細：カードの題を変える', (d) => setText(d, '[data-detail="card:boss"] .flm-title', '改ざん')],
  [
    '詳細：カードの名前（strip に出る）を変える',
    (d) => $(d, '[data-detail="card:boss"]').setAttribute('data-name', '改ざん'),
  ],
  ['詳細：ダイアログの名前を変える', (d) => $(d, '[data-detail="card:boss"]').setAttribute('data-label', '改ざん')],
  ['詳細：カードの種類の札を変える', (d) => setText(d, '[data-detail="card:boss"] .flm-kind', '改ざん')],
  ['詳細：色調の札を消す', (d) => $(d, '[data-detail="card:boss"] .flm-chips').lastElementChild?.remove()],
  ['詳細：あらすじを変える', (d) => setText(d, '[data-detail="card:apply"] .flm-sum', '改ざん')],
  [
    '詳細：「あらすじは、書かれていません。」を変える',
    (d) => setText(d, '[data-detail="card:pay"] .flm-nosum', '改ざん'),
  ],
  [
    '詳細：つながる線の行き先を変える',
    (d) => $(d, '[data-detail="card:boss"] button.flm-link').setAttribute('data-go', 'apply'),
  ],
  [
    '詳細：つながる線の「線」の行き先を変える',
    (d) => $(d, '[data-detail="card:boss"] button.flm-linkedge').setAttribute('data-go-edge', 'check>pay'),
  ],
  ['詳細：つながる線の区画を消す', (d) => $(d, '[data-detail="card:boss"] section.flm-links').remove()],
  ['詳細：つながる線の行に、リンクを足す', (d) => $(d, '[data-detail="card:boss"] li').append(d.createElement('a'))],
  [
    '詳細：つながる線のボタンを submit にする',
    (d) => $(d, '[data-detail="card:boss"] button.flm-link').setAttribute('type', 'submit'),
  ],
  ['詳細：線の題を変える', (d) => setText(d, '[data-detail="edge:check>boss"] .flm-title', '改ざん')],
  ['詳細：線の条件を変える', (d) => setText(d, '[data-detail="edge:check>boss"] .flm-cond', '改ざん')],
  [
    '詳細：線の両端のカードの行き先を変える',
    (d) => $(d, '[data-detail="edge:check>boss"] button.flm-end').setAttribute('data-go', 'pay'),
  ],
  ['詳細：線の詳細を 1 つ消す', (d) => $(d, '[data-detail="edge:retry"]').remove()],
  ['詳細：カードの詳細を 1 つ消す', (d) => $(d, '[data-detail="card:pay"]').remove()],
  [
    '詳細：カードの詳細を、別のカードのものと入れ替える',
    (d) => $(d, '[data-detail="card:pay"]').setAttribute('data-detail', 'card:apply'),
  ],
  ['詳細：偽の詳細を足す', (d) => $(d, '#rk-pane-scroll').prepend($(d, '[data-detail="card:pay"]').cloneNode(true))],
  [
    '詳細：静的に、隠さない（hidden は、スクリプトが付ける）ことを壊す',
    (d) => $(d, '[data-detail="card:pay"]').setAttribute('hidden', ''),
  ],
  ['子ページの見出しを変える', (d) => $(d, 'section[data-doc="boss-approval"]').setAttribute('aria-label', '改ざん')],
  [
    '子ページの本文の外に、画面の「ページとして開く」を足す',
    (d) => {
      const b = d.createElement('button');
      b.className = 'primary';
      $(d, '#rk-pane').append(b);
    },
  ],
  ['線の押せる太い透明の線の経路を変える', (d) => $(d, 'g.fe .fe-hit').setAttribute('d', 'M0 0L9 9')],
  ['線の押せる太い透明の線を消す', (d) => $(d, 'g.fe .fe-hit').remove()],
  ['線の大きい矢じりを消す', (d) => $(d, 'g.fe .fe-arrow-sel').remove()],
  ['線の矢じりに、文字を入れる', (d) => $(d, 'g.fe .fe-arrow-sel').setAttribute('d', 'M0 0 <b>')],
  ['線の札の Tab の止まりを増やす', (d) => $(d, '.fe-label').setAttribute('tabindex', '0')],
  ['カードの Tab の止まりを増やす', (d) => $(d, '.fc').setAttribute('tabindex', '0')],
  [
    '線の札を div にする',
    (d) => {
      const l = $(d, '.fe-label');
      const div = d.createElement('div');
      for (const n of l.getAttributeNames().filter((x) => x !== 'type')) div.setAttribute(n, l.getAttribute(n) ?? '');
      div.append(...l.childNodes);
      l.replaceWith(div);
    },
  ],
  ['図の窓に、aria-pressed を足す', (d) => $(d, '#rk-vp').setAttribute('aria-pressed', 'true')],
  ['図の列の入れ物に、属性を足す', (d) => $(d, '.rk-main').setAttribute('data-x', '1')],
  ['左の一覧と図の列の入れ物に、属性を足す', (d) => $(d, '.rk-cols').setAttribute('data-side', 'closed')],
  ['図の列の入れ物の class を変える', (d) => $(d, '.rk-main').setAttribute('class', 'rk-main flowstage evil')],
  ['図の下の操作帯を、図の列の外へ出す', (d) => $(d, 'main').append($(d, '#rk-strip'))],
  ['モーダルを、左の一覧と図の列の間に動かす', (d) => $(d, '.rk-cols').before($(d, '#rk-modal'))],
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

test('検査：子ページの図・数式の要素の id が、文書の部品の id（side・rk-vp …）と重なる文書は、落ちる（getElementById・CSS の #side が、図の中の要素に当たらない）', () => {
  for (const id of ['side', 'rk-vp', 'rk-world', 'rk-pane', 'rk-strip']) {
    const html = broken((d) => {
      const block = d.createElement('div');
      block.className = 'mermaid-block';
      const g = d.createElementNS(svgNs, 'svg');
      const r = d.createElementNS(svgNs, 'rect');
      r.setAttribute('id', id);
      g.append(r);
      block.append(g);
      docBody(d).append(block);
    });
    expect(
      audit(html).some((p) => p.includes('id')),
      id,
    ).toBe(true);
  }
  // 重ならない id（Mermaid の通常の id）は通る
  const ok = broken((d) => {
    const block = d.createElement('div');
    block.className = 'mermaid-block';
    const g = d.createElementNS(svgNs, 'svg');
    g.setAttribute('id', 'mermaid-1');
    block.append(g);
    docBody(d).append(block);
  });
  expect(audit(ok)).toEqual([]);
});

test('検査：画面から取った規則に、overscroll-behavior・scroll-behavior（画面の CSS にある正当な宣言）は通り、behavior:（古い実行の宣言）は落ちる', () => {
  const css = (text: string): string => broken((d) => setText(d, '#rk-flow-screen', text));
  expect(audit(css('.a{overscroll-behavior:contain}.b{scroll-behavior:smooth}'))).toEqual([]);
  expect(audit(css('.a{behavior:url(#x)}')).length).toBeGreaterThan(0);
  expect(audit(css('.a{width:1px;behavior : url(x)}')).length).toBeGreaterThan(0);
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

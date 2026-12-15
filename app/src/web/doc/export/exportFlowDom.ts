// フローの HTML の書き出し（F77）の、文書の組み立て（DOM）：上のバー（☰・題・版）・操作帯（拡大縮小・外観の選び）・左のカード一覧・図（カード・線・線の札）・図の下の操作帯（選んだもの）・詳細のモーダル（カード・線・子ページ）。
// **画面（`flow/FlowBar.tsx`・`FlowStrip.tsx`・`FlowModal.tsx`・`layout/CardList.tsx`）と、同じ構成・同じクラス名・同じ文言**：画面の CSS（`flow.css`・`flow-modal.css`・アプリの `app.css` の当たる規則）が、そのまま効く。画面にない「ページとして開く」「コメント」は、出さない。
// **書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ部品を使う**：検査は、同じ関数で作り直した要素と、書き出した文書の要素を、文字で突き合わせる（位置の数値だけは、文書から読む）。
// 文字は、すべて `textContent`・`setAttribute` で入れる（`innerHTML` を使わない：AI の文字は、エスケープされた文字になる）。クラス名は、列挙の表（`lib/flowNames.ts`）から引く。SVG は、数値と列挙だけから作る
// （`foreignObject`・`<image>`・`href`・`marker`〔`url(#…)`〕を作らない：矢じりも、数値から作った `<path>`）。
// 詳細（カード・線）は、**書き出すときに、すべて文書の DOM として作る**（`detailEl`）：実行部（`exportFlowScript.ts`）は、どれを見せるかを決めるだけで、文字を作らない。
import { edgeIdsOf, type Flow, type FlowCard, type FlowEdge } from '../../../shared/flow';
import { VERSION } from '../../../shared/version';
import { edgePath, isBackEdge, type Pt } from '../../flow/edgePath';
import { edgeName } from '../../flow/flowThreads';
import { CARD_H, CARD_W, type FlowLayout, type Rect } from '../../flow/laid';
import { DIRECTION_LABEL, KIND_CLASS, KIND_LABEL, TONE_CLASS, TONE_LABEL } from '../../lib/flowNames';
import { icon, MOON_SHAPES, metaTag, type Shape, SUN_SHAPES } from './exportCommon';
import type { FlowDocPage } from './exportFlowPages';
import { DOC_NOTES, FLOW_CSP, FLOW_SCREEN_STYLE_ID, FLOW_STYLE, FLOW_STYLE_ID, linkLine } from './exportFlowParts';
import { DETAIL_HASH_SUFFIX, FLOW_IDS, STANDALONE_FLOW_SCRIPT } from './exportFlowScript';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 書き出す文書の、題・版 */
export interface FlowExportInfo {
  /** `<title>`・上のバーの題：ページの題 */
  title: string;
  /** フローの版（`vN`） */
  version: number;
}

/** 文書の中の、固定の文言（検査が、同じ定数と比べる）。画面（`FlowBar`・`FlowStrip`・`FlowModal`・`CardList`）と同じ言葉 */
export const TEXT = {
  flowLabel: 'フローの図',
  toolbar: 'フローの表示',
  zoomOut: '縮小',
  zoomIn: '拡大',
  zoomLevel: '拡大率',
  fit: '全体に合わせる',
  fitTitle: '全体が見えるように合わせます',
  sideToggle: '左の一覧を、しまう／出す',
  sideHint: '一覧（☰）から、カードを選べます',
  directionTitle: '向きは、AI が、フローの JSON で決めます',
  listLabel: 'フローのカードの一覧',
  listHead: 'カード',
  listFold: '「カード」を畳む',
  listOpen: '「カード」を開く',
  selected: '選択中',
  stripNone: '選んだカード・線の操作',
  stripHint: 'カード・線を押すと選べます。選んだものをもう一度押す（ダブルクリック）と、詳細を見られます。',
  stripCard: '選んだカード：',
  stripEdge: '選んだ線：',
  detail: '詳細を見る',
  off: '外す',
  offLabel: '選択を外す',
  offTitle: '選択を外す（図の背景を押しても外れます）',
  close: '閉じる',
  edge: '線',
  noSum: 'あらすじは、書かれていません。',
  noCond: '条件は、書かれていません。',
  noLabel: '（ラベルなし）',
  outLinks: '出る線（このあと）',
  inLinks: '入る線（このまえ）',
  hasDoc: '子ページがあります（詳細で、本文を見られます）',
  hasDocSr: '子ページあり',
  appearance: '外観',
  appearanceTitle: 'ライトとダークを切り替える',
  auto: '自動',
  autoTitle: 'OS の設定に従う',
  light: 'ライト',
  dark: 'ダーク',
  edgeList: '線の一覧',
} as const;

/** つながる線を、並べる数の上限（出る・入る、それぞれ）：画面の `LINKS_MAX`（`FlowModal.tsx`）と同じ */
export const LINKS_MAX = 12;

/** 矢じりの大きさ（px）：画面の `marker`（`FlowEdges.tsx` の `MARKER_SIZE.plain`）と同じ。画面の値を変えたら、ここも変える */
export const ARROW_SIZE = 12;

/** 数値 → 文字（小数 1 桁まで。画面の経路と同じ丸め） */
export const num = (v: number): string => String(Math.round(v * 10) / 10);

/** 判断の形：左右の角を切った六角形（画面の `FlowCard.tsx` と同じ） */
const DECISION_POINTS = `${CARD_H / 2.4},0 ${CARD_W - CARD_H / 2.4},0 ${CARD_W},${CARD_H / 2} ${CARD_W - CARD_H / 2.4},${CARD_H} ${CARD_H / 2.4},${CARD_H} 0,${CARD_H / 2}`;

/**
 * 線の終わりの矢じり（`d`）：画面の `marker`（`M0 1L10 5L0 9z`・基準点 9,5・`orient=auto`）と同じ大きさ・向き：先端は、終点の 1 先・底は、9 手前の両側 4。
 * 向きは、終点に着く最後の線分（曲線の終点の接線と同じ）。重なった点は、飛ばす。向きを決められなければ、空（描かない）
 */
export function arrowHead(points: readonly Pt[], size = 10): string {
  const end = points[points.length - 1];
  if (!end) return '';
  let prev: Pt | undefined;
  for (let i = points.length - 2; i >= 0; i--) {
    const p = points[i] as Pt;
    if (Math.hypot(end.x - p.x, end.y - p.y) > 1e-6) {
      prev = p;
      break;
    }
  }
  if (!prev) return '';
  const len = Math.hypot(end.x - prev.x, end.y - prev.y);
  const ux = (end.x - prev.x) / len;
  const uy = (end.y - prev.y) / len;
  const k = size / 10; // 画面の `marker` は、10×10 の絵を `size` の大きさに拡大する
  const at = (along: number, across: number): string =>
    `${num(end.x + (ux * along - uy * across) * k)} ${num(end.y + (uy * along + ux * across) * k)}`;
  return `M${at(1, 0)}L${at(-9, -4)}L${at(-9, 4)}z`;
}

export type Attrs = Record<string, string>;

/** HTML の要素：属性は `setAttribute`・文字は `textContent`（文字列から HTML を作らない） */
export function html(doc: Document, tag: string, attrs: Attrs = {}, text?: string): HTMLElement {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** SVG の要素（名前空間つき） */
export function svg(doc: Document, tag: string, attrs: Attrs = {}): SVGElement {
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** 位置・大きさの `style`（数値だけ。検査が、この形だけを許す） */
export const box = (x: number, y: number, w: number, h: number): string =>
  `left:${num(x)}px;top:${num(y)}px;width:${num(w)}px;height:${num(h)}px`;

/** 矢じりの大きさ（px）：画面の `marker`（`FlowEdges.tsx` の `MARKER_SIZE`：ふつう・つながる線＝12・選んだ線＝15）と同じ。画面の値を変えたら、ここも変える */
export const ARROW_SIZE_SEL = 15;

type IconName =
  | 'minus'
  | 'plus'
  | 'maximize'
  | 'maximize2'
  | 'x'
  | 'fileText'
  | 'monitor'
  | 'sun'
  | 'moon'
  | 'check'
  | 'panelLeft'
  | 'chevronDown'
  | 'chevronRight'
  | 'play'
  | 'square'
  | 'diamond'
  | 'circleStop'
  | 'arrowDown'
  | 'arrowUp'
  | 'arrowLeft'
  | 'arrowRight';

/** 操作帯・一覧・詳細のボタンの絵（lucide）。画面の `lucide-react` と同じ線 */
const ICONS: Record<IconName, Shape[]> = {
  sun: SUN_SHAPES,
  moon: MOON_SHAPES,
  monitor: [
    ['rect', { width: '20', height: '14', x: '2', y: '3', rx: '2' }],
    ['path', { d: 'M8 21h8' }],
    ['path', { d: 'M12 17v4' }],
  ],
  minus: [['path', { d: 'M5 12h14' }]],
  plus: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'M12 5v14' }],
  ],
  maximize: [
    ['path', { d: 'M8 3H5a2 2 0 0 0-2 2v3' }],
    ['path', { d: 'M21 8V5a2 2 0 0 0-2-2h-3' }],
    ['path', { d: 'M3 16v3a2 2 0 0 0 2 2h3' }],
    ['path', { d: 'M16 21h3a2 2 0 0 0 2-2v-3' }],
  ],
  maximize2: [
    ['path', { d: 'M15 3h6v6' }],
    ['path', { d: 'm21 3-7 7' }],
    ['path', { d: 'm3 21 7-7' }],
    ['path', { d: 'M9 21H3v-6' }],
  ],
  x: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }],
  ],
  check: [['path', { d: 'M20 6 9 17l-5-5' }]],
  panelLeft: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
    ['path', { d: 'M9 3v18' }],
  ],
  chevronDown: [['path', { d: 'm6 9 6 6 6-6' }]],
  chevronRight: [['path', { d: 'm9 18 6-6-6-6' }]],
  play: [['path', { d: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z' }]],
  square: [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }]],
  diamond: [
    [
      'path',
      {
        d: 'M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41l-7.59-7.59a2.41 2.41 0 0 0-3.41 0Z',
      },
    ],
  ],
  circleStop: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['rect', { x: '9', y: '9', width: '6', height: '6', rx: '1' }],
  ],
  arrowDown: [
    ['path', { d: 'M12 5v14' }],
    ['path', { d: 'm19 12-7 7-7-7' }],
  ],
  arrowUp: [
    ['path', { d: 'm5 12 7-7 7 7' }],
    ['path', { d: 'M12 19V5' }],
  ],
  arrowLeft: [
    ['path', { d: 'm12 19-7-7 7-7' }],
    ['path', { d: 'M19 12H5' }],
  ],
  arrowRight: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'm12 5 7 7-7 7' }],
  ],
  fileText: [
    [
      'path',
      {
        d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z',
      },
    ],
    ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }],
    ['path', { d: 'M10 9H8' }],
    ['path', { d: 'M16 13H8' }],
    ['path', { d: 'M16 17H8' }],
  ],
};

const lucide = (doc: Document, name: IconName, cls = 'lucide'): SVGSVGElement => icon(doc, cls, ICONS[name]);

/** 種類の絵（画面の `CardList.tsx` の `KIND_ICON` と同じ） */
const KIND_ICON: Record<FlowCard['kind'], IconName> = {
  start: 'play',
  step: 'square',
  decision: 'diamond',
  end: 'circleStop',
};

const button = (doc: Document, id: string, cls: string, label: string, title: string): HTMLElement =>
  html(doc, 'button', { type: 'button', id, class: cls, title, 'aria-label': label });

/** カードのホバーの文字（画面と同じ：題・あらすじ） */
const cardTitleAttr = (card: FlowCard): string => (card.summary ? `${card.title}\n${card.summary}` : card.title);

/** カード 1 枚（`x`・`y`：図の左上が原点）。`hasDoc`：子ページを持つ（`data-page`・しるし）。**Tab の止まりにしない**（画面と同じ：キーボードは、左のカード一覧） */
export function cardEl(doc: Document, card: FlowCard, x: number, y: number, hasDoc: boolean): HTMLElement {
  const attrs: Attrs = {
    type: 'button',
    class: ['fc', KIND_CLASS[card.kind], TONE_CLASS[card.tone ?? 'neutral']].join(' '),
    'data-card': card.id,
    tabindex: '-1',
    title: cardTitleAttr(card),
    style: box(x, y, CARD_W, CARD_H),
  };
  if (hasDoc && card.page) attrs['data-page'] = card.page;
  const el = html(doc, 'button', attrs);
  if (card.kind === 'decision') {
    const shape = svg(doc, 'svg', {
      class: 'fc-shape',
      viewBox: `0 0 ${CARD_W} ${CARD_H}`,
      preserveAspectRatio: 'none',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    shape.append(svg(doc, 'polygon', { points: DECISION_POINTS }));
    el.append(shape);
  }
  const head = html(doc, 'span', { class: 'fc-head' });
  head.append(html(doc, 'span', { class: 'fc-kind' }, KIND_LABEL[card.kind]));
  if (card.tag) head.append(html(doc, 'span', { class: 'fc-tag' }, card.tag));
  if (hasDoc) {
    const mark = html(doc, 'span', { class: 'fc-page', title: TEXT.hasDoc });
    mark.append(lucide(doc, 'fileText'), html(doc, 'span', { class: 'turn-sr' }, TEXT.hasDocSr));
    head.append(mark);
  }
  el.append(head, html(doc, 'span', { class: 'fc-title' }, card.title));
  if (card.summary) el.append(html(doc, 'span', { class: 'fc-sum' }, card.summary));
  return el;
}

/** 線の札（`r`：図の左上が原点の矩形）。`label`・`condition` のない線には、ない。**Tab の止まりにしない**（画面と同じ） */
export function labelEl(doc: Document, id: string, edge: FlowEdge, r: Rect): HTMLElement {
  const { label, condition } = edge;
  const el = html(doc, 'button', {
    type: 'button',
    class: label ? 'fe-label fe-label-plain has-lt' : 'fe-label fe-label-plain',
    'data-edge-label': id,
    tabindex: '-1',
    title: [label, condition].filter(Boolean).join('\n'),
    style: box(r.x, r.y, r.w, r.h),
  });
  if (label) el.append(html(doc, 'span', { class: 'fe-lt' }, label));
  if (condition) el.append(html(doc, 'span', { class: 'fe-ct' }, condition));
  return el;
}

/**
 * 線 1 本：経路（`d`）・矢じり（`head`：空なら描かない）・選んだ線の大きい矢じり（`headSel`：選んだときだけ、CSS が出す）・押せる太い透明の線（`fe-hit`）。`back`：戻り線（段の方向と逆：画面と同じ破線）。
 * 選びの印（`fe-rel`・`fe-sel`・光）は、実行部が付ける
 */
export function edgeEl(
  doc: Document,
  id: string,
  edge: FlowEdge,
  d: string,
  head: string,
  headSel: string,
  back = false,
): SVGElement {
  const g = svg(doc, 'g', {
    class: back ? 'fe fe-plain fe-back' : 'fe fe-plain',
    'data-edge': id,
    'data-from': edge.from,
    'data-to': edge.to,
  });
  g.append(svg(doc, 'path', { class: 'fe-line', d }));
  if (head) g.append(svg(doc, 'path', { class: 'fe-arrow', d: head }));
  if (headSel) g.append(svg(doc, 'path', { class: 'fe-arrow-sel', d: headSel }));
  g.append(svg(doc, 'path', { class: 'fe-hit', d }));
  return g;
}

/** 外観の選び（自動｜ライト｜ダーク）の、ボタンの並び：`data-mode` が、スクリプトへの印。押した状態（`aria-pressed`）は、スクリプトが付ける */
export const APPEARANCE: ReadonlyArray<{
  mode: 'auto' | 'light' | 'dark';
  label: string;
  title: string;
  icon: IconName;
}> = [
  { mode: 'auto', label: TEXT.auto, title: TEXT.autoTitle, icon: 'monitor' },
  { mode: 'light', label: TEXT.light, title: TEXT.appearanceTitle, icon: 'sun' },
  { mode: 'dark', label: TEXT.dark, title: TEXT.appearanceTitle, icon: 'moon' },
];

/** 外観の選び：既定は「自動」（OS の設定に従う）。標準の書き出し（Markdown・スライド）と同じ保存先（`THEME_KEY`）・同じ文言（「ライトとダークを切り替える」）・同じ絵（太陽・月）。画面の「表示」の選び（`.viewopts`）と同じ見た目 */
export function appearanceEl(doc: Document): HTMLElement {
  const group = html(doc, 'div', {
    id: FLOW_IDS.appearance,
    class: 'fb-theme',
    role: 'group',
    'aria-label': TEXT.appearance,
    title: TEXT.appearanceTitle,
  });
  for (const a of APPEARANCE) {
    const b = html(doc, 'button', { type: 'button', class: 'fb-th', 'data-mode': a.mode, title: a.title });
    b.append(lucide(doc, a.icon), doc.createTextNode(a.label));
    group.append(b);
  }
  return group;
}

/** 操作帯の、向き・数の表示（画面の `FlowBar` と同じ文言） */
export const directionText = (flow: Flow): string => `向き：${DIRECTION_LABEL[flow.direction]}`;
export const countText = (flow: Flow): string => `カード ${flow.cards.length}・線 ${flow.edges.length}`;

/** 上のバー（画面の `#top` と同じ並び）：左の一覧の開閉（☰）・題・版（`vN`）。右の端は、空 */
export function barEl(doc: Document, info: FlowExportInfo): HTMLElement {
  const bar = html(doc, 'header', { class: 'rk-bar' });
  const side = button(doc, FLOW_IDS.sideBtn, 'iconbtn', TEXT.sideToggle, TEXT.sideToggle);
  side.setAttribute('aria-expanded', 'true');
  side.setAttribute('aria-controls', FLOW_IDS.side);
  side.append(lucide(doc, 'panelLeft'));
  bar.append(
    side,
    html(doc, 'h1', { class: 'rk-title' }, info.title),
    html(doc, 'span', { class: 'rk-ver', title: `v${info.version}` }, `v${info.version}`),
  );
  return bar;
}

/** 図の上の操作帯（画面の `FlowBar` と同じ作り）：縮小・倍率・拡大・全体に合わせる・向き・数・（狭い窓の）一覧の案内。右端に、外観の選び（画面の、変更の見出しと同じ置き場） */
export function flowtopEl(doc: Document, flow: Flow): HTMLElement {
  const top = html(doc, 'div', { class: 'flowtop' });
  const tools = html(doc, 'div', { class: 'flowbar', role: 'toolbar', 'aria-label': TEXT.toolbar });
  const out = button(doc, FLOW_IDS.zoomOut, 'iconbtn', TEXT.zoomOut, TEXT.zoomOut);
  out.append(lucide(doc, 'minus'));
  const pct = html(
    doc,
    'span',
    { id: FLOW_IDS.pct, class: 'fb-pct', 'aria-live': 'off', title: TEXT.zoomLevel },
    '100%',
  );
  const zin = button(doc, FLOW_IDS.zoomIn, 'iconbtn', TEXT.zoomIn, TEXT.zoomIn);
  zin.append(lucide(doc, 'plus'));
  const fit = html(doc, 'button', { type: 'button', id: FLOW_IDS.fit, class: 'fb-fit', title: TEXT.fitTitle });
  fit.append(lucide(doc, 'maximize'), doc.createTextNode(TEXT.fit));
  tools.append(
    out,
    pct,
    zin,
    fit,
    html(doc, 'span', { class: 'fb-info', title: TEXT.directionTitle }, directionText(flow)),
    html(doc, 'span', { class: 'fb-info' }, countText(flow)),
    html(doc, 'span', { class: 'fb-hint' }, TEXT.sideHint),
  );
  const extra = html(doc, 'div', { class: 'fb-extra' });
  extra.append(appearanceEl(doc));
  top.append(tools, extra);
  return top;
}

/**
 * 左のカード一覧（画面の `layout/CardList.tsx` と同じ：`aside#side` の `nav.toc.fl-list`）：見出し「カード」（押すと畳む）・1 枚 1 行（種類の絵・題・子ページのしるし）。
 * Tab の止まりは 1 つ（先頭：実行部が、選んでいる行へ動かす）。子ページのしるしは、その詳細を開く（画面の、子ページを開くリンクの代わり）。
 */
export function listEl(doc: Document, flow: Flow, pages: readonly FlowDocPage[]): HTMLElement {
  const aside = html(doc, 'aside', { id: FLOW_IDS.side, class: 'rk-side' });
  const nav = html(doc, 'nav', { class: 'toc fl-list', 'aria-label': TEXT.listLabel });
  const head = html(doc, 'div', { class: 'side-h' });
  const fold = html(doc, 'button', {
    type: 'button',
    class: 'side-hb',
    'aria-expanded': 'true',
    title: TEXT.listFold,
    'data-alt': TEXT.listOpen,
  });
  const opened = lucide(doc, 'chevronDown');
  opened.setAttribute('data-fold', 'open');
  const closed = lucide(doc, 'chevronRight');
  closed.setAttribute('data-fold', 'closed');
  closed.setAttribute('hidden', '');
  fold.append(
    opened,
    closed,
    html(doc, 'span', {}, TEXT.listHead),
    html(doc, 'span', { class: 'side-hn', hidden: '' }, String(flow.cards.length)),
  );
  head.append(fold);
  const ul = html(doc, 'ul');
  const titles = new Map(pages.map((p) => [p.page, p.title]));
  flow.cards.forEach((c, i) => {
    const li = html(doc, 'li', { class: 'toc-row' });
    const item = html(doc, 'button', {
      type: 'button',
      class: 'toc-item fl-item',
      'data-lv': '0',
      'data-card': c.id,
      title: cardTitleAttr(c),
      tabindex: i === 0 ? '0' : '-1',
      'aria-label': `${KIND_LABEL[c.kind]}：${c.title}`,
    });
    item.append(lucide(doc, KIND_ICON[c.kind], 'lucide fl-kind'), html(doc, 'span', { class: 't' }, c.title));
    li.append(item);
    const childTitle = c.page ? titles.get(c.page) : undefined;
    if (childTitle !== undefined) {
      const ns = html(doc, 'span', { class: 'toc-ns' });
      const label = `子ページ「${childTitle}」を開く`;
      const open = html(doc, 'a', {
        class: 'toc-nb fl-open',
        href: `#card=${c.id}${DETAIL_HASH_SUFFIX}`,
        tabindex: '-1',
        title: label,
        'aria-label': label,
      });
      open.append(lucide(doc, 'fileText'));
      ns.append(open);
      li.append(ns);
    }
    ul.append(li);
  });
  nav.append(head, ul);
  aside.append(nav);
  return aside;
}

/**
 * 図の下の、1 行の操作帯（画面の `FlowStrip` と同じ）：選んでいないときは使い方の案内・選んでいるときは「✓ 選択中・種類・題・詳細を見る・外す」。実行部が、どちらを見せるか（`data-fs`）と、種類・題・名前（`aria-label`）を決める。
 * 「コメント」は、書き出しにはない（出さない）
 */
export function stripEl(doc: Document): HTMLElement {
  const sec = html(doc, 'section', {
    id: FLOW_IDS.strip,
    class: 'flowstrip',
    'aria-label': TEXT.stripNone,
    'data-l-none': TEXT.stripNone,
    'data-l-card': TEXT.stripCard,
    'data-l-edge': TEXT.stripEdge,
  });
  const sel = (tag: string, attrs: Attrs, text?: string): HTMLElement =>
    html(doc, tag, { ...attrs, 'data-fs': 'sel', hidden: '' }, text);
  const chosen = sel('span', { class: 'fs-sel' });
  chosen.append(lucide(doc, 'check'), doc.createTextNode(TEXT.selected));
  const detail = sel('button', { type: 'button', id: FLOW_IDS.stripDetail, class: 'fs-btn fs-detail' });
  detail.append(lucide(doc, 'maximize2'), doc.createTextNode(TEXT.detail));
  const off = sel('button', {
    type: 'button',
    id: FLOW_IDS.stripOff,
    class: 'fs-btn fs-off',
    title: TEXT.offTitle,
    'aria-label': TEXT.offLabel,
  });
  off.append(lucide(doc, 'x'), doc.createTextNode(TEXT.off));
  sec.append(
    html(doc, 'span', { class: 'fs-hint', 'data-fs': 'hint' }, TEXT.stripHint),
    chosen,
    sel('span', { id: FLOW_IDS.stripKind, class: 'fs-kind' }),
    sel('strong', { id: FLOW_IDS.stripTitle, class: 'fs-title' }),
    detail,
    off,
  );
  return sec;
}

/** カードの題（`id` → 題）。端点のカードがなければ、`id` */
const titleMap = (flow: Flow): Map<string, string> => new Map(flow.cards.map((c) => [c.id, c.title]));

/** つながる線の 1 区画（出る線・入る線：画面の `FlowModal.tsx` の `Links` の `list`）。`dir`：出る線は、行き先＝`to`・入る線は、行き元＝`from` */
function linkSection(
  doc: Document,
  name: string,
  iconName: IconName,
  items: ReadonlyArray<{ id: string; edge: FlowEdge }>,
  dir: 'out' | 'in',
  titles: ReadonlyMap<string, string>,
): HTMLElement {
  const t = (id: string): string => titles.get(id) ?? id;
  const sec = html(doc, 'section', { class: 'flm-links', 'aria-label': name });
  const h = html(doc, 'h3', { class: 'flm-h' });
  h.append(lucide(doc, iconName), doc.createTextNode(name));
  const ul = html(doc, 'ul');
  for (const { id, edge } of items.slice(0, LINKS_MAX)) {
    const other = dir === 'out' ? edge.to : edge.from;
    const li = html(doc, 'li');
    const go = html(doc, 'button', { type: 'button', class: 'flm-link', 'data-go': other });
    go.append(html(doc, 'span', { class: 'flm-link-t' }, t(other)));
    if (edge.label) go.append(html(doc, 'span', { class: 'flm-link-l' }, edge.label));
    li.append(
      go,
      html(
        doc,
        'button',
        {
          type: 'button',
          class: 'flm-linkedge',
          'data-go-edge': id,
          'aria-label': `線の詳細：${t(edge.from)} から ${t(edge.to)}`,
        },
        TEXT.edge,
      ),
    );
    ul.append(li);
  }
  if (items.length > LINKS_MAX)
    ul.append(html(doc, 'li', { class: 'flm-more' }, `ほか ${items.length - LINKS_MAX} 本`));
  sec.append(h, ul);
  return sec;
}

/** カードの詳細（画面の `CardBody`＋`Links`）：種類・担当・色調の札／題／あらすじ／つながる線。子ページの本文は、`.rk-docs` に（実行部が、そのカードのものを見せる） */
function cardDetailEl(
  doc: Document,
  card: FlowCard,
  edges: ReadonlyArray<{ id: string; edge: FlowEdge }>,
  direction: Flow['direction'],
  titles: ReadonlyMap<string, string>,
): HTMLElement {
  const block = html(doc, 'div', {
    class: 'flm-body',
    'data-detail': `card:${card.id}`,
    'data-name': card.title,
    'data-label': `カードの詳細：${card.title}`,
  });
  const chips = html(doc, 'div', { class: 'flm-chips' });
  chips.append(html(doc, 'span', { class: 'flm-chip flm-kind' }, KIND_LABEL[card.kind]));
  if (card.tag) chips.append(html(doc, 'span', { class: 'flm-chip' }, card.tag));
  if (card.tone && card.tone !== 'neutral')
    chips.append(html(doc, 'span', { class: 'flm-chip' }, `色：${TONE_LABEL[card.tone]}`));
  block.append(
    chips,
    html(doc, 'h2', { class: 'flm-title', tabindex: '-1' }, card.title),
    card.summary
      ? html(doc, 'p', { class: 'flm-sum' }, card.summary)
      : html(doc, 'p', { class: 'flm-nosum' }, TEXT.noSum),
  );
  const outs = edges.filter((e) => e.edge.from === card.id);
  const ins = edges.filter((e) => e.edge.to === card.id);
  if (outs.length || ins.length) {
    const wrap = html(doc, 'div', { class: 'flm-linkwrap' });
    // 矢印は、図の向きに合わせる（上から下なら、出る線は下向き・入る線は上向き）
    const tb = direction === 'TB';
    if (outs.length) wrap.append(linkSection(doc, TEXT.outLinks, tb ? 'arrowDown' : 'arrowRight', outs, 'out', titles));
    if (ins.length) wrap.append(linkSection(doc, TEXT.inLinks, tb ? 'arrowUp' : 'arrowLeft', ins, 'in', titles));
    block.append(wrap);
  }
  return block;
}

/** 線の詳細（画面の `EdgeBody`）：「線」の札／ラベル／両端のカード（押すと、そのカードの詳細へ）／条件 */
function edgeDetailEl(
  doc: Document,
  id: string,
  edge: FlowEdge,
  flow: Flow,
  titles: ReadonlyMap<string, string>,
): HTMLElement {
  const t = (cardId: string): string => titles.get(cardId) ?? cardId;
  const block = html(doc, 'div', {
    class: 'flm-body',
    'data-detail': `edge:${id}`,
    'data-name': edgeName(flow, edge),
    'data-label': `線の詳細：${edge.label || `${t(edge.from)} → ${t(edge.to)}`}`,
  });
  const chips = html(doc, 'div', { class: 'flm-chips' });
  chips.append(html(doc, 'span', { class: 'flm-chip flm-kind' }, TEXT.edge));
  const ends = html(doc, 'p', { class: 'flm-ends' });
  ends.append(
    html(doc, 'button', { type: 'button', class: 'flm-end', 'data-go': edge.from }, t(edge.from)),
    html(doc, 'span', { 'aria-hidden': 'true' }, '→'),
    html(doc, 'button', { type: 'button', class: 'flm-end', 'data-go': edge.to }, t(edge.to)),
  );
  block.append(
    chips,
    html(doc, 'h2', { class: 'flm-title', tabindex: '-1' }, edge.label || TEXT.noLabel),
    ends,
    edge.condition
      ? html(doc, 'p', { class: 'flm-cond' }, edge.condition)
      : html(doc, 'p', { class: 'flm-nosum' }, TEXT.noCond),
  );
  return block;
}

/**
 * 詳細のモーダル（画面の `FlowModal.tsx` の `Dialog` と同じ：背景の幕〔`.flmodal-back`〕・窓〔`.flmodal`〕・右上の「×」・中でスクロール〔`.flm-scroll`〕）：
 * すべてのカード・線の詳細（`[data-detail]`：実行部が、選んでいるものだけを見せる）と、子ページの本文（`.rk-docs > .rk-doc`：そのカードのものだけを見せる）。
 * 開いている間だけ、見える（スクリプトが動くとき：`data-open`）。`role="dialog"`・`aria-modal`・名前は、スクリプトが付ける（動かないときは、図の下に、ふつうの区画として並ぶ：モーダルと宣言しない）。
 * 画面の「コメント」「ページとして開く」は、書き出しでは意味がない：出さない（子ページの本文は、ここに、そのまま入っている）。動かないときは、子ページが、図の下に、全部並ぶ。
 */
export function modalEl(doc: Document, flow: Flow, pages: readonly FlowDocPage[]): HTMLElement {
  const titles = titleMap(flow);
  const ids = edgeIdsOf(flow.edges);
  const edges = flow.edges.map((edge, i) => ({ id: ids[i] ?? '', edge }));
  const back = html(doc, 'div', { id: FLOW_IDS.modal, class: 'flmodal-back rk-modal' });
  const dlg = html(doc, 'div', { id: FLOW_IDS.pane, class: 'flmodal' });
  const close = button(doc, FLOW_IDS.paneClose, 'iconbtn flm-close', TEXT.close, TEXT.close);
  close.append(lucide(doc, 'x'));
  const scroll = html(doc, 'div', { id: FLOW_IDS.paneScroll, class: 'flm-scroll', tabindex: '-1' });
  for (const card of flow.cards) scroll.append(cardDetailEl(doc, card, edges, flow.direction, titles));
  for (const { id, edge } of edges) scroll.append(edgeDetailEl(doc, id, edge, flow, titles));
  const docs = html(doc, 'div', { class: 'rk-docs' });
  for (const p of pages) {
    const sec = html(doc, 'section', {
      class: 'flm-child rk-doc',
      'data-doc': p.page,
      'aria-label': `子ページ「${p.title}」`,
    });
    const h = html(doc, 'h3', { class: 'flm-h' });
    h.append(lucide(doc, 'fileText'), doc.createTextNode(`子ページ「${p.title}」`));
    sec.append(h);
    if (p.body) {
      // 置き場（画面の外の `article`）の属性は、持ち込まない（位置・`inert`・`aria-hidden`）：新しい `article` に、子だけを移す
      const art = html(doc, 'article', { class: 'flm-md md' });
      art.append(...Array.from(p.body.childNodes, (n) => doc.importNode(n, true)));
      sec.append(art);
    } else sec.append(html(doc, 'p', { class: 'flm-nosum rk-note' }, DOC_NOTES[p.note ?? 'omitted']));
    docs.append(sec);
  }
  scroll.append(docs);
  dlg.append(close, scroll);
  back.append(dlg);
  return back;
}

/** 図の中身の入れ物（`transform` で動く）：大きさは、外接 */
export const worldEl = (doc: Document, b: Rect): HTMLElement =>
  html(doc, 'div', { id: FLOW_IDS.world, class: 'flowworld', style: `width:${num(b.w)}px;height:${num(b.h)}px` });

/** 線の SVG（外接の左上を、世界の座標の原点に） */
export const edgesSvg = (doc: Document, b: Rect): SVGElement =>
  svg(doc, 'svg', {
    class: 'flowedges',
    width: num(b.w),
    height: num(b.h),
    viewBox: `${num(b.x)} ${num(b.y)} ${num(b.w)} ${num(b.h)}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });

/** 図の窓（はみ出しは隠す・ポインター操作）：向きは、`data-direction`（実行部が、開いたときの姿勢に使う） */
export const viewportEl = (doc: Document, direction: Flow['direction']): HTMLElement =>
  html(doc, 'div', {
    id: FLOW_IDS.viewport,
    class: 'flowvp',
    role: 'group',
    'aria-label': TEXT.flowLabel,
    'data-direction': direction,
    'data-lod': 'full',
  });

/** 図と、その下の操作帯の入れ物（画面の `.flowbody`） */
export const bodyEl = (doc: Document): HTMLElement =>
  html(doc, 'div', { id: FLOW_IDS.body, class: 'rk-body flowbody' });

/** 左の一覧と、図の列の入れ物 */
export const colsEl = (doc: Document): HTMLElement => html(doc, 'div', { class: 'rk-cols' });

/** 図の列（操作帯・図・図の下の操作帯：画面の `.flowstage`） */
export const stageEl = (doc: Document): HTMLElement => html(doc, 'div', { class: 'rk-main flowstage' });

/** 読み上げ用：線の一覧（図の線は、`aria-hidden`）。見えない */
export function linksEl(doc: Document, flow: Flow): HTMLElement {
  const titles = new Map(flow.cards.map((c) => [c.id, c.title]));
  const links = html(doc, 'ul', { class: 'rk-links', 'aria-label': TEXT.edgeList });
  for (const e of flow.edges) links.append(html(doc, 'li', {}, linkLine(e, titles)));
  return links;
}

/**
 * 書き出す文書（`Document`）を作る：配置したフローから。`serialize` する前の形。`pages`：カードの子ページ（本文を入れるもの・入れない注記のもの）。
 * `screenCss`：画面に読み込んだ CSS から取った規則（トークン・本文・フォント：書き出すとき〔`exportFlowHtml`〕に、この文書の要素に当たるものを、取る）
 */
export function buildFlowDocument(
  flow: Flow,
  layout: FlowLayout,
  info: FlowExportInfo,
  pages: readonly FlowDocPage[] = [],
  screenCss = '',
): Document {
  const doc = new DOMParser().parseFromString(
    '<!doctype html><html lang="ja"><head></head><body></body></html>',
    'text/html',
  );
  const script = html(doc, 'script');
  script.textContent = STANDALONE_FLOW_SCRIPT;
  doc.head.append(
    metaTag(doc, { 'http-equiv': 'Content-Security-Policy', content: FLOW_CSP }),
    metaTag(doc, { charset: 'utf-8' }),
    metaTag(doc, { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    metaTag(doc, { name: 'generator', content: `rikai ${VERSION}` }),
    html(doc, 'title', {}, info.title),
    script,
    html(doc, 'style', { id: FLOW_SCREEN_STYLE_ID }, screenCss),
    html(doc, 'style', { id: FLOW_STYLE_ID }, FLOW_STYLE),
  );

  const { bounds } = layout;
  const withDoc = new Set(pages.map((p) => p.page));
  const world = worldEl(doc, bounds);
  const lines = edgesSvg(doc, bounds);
  for (const e of layout.edges)
    lines.append(
      edgeEl(
        doc,
        e.id,
        e.edge,
        edgePath(e.points, layout.direction),
        arrowHead(e.points, ARROW_SIZE),
        arrowHead(e.points, ARROW_SIZE_SEL),
        isBackEdge(e.points, layout.direction),
      ),
    );
  world.append(lines);
  for (const c of layout.cards)
    world.append(cardEl(doc, c.card, c.x - bounds.x, c.y - bounds.y, !!c.card.page && withDoc.has(c.card.page)));
  for (const e of layout.edges)
    if (e.label)
      world.append(
        labelEl(doc, e.id, e.edge, {
          x: e.label.x - bounds.x,
          y: e.label.y - bounds.y,
          w: e.label.w,
          h: e.label.h,
        }),
      );
  const vp = viewportEl(doc, flow.direction);
  vp.append(world);
  const body = bodyEl(doc);
  body.append(vp, stripEl(doc));
  const stage = stageEl(doc);
  stage.append(flowtopEl(doc, flow), body);
  const cols = colsEl(doc);
  cols.append(listEl(doc, flow, pages), stage);
  const main = html(doc, 'main', { class: 'rk-app' });
  main.append(barEl(doc, info), cols, modalEl(doc, flow, pages), linksEl(doc, flow));
  doc.body.append(main);
  return doc;
}

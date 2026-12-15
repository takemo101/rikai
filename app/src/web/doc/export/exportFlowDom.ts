// フローの HTML の書き出し（F77）の、文書の組み立て（DOM）：上の操作帯（拡大縮小・外観の選び）・図（カード・線・線の札）・カードの詳細のモーダル（子ページ）。**書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ部品を使う**：
// 検査は、同じ関数で作り直した要素と、書き出した文書の要素を、文字で突き合わせる（位置の数値だけは、文書から読む）。
// 文字は、すべて `textContent`・`setAttribute` で入れる（`innerHTML` を使わない：AI の文字は、エスケープされた文字になる）。クラス名は、列挙の表（`lib/flowNames.ts`）から引く。SVG は、数値と列挙だけから作る
// （`foreignObject`・`<image>`・`href`・`marker`〔`url(#…)`〕を作らない：矢じりも、数値から作った `<path>`）。
import type { Flow, FlowCard, FlowEdge } from '../../../shared/flow';
import { VERSION } from '../../../shared/version';
import { edgePath, isBackEdge, type Pt } from '../../flow/edgePath';
import { CARD_H, CARD_W, type FlowLayout, type Rect } from '../../flow/laid';
import { KIND_CLASS, KIND_LABEL, TONE_CLASS } from '../../lib/flowNames';
import { icon, MOON_SHAPES, metaTag, type Shape, SUN_SHAPES } from './exportCommon';
import type { FlowDocPage } from './exportFlowPages';
import {
  DOC_NOTES,
  FLOW_CSP,
  FLOW_SCREEN_STYLE_ID,
  FLOW_STYLE,
  FLOW_STYLE_ID,
  linkLine,
  metaLine,
} from './exportFlowParts';
import { FLOW_IDS, STANDALONE_FLOW_SCRIPT } from './exportFlowScript';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 書き出す文書の、題・版 */
export interface FlowExportInfo {
  /** `<title>`・操作帯の題：ページの題 */
  title: string;
  /** フローの版（`vN`） */
  version: number;
}

/** 文書の中の、固定の文言（検査が、同じ定数と比べる） */
export const TEXT = {
  flowLabel: 'フローの図',
  toolbar: 'フローの表示',
  zoomOut: '縮小',
  zoomIn: '拡大',
  zoomLevel: '拡大率',
  fit: '全体に合わせる',
  fitTitle: '全体が見えるように合わせます',
  pane: '選んだカード',
  close: '閉じる',
  closeTitle: '閉じる（Esc）',
  links: 'つながる線',
  noDoc: 'このカードに、子ページはありません',
  hasDoc: '子ページがあります（選ぶと、詳細が開きます）',
  hasDocSr: '子ページあり',
  appearance: '外観',
  appearanceTitle: 'ライトとダークを切り替える',
  auto: '自動',
  autoTitle: 'OS の設定に従う',
  light: 'ライト',
  dark: 'ダーク',
  edgeList: '線の一覧',
} as const;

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

/** 操作帯・モーダルのボタンの絵（lucide：minus・plus・maximize・x・file-text・monitor・sun・moon）。画面の `lucide-react` と同じ線 */
const ICONS: Record<'minus' | 'plus' | 'maximize' | 'x' | 'fileText' | 'monitor' | 'sun' | 'moon', Shape[]> = {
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
  x: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }],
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

const lucide = (doc: Document, shapes: Shape[]): SVGSVGElement => icon(doc, 'lucide', shapes);

const button = (doc: Document, id: string, cls: string, label: string, title: string): HTMLElement =>
  html(doc, 'button', { type: 'button', id, class: cls, title, 'aria-label': label });

/** カード 1 枚（`x`・`y`：図の左上が原点）。`hasDoc`：子ページを持つ（`data-page`・しるし） */
export function cardEl(doc: Document, card: FlowCard, x: number, y: number, hasDoc: boolean): HTMLElement {
  const attrs: Attrs = {
    type: 'button',
    class: ['fc', KIND_CLASS[card.kind], TONE_CLASS[card.tone ?? 'neutral']].join(' '),
    'data-card': card.id,
    title: card.summary ? `${card.title}\n${card.summary}` : card.title,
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
    mark.append(lucide(doc, ICONS.fileText), html(doc, 'span', { class: 'turn-sr' }, TEXT.hasDocSr));
    head.append(mark);
  }
  el.append(head, html(doc, 'span', { class: 'fc-title' }, card.title));
  if (card.summary) el.append(html(doc, 'span', { class: 'fc-sum' }, card.summary));
  return el;
}

/** 線の札（`r`：図の左上が原点の矩形）。`label`・`condition` のない線には、ない */
export function labelEl(doc: Document, id: string, edge: FlowEdge, r: Rect): HTMLElement {
  const { label, condition } = edge;
  const el = html(doc, 'div', {
    class: label ? 'fe-label fe-label-plain has-lt' : 'fe-label fe-label-plain',
    'data-edge-label': id,
    title: [label, condition].filter(Boolean).join('\n'),
    style: box(r.x, r.y, r.w, r.h),
  });
  if (label) el.append(html(doc, 'span', { class: 'fe-lt' }, label));
  if (condition) el.append(html(doc, 'span', { class: 'fe-ct' }, condition));
  return el;
}

/** 線 1 本：経路（`d`）と矢じり（`head`：空なら描かない）。`back`：戻り線（段の方向と逆：画面と同じ破線）。選びの印（`fe-rel`）は、実行部が付ける */
export function edgeEl(doc: Document, id: string, edge: FlowEdge, d: string, head: string, back = false): SVGElement {
  const g = svg(doc, 'g', {
    class: back ? 'fe fe-plain fe-back' : 'fe fe-plain',
    'data-edge': id,
    'data-from': edge.from,
    'data-to': edge.to,
  });
  g.append(svg(doc, 'path', { class: 'fe-line', d }));
  if (head) g.append(svg(doc, 'path', { class: 'fe-arrow', d: head }));
  return g;
}

/** 外観の選び（自動｜ライト｜ダーク）の、ボタンの並び：`data-mode` が、スクリプトへの印。押した状態（`aria-pressed`）は、スクリプトが付ける */
export const APPEARANCE: ReadonlyArray<{
  mode: 'auto' | 'light' | 'dark';
  label: string;
  title: string;
  icon: Shape[];
}> = [
  { mode: 'auto', label: TEXT.auto, title: TEXT.autoTitle, icon: ICONS.monitor },
  { mode: 'light', label: TEXT.light, title: TEXT.appearanceTitle, icon: ICONS.sun },
  { mode: 'dark', label: TEXT.dark, title: TEXT.appearanceTitle, icon: ICONS.moon },
];

/** 外観の選び：既定は「自動」（OS の設定に従う）。標準の書き出し（Markdown・スライド）と同じ保存先（`THEME_KEY`）・同じ文言（「ライトとダークを切り替える」）・同じ絵（太陽・月） */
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

/** 上の操作帯：題・拡大縮小・全体に合わせる・外観の選び・1 行の説明（画面の `FlowBar` と同じ作り） */
export function barEl(doc: Document, flow: Flow, info: FlowExportInfo): HTMLElement {
  const bar = html(doc, 'header', { class: 'rk-bar flowtop' });
  const tools = html(doc, 'div', { class: 'flowbar', role: 'toolbar', 'aria-label': TEXT.toolbar });
  const out = button(doc, FLOW_IDS.zoomOut, 'iconbtn', TEXT.zoomOut, TEXT.zoomOut);
  out.append(lucide(doc, ICONS.minus));
  const pct = html(
    doc,
    'span',
    { id: FLOW_IDS.pct, class: 'fb-pct', 'aria-live': 'off', title: TEXT.zoomLevel },
    '100%',
  );
  const zin = button(doc, FLOW_IDS.zoomIn, 'iconbtn', TEXT.zoomIn, TEXT.zoomIn);
  zin.append(lucide(doc, ICONS.plus));
  const fit = html(doc, 'button', { type: 'button', id: FLOW_IDS.fit, class: 'fb-fit', title: TEXT.fitTitle });
  fit.append(lucide(doc, ICONS.maximize), doc.createTextNode(TEXT.fit));
  tools.append(
    out,
    pct,
    zin,
    fit,
    appearanceEl(doc),
    html(doc, 'span', { class: 'fb-info rk-meta' }, metaLine(flow, info.version)),
  );
  bar.append(html(doc, 'h1', { class: 'rk-title' }, info.title), tools);
  return bar;
}

/**
 * カードの詳細のモーダル（背景の幕〔`.rk-modal`〕と、その中の詳細〔`.rk-pane`〕）：選んだカードの種類・題・閉じる／あらすじ・つながる線（スクリプトが埋める）／子ページ（描いた Markdown）。
 * 開いている間だけ、見える（スクリプトが動くとき：`.rk-body[data-pane]`）。`role="dialog"`・`aria-modal` は、スクリプトが付ける（動かないときは、図の下に、ふつうの区画として並ぶ：モーダルと宣言しない）。
 * 動かないときは、子ページが、図の下に、全部並ぶ。
 */
export function modalEl(doc: Document, pages: readonly FlowDocPage[]): HTMLElement {
  const modal = html(doc, 'div', { id: FLOW_IDS.modal, class: 'rk-modal' });
  const pane = html(doc, 'section', { id: FLOW_IDS.pane, class: 'rk-pane', 'aria-label': TEXT.pane });
  const head = html(doc, 'div', { class: 'rk-pane-head' });
  const close = button(doc, FLOW_IDS.paneClose, 'rk-pane-close', TEXT.close, TEXT.closeTitle);
  close.append(lucide(doc, ICONS.x));
  head.append(
    html(doc, 'span', { id: FLOW_IDS.paneKind, class: 'rk-pane-kind' }),
    html(doc, 'h2', { id: FLOW_IDS.paneTitle, class: 'rk-pane-title' }),
    close,
  );
  const scroll = html(doc, 'div', { id: FLOW_IDS.paneScroll, class: 'rk-pane-scroll', tabindex: '-1' });
  const docs = html(doc, 'div', { class: 'rk-docs' });
  for (const p of pages) {
    const sec = html(doc, 'section', { class: 'rk-doc', 'data-doc': p.page });
    sec.append(html(doc, 'h2', { class: 'rk-doc-title' }, p.title));
    if (p.body) {
      // 置き場（画面の外の `article`）の属性は、持ち込まない（位置・`inert`・`aria-hidden`）：新しい `article` に、子だけを移す
      const art = html(doc, 'article', { class: 'md' });
      art.append(...Array.from(p.body.childNodes, (n) => doc.importNode(n, true)));
      sec.append(art);
    } else sec.append(html(doc, 'p', { class: 'rk-note' }, DOC_NOTES[p.note ?? 'omitted']));
    docs.append(sec);
  }
  scroll.append(
    html(doc, 'p', { id: FLOW_IDS.paneSum, class: 'rk-pane-sum' }),
    html(doc, 'ul', { id: FLOW_IDS.paneLinks, class: 'rk-pane-links', 'aria-label': TEXT.links }),
    html(doc, 'p', { id: FLOW_IDS.noDoc, class: 'rk-nodoc' }, TEXT.noDoc),
    docs,
  );
  pane.append(head, scroll);
  modal.append(pane);
  return modal;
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

/** 図とモーダルの入れ物（モーダルは、窓いっぱいに重なる：図の大きさは、変わらない） */
export const bodyEl = (doc: Document): HTMLElement => html(doc, 'div', { id: FLOW_IDS.body, class: 'rk-body' });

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
  body.append(vp, modalEl(doc, pages));
  const main = html(doc, 'main', { class: 'rk-app' });
  main.append(barEl(doc, flow, info), body, linksEl(doc, flow));
  doc.body.append(main);
  return doc;
}

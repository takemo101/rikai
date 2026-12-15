// 「HTML を保存」（フローのページ：F77・FL4）：いま見ている版のフローを、**スクリプトなしの、静的な 1 つの文書**にする（カード＝HTML・線＝SVG）。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない）。
// 配置は、**画面と同じ関数**（`flow/layout.ts` の `layoutFlow`：純粋。フローを開いたときと同じ動的 import の部品）で求める：カード・線・線の札の位置・線の形は、画面と同じ（位置の原点だけ違う）。
// 文字は、すべて `textContent`・`setAttribute` で入れる（`innerHTML` を使わない：AI の文字は、エスケープされた文字になる）。クラス名は、列挙の表（`lib/flowNames.ts`）から引く。SVG は、数値と列挙だけから作る
// （`foreignObject`・`<image>`・`href`・`marker`〔`url(#…)`〕を作らない：矢じりも、数値から作った `<path>`）。
// 含めないもの：スクリプト・リンク（子ページ〔`page`〕への移動は、書き出した文書に行き先がない）・コメント・印・選択。外観は `prefers-color-scheme` に従う。拡大縮小は、ブラウザの機能（図は `overflow:auto`）。
// 検査（`auditFlowExport`）を通らない・上限を超えるものは、`ExportError`（保存しない）。
import { type Flow, type FlowCard, readFlow } from '../../../shared/flow';
import { VERSION } from '../../../shared/version';
import { edgePath, type Pt } from '../../flow/edgePath';
import { CARD_H, CARD_W, type FlowLayout, type LaidEdge } from '../../flow/laid';
import { KIND_CLASS, KIND_LABEL, TONE_CLASS } from '../../lib/flowNames';
import { auditFlowExport } from './auditFlowExport';
import { assertExportable, ExportError, metaTag, serialize } from './exportCommon';
import { FLOW_CSP, FLOW_STYLE, FLOW_STYLE_ID, linkLine, metaLine } from './exportFlowParts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 書き出す文書の、題・版・書き出した rikai の版 */
export interface FlowExportInfo {
  /** `<title>`・見出し：ページの題 */
  title: string;
  /** フローの版（`vN`） */
  version: number;
}

/** 数値 → 文字（小数 1 桁まで。画面の経路と同じ丸め） */
const num = (v: number): string => String(Math.round(v * 10) / 10);

/** 判断の形：左右の角を切った六角形（画面の `FlowCard.tsx` と同じ） */
const DECISION_POINTS = `${CARD_H / 2.4},0 ${CARD_W - CARD_H / 2.4},0 ${CARD_W},${CARD_H / 2} ${CARD_W - CARD_H / 2.4},${CARD_H} ${CARD_H / 2.4},${CARD_H} 0,${CARD_H / 2}`;

/**
 * 線の終わりの矢じり（`d`）：画面の `marker`（`M0 1L10 5L0 9z`・基準点 9,5・`orient=auto`）と同じ大きさ・向き：先端は、終点の 1 先・底は、9 手前の両側 4。
 * 向きは、終点に着く最後の線分（曲線の終点の接線と同じ）。重なった点は、飛ばす。向きを決められなければ、空（描かない）
 */
export function arrowHead(points: readonly Pt[]): string {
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
  const at = (along: number, across: number): string =>
    `${num(end.x + ux * along - uy * across)} ${num(end.y + uy * along + ux * across)}`;
  return `M${at(1, 0)}L${at(-9, -4)}L${at(-9, 4)}z`;
}

type Attrs = Record<string, string>;

/** HTML の要素：属性は `setAttribute`・文字は `textContent`（文字列から HTML を作らない） */
function html(doc: Document, tag: string, attrs: Attrs = {}, text?: string): HTMLElement {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** SVG の要素（名前空間つき） */
function svg(doc: Document, tag: string, attrs: Attrs = {}): SVGElement {
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** 位置・大きさの `style`（数値だけ。検査が、この形だけを許す） */
const box = (x: number, y: number, w: number, h: number): string =>
  `left:${num(x)}px;top:${num(y)}px;width:${num(w)}px;height:${num(h)}px`;

function cardEl(doc: Document, card: FlowCard, x: number, y: number): HTMLElement {
  const el = html(doc, 'div', {
    class: ['fc', KIND_CLASS[card.kind], TONE_CLASS[card.tone ?? 'neutral']].join(' '),
    'data-card': card.id,
    title: card.summary ? `${card.title}\n${card.summary}` : card.title,
    style: box(x, y, CARD_W, CARD_H),
  });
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
  el.append(head, html(doc, 'span', { class: 'fc-title' }, card.title));
  if (card.summary) el.append(html(doc, 'span', { class: 'fc-sum' }, card.summary));
  return el;
}

function labelEl(doc: Document, e: LaidEdge, ox: number, oy: number): HTMLElement | null {
  const r = e.label;
  if (!r) return null;
  const { label, condition } = e.edge;
  const el = html(doc, 'div', {
    class: 'fe-label',
    'data-edge-label': e.id,
    title: [label, condition].filter(Boolean).join('\n'),
    style: box(r.x - ox, r.y - oy, r.w, r.h),
  });
  if (label) el.append(html(doc, 'span', { class: 'fe-lt' }, label));
  if (condition) el.append(html(doc, 'span', { class: 'fe-ct' }, condition));
  return el;
}

/** 書き出す文書（`Document`）：配置したフローから。`serialize` する前の形 */
export function buildFlowDocument(flow: Flow, layout: FlowLayout, info: FlowExportInfo): Document {
  const doc = new DOMParser().parseFromString(
    '<!doctype html><html lang="ja"><head></head><body></body></html>',
    'text/html',
  );
  const style = html(doc, 'style', { id: FLOW_STYLE_ID }, FLOW_STYLE);
  doc.head.append(
    metaTag(doc, { 'http-equiv': 'Content-Security-Policy', content: FLOW_CSP }),
    metaTag(doc, { charset: 'utf-8' }),
    metaTag(doc, { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    metaTag(doc, { name: 'generator', content: `rikai ${VERSION}` }),
    html(doc, 'title', {}, info.title),
    style,
  );

  const { bounds } = layout;
  const stage = html(doc, 'div', {
    class: 'rk-stage',
    role: 'group',
    'aria-label': 'フローの図',
    style: `width:${num(bounds.w)}px;height:${num(bounds.h)}px`,
  });
  const lines = svg(doc, 'svg', {
    class: 'rk-edges',
    width: num(bounds.w),
    height: num(bounds.h),
    viewBox: `${num(bounds.x)} ${num(bounds.y)} ${num(bounds.w)} ${num(bounds.h)}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });
  for (const e of layout.edges) {
    const g = svg(doc, 'g', { class: 'fe', 'data-edge': e.id });
    g.append(svg(doc, 'path', { class: 'fe-line', d: edgePath(e.points) }));
    const head = arrowHead(e.points);
    if (head) g.append(svg(doc, 'path', { class: 'fe-arrow', d: head }));
    lines.append(g);
  }
  stage.append(lines);
  for (const c of layout.cards) stage.append(cardEl(doc, c.card, c.x - bounds.x, c.y - bounds.y));
  for (const e of layout.edges) {
    const el = labelEl(doc, e, bounds.x, bounds.y);
    if (el) stage.append(el);
  }

  // 読み上げ用：線の一覧（図の線は、`aria-hidden`）。見えない
  const titles = new Map(flow.cards.map((c) => [c.id, c.title]));
  const links = html(doc, 'ul', { class: 'rk-links', 'aria-label': '線の一覧' });
  for (const e of flow.edges) links.append(html(doc, 'li', {}, linkLine(e, titles)));

  const main = html(doc, 'main', { class: 'rk-flow' });
  const header = html(doc, 'header', { class: 'rk-head' });
  header.append(html(doc, 'h1', {}, info.title), html(doc, 'p', { class: 'rk-meta' }, metaLine(flow, info.version)));
  const scroll = html(doc, 'div', { class: 'rk-scroll' });
  scroll.append(stage);
  main.append(header, scroll, links);
  doc.body.append(main);
  return doc;
}

/** 書き出す文書の文字列と、その検査の結果（空なら安全） */
export function flowHtml(flow: Flow, layout: FlowLayout, info: FlowExportInfo): { html: string; problems: string[] } {
  const out = serialize(buildFlowDocument(flow, layout, info));
  return { html: out, problems: auditFlowExport(out, flow, info) };
}

export interface FlowExportResult {
  blob: Blob;
}

/**
 * 保存した原本の文字（`source`：`usePage` が返す。`serializeFlow` と同じ）から、書き出す。配置は、フローを開いたときと同じ部品（動的 import：開いていれば、読み込み済み）。
 * 読めない（壊れている）・検査に通らない・大きすぎる、ときは、`ExportError`（保存しない）
 */
export async function exportFlowHtml(source: string, info: FlowExportInfo): Promise<FlowExportResult> {
  const flow = readFlow(source);
  if (!flow) throw new ExportError('フローの版のファイルを読めないため（壊れています）、HTML を保存できません');
  // 動的 import：配置のライブラリ（dagre）を含む部品は、フローを開く・書き出すときだけ読む（画面と同じ chunk）
  const { layoutFlow } = await import('../../flow/layout');
  const { html: out, problems } = flowHtml(flow, layoutFlow(flow), info);
  assertExportable(out, problems);
  return { blob: new Blob([out], { type: 'text/html;charset=utf-8' }) };
}

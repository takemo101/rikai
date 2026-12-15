// 書き出したフローの HTML（文字列）の検査（F77・FL4）：**読む側（ブラウザ）と同じ読み方**で、もう一度解釈して、文書が規約どおりかを、厳密に調べる。問題の説明を返す（空なら、安全）。**説明に、文書の中身（題・文）を入れない**（N6）。
// 許可の表（allowlist）の作り：**要素・属性・クラス・`style`・`d`・`points`・ID を、すべて、決まった形だけ許す**。表にないもの（`<script>`・`on*`・`href`・`src`・`<a>`・`<img>`・`<iframe>`・`<link>`・`<base>`・`<foreignObject>`・コメント）は、
// 1 つも通さない：書き出し方（`exportFlow.ts`）が、将来、どう変わっても、許可していないものは、落ちる。自由な文字を許すのは、カードの文字（要素の中身）と、`title`・`aria-label` の属性だけ（どれも、パーサーが、文字として読む）。
// 見るもの：
//   - 文書の骨組み：`<!doctype html>`・`<head>` の子が、順に、CSP の `<meta>`（定数と完全に一致）・文字コード（先頭の 1024 バイト以内）・viewport・generator・`<title>`（題）・`<style>`（定数と完全に一致）の 6 つだけ・`<body>` の子は `<main>` の 1 つ。
//   - すべての要素・属性が、許可の表にある（名前空間も：SVG の要素は SVG・それ以外は HTML）・コメントがない・`url(`・`@import`・`javascript:` を、属性に持たない。
//   - フロー（`flow`）との一致：カードの枚数・順序・`id`・種類と色調のクラス・題・あらすじ・札・`title` 属性／線の本数・`id`・線の札・読み上げの一覧／見出しと説明の文字。
import { edgeIdsOf, FLOW_ID, type Flow } from '../../../shared/flow';
import { KIND_CLASS, KIND_LABEL, TONE_CLASS } from '../../lib/flowNames';
import { isCspMeta } from './exportCommon';
import type { FlowExportInfo } from './exportFlow';
import { FLOW_CLASSES, FLOW_CSP, FLOW_STYLE, FLOW_STYLE_ID, linkLine, metaLine } from './exportFlowParts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_TAGS: Readonly<Record<string, true>> = { svg: true, g: true, path: true, polygon: true };

/** ファイルの先頭から、文字コードの `<meta>` までの上限（バイト）：これを超えると、ブラウザが、文字コードを見つけられない */
const CHARSET_WINDOW = 1024;
const HEAD_START = `<head><meta http-equiv="Content-Security-Policy" content="${FLOW_CSP}"><meta charset="utf-8">`;

const NUM = /^-?\d+(?:\.\d+)?$/;
const FREE_TEXT_MAX = 600;
const EDGE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:>#-]{0,140}$/;
/** 位置・大きさの `style`（数値と px だけ。`url(`・`expression`・ほかの指定を、通さない） */
const STYLE_PX = /^(?:(?:left|top|width|height):-?\d+(?:\.\d+)?px(?:;|$))+$/;

type AttrCheck = (value: string) => boolean;
const is =
  (expected: string): AttrCheck =>
  (v) =>
    v === expected;
const free: AttrCheck = (v) => v.length <= FREE_TEXT_MAX;
const classes: AttrCheck = (v) => v.split(' ').every((c) => Object.hasOwn(FLOW_CLASSES, c));
const nums = (count: number): AttrCheck => {
  const re = new RegExp(`^${Array.from({ length: count }, () => '-?\\d+(?:\\.\\d+)?').join(' ')}$`);
  return (v) => re.test(v);
};

/** 要素ごとの、許す属性（と、値の形）。ここにない要素・属性は、許さない */
const ALLOWED: Readonly<Record<string, Readonly<Record<string, AttrCheck>>>> = {
  html: { lang: is('ja') },
  head: {},
  body: {},
  meta: { 'http-equiv': free, content: free, charset: free, name: free }, // 4 つの <meta> は、骨組みの検査が、定数と完全に比べる
  title: {},
  style: { id: is(FLOW_STYLE_ID) },
  main: { class: classes },
  header: { class: classes },
  h1: {},
  p: { class: classes },
  ul: { class: classes, 'aria-label': free },
  li: {},
  span: { class: classes },
  div: {
    class: classes,
    role: is('group'),
    'aria-label': free,
    title: free,
    style: (v) => STYLE_PX.test(v),
    'data-card': (v) => FLOW_ID.test(v),
    'data-edge-label': (v) => EDGE_ID.test(v),
  },
  svg: {
    class: classes,
    width: (v) => NUM.test(v),
    height: (v) => NUM.test(v),
    viewBox: nums(4),
    preserveAspectRatio: is('none'),
    'aria-hidden': is('true'),
    focusable: is('false'),
  },
  g: { class: classes, 'data-edge': (v) => EDGE_ID.test(v) },
  path: { class: classes, d: (v) => /^[MLCz0-9 .,-]*$/.test(v) },
  polygon: { points: (v) => /^[0-9 .,-]+$/.test(v) },
};

/** 説明に入れてよい、要素・属性の名前（パーサーが決めた名前：短く・文字を絞る） */
const nameOf = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9:-]/g, '')
    .slice(0, 24);

const kidsOf = (el: Element): Element[] => [...el.children];
const textOf = (el: Element | null | undefined): string | null => (el ? el.textContent : null);
const hasClass = (el: Element, c: string): boolean => el.classList.contains(c);

export function auditFlowExport(html: string, flow: Flow, info: FlowExportInfo): string[] {
  const problems = new Set<string>();
  const bad = (s: string): void => void problems.add(s);
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // ---- 骨組み ----
  if (!html.startsWith('<!doctype html>')) bad('<!doctype html> で始まっていません');
  const head = [...doc.head.childNodes];
  const kids = kidsOf(doc.head);
  if (head.length !== 6 || kids.length !== 6)
    bad('<head> の子が、想定の 6 つ（CSP・文字コード・viewport・generator・題・スタイル）ではありません');
  const [csp, charset, viewport, generator, title, style] = kids;
  if (
    !csp ||
    doc.head.firstChild !== csp ||
    csp.localName !== 'meta' ||
    !isCspMeta(csp) ||
    csp.getAttribute('content') !== FLOW_CSP ||
    csp.getAttributeNames().sort().join() !== 'content,http-equiv'
  )
    bad('CSP の <meta> が、<head> の最初の子ではないか、定数と一致しません');
  if (charset?.localName !== 'meta' || charset.getAttribute('charset') !== 'utf-8' || charset.attributes.length !== 1)
    bad('文字コードの <meta> が、2 番目の子ではありません');
  const start = html.indexOf(HEAD_START);
  if (start < 0 || new TextEncoder().encode(html.slice(0, start + HEAD_START.length)).length > CHARSET_WINDOW)
    bad('文字コードの <meta> が、ファイルの先頭の 1024 バイト以内にありません');
  if (
    viewport?.localName !== 'meta' ||
    viewport.getAttributeNames().sort().join() !== 'content,name' ||
    viewport.getAttribute('name') !== 'viewport' ||
    viewport.getAttribute('content') !== 'width=device-width, initial-scale=1'
  )
    bad('viewport の <meta> が、想定と違います');
  if (
    generator?.localName !== 'meta' ||
    generator.getAttributeNames().sort().join() !== 'content,name' ||
    generator.getAttribute('name') !== 'generator' ||
    !/^rikai \S{1,40}$/.test(generator.getAttribute('content') ?? '')
  )
    bad('generator の <meta> が、想定と違います');
  if (title?.localName !== 'title' || title.attributes.length || title.textContent !== info.title)
    bad('<title> が、想定と違います');
  if (
    style?.localName !== 'style' ||
    style.getAttributeNames().join() !== 'id' ||
    style.id !== FLOW_STYLE_ID ||
    style.textContent !== FLOW_STYLE
  )
    bad('<style> が、6 番目の子ではないか、定数と一致しません');
  if (doc.querySelectorAll('style').length !== 1) bad('<style> の数が、想定と違います');
  if (/url\(|@import|expression\(/i.test(style?.textContent ?? ''))
    bad('<style> に、外を読むもの（url(・@import）があります');

  // ---- すべての要素・属性 ----
  for (const el of [doc.documentElement, ...doc.documentElement.querySelectorAll('*')]) {
    const tag = el.localName;
    const table = Object.hasOwn(ALLOWED, tag) ? ALLOWED[tag] : undefined;
    if (!table) {
      bad(`許可していない要素があります：<${nameOf(tag)}>`);
      continue;
    }
    if (el.namespaceURI !== (Object.hasOwn(SVG_TAGS, tag) ? SVG_NS : HTML_NS))
      bad(`要素の名前空間が、想定と違います：<${nameOf(tag)}>`);
    for (const attr of [...el.attributes]) {
      const ok = Object.hasOwn(table, attr.name) ? table[attr.name] : undefined;
      if (!ok) bad(`許可していない属性があります：<${nameOf(tag)} ${nameOf(attr.name)}>`);
      else if (!ok(attr.value)) bad(`属性の値が、許可した形ではありません：<${nameOf(tag)} ${nameOf(attr.name)}>`);
      if (
        /url\(|@import|javascript:|expression\(/i.test(attr.value) &&
        attr.name !== 'title' &&
        attr.name !== 'aria-label'
      )
        bad(`属性に、外を読む・動かす記述があります：<${nameOf(tag)} ${nameOf(attr.name)}>`);
    }
  }
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  if (comments.nextNode()) bad('コメントがあります');

  // ---- 本文：骨組み ----
  // `</html>` のあとの改行は、パーサーが `<body>` の末尾に入れる：空白だけの文字は、許す
  const strayBody = [...doc.body.childNodes].some(
    (n) => n.nodeType !== 1 && !(n.nodeType === 3 && !n.textContent?.trim()),
  );
  const main = doc.body.children.length === 1 && !strayBody ? doc.body.children[0] : undefined;
  const [header, scroll, links] = main ? kidsOf(main) : [];
  const stage = scroll && kidsOf(scroll).length === 1 ? kidsOf(scroll)[0] : undefined;
  if (
    main?.localName !== 'main' ||
    !hasClass(main, 'rk-flow') ||
    kidsOf(main).length !== 3 ||
    !header ||
    !hasClass(header, 'rk-head') ||
    !scroll ||
    !hasClass(scroll, 'rk-scroll') ||
    !links ||
    links.localName !== 'ul' ||
    !hasClass(links, 'rk-links') ||
    !stage ||
    !hasClass(stage, 'rk-stage')
  ) {
    bad('<body> の中の骨組みが、想定と違います');
    return [...problems];
  }
  const [h1, meta] = kidsOf(header);
  if (kidsOf(header).length !== 2 || h1?.localName !== 'h1' || h1.textContent !== info.title)
    bad('見出しが、想定と違います');
  if (meta?.localName !== 'p' || !hasClass(meta, 'rk-meta') || meta.textContent !== metaLine(flow, info.version))
    bad('見出しの下の説明が、想定と違います');

  // ---- フローとの一致 ----
  const stageKids = kidsOf(stage);
  const edgesSvg = stageKids[0];
  if (edgesSvg?.localName !== 'svg' || !hasClass(edgesSvg, 'rk-edges')) bad('線の SVG が、図の最初の子ではありません');
  const ids = edgeIdsOf(flow.edges);

  const lines = edgesSvg ? kidsOf(edgesSvg) : [];
  if (
    lines.length !== flow.edges.length ||
    lines.some((g, i) => g.localName !== 'g' || g.getAttribute('data-edge') !== ids[i])
  )
    bad('線の数・ID・順序が、フローと一致しません');
  for (const g of lines) {
    const paths = kidsOf(g);
    if (
      !paths.length ||
      paths.length > 2 ||
      paths[0]?.getAttribute('class') !== 'fe-line' ||
      (paths[1] && paths[1].getAttribute('class') !== 'fe-arrow')
    )
      bad('線の形（<path>）が、想定と違います');
  }

  const cards = stageKids.filter((e) => hasClass(e, 'fc'));
  if (cards.length !== flow.cards.length) bad('カードの数が、フローと一致しません');
  flow.cards.forEach((c, i) => {
    const el = cards[i];
    if (!el) return;
    const kids = kidsOf(el);
    const shape = kids.filter((k) => k.localName === 'svg');
    const spans = kids.filter((k) => k.localName === 'span');
    const [headEl, titleEl, sumEl] = spans;
    const tags = headEl ? kidsOf(headEl) : [];
    const ok =
      el.localName === 'div' &&
      el.getAttribute('data-card') === c.id &&
      hasClass(el, KIND_CLASS[c.kind]) &&
      hasClass(el, TONE_CLASS[c.tone ?? 'neutral']) &&
      el.getAttribute('title') === (c.summary ? `${c.title}\n${c.summary}` : c.title) &&
      shape.length === (c.kind === 'decision' ? 1 : 0) &&
      kids.length === shape.length + spans.length &&
      spans.length === (c.summary ? 3 : 2) &&
      !!headEl &&
      hasClass(headEl, 'fc-head') &&
      tags.length === (c.tag ? 2 : 1) &&
      textOf(tags[0]) === KIND_LABEL[c.kind] &&
      (c.tag ? hasClass(tags[1] as Element, 'fc-tag') && textOf(tags[1]) === c.tag : true) &&
      !!titleEl &&
      hasClass(titleEl, 'fc-title') &&
      titleEl.textContent === c.title &&
      (c.summary ? !!sumEl && hasClass(sumEl, 'fc-sum') && sumEl.textContent === c.summary : true);
    if (!ok) bad('カードの内容が、フローと一致しません');
  });

  const labelled = flow.edges.flatMap((e, i) => (e.label || e.condition ? [{ e, id: ids[i] }] : []));
  const labels = stageKids.filter((e) => hasClass(e, 'fe-label'));
  if (labels.length !== labelled.length) bad('線の札の数が、フローと一致しません');
  labelled.forEach(({ e, id }, i) => {
    const el = labels[i];
    if (!el) return;
    const parts = kidsOf(el);
    const ok =
      el.getAttribute('data-edge-label') === id &&
      el.getAttribute('title') === [e.label, e.condition].filter(Boolean).join('\n') &&
      parts.length === (e.label ? 1 : 0) + (e.condition ? 1 : 0) &&
      (e.label ? hasClass(parts[0] as Element, 'fe-lt') && parts[0]?.textContent === e.label : true) &&
      (e.condition
        ? hasClass(parts[e.label ? 1 : 0] as Element, 'fe-ct') && parts[e.label ? 1 : 0]?.textContent === e.condition
        : true);
    if (!ok) bad('線の札の内容が、フローと一致しません');
  });
  if (stageKids.length !== 1 + cards.length + labels.length) bad('図の中に、想定にない要素があります');

  const titles = new Map(flow.cards.map((c) => [c.id, c.title]));
  const items = kidsOf(links);
  if (
    items.length !== flow.edges.length ||
    items.some((li, i) => li.textContent !== linkLine(flow.edges[i] as Flow['edges'][number], titles))
  )
    bad('線の一覧（読み上げ用）が、フローと一致しません');
  return [...problems];
}

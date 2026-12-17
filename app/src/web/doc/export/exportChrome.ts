// フロー・ボードの書き出しが共有する、文書の「枠」の部品：要素の作り方（`el`・`svg`）・書き出す文書の題と版（`ExportInfo`）・両方の絵（`LUCIDE`）・上のバー（`barEl`）・左の一覧の見出し（`foldHeadEl`）。
// 画面（`layout/TopBar.tsx`・`layout/CardList.tsx`・`layout/FrameList.tsx`）と同じ作り。**絵は、画面の `lucide-react` と同じ線**：ボードの試験（`export-board-parity.test.tsx`）が、ここの `LUCIDE` を、画面の部品が描く絵と突き合わせる。
// 検査（`auditFlowExport.ts`・`auditBoardExport.ts`）は、同じ関数で作り直した要素と、文字（`outerHTML`）で突き合わせる：ここを直せば、書き出しも検査も、同じに変わる。
import { icon, type Shape, SVG_NS, themeButton } from './exportCommon';

export type Attrs = Record<string, string>;

/** 書き出す文書の、題・版 */
export interface ExportInfo {
  /** `<title>`・上のバーの題：ページの題 */
  title: string;
  /** フロー・ボードの版（`vN`） */
  version: number;
}

/** HTML の要素：属性は `setAttribute`・文字は `textContent`（文字列から HTML を作らない） */
export function el(doc: Document, tag: string, attrs: Attrs = {}, text?: string): HTMLElement {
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

/** フロー・ボードの両方が使う絵（lucide）。各自の分は、各 Dom に置く */
export const LUCIDE = {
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
  chevronDown: [['path', { d: 'm6 9 6 6 6-6' }]],
  chevronRight: [['path', { d: 'm9 18 6-6-6-6' }]],
  panelLeft: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
    ['path', { d: 'M9 3v18' }],
  ],
} satisfies Record<string, Shape[]>;

/** 外観の切り替え（アイコンのボタン 1 つ）：標準の書き出し（Markdown・スライド）の `themeButton` と同じ（同じ絵・太陽と月・`aria-label`・`title`「ライトとダークを切り替える」・保存先 `THEME_KEY`）。見た目は、画面の上のバーの外観のボタンと同じ `button.iconbtn`。動作は、実行部 */
export function appearanceEl(doc: Document): HTMLButtonElement {
  const b = themeButton(doc);
  b.className = 'iconbtn rk-theme';
  return b;
}

/**
 * 上のバー（画面の `#top` と同じ並び）：左の一覧の開閉（☰）・題・版（`vN`）。右の端に、外観の切り替え（アイコン 1 つ）。
 * `ids`：☰ のボタンと一覧（`aside`）の `id`・☰ の名前（`aria-label`・`title`）
 */
export function barEl(
  doc: Document,
  info: ExportInfo,
  ids: { sideBtn: string; side: string; sideToggle: string },
): HTMLElement {
  const bar = el(doc, 'header', { class: 'rk-bar' });
  const side = el(doc, 'button', {
    type: 'button',
    id: ids.sideBtn,
    class: 'iconbtn',
    title: ids.sideToggle,
    'aria-label': ids.sideToggle,
    'aria-expanded': 'true',
    'aria-controls': ids.side,
  });
  side.append(icon(doc, 'lucide', LUCIDE.panelLeft));
  bar.append(
    side,
    el(doc, 'h1', { class: 'rk-title' }, info.title),
    el(doc, 'span', { class: 'rk-ver', title: `v${info.version}` }, `v${info.version}`),
    appearanceEl(doc),
  );
  return bar;
}

/**
 * 左の一覧の見出し（`div.side-h`）：押すと畳む（開いている矢印・閉じている矢印〔隠す〕・見出しの文字・件数〔隠す〕：実行部が、畳んだときに入れ替える）。
 * `fold`・`open`：畳む・開くときの名前（`title`・`data-alt`）・`head`：見出しの文字・`count`：件数
 */
export function foldHeadEl(
  doc: Document,
  text: { fold: string; open: string; head: string },
  count: number,
): HTMLElement {
  const head = el(doc, 'div', { class: 'side-h' });
  const fold = el(doc, 'button', {
    type: 'button',
    class: 'side-hb',
    'aria-expanded': 'true',
    title: text.fold,
    'data-alt': text.open,
  });
  const opened = icon(doc, 'lucide', LUCIDE.chevronDown);
  opened.setAttribute('data-fold', 'open');
  const closed = icon(doc, 'lucide', LUCIDE.chevronRight);
  closed.setAttribute('data-fold', 'closed');
  closed.setAttribute('hidden', '');
  fold.append(
    opened,
    closed,
    el(doc, 'span', {}, text.head),
    el(doc, 'span', { class: 'side-hn', hidden: '' }, String(count)),
  );
  head.append(fold);
  return head;
}

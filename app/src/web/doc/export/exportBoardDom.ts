// ボードの HTML の書き出し（F80）の、文書の組み立て（DOM）：上のバー（☰・題・版・外観）・左のフレーム一覧・上の view の切り替え・グリッド（カード）・舞台（大きな 1 枚・操作帯・解説・フィルムの帯）。
// **画面（`board/BoardBar.tsx`・`BoardGrid.tsx`・`FrameCard.tsx`・`BoardStage.tsx`・`BoardControls.tsx`・`FrameCaption.tsx`・`BoardStrip.tsx`・`layout/FrameList.tsx`）と、同じ構成・同じクラス名・同じ文言**：画面の CSS（`board/board.css`・アプリの `app.css` の当たる規則）が、そのまま効く。
// 画面にない・出さないもの：コメント・印・書き込みの道具・比較（view）・画像の版の切り替え（前の画像は、入れない）・「記録と違います」の札（書き出しは、画像を読み込んで、そのまま入れる）。
// **書き出し（`exportBoard.ts`）と、検査（`auditBoardExport.ts`）が、同じ部品を使う**：検査は、同じ関数で作り直した文書と、書き出した文書を、文字で突き合わせる（数値は、ボードから決まる：文書から読まない）。
// 文字は、すべて `textContent`・`setAttribute` で入れる（`innerHTML` を使わない：AI の文字は、エスケープされた文字になる）。クラス名は、列挙の表（`lib/boardNames.ts`）から引く。画像は、**クラス（`rk-im-<番号>`）だけ**を付ける（データは、画像の `<style>` に 1 回だけ：`exportBoardStyle.ts`）。
// 全フレームの舞台の要素（画像の窓・解説）は、**書き出すときに、すべて文書の DOM として作る**：実行部（`exportBoardScript.ts`）は、どれを見せるか（`hidden`）を決めるだけで、文字を作らない。
import type { Board, BoardFrame } from '../../../shared/board';
import { VERSION } from '../../../shared/version';
import { natOfFrame } from '../../board/viewport';
import { ASPECT_CLASS, type BoardView } from '../../lib/boardNames';
import { countText, frameName, missingText, posText, revText, VIEW_LABEL } from '../../lib/boardText';
import { BOARD_EXPORT_VIEWS, BOARD_EXPORT_TEXT as TEXT } from './boardExportText';
import { BOARD_IDS, STANDALONE_BOARD_SCRIPT } from './exportBoardScript';
import {
  BOARD_CSP,
  BOARD_IMAGES_STYLE_ID,
  BOARD_SCREEN_STYLE_ID,
  BOARD_STYLE,
  BOARD_STYLE_ID,
} from './exportBoardStyle';
import { icon, metaTag, type Shape, themeButton } from './exportCommon';

type Attrs = Record<string, string>;

/** 書き出す文書の、題・版 */
export interface BoardExportInfo {
  /** `<title>`・上のバーの題：ページの題 */
  title: string;
  /** ボードの版（`vN`） */
  version: number;
}

/**
 * 画像を入れる計画：`ks[i]`＝フレーム `i` の画像の番号（1 から：クラス名 `rk-im-<k>`）。画像を入れなかった（読めない・まだない）フレームは null（画面と同じ「画像がありません」の札）。
 * `css`：画像の `<style>` の中身（`imagesCss`）
 */
export interface BoardEmbed {
  ks: ReadonlyArray<number | null>;
  css: string;
}

/**
 * 画像の番号を決める：入れる画像（`present[i]`）を、名前の初出の順に、1 から数える。**同じ名前の画像は、同じ番号**（データを 1 回だけ入れる）。書き出しも、検査も、これを使う
 */
export function embedPlan(board: Board, present: readonly boolean[]): Array<number | null> {
  const ks = new Map<string, number>();
  return board.frames.map((f, i) => {
    if (!present[i]) return null;
    let k = ks.get(f.image);
    if (k === undefined) {
      k = ks.size + 1;
      ks.set(f.image, k);
    }
    return k;
  });
}

/** HTML の要素：属性は `setAttribute`・文字は `textContent`（文字列から HTML を作らない） */
export function el(doc: Document, tag: string, attrs: Attrs = {}, text?: string): HTMLElement {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

type IconName =
  | 'layoutGrid'
  | 'film'
  | 'pencil'
  | 'layers'
  | 'volume2'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'minus'
  | 'plus'
  | 'maximize'
  | 'panelLeft';

/** ボタン・札の絵（lucide）。画面の `lucide-react` と同じ線（試験が、画面の部品が描く絵と、突き合わせる） */
export const ICONS: Record<IconName, Shape[]> = {
  layoutGrid: [
    ['rect', { width: '7', height: '7', x: '3', y: '3', rx: '1' }],
    ['rect', { width: '7', height: '7', x: '14', y: '3', rx: '1' }],
    ['rect', { width: '7', height: '7', x: '14', y: '14', rx: '1' }],
    ['rect', { width: '7', height: '7', x: '3', y: '14', rx: '1' }],
  ],
  film: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
    ['path', { d: 'M7 3v18' }],
    ['path', { d: 'M3 7.5h4' }],
    ['path', { d: 'M3 12h18' }],
    ['path', { d: 'M3 16.5h4' }],
    ['path', { d: 'M17 3v18' }],
    ['path', { d: 'M17 7.5h4' }],
    ['path', { d: 'M17 16.5h4' }],
  ],
  pencil: [
    [
      'path',
      {
        d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      },
    ],
    ['path', { d: 'm15 5 4 4' }],
  ],
  layers: [
    [
      'path',
      {
        d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z',
      },
    ],
    ['path', { d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12' }],
    ['path', { d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17' }],
  ],
  volume2: [
    [
      'path',
      {
        d: 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z',
      },
    ],
    ['path', { d: 'M16 9a5 5 0 0 1 0 6' }],
    ['path', { d: 'M19.364 18.364a9 9 0 0 0 0-12.728' }],
  ],
  chevronLeft: [['path', { d: 'm15 18-6-6 6-6' }]],
  chevronRight: [['path', { d: 'm9 18 6-6-6-6' }]],
  chevronDown: [['path', { d: 'm6 9 6 6 6-6' }]],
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
  panelLeft: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
    ['path', { d: 'M9 3v18' }],
  ],
};

const lucide = (doc: Document, name: IconName): SVGSVGElement => icon(doc, 'lucide', ICONS[name]);

/** view の切り替えボタンの絵（画面の `BoardBar.tsx` の `VIEW_ICON` と同じ） */
const VIEW_ICON: Partial<Record<BoardView, IconName>> = { grid: 'layoutGrid', strip: 'film', draw: 'pencil' };

/**
 * フレームの画像（画面の `FrameImage.tsx`）：入れた画像（`k`）は、`role="img"`＋`aria-label`（`alt` が空なら、飾り：`aria-hidden`）の `span`。画像は、クラス `rk-im-<k>` の背景（`<style id="rk-board-images">`）。
 * 入れなかった画像（`k` が null）は、画面と同じ「画像がありません（assets/名前）」の札。名前は、React の文字と同じく、文字として入れる
 */
export function frameImageEl(doc: Document, k: number | null, name: string, alt: string): HTMLElement {
  const named = (text: string): Attrs => (alt ? { role: 'img', 'aria-label': text } : { 'aria-hidden': 'true' });
  if (k === null) {
    const box = el(doc, 'span', { class: 'bd-fimg bd-fimg-missing', ...named(`${alt}：${missingText(name)}`) });
    box.append(el(doc, 'span', { class: 'bd-imgmsg' }, missingText(name)));
    return box;
  }
  return el(doc, 'span', { class: `bd-fimg rk-im rk-im-${k}`, ...named(alt) });
}

/** 外観の切り替え（アイコンのボタン 1 つ）：標準の書き出し（Markdown・スライド・フロー）の `themeButton` と同じ（同じ絵・太陽と月・`aria-label`・`title`「ライトとダークを切り替える」・保存先 `THEME_KEY`）。見た目は、画面の上のバーの外観のボタンと同じ `button.iconbtn` */
function appearanceEl(doc: Document): HTMLButtonElement {
  const b = themeButton(doc);
  b.className = 'iconbtn rk-theme';
  return b;
}

/** 上のバー（画面の `#top` と同じ並び）：左の一覧の開閉（☰）・題・版（`vN`）。右の端に、外観の切り替え（アイコン 1 つ） */
export function barEl(doc: Document, info: BoardExportInfo): HTMLElement {
  const bar = el(doc, 'header', { class: 'rk-bar' });
  const side = el(doc, 'button', {
    type: 'button',
    id: BOARD_IDS.sideBtn,
    class: 'iconbtn',
    title: TEXT.sideToggle,
    'aria-label': TEXT.sideToggle,
    'aria-expanded': 'true',
    'aria-controls': BOARD_IDS.side,
  });
  side.append(lucide(doc, 'panelLeft'));
  bar.append(
    side,
    el(doc, 'h1', { class: 'rk-title' }, info.title),
    el(doc, 'span', { class: 'rk-ver', title: `v${info.version}` }, `v${info.version}`),
    appearanceEl(doc),
  );
  return bar;
}

/**
 * 左のフレーム一覧（画面の `layout/FrameList.tsx` と同じ：`aside#side` の `nav.toc.bd-list`）：見出し「フレーム」（押すと畳む）・1 フレーム 1 行（縮小図・番号の丸・画像の版の札・題）。
 * Tab の止まりは 1 つ（先頭：実行部が、選んでいる行へ動かす）。`cur`：選んでいるフレームの位置（初期は 0）
 */
export function listEl(doc: Document, board: Board, ks: BoardEmbed['ks'], cur = 0): HTMLElement {
  const aside = el(doc, 'aside', { id: BOARD_IDS.side, class: 'rk-side' });
  const nav = el(doc, 'nav', { class: 'toc bd-list', 'aria-label': TEXT.listLabel });
  const head = el(doc, 'div', { class: 'side-h' });
  const fold = el(doc, 'button', {
    type: 'button',
    class: 'side-hb',
    'aria-expanded': 'true',
    title: TEXT.listFold,
    'data-alt': TEXT.listOpen,
  });
  const opened = lucide(doc, 'chevronDown');
  opened.setAttribute('data-fold', 'open');
  const closed = icon(doc, 'lucide', ICONS.chevronRight);
  closed.setAttribute('data-fold', 'closed');
  closed.setAttribute('hidden', '');
  fold.append(
    opened,
    closed,
    el(doc, 'span', {}, TEXT.listHead),
    el(doc, 'span', { class: 'side-hn', hidden: '' }, String(board.frames.length)),
  );
  head.append(fold);
  const ul = el(doc, 'ul');
  board.frames.forEach((f, i) => {
    const here = i === cur;
    const li = el(doc, 'li', { class: here ? 'toc-row cur' : 'toc-row' });
    const item = el(doc, 'button', {
      type: 'button',
      class: 'toc-item bd-item',
      'data-lv': '0',
      'data-frame': f.id,
      title: `${i + 1}. ${f.title}`,
      tabindex: i === cur ? '0' : '-1',
      'aria-label': frameName(i + 1, f.title),
      ...(here ? { 'aria-current': 'true' } : {}),
    });
    const thumb = el(doc, 'span', { class: `bd-lthumb ${ASPECT_CLASS[board.aspect]}` });
    thumb.append(
      frameImageEl(doc, ks[i] ?? null, f.image, ''),
      el(doc, 'span', { class: 'bd-no s', 'aria-hidden': 'true' }, String(i + 1)),
    );
    const rev = f.asset?.rev ?? 1;
    if (rev > 1)
      thumb.append(
        el(doc, 'span', { class: 'bd-rev', title: `画像の版：${revText(rev)}`, 'aria-hidden': 'true' }, revText(rev)),
      );
    item.append(thumb, el(doc, 'span', { class: 't' }, f.title));
    li.append(item);
    ul.append(li);
  });
  nav.append(head, ul);
  aside.append(nav);
  return aside;
}

/** 本文の上のバー（画面の `BoardBar.tsx`）：view の切り替え（アイコンのボタン：グリッド・ストリップ・フォーカス。比較は、書き出さない）・フレームの数・（狭い窓だけ）一覧の案内 */
export function topEl(doc: Document, board: Board, view: BoardView = 'grid'): HTMLElement {
  const top = el(doc, 'div', { class: 'bd-top' });
  const seg = el(doc, 'div', { class: 'bd-seg', role: 'group', 'aria-label': TEXT.viewsLabel });
  for (const v of BOARD_EXPORT_VIEWS) {
    const b = el(doc, 'button', {
      type: 'button',
      class: 'iconbtn',
      'data-view': v,
      'aria-pressed': String(view === v),
      'aria-label': VIEW_LABEL[v].label,
      title: VIEW_LABEL[v].title,
    });
    const name = VIEW_ICON[v];
    if (name) b.append(lucide(doc, name));
    seg.append(b);
  }
  top.append(
    seg,
    el(doc, 'span', { class: 'bd-info' }, countText(board.frames.length)),
    el(doc, 'span', { class: 'bd-hint' }, TEXT.sideHint),
  );
  return top;
}

/** グリッドのカード 1 枚（画面の `FrameCard.tsx`）：押せる本体（題・説明・メモ・画像の版の札）・画像の箱（番号の丸・「フォーカスで開く」） */
export function cardEl(
  doc: Document,
  board: Board,
  frame: BoardFrame,
  i: number,
  k: number | null,
  selected: boolean,
): HTMLElement {
  const { id, title, caption, note } = frame;
  const rev = frame.asset?.rev ?? 1;
  const li = el(doc, 'li', { class: selected ? 'bd-card cur' : 'bd-card', 'data-frame': id });
  const main = el(doc, 'button', {
    type: 'button',
    class: 'bd-card-main',
    'aria-label': frameName(i + 1, title),
    ...(selected ? { 'aria-current': 'true' } : {}),
  });
  const bd = el(doc, 'span', { class: 'bd-bd' });
  const nt = el(doc, 'span', { class: note ? 'bd-nt' : 'bd-nt none' });
  nt.append(lucide(doc, 'volume2'), el(doc, 'span', {}, note ?? TEXT.noNote));
  const chips = el(doc, 'span', { class: 'bd-chips' });
  if (rev > 1) {
    const chip = el(doc, 'span', { class: 'bd-chip acc', title: `画像の版：${revText(rev)}` });
    chip.append(lucide(doc, 'layers'), doc.createTextNode(revText(rev)));
    chips.append(chip);
  }
  bd.append(el(doc, 'span', { class: 'bd-tt' }, title), el(doc, 'span', { class: 'bd-cp' }, caption ?? ''), nt, chips);
  main.append(bd);
  const im = el(doc, 'div', { class: `bd-im ${ASPECT_CLASS[board.aspect]}` });
  const quick = el(doc, 'span', { class: 'bd-quick' });
  const open = el(doc, 'button', { type: 'button', title: TEXT.focusOpenTitle });
  open.append(lucide(doc, 'pencil'), el(doc, 'span', {}, TEXT.focusOpen));
  quick.append(open);
  const qrow = el(doc, 'span', { class: 'bd-qrow' }); // 画面の `FrameCard` は、「コメント」と並べるために包む（書き出しは、コメントがないので 1 つだけ）
  qrow.append(quick);
  im.append(
    frameImageEl(doc, k, frame.image, title),
    el(doc, 'span', { class: 'bd-no', 'aria-hidden': 'true' }, String(i + 1)),
    qrow,
  );
  li.append(main, im);
  return li;
}

/** グリッド（画面の `BoardGrid.tsx`）：縦にスクロールする入れ物の中の、カードの格子 */
export function gridEl(doc: Document, board: Board, ks: BoardEmbed['ks'], cur = 0): HTMLElement {
  const scroll = el(doc, 'div', { id: BOARD_IDS.grid, class: 'bd-scroll' });
  const ul = el(doc, 'ul', { class: 'bd-grid', 'aria-label': TEXT.gridLabel });
  for (const [i, f] of board.frames.entries()) ul.append(cardEl(doc, board, f, i, ks[i] ?? null, i === cur));
  scroll.append(ul);
  return scroll;
}

const button = (doc: Document, attrs: Attrs, name: IconName): HTMLElement => {
  const b = el(doc, 'button', { type: 'button', ...attrs });
  b.append(lucide(doc, name));
  return b;
};

/** 舞台の下の操作帯（画面の `BoardControls.tsx`）：◀ 「3 / 8」 ▶・進み具合の線・縮小・倍率・拡大・全体に合わせる（画像の版の切り替えは、ない） */
export function controlsEl(doc: Document, n: number, cur = 0): HTMLElement {
  const bar = el(doc, 'div', { class: 'bd-controls', role: 'toolbar', 'aria-label': TEXT.controlsLabel });
  const prev = button(
    doc,
    {
      id: BOARD_IDS.prev,
      class: 'iconbtn',
      title: TEXT.prev,
      'aria-label': TEXT.prev,
      ...(cur <= 0 ? { disabled: '' } : {}),
    },
    'chevronLeft',
  );
  const next = button(
    doc,
    {
      id: BOARD_IDS.next,
      class: 'iconbtn',
      title: TEXT.next,
      'aria-label': TEXT.next,
      ...(cur >= n - 1 ? { disabled: '' } : {}),
    },
    'chevronRight',
  );
  const progress = el(doc, 'button', {
    type: 'button',
    id: BOARD_IDS.bar,
    class: 'bd-bar',
    tabindex: '-1',
    title: TEXT.progress,
    'aria-label': TEXT.progress,
  });
  progress.append(el(doc, 'i', { style: `width:${((cur + 1) / n) * 100}%` }));
  const zoom = el(doc, 'span', { class: 'bd-zoom' });
  zoom.append(
    button(doc, { id: BOARD_IDS.zoomOut, class: 'iconbtn', title: TEXT.zoomOut, 'aria-label': TEXT.zoomOut }, 'minus'),
    el(doc, 'span', { id: BOARD_IDS.pct, class: 'bd-pct', title: TEXT.zoomLevel, 'aria-live': 'off' }, '100%'),
    button(doc, { id: BOARD_IDS.zoomIn, class: 'iconbtn', title: TEXT.zoomIn, 'aria-label': TEXT.zoomIn }, 'plus'),
    button(
      doc,
      { id: BOARD_IDS.fit, class: 'iconbtn bd-fit', title: TEXT.fitTitle, 'aria-label': TEXT.fit },
      'maximize',
    ),
  );
  bar.append(prev, el(doc, 'span', { class: 'bd-pos', 'data-pos': '' }, posText(cur, n)), next, progress, zoom);
  return bar;
}

/** 解説欄（画面の `FrameCaption.tsx`）：番号の丸・題・（画像の版）・説明・変更の説明・メモ。`hidden`：いまのフレームでないもの（実行部が、見せる 1 つを決める） */
export function captionEl(doc: Document, frame: BoardFrame, n: number, hidden: boolean): HTMLElement {
  const { id, title, caption, note, change } = frame;
  const rev = frame.asset && frame.asset.hist.length > 0 ? frame.asset.rev : null; // 画面と同じ：画像の版が 2 つ以上あるときだけ、札に出す
  const sec = el(doc, 'section', {
    class: 'bd-cap',
    'aria-label': title,
    'data-frame': id,
    ...(hidden ? { hidden: '' } : {}),
  });
  const c1 = el(doc, 'div', { class: 'bd-c1' });
  const h = el(doc, 'h5');
  h.append(el(doc, 'span', { class: 'bd-fno' }, String(n)), el(doc, 'span', { class: 'bd-cap-title' }, title));
  if (rev !== null) {
    const chip = el(doc, 'span', { class: 'bd-chip acc', title: `画像の版：${revText(rev)}` });
    chip.append(lucide(doc, 'layers'), doc.createTextNode(revText(rev)));
    h.append(chip);
  }
  c1.append(h, el(doc, 'p', { class: 'bd-caption' }, caption ?? TEXT.noCaption));
  if (change) {
    const p = el(doc, 'p', { class: 'bd-change' });
    p.append(el(doc, 'b', {}, TEXT.change), doc.createTextNode(change));
    c1.append(p);
  }
  const memo = el(doc, 'div', { class: 'bd-memo' });
  memo.append(lucide(doc, 'volume2'), el(doc, 'span', {}, note ?? TEXT.noNote));
  const c2 = el(doc, 'div', { class: 'bd-c2' });
  c2.append(memo);
  sec.append(c1, c2);
  return sec;
}

/** フィルムの帯（画面の `BoardStrip.tsx`）：フレームの縮小図が横に並ぶ（選んでいる縮小図を強調） */
export function filmEl(doc: Document, board: Board, ks: BoardEmbed['ks'], cur = 0): HTMLElement {
  const nav = el(doc, 'nav', { class: 'bd-film', 'aria-label': TEXT.stripLabel });
  board.frames.forEach((f, i) => {
    const here = i === cur;
    const b = el(doc, 'button', {
      type: 'button',
      class: here ? 'bd-si cur' : 'bd-si',
      'data-frame': f.id,
      'aria-label': frameName(i + 1, f.title),
      ...(here ? { 'aria-current': 'true' } : {}),
    });
    const thumb = el(doc, 'span', { class: `bd-thumb ${ASPECT_CLASS[board.aspect]}` });
    thumb.append(
      frameImageEl(doc, ks[i] ?? null, f.image, ''),
      el(doc, 'span', { class: 'bd-no s', 'aria-hidden': 'true' }, String(i + 1)),
    );
    b.append(thumb, el(doc, 'span', { class: 'bd-lb' }, f.title));
    nav.append(b);
  });
  return nav;
}

/**
 * 舞台（画面の `BoardStage.tsx`）：窓（フレームごとの `.bd-world`：`transform` だけで動く。いまのフレームだけ見える）・操作帯・解説（フレームごと）・フィルムの帯（ストリップだけ：実行部が、view で出し入れ）。
 * 窓の中身の大きさは、画面と同じ（`natOfFrame`：`asset` の画像の大きさ・なければ枠の縦横比の仮の大きさ）。初めは、見えない（グリッドが、最初の view）
 */
export function stageEl(doc: Document, board: Board, ks: BoardEmbed['ks'], cur = 0): HTMLElement {
  const n = board.frames.length;
  const stage = el(doc, 'div', { id: BOARD_IDS.stage, class: 'bd-stage', 'data-mode': 'strip', hidden: '' });
  const vp = el(doc, 'div', {
    id: BOARD_IDS.viewport,
    class: 'bd-vp',
    role: 'group',
    'aria-label': TEXT.stageLabel,
    'data-zoomed': 'false',
  });
  board.frames.forEach((f, i) => {
    const nat = natOfFrame(f, board.aspect);
    const world = el(doc, 'div', {
      class: 'bd-world',
      'data-frame': f.id,
      'data-w': String(nat.w),
      'data-h': String(nat.h),
      style: `width:${nat.w}px;height:${nat.h}px`,
      ...(i === cur ? {} : { hidden: '' }),
    });
    world.append(frameImageEl(doc, ks[i] ?? null, f.image, f.title));
    vp.append(world);
  });
  stage.append(vp, controlsEl(doc, n, cur));
  for (const [i, f] of board.frames.entries()) stage.append(captionEl(doc, f, i + 1, i !== cur));
  stage.append(filmEl(doc, board, ks, cur));
  return stage;
}

/** 本文（画面の `#docscroll` の中の `article#article.board`）：上のバー・グリッド・舞台。`data-view`：いまの view（初めは、グリッド） */
export function articleEl(doc: Document, board: Board, ks: BoardEmbed['ks']): HTMLElement {
  const scroll = el(doc, 'div', { id: BOARD_IDS.docscroll });
  const article = el(doc, 'article', { id: BOARD_IDS.article, class: 'board', 'data-view': 'grid' });
  article.append(topEl(doc, board), gridEl(doc, board, ks), stageEl(doc, board, ks));
  scroll.append(article);
  return scroll;
}

/**
 * 書き出す文書（`Document`）を作る：検査済みのボードと、画像を入れる計画から。`serialize` する前の形。
 * 画面から取る規則（`<style id="rk-board-screen">`：トークン・本文の枠・共通の部品）は、空で置く：書き出すとき（`exportBoard.ts` の `assembleBoardDoc`）に、この文書の要素に当たるものを、入れる
 */
export function buildBoardDocument(board: Board, info: BoardExportInfo, embed: BoardEmbed): Document {
  const doc = new DOMParser().parseFromString(
    '<!doctype html><html lang="ja"><head></head><body></body></html>',
    'text/html',
  );
  const script = el(doc, 'script');
  script.textContent = STANDALONE_BOARD_SCRIPT;
  doc.head.append(
    metaTag(doc, { 'http-equiv': 'Content-Security-Policy', content: BOARD_CSP }),
    metaTag(doc, { charset: 'utf-8' }),
    metaTag(doc, { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    metaTag(doc, { name: 'generator', content: `rikai ${VERSION}` }),
    el(doc, 'title', {}, info.title),
    script,
    el(doc, 'style', { id: BOARD_SCREEN_STYLE_ID }),
    el(doc, 'style', { id: BOARD_STYLE_ID }, BOARD_STYLE),
    el(doc, 'style', { id: BOARD_IMAGES_STYLE_ID }, embed.css),
  );
  const cols = el(doc, 'div', { class: 'rk-cols' });
  const main = el(doc, 'div', { class: 'rk-main' });
  main.append(articleEl(doc, board, embed.ks));
  cols.append(listEl(doc, board, embed.ks), main);
  const app = el(doc, 'main', { class: 'rk-app' });
  app.append(barEl(doc, info), cols);
  doc.body.append(app);
  return doc;
}

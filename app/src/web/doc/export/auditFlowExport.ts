// 書き出したフローの HTML（文字列）の検査（F77）：**読む側（ブラウザ）と同じ読み方**で、もう一度解釈して、文書が規約どおりかを、厳密に調べる。問題の説明を返す（空なら、安全）。**説明に、文書の中身（題・文・子ページ）を入れない**（N6）。
// スライドの書き出し（`auditStandaloneExport`）と同じ流儀：**固定の定数との完全一致**で確かめる。AI の文字が、スクリプトとして入る道を、持たない。
//
// ## 2 つの領域
//  1. **フローの領域**（上のバー〔☰・題・版〕・左のカード一覧・操作帯〔外観の選びを含む〕・図・図の下の操作帯・詳細のモーダルの枠と、すべてのカード・線の詳細・線の一覧）：書き出し（`exportFlowDom.ts`）と**同じ関数で、要素を作り直して**、文書の要素と、文字（`outerHTML`）で突き合わせる（位置・大きさの数値だけは、文書から読む：数値の形を検査）。
//     カードの枚数・順序・`id`・種類・色調・題・あらすじ・札・`data-page`・線の本数・`id`・端点・線の札・読み上げの一覧・左の一覧の行・詳細の文言・つながる線の行き先（`data-go`・`data-go-edge`）・説明は、フロー（`flow`）と一致していること。**表にない要素・属性・クラスは、1 つも通らない**。
//  2. **子ページの領域**（`.rk-docs > .rk-doc > article.md` の中：Markdown を描いた HTML）：要素の中身は、AI の文字から作った HTML なので、**禁止の表**で調べる：スクリプト・フレーム・フォーム・ボタン・`<link>`・`<base>`・`<object>`・イベント属性（`on*`）・外を読む属性
//     （`src`〔`data:` の画像だけ〕・`srcset`・`poster`・`data`・`action` …）・`href`（`a` は、フローのカードへの `#card=<id>` だけ・SVG の `use`・`image` は `#`・`data:` だけ）・`url(`（`#`・`data:` 以外）・`@import`・`expression(`・`id`・`name`（図・数式の中を除く）・コメント。
//     **図・数式の外は、`PURIFY`（画面の本文と同じ無害化）をもう一度通して、何も取り除かれないこと**（取り除かれるものがあれば、書き出しの手順の外で、足されたもの）。数式の中は、数式専用の無害化（`sanitizeMath`）をもう一度通して、同じになること。
// 図・数式の中の `id` は、文書の部品の `id`（`side`・`rk-vp` …）と重ならないこと（`getElementById`・CSS の `#side` が、子ページの図の中の要素に当たらない）。
// 文書の骨組み：`<head>` の子は、順に、CSP の `<meta>`（`FLOW_CSP` と完全に一致）・文字コード（先頭の 1024 バイト以内）・viewport・generator・`<title>`・スクリプト（属性なし・`STANDALONE_FLOW_SCRIPT` と完全に一致・文書に 1 つだけ）・
// 画面から取った規則の `<style>`（`url(`〔`#`・`data:` 以外〕・`@import` なし）・定数の `<style>`（`FLOW_STYLE` と完全に一致）の 8 つだけ。`<body>` の子は `<main>` の 1 つ（その子は、順に、上のバー・左の一覧と図の列・モーダル・線の一覧の 4 つ）。コメントなし・`<base>`・`<link>`・`<meta http-equiv="refresh">` なし。
import DOMPurify from 'dompurify';
import { edgeIdsOf, FLOW_ID, type Flow } from '../../../shared/flow';
import { PAGE_ID } from '../../../shared/types';
import { CARD_H, CARD_W, type Rect } from '../../flow/laid';
import { PURIFY } from '../render/markdown';
import { sanitizeMath } from '../render/math';
import { isCspMeta } from './exportCommon';
import { DOC_ISLAND, DOC_NOTES, type DocNote, isDocClass, isIslandClass } from './exportFlowClasses';
import {
  barEl,
  bodyEl,
  cardEl,
  colsEl,
  edgeEl,
  edgesSvg,
  html as el,
  type FlowExportInfo,
  flowtopEl,
  labelEl,
  linksEl,
  listEl,
  modalEl,
  stageEl,
  stripEl,
  viewportEl,
  worldEl,
} from './exportFlowDom';
import { CARD_HASH_PREFIX, FLOW_IDS, STANDALONE_FLOW_SCRIPT } from './exportFlowScript';
import { FLOW_CSP, FLOW_SCREEN_STYLE_ID, FLOW_STYLE, FLOW_STYLE_ID } from './exportFlowStyle';
import { IMAGE_DATA_URL } from './exportZip';

/** 書き出した子ページ 1 つぶんの、検査の材料：ページの ID・題・本文を入れなかった理由（入れたなら null） */
export interface FlowDocMeta {
  page: string;
  title: string;
  note: DocNote | null;
}

/** ファイルの先頭から、文字コードの `<meta>` までの上限（バイト）：これを超えると、ブラウザが、文字コードを見つけられない */
const CHARSET_WINDOW = 1024;
const HEAD_START = `<head><meta http-equiv="Content-Security-Policy" content="${FLOW_CSP}"><meta charset="utf-8">`;

const NUM = '-?\\d+(?:\\.\\d+)?';
const BOX_RE = new RegExp(`^left:(${NUM})px;top:(${NUM})px;width:(${NUM})px;height:(${NUM})px$`);
const VB_RE = new RegExp(`^(${NUM}) (${NUM}) (${NUM}) (${NUM})$`);
const PATH_RE = /^[MLCz0-9 .,-]*$/;
const CARD_LINK_RE = new RegExp(`^${CARD_HASH_PREFIX}(${FLOW_ID.source.slice(1, -1)})$`); // `FLOW_ID` の `^`・`$` を除いた本体

/** 外へ読みに行く CSS の記述（`url(` は、`#`・`data:` の先だけ許す）・古い実行の記述 */
const CSS_BAD =
  /@import|expression\(|javascript:|(?<![\w-])behavior\s*:|-moz-binding|url\(\s*(?!["']?(?:data:|#))|(?<![\w-])(?:-webkit-)?(?:image-set|image|src|cross-fade|element|paint)\(/i;
/** 子ページの図の CSS（`<style>`・`style` 属性）：上に加えて、`\`（CSS のエスケープ：`u\72l(`・`@\69mport` は、`url(`・`@import` と同じ意味になり、上の文字の検査をすり抜ける）は、持たせない */
const CSS_BAD_DOC = new RegExp(`${CSS_BAD.source}|\\\\`, 'i');

/** 子ページの検査の説明に付ける、ページの印（`（子ページ <ID>）`：ページの ID は、`PAGE_ID` の形〔小文字・数字・ハイフン〕で、資料の中身ではない）。書き出しが、これを読んで、どの子ページかを利用者に知らせる */
const DOC_PAGE_MARK = (page: string): string => (PAGE_ID.test(page) ? `（子ページ ${page}）` : '（子ページ）');
const DOC_PAGE_RE = new RegExp(`（子ページ (${PAGE_ID.source.slice(1, -1)})）$`); // `PAGE_ID` の `^`・`$` を除いた本体
/** 説明（`problems`）から、子ページの ID を集める */
export function docPagesOf(problems: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const p of problems) {
    const m = DOC_PAGE_RE.exec(p);
    if (m?.[1]) ids.add(m[1]);
  }
  return [...ids];
}

/** 説明に入れてよい、要素・属性の名前（パーサーが決めた名前：短く・文字を絞る） */
const nameOf = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9:-]/g, '')
    .slice(0, 24);

const kidsOf = (e: Element): Element[] => [...e.children];
const nums = (m: RegExpExecArray | null): number[] | null => (m ? m.slice(1).map(Number) : null);

/** 子ページの領域で、あってはならない要素（小文字）。`style`・`foreignobject` は、図の中だけ（別に調べる） */
const DOC_FORBIDDEN = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'link',
  'base',
  'meta',
  'dialog',
  'portal',
  'audio',
  'video',
  'source',
  'track',
  'picture',
  'noscript',
  'template',
  'slot',
  'title',
  'head',
  'body',
  'html',
  'canvas',
  'param',
  'bgsound',
  'xmp',
  'plaintext',
  'listing',
]);
/** 子ページの領域で、あってはならない属性（小文字） */
const DOC_FORBIDDEN_ATTR = new Set([
  'srcset',
  'srcdoc',
  'ping',
  'poster',
  'action',
  'formaction',
  'background',
  'data',
  'target',
  'codebase',
  'manifest',
  'dynsrc',
  'lowsrc',
  'http-equiv',
  'ismap',
  'usemap',
  'sandbox',
  'autofocus',
  'contenteditable',
  'draggable',
  'tabindex',
  'accesskey',
]);
/** URL の検査をしない属性（人の読む文字：`url(` の文字を書いてあっても、読み込まれない） */
const TEXT_ATTR = /^(?:alt|title|aria-[a-z-]+|data-[a-z0-9_.:-]+)$/;

/** 子ページ 1 つ（`article.md`）の検査。`linkable`：リンクの行き先にしてよいカードの `id`（子ページを持つカード） */
function auditDocBody(root: Element, linkable: ReadonlySet<string>, report: (s: string) => void, page: string): void {
  // どの子ページか（ページの ID：資料の中身ではない）を、説明に付ける（書き出しが、利用者に知らせる：`exportFlowHtml`）
  const bad = (s: string): void => report(`${s}${DOC_PAGE_MARK(page)}`);
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  if (walker.nextNode()) bad('子ページの本文に、コメントがあります');
  for (const e of root.querySelectorAll('*')) {
    const tag = e.localName.toLowerCase();
    const island = !!e.closest(DOC_ISLAND);
    const svgNs = e.namespaceURI === 'http://www.w3.org/2000/svg';
    if (DOC_FORBIDDEN.has(tag) && !(svgNs && tag === 'title'))
      bad(`子ページの本文に、許可していない要素があります：<${nameOf(tag)}>`);
    else if (tag === 'style' && !(island && svgNs)) bad('子ページの本文に、<style> があります');
    else if (tag === 'foreignobject' && !island) bad('子ページの本文に、<foreignObject> があります');
    else if (tag === 'style' && CSS_BAD_DOC.test(e.textContent ?? ''))
      bad('子ページの図の <style> が、外を読みに行きます');
    // `class`：図・数式の外は、許可表の語だけ・図・数式の中身は、文書の部品の名前だけ拒む（置き場そのものは、外と同じ表）
    const inside = !!e.parentElement?.closest(DOC_ISLAND);
    const inFmt = !!e.closest('.fmt');
    for (const token of e.getAttribute('class')?.split(/\s+/).filter(Boolean) ?? [])
      if (inside ? !isIslandClass(token) : !isDocClass(token, inFmt))
        bad(`子ページの本文に、許可していないクラスがあります：<${nameOf(tag)}>`);
    for (const attr of [...e.attributes]) {
      const name = attr.name.toLowerCase();
      const v = attr.value;
      const where = `<${nameOf(tag)} ${nameOf(name)}>`;
      if (name.startsWith('on')) bad(`子ページの本文に、イベント属性があります：${where}`);
      else if (DOC_FORBIDDEN_ATTR.has(name)) bad(`子ページの本文に、許可していない属性があります：${where}`);
      else if ((name === 'id' || name === 'name') && !island)
        bad(`子ページの本文に、文書の部品と重なりうる属性があります：${where}`);
      else if (name === 'href' || name === 'xlink:href') {
        if (tag === 'a' && !svgNs) {
          const id = CARD_LINK_RE.exec(v)?.[1];
          if (!id || !linkable.has(id) || !e.classList.contains('rk-cardlink'))
            bad('子ページの本文に、カードへのリンクでない <a href> があります');
        } else if (!/^(?:#|data:image\/)/i.test(v.trim()) || /^data:image\/svg/i.test(v.trim()))
          bad(`子ページの本文に、外を読みに行く参照があります：${where}`);
      } else if (name === 'src') {
        if (
          tag !== 'img' ||
          !IMAGE_DATA_URL.test(v) ||
          /^data:image\/svg/i.test(v) ||
          v.slice(v.indexOf(',') + 1).length % 4 !== 0
        )
          bad(`子ページの本文に、data: の画像でない src があります：${where}`);
      } else if (!TEXT_ATTR.test(name) && (name === 'style' ? CSS_BAD_DOC : CSS_BAD).test(v))
        bad(`子ページの本文に、外を読む・動かす記述があります：${where}`);
    }
  }
  if (root.querySelectorAll('a:not(.rk-cardlink), a:not([href])').length)
    bad('子ページの本文に、想定外のリンクがあります');

  // 数式の中：数式専用の無害化を、もう一度通して、同じになること
  for (const m of root.querySelectorAll('.math-block, .math-inline .math-out')) {
    const again = root.ownerDocument.createElement('div');
    again.append(sanitizeMath(m.innerHTML));
    if (again.innerHTML !== m.innerHTML) bad('子ページの数式が、無害化の結果と一致しません');
  }

  // 図・数式の外：本文の無害化（`PURIFY`）を、もう一度通して、何も取り除かれないこと
  const clone = root.cloneNode(true) as Element;
  for (const i of clone.querySelectorAll('.mermaid-block, .drawio-block, .math-block, .math-inline .math-out'))
    i.replaceChildren();
  for (const b of clone.querySelectorAll('.fmt-trace .tb')) b.removeAttribute('style'); // 無害化のあとに、数だけから付ける（`mdToFragment`）
  DOMPurify.sanitize(clone.innerHTML, PURIFY);
  if (DOMPurify.removed.length) bad('子ページの本文が、画面の本文と同じ無害化を、通りません');
}

export function auditFlowExport(
  html: string,
  flow: Flow,
  info: FlowExportInfo,
  docs: readonly FlowDocMeta[] = [],
): string[] {
  const problems = new Set<string>();
  const bad = (s: string): void => void problems.add(s);
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // ---- 骨組み（head） ----
  if (!html.startsWith('<!doctype html>')) bad('<!doctype html> で始まっていません');
  const root = doc.documentElement;
  if (root.getAttributeNames().join() !== 'lang' || root.getAttribute('lang') !== 'ja')
    bad('<html> の属性が、想定と違います');
  const head = [...doc.head.childNodes];
  const kids = kidsOf(doc.head);
  if (head.length !== 8 || kids.length !== 8)
    bad(
      '<head> の子が、想定の 8 つ（CSP・文字コード・viewport・generator・題・スクリプト・規則・定数のスタイル）ではありません',
    );
  const [csp, charset, viewport, generator, title, script, screen, style] = kids;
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
  // スクリプト：定数と完全に一致する 1 つだけ（`<head>` の 6 番目・属性なし）
  const scripts = [...doc.querySelectorAll('script')];
  if (scripts.length !== 1) bad('スクリプトが、1 つではありません');
  if (script?.localName !== 'script' || script.attributes.length || script.textContent !== STANDALONE_FLOW_SCRIPT)
    bad('スクリプトが、6 番目の子ではないか、定数と一致しません');
  if (scripts.some((s) => s !== script)) bad('定数以外のスクリプトがあります');
  // 規則：画面から取ったもの（外を読みに行かないこと）・定数
  if (screen?.localName !== 'style' || screen.getAttributeNames().join() !== 'id' || screen.id !== FLOW_SCREEN_STYLE_ID)
    bad('規則の <style> が、7 番目の子ではありません');
  else if (CSS_BAD.test(screen.textContent ?? '')) bad('規則の <style> に、外を読みに行く記述があります');
  if (
    style?.localName !== 'style' ||
    style.getAttributeNames().join() !== 'id' ||
    style.id !== FLOW_STYLE_ID ||
    style.textContent !== FLOW_STYLE
  )
    bad('定数の <style> が、8 番目の子ではないか、定数と一致しません');
  if (doc.querySelectorAll('style').length !== 2 + doc.querySelectorAll('svg style').length)
    bad('<style> の数が、想定と違います');
  if (doc.querySelector('base, link, meta[http-equiv="refresh" i]')) bad('<base>・<link>・<meta refresh> があります');
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  if (comments.nextNode()) bad('コメントがあります');

  // ---- フローの領域：同じ関数で作り直した要素と、突き合わせる ----
  const stray = [...doc.body.childNodes].some((n) => n.nodeType !== 1 && !(n.nodeType === 3 && !n.textContent?.trim())); // `</html>` のあとの改行は、パーサーが `<body>` の末尾に入れる：空白だけの文字は、許す
  if (doc.body.attributes.length) bad('<body> の属性が、想定と違います');
  const main = doc.body.children.length === 1 && !stray ? doc.body.children[0] : undefined;
  const [header, cols, modal, links] = main ? kidsOf(main) : [];
  if (
    main?.localName !== 'main' ||
    main.getAttributeNames().join() !== 'class' ||
    main.className !== 'rk-app' ||
    kidsOf(main).length !== 4 ||
    !header ||
    !cols ||
    !modal ||
    !links
  ) {
    bad('<body> の中の骨組みが、想定と違います');
    return [...problems];
  }
  const same = (actual: Element, expected: Element, what: string): boolean => {
    const ok = actual.outerHTML === expected.outerHTML;
    if (!ok) bad(`${what}が、フローと一致しません`);
    return ok;
  };
  const shallow = (e: Element): string => (e.cloneNode(false) as Element).outerHTML;
  same(header, barEl(doc, info), '上のバー');
  same(links, linksEl(doc, flow), '線の一覧（読み上げ用）');

  // 左の一覧・図の列（操作帯・図・図の下の操作帯）
  const docPages = docs.map((d) => ({
    page: d.page,
    title: d.title,
    note: d.note,
    body: d.note ? null : el(doc, 'div'),
  }));
  let figure: Element | undefined;
  if (shallow(cols) !== shallow(colsEl(doc)) || kidsOf(cols).length !== 2)
    bad('左の一覧と図の列の入れ物が、想定と違います');
  else {
    const [side, stage] = kidsOf(cols) as [Element, Element];
    same(side, listEl(doc, flow, docPages), '左のカード一覧');
    if (shallow(stage) !== shallow(stageEl(doc)) || kidsOf(stage).length !== 2) bad('図の列の入れ物が、想定と違います');
    else {
      const [top, body] = kidsOf(stage) as [Element, Element];
      same(top, flowtopEl(doc, flow), '図の上の操作帯');
      if (shallow(body) !== shallow(bodyEl(doc)) || kidsOf(body).length !== 2)
        bad('図と、その下の操作帯の入れ物が、想定と違います');
      else {
        const [vp, strip] = kidsOf(body) as [Element, Element];
        same(strip, stripEl(doc), '図の下の操作帯');
        if (shallow(vp) !== shallow(viewportEl(doc, flow.direction))) bad('図の窓が、想定と違います');
        else figure = vp;
      }
    }
  }
  if (figure) auditWorld(figure, flow, docs, doc, bad, same, shallow);

  // モーダル（幕・窓・すべての詳細・子ページの一覧）：子ページの本文（`article.md` の中）を空にして、突き合わせる
  const emptied = modal.cloneNode(true) as Element;
  for (const a of emptied.querySelectorAll('.rk-docs > .rk-doc > article')) a.replaceChildren();
  const modalOk = same(emptied, modalEl(doc, flow, docPages), 'モーダル（詳細・子ページの一覧）');
  // 図・数式の中の `id`：文書の部品の `id` と、重ならないこと（`getElementById`・CSS の `#…` が、図の中の要素に当たらない）
  const taken: ReadonlySet<string> = new Set(Object.values(FLOW_IDS));
  for (const e of modal.querySelectorAll('.rk-docs [id]'))
    if (taken.has(e.id)) bad('子ページの図・数式の id が、文書の部品の id と重なっています');

  // ---- 子ページの領域 ----
  if (modalOk) {
    const linkable = new Set(flow.cards.filter((c) => c.page && docs.some((d) => d.page === c.page)).map((c) => c.id));
    for (const art of modal.querySelectorAll('.rk-docs > .rk-doc > article'))
      auditDocBody(art, linkable, bad, art.parentElement?.getAttribute('data-doc') ?? '');
    const notes = [...modal.querySelectorAll('.rk-doc > p.rk-note')].map((p) => p.textContent);
    if (notes.some((t) => !Object.values(DOC_NOTES).includes((t ?? '') as (typeof DOC_NOTES)[DocNote])))
      bad('子ページの注記が、定数と一致しません');
  }
  return [...problems];
}

/** 図の窓の中：世界（`transform` で動く入れ物）・線・カード・線の札 */
function auditWorld(
  vp: Element,
  flow: Flow,
  docs: readonly FlowDocMeta[],
  doc: Document,
  bad: (s: string) => void,
  same: (actual: Element, expected: Element, what: string) => boolean,
  shallow: (e: Element) => string,
): void {
  const world = kidsOf(vp).length === 1 ? kidsOf(vp)[0] : undefined;
  const parts = world ? kidsOf(world) : [];
  const [svgEl] = parts;
  if (!world || !svgEl) {
    bad('図の中身が、想定と違います');
    return;
  }
  const ids = edgeIdsOf(flow.edges);
  const vb = nums(VB_RE.exec(svgEl.getAttribute('viewBox') ?? ''));
  const b: Rect | null = vb ? { x: vb[0] as number, y: vb[1] as number, w: vb[2] as number, h: vb[3] as number } : null;
  if (
    !b ||
    svgEl.localName !== 'svg' ||
    shallow(svgEl) !== shallow(edgesSvg(doc, b)) ||
    shallow(world) !== shallow(worldEl(doc, b))
  ) {
    bad('線の SVG・図の入れ物が、想定と違います');
    return;
  }
  for (const c of [vp, world, svgEl])
    if (c.childNodes.length !== c.children.length) bad('図の中に、要素でない文字があります');

  // 線：本数・順序・`id`・端点・経路（数値と記号だけ）
  const lines = kidsOf(svgEl);
  if (lines.length !== flow.edges.length) bad('線の本数が、フローと一致しません');
  flow.edges.forEach((edge, i) => {
    const g = lines[i];
    if (!g) return;
    const paths = kidsOf(g);
    const d = paths[0]?.getAttribute('d') ?? '';
    // 矢じり：ふつうの大きさ（`.fe-arrow`）・選んだ線の大きさ（`.fe-arrow-sel`）。向きを決められない線には、どちらもない
    const head = g.querySelector(':scope > .fe-arrow')?.getAttribute('d') ?? '';
    const headSel = g.querySelector(':scope > .fe-arrow-sel')?.getAttribute('d') ?? '';
    if (!PATH_RE.test(d) || !PATH_RE.test(head) || !PATH_RE.test(headSel)) bad('線の経路が、数値だけではありません');
    else if (!head !== !headSel) bad('線の矢じり（ふつう・選んだとき）が、そろっていません');
    else
      same(g, edgeEl(doc, ids[i] ?? '', edge, d, head, headSel, g.classList.contains('fe-back')), `線 ${i + 1} 本目`);
  });

  // カード：枚数・順序・内容（位置は、文書から読む）
  const withDoc = new Set(docs.map((d) => d.page));
  const cards = parts.slice(1, 1 + flow.cards.length);
  const labelled = flow.edges.flatMap((edge, i) => (edge.label || edge.condition ? [{ edge, id: ids[i] ?? '' }] : []));
  const labels = parts.slice(1 + flow.cards.length);
  if (
    cards.length !== flow.cards.length ||
    labels.length !== labelled.length ||
    parts.length !== 1 + cards.length + labels.length
  )
    bad('カード・線の札の数が、フローと一致しません');
  flow.cards.forEach((card, i) => {
    const e = cards[i];
    const m = nums(BOX_RE.exec(e?.getAttribute('style') ?? ''));
    if (!e || !m || m[2] !== CARD_W || m[3] !== CARD_H) bad('カードの位置・大きさが、想定と違います');
    else
      same(
        e,
        cardEl(doc, card, m[0] as number, m[1] as number, !!card.page && withDoc.has(card.page)),
        `カード ${i + 1} 枚目`,
      );
  });
  labelled.forEach(({ edge, id }, i) => {
    const e = labels[i];
    const m = nums(BOX_RE.exec(e?.getAttribute('style') ?? ''));
    if (!e || !m) bad('線の札の位置・大きさが、想定と違います');
    else
      same(
        e,
        labelEl(doc, id, edge, { x: m[0] as number, y: m[1] as number, w: m[2] as number, h: m[3] as number }),
        `線の札 ${i + 1} つ目`,
      );
  });
  for (const id of flow.cards.map((c) => c.id)) if (!FLOW_ID.test(id)) bad('カードの id が、想定と違います');
  for (const d of docs) if (!PAGE_ID.test(d.page)) bad('子ページの id が、想定と違います');
}

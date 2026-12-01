// HTML の書き出し（F71）：描いた本文（`mdToFragment` → 図・数式を描いた DOM）を、1 つで完結する HTML の文字列にする。**ブラウザの中で作る**（サーバー・API・新しい通信は、増やさない）。
// 材料は、画面の本文と同じ関数（`mdToFragment`：`PURIFY` を通った DOM）の出力。**コメント・番号の丸・範囲の枠・強調・差分の印は、作られない**（本文の描画〔`renderDoc`〕の後段が付けるもの：ここは通らない）。
// ここは、DOM と注入された取得の関数だけに依存する（画面の状態・通信に触れない）。画像・枠の取得は、`ExportDeps`（`exportPage.ts` が、実際の通信を渡す）。
//
// ## 安全（N1・N3）
//   - **ホストの文書に入れるスクリプトは、`exportScript.ts` の定数と完全に一致する 1 つだけ**（枠の高さの追従・ライト／ダークの切り替え。通信しない・`eval` しない）。`html-app` の枠〔`srcdoc`〕の中は、別（枠の CSP）。最後に、**書き出した文字列を、読む側と同じ読み方で、もう一度解釈して、検査する**（`auditExport`）：
//     定数と一致しないスクリプト（改変・追加・2 つ以上・属性つき）・イベント属性・外へ読みに行く参照（`data:` 以外の `src`・`href`・`url()` など）・隔離の緩んだ枠が、1 つでもあれば、書き出さない。シリアライズ → 再解釈で、DOM が変わる場合（mXSS）も、ここで捕まえる。
//   - 題・ページ名は、`textContent` で入れる（`innerHTML` に、検査していない文字を入れない）。`data-*`（図・数式・枠のソース）・`id` 以外の内部の印は、持ち出さない。
//   - 外部の画像は、本文の描画の時点で、表示しない扱い（`.img-blocked`：CSP と同じ）。そのまま、文字として残る。

import { appName } from '../../htmlapp/appName';
import { appSpecOf } from '../../htmlapp/apps';
import { frameBlock, HOST_CSP } from './exportFrames';
import {
  ASSET_ATTR,
  BACKDROP_ID,
  HOST_SCRIPT,
  MAIN_ID,
  MD_BUTTON_ID,
  MD_TEMPLATE_ID,
  THEME_BUTTON_ID,
  TOC_BUTTON_ID,
  TOC_ID,
} from './exportScript';
import type { TocItem } from './exportToc';
import { IMAGE_DATA_URL, isSafeAssetName } from './exportZip';

/** 画面を作り直さず、取得を差し替えられるように、注入する（試験・本番で、同じ組み立てを使う） */
export interface ExportDeps {
  /** `/asset/…` の画像を、`data:` の URL にする。読めなければ投げる */
  imageData(src: string): Promise<string>;
  /** n 番目の枠の `srcdoc`（CSP つき）と、高さ（px）。`fixed`：資料が決めた固定の高さ（なければ null＝測る）。読めなければ投げる */
  frame(n: number, fixed: number | null): Promise<{ srcdoc: string; height: number }>;
}

/** 書き出せなかったもの（トーストで知らせる名前。文書には、入れない） */
export interface Failed {
  images: string[];
  frames: string[];
}

/** 残す `data-*`：`blockquote[data-alert]`（アラートの種類・CSS が使う）・枠の外観（`.appframe[data-mode]`）・自動の高さの枠の印（`iframe[data-auto]`：ホストのスクリプトが、この枠の高さだけを変える）・画像の元の `assets/` の名前（`img[data-rk-asset]`：zip の中の名前。**ここ（`finishBody`）だけが付ける**）。ほかは、画面の内部の印（図・数式・枠のソース）なので、持ち出さない */
const KEEP_DATA = ['data-alert', 'data-mode', 'data-auto', ASSET_ATTR];

/** `/asset/<トピック>/<パス>`（本文の描画が付けた URL）の、`<パス>`（`assets/` の下の名前。デコード済み）。読めなければ null */
function assetPathOf(src: string): string | null {
  try {
    return (src.split('?')[0] ?? '')
      .split('/')
      .slice(3)
      .map((part) => decodeURIComponent(part))
      .join('/');
  } catch {
    return null;
  }
}

const assetName = (src: string): string => {
  const last = src.split('?')[0]?.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last) || '画像';
  } catch {
    return last || '画像';
  }
};

/** 取れなかったものの代わりの文字（画面の「外部画像は表示しません」と同じ `.img-blocked`。壊れた画像・空の枠を、残さない） */
const placeholder = (text: string): HTMLElement => {
  const s = document.createElement('span');
  s.className = 'img-blocked';
  s.textContent = text;
  return s;
};

/**
 * 描いた本文（`root`）を、書き出しの形に仕上げる（`root` を、その場で書き換える）：
 * 子ページへのリンクを文字に・画像を `data:` に（順に。取れなければ、代わりの文字）・html-app を隔離した枠に・内部の印を除く。
 * 外部リンク（`http(s)`・`mailto`）は、そのまま（`rel="noopener noreferrer"`）
 */
export async function finishBody(root: HTMLElement, deps: ExportDeps): Promise<Failed> {
  const failed: Failed = { images: [], frames: [] };

  // 資料の生の HTML が持つ `data-rk-asset` は、外す（zip に入れる画像の名前は、ここだけが決める）
  for (const el of root.querySelectorAll(`[${ASSET_ATTR}]`)) el.removeAttribute(ASSET_ATTR);

  // 子ページへのリンク（`page:`）：書き出した文書では、行き先がない。ふつうの文字にする
  for (const a of root.querySelectorAll('a[data-page], a.pagelink')) a.replaceWith(...a.childNodes);

  // 画像：`assets/` の画像（`/asset/…`）を `data:` に。順に（大きな画像で、ブラウザを固めない）。同じ画像は、1 度だけ読む（`deps` の側）
  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^data:image\//i.test(src)) continue;
    try {
      if (!src.startsWith('/asset/')) throw new Error('assets の画像ではありません');
      img.setAttribute('src', await deps.imageData(src));
      img.removeAttribute('loading');
      // 元の `assets/` の名前（zip の中の名前）：安全な名前だけ（サブディレクトリ・`..`・予約名などは、付けない：その画像は zip に入らない）
      const asset = assetPathOf(src);
      if (isSafeAssetName(asset)) img.setAttribute(ASSET_ATTR, asset);
    } catch {
      failed.images.push(assetName(src));
      img.replaceWith(placeholder(`（画像を読み込めませんでした：${img.getAttribute('alt')?.trim() || '画像'}）`));
    }
  }

  // インライン SVG が、外の画像を読みに行く参照（`<image href>`・`<use href>`）は、外す（画面では、CSP が止めるもの）
  for (const el of root.querySelectorAll('svg image, svg use, svg feImage'))
    for (const name of ['href', 'xlink:href']) {
      const v = el.getAttribute(name);
      if (v !== null && !/^(?:#|data:image\/)/i.test(v)) el.removeAttribute(name);
    }

  // 実行できる枠：隔離した枠のまま（`srcdoc`）。並べて取る（高さを測る待ちを、重ねる）
  await Promise.all(
    [...root.querySelectorAll<HTMLElement>('.htmlapp')].map(async (box) => {
      const spec = appSpecOf(box);
      try {
        if (!spec) throw new Error('枠の番号を読めません');
        const { srcdoc, height } = await deps.frame(spec.n, spec.fixed);
        // 枠の見出しの帯（画面の `.cap` と同じ見た目〔`.appcap`：画面の道具の `.cap` と区別する〕：枠の上辺に続く。名前だけ：道具は、書き出しにない）。文字は `textContent`（静的・スクリプトも属性もない）
        const cap = box.ownerDocument.createElement('div');
        cap.className = 'appcap';
        cap.textContent = appName(spec.n);
        box.replaceChildren(cap, frameBlock(spec.n, srcdoc, height, spec.follows, spec.fixed === null));
      } catch {
        failed.frames.push(spec ? `実行できる枠 ${spec.n + 1}` : '実行できる枠');
        box.replaceChildren(placeholder('（実行できる枠を書き出せませんでした）'));
      }
    }),
  );

  // 画面の内部の印は、持ち出さない（図・数式・枠のソースの `data-*`・遅延読み込み・キーボードの入口）
  for (const el of root.querySelectorAll('*')) {
    for (const name of el.getAttributeNames())
      if ((name.startsWith('data-') && !KEEP_DATA.includes(name)) || name === 'tabindex') el.removeAttribute(name);
  }
  return failed;
}

/**
 * ライト・ダークの両方で描いた図（Mermaid・draw.io は、配色が、図の中に焼き付く）を、対にする：`light[i]` の後ろに `dark[i]` を置き、`rk-light`・`rk-dark` を付ける
 * （書き出した文書の CSS が、OS の設定で、どちらかを出す：`exportCss.ts`）。描画に失敗した図は、失敗の表示のまま、1 つだけ（対にしない）。
 */
export function pairThemes(light: readonly HTMLElement[], dark: readonly HTMLElement[]): void {
  light.forEach((l, i) => {
    const d = dark[i];
    if (!d) return;
    if (l.classList.contains('mermaid-error') || d.classList.contains('mermaid-error')) {
      d.remove();
      return;
    }
    l.classList.add('rk-light');
    d.classList.add('rk-dark');
    l.after(d);
  });
}

export interface DocumentParts {
  /** `<title>`（資料の題。`textContent` で入れる） */
  title: string;
  /** `<meta name="generator">` の中身（`rikai <版>`） */
  generator: string;
  /** ホストの CSP（`exportFrames.ts` の `HOST_CSP`） */
  csp: string;
  /** 元の Markdown（F50 と同じ中身）。`name`：Markdown のファイル名（`markdownFileName`。画像がある資料の zip は、同じ名前の `.zip`）・`base64`：UTF-8 の base64（空の Markdown は、空文字） */
  md: {
    name: string;
    base64: string /** 画像を取得できなかった数（代わりの文字になった：zip には入らない） */;
    missingImages?: number;
  };
  /** 左サイドバーの項目（`prepareToc`）。空なら、サイドバーなし（本文だけ） */
  toc: readonly TocItem[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
type Shape = [tag: 'path' | 'circle' | 'rect', attrs: Record<string, string>];

/** 線のアイコン（lucide）。`cls`：CSS が、出す・隠すに使う。`fill`：月だけ、塗る */
function icon(doc: Document, cls: string, shapes: Shape[], fill = 'none'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({
    class: cls,
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill,
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }))
    svg.setAttribute(k, v);
  for (const [tag, attrs] of shapes) {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

/** アイコンだけのボタン（名前は `aria-label`・`title`）。見た目・位置は、CSS（`exportCss.ts`） */
export function iconButton(
  doc: Document,
  id: string,
  cls: string,
  label: string,
  ...icons: SVGSVGElement[]
): HTMLButtonElement {
  const b = doc.createElement('button');
  b.type = 'button';
  b.id = id;
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(...icons);
  return b;
}

/** ライト／ダークの切り替えのボタン（右上に固定）。太陽・月（画面の外観のボタンと同じ絵）：どちらを出すかは、CSS が、いまの外観で決める。動作は、ホストのスクリプト（`exportScript.ts`） */
export const themeButton = (doc: Document): HTMLButtonElement =>
  iconButton(
    doc,
    THEME_BUTTON_ID,
    'rk-theme',
    'ライトとダークを切り替える',
    icon(doc, 'rk-sun', [
      ['circle', { cx: '12', cy: '12', r: '4' }],
      [
        'path',
        {
          d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
        },
      ],
    ]),
    icon(doc, 'rk-moon', [['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]], 'currentColor'),
  );

/** ダウンロード（lucide の `Download`）。Markdown を保存する画面のボタンと同じ絵 */
export const downloadIcon = (doc: Document): SVGSVGElement =>
  icon(doc, 'rk-dl', [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['path', { d: 'M7 10l5 5 5-5' }],
    ['path', { d: 'M12 15V3' }],
  ]);

/** ファイル名に使ってよい形（`markdownFileName` が作る：英数字とハイフンだけ・`.md`）。`auditExport` も、同じ形を要求する */
const MD_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*\.md$/;
/** base64 の文字だけ（`=` の詰めは、末尾に 0〜2 つ）。長さが 4 の倍数かは、別に見る（数 MB の文字列で、繰り返しの入れ子の正規表現は、再帰で溢れる：`[…]*` だけにする） */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const isBase64 = (s: string): boolean => s.length % 4 === 0 && BASE64.test(s);

/**
 * 「Markdown をダウンロード」のボタン（右上・外観のボタンの隣）と、元の Markdown を持つ `<template>`。**Markdown は、base64 の文字として入れる**：
 * HTML として解釈される文字（`<`・`&`・`</template>`・`</script>`・`<!--`）が、そもそもなく、HTML の字句解析が変えるもの（CR の LF への正規化・NUL の除去）にも、当たらない。バイト単位で元のとおり。
 * `<script type="text/markdown">` は使わない（ホストのスクリプトは、定数の 1 つだけ）。`<template>` の中身は、文字だけ（要素・属性が、入りようがない）：`auditExport` が、形を検査する。
 */
function mdParts(doc: Document, md: DocumentParts['md'], article: Element): Element[] {
  if (!MD_NAME.test(md.name)) throw new Error('ファイル名の形が、想定と違います');
  // 画像がある資料（zip に入れられる画像：安全な名前を持つもの）は、zip でダウンロードする
  const assets = new Set<string>();
  for (const img of article.querySelectorAll(`img[${ASSET_ATTR}]`)) {
    const name = img.getAttribute(ASSET_ATTR);
    if (isSafeAssetName(name)) assets.add(name);
  }
  const zip = assets.size ? md.name.replace(/\.md$/, '.zip') : null;
  const button = iconButton(doc, MD_BUTTON_ID, 'rk-mdbtn', 'Markdown をダウンロード', downloadIcon(doc));
  const missing = md.missingImages ?? 0;
  button.title = zip
    ? `Markdown をダウンロード：Markdown と画像（assets/）を ${zip} にまとめて保存します${missing ? `（読み込めなかった画像 ${missing} 枚は含まれません）` : ''}`
    : `Markdown をダウンロード：元の Markdown を ${md.name} として保存します${article.querySelector('img') ? '（画像は含まれません）' : ''}`;
  const tpl = doc.createElement('template');
  tpl.id = MD_TEMPLATE_ID;
  tpl.setAttribute('data-filename', md.name);
  if (zip) tpl.setAttribute('data-zipname', zip);
  tpl.content.append(doc.createTextNode(md.base64));
  return [button, tpl];
}

/**
 * 左サイドバーの目次（`<nav>`：題・「目次」のラベル・項目のリンク）と、その開閉のボタン・背景（狭い窓のドロワー用）・「本文へ移動」のリンク。**文字は、すべて `textContent`**（`innerHTML` を使わない）。
 * 項目は、本文の見出しへの、ふつうのリンク（`#h-<番号>`）：スクリプトなしでも移れる。開閉・強調は、ホストのスクリプト（`exportScript.ts`）が、属性と class を切り替える
 */
function tocParts(doc: Document, title: string, items: readonly TocItem[]): Element[] {
  const skip = doc.createElement('a');
  skip.className = 'rk-skip';
  skip.href = `#${MAIN_ID}`;
  skip.textContent = '本文へ移動';
  const toggle = iconButton(
    doc,
    TOC_BUTTON_ID,
    'rk-tocbtn',
    '目次を開く',
    icon(doc, 'rk-panel', [
      ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
      ['path', { d: 'M9 3v18' }],
    ]),
  );
  toggle.setAttribute('aria-controls', TOC_ID);
  toggle.setAttribute('aria-expanded', 'false');
  const nav = doc.createElement('nav');
  nav.id = TOC_ID;
  nav.className = 'rk-toc';
  nav.setAttribute('aria-label', '目次');
  const head = doc.createElement('div');
  head.className = 'rk-toc-head';
  const name = doc.createElement('p');
  name.className = 'rk-toc-title';
  name.textContent = title;
  head.append(name);
  const label = doc.createElement('p');
  label.className = 'rk-toc-label';
  label.textContent = '目次';
  label.setAttribute('aria-hidden', 'true'); // nav の名前（aria-label）が、同じことを言う
  const list = doc.createElement('ol');
  list.className = 'rk-toc-list';
  for (const it of items) {
    const li = doc.createElement('li');
    const a = doc.createElement('a');
    a.className = 'rk-toc-a';
    a.href = `#${it.id}`;
    a.dataset.lv = String(Math.min(it.level, 2));
    a.textContent = it.text;
    li.append(a);
    list.append(li);
  }
  nav.append(head, label, list);
  const backdrop = doc.createElement('div');
  backdrop.id = BACKDROP_ID;
  backdrop.className = 'rk-backdrop';
  return [skip, toggle, nav, backdrop];
}

/**
 * 書き出す文書の骨組み（`Document`）：文字コード・ホストの CSP・viewport・generator・スクリプト（定数）・題。`<head>` の先頭が CSP：中身より前。スクリプトは、`<head>` の、CSS より前（保存した外観を、描く前に付ける）。
 * `script`：ホストのスクリプトの定数（Markdown の書き出し：`HOST_SCRIPT`・HTML のページの書き出し：`PAGE_HOST_SCRIPT`）。定数の文字を、`textContent` で入れる
 */
export function newDocument(parts: { title: string; generator: string; csp: string }, script: string): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.documentElement.lang = 'ja';
  doc.title = parts.title;
  const meta = (attrs: Record<string, string>): HTMLMetaElement => {
    const m = doc.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) m.setAttribute(k, v);
    return m;
  };
  doc.head.prepend(
    meta({ charset: 'utf-8' }),
    meta({ 'http-equiv': 'Content-Security-Policy', content: parts.csp }),
    meta({ name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    meta({ name: 'generator', content: parts.generator }),
  );
  const el = doc.createElement('script');
  el.textContent = script;
  doc.head.querySelector('meta[name="generator"]')?.after(el);
  return doc;
}

/**
 * 書き出す文書（`Document`）を作る：骨組み（`newDocument`）→ `<body>` に、外観のボタン・`<main><article id="article" class="md">本文</article></main>`。
 * `<style>` は、まだ入れない（CSS は、この文書の要素に当たる規則だけを取るので、仕上がった DOM が要る：`exportCss.ts`）。
 */
export function buildDocument(article: HTMLElement, parts: DocumentParts): Document {
  const doc = newDocument(parts, HOST_SCRIPT);
  const main = doc.createElement('main');
  const toc = parts.toc.length ? tocParts(doc, parts.title, parts.toc) : [];
  if (toc.length) {
    main.id = MAIN_ID;
    main.tabIndex = -1; // 「本文へ移動」の行き先（焦点を受ける）
    doc.documentElement.classList.add('rk-has-toc');
  }
  // 置き場（画面の外の `article`）の属性は、持ち込まない（位置・`inert`・`aria-hidden`）：新しい `article` に、子だけを移す
  const art = doc.createElement('article');
  art.id = 'article';
  art.className = 'md';
  art.append(...Array.from(article.childNodes, (n) => doc.importNode(n, true)));
  main.append(art);
  const [mdButton, mdTemplate] = mdParts(doc, parts.md, art) as [Element, Element];
  doc.body.append(...toc.slice(0, 2), themeButton(doc), mdButton, ...toc.slice(2), main, mdTemplate);
  return doc;
}

/** 文書を、文字列にする（`<style>` を入れたあとに呼ぶ） */
export const serialize = (doc: Document): string => `<!doctype html>\n${doc.documentElement.outerHTML}\n`;

// ---- 検査（書き出した文字列を、読む側と同じ読み方で、もう一度解釈して調べる） ----

const FORBIDDEN_TAGS = ['link', 'base', 'object', 'embed', 'form', 'applet', 'frame', 'frameset', 'portal'];
/** `data:`・`#`（文書の中）だけが許される、読み込みの属性。`a`・`area` の `href`（押したときの移動）は、別に調べる */
const LOAD_ATTRS = ['src', 'srcset', 'poster', 'data', 'action', 'formaction', 'background', 'ping'];
const INTERNAL_REF = /^(?:#|data:)/i;
const URL_IN_CSS = /@import|url\(\s*(?!["']?(?:data:|#))/i;
/** 枠の CSP の中の、通信を止める指示（`connect-src 'none'`）。`;` で区切った指示の 1 つとして */
const CONNECT_NONE = /(?:^|;)\s*connect-src\s+'none'\s*(?:;|$)/i;
export const isCspMeta = (m: Element): boolean =>
  m.getAttribute('http-equiv')?.toLowerCase() === 'content-security-policy';

/** 枠の `srcdoc`（文字列）の、CSP の `<meta>` の検査：`<head>` の中・中身のスクリプトより前・`connect-src 'none'`（と、`extra` の指示すべて）を持つものが、あること */
export function frameCspOk(srcdoc: string, extra: readonly RegExp[] = []): boolean {
  const inner = new DOMParser().parseFromString(srcdoc, 'text/html');
  const script = inner.querySelector('script');
  return [...inner.querySelectorAll('meta')].some(
    (m) =>
      isCspMeta(m) &&
      m.parentElement === inner.head &&
      CONNECT_NONE.test(m.getAttribute('content') ?? '') &&
      extra.every((re) => re.test(m.getAttribute('content') ?? '')) &&
      !(script && m.compareDocumentPosition(script) & Node.DOCUMENT_POSITION_PRECEDING),
  );
}

/**
 * 書き出した HTML（文字列）の検査。問題の説明を返す（空なら、安全）。**説明に、文書の中身を入れない**（N6：説明は、ログ・例外に出る）。
 * 見るもの：スクリプト・イベント属性・`<link>` など外を読む要素・`data:`／`#` 以外を読みに行く属性・CSS の `@import`・`url()`・`<meta>` の種類・CSP の `<meta>`（ホスト：`HOST_CSP` と完全に一致する 1 つ・`<head>` の中／枠：`srcdoc` の中の、`connect-src 'none'` を持つもの）・
 * `<iframe>` が、`sandbox="allow-scripts"`（`allow-same-origin` なし）・`srcdoc`・`src` なし、であること・`<a href>` が、`http(s)`・`mailto` 以外でないこと
 */
export function auditExport(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const problems = new Set<string>();
  auditHead(doc, problems, HOST_SCRIPT);
  // Markdown：固定の `<template>` が 1 つだけ（`body` の直下・属性は id と data-filename だけ・中身は base64 の文字だけ）。ボタンと対（どちらかだけ、は拒む）
  const tpls = doc.querySelectorAll('template');
  const md = doc.getElementById(MD_TEMPLATE_ID);
  if (tpls.length !== 1 || !md || md.tagName !== 'TEMPLATE')
    problems.add('Markdown の <template> が、1 つではありません');
  else {
    const tpl = md as HTMLTemplateElement;
    const attrs = tpl.getAttributeNames().sort().join(',');
    if (
      !['data-filename,id', 'data-filename,data-zipname,id'].includes(attrs) ||
      tpl.parentElement !== doc.body ||
      tpl.childNodes.length
    )
      problems.add('Markdown の <template> の形が、想定と違います');
    if (!MD_NAME.test(tpl.getAttribute('data-filename') ?? '')) problems.add('Markdown のファイル名が、想定と違います');
    const kids = [...tpl.content.childNodes];
    if (kids.some((n) => n.nodeType !== 3) || !isBase64(tpl.content.textContent ?? ''))
      problems.add('Markdown の中身が、base64 の文字だけではありません');
  }
  // 画像（zip に入る）：`data-rk-asset` は、`<img>` だけ・src は `data:image/…;base64,…`・名前は安全（英数字・`.`・`_`・`-`）。zip の名前は、画像があるときだけ（Markdown の名前の `.zip`）
  let assets = 0;
  for (const el of doc.querySelectorAll(`[${ASSET_ATTR}]`)) {
    const src = el.getAttribute('src') ?? '';
    const ok =
      el.tagName === 'IMG' &&
      isSafeAssetName(el.getAttribute(ASSET_ATTR)) &&
      IMAGE_DATA_URL.test(src) &&
      src.slice(src.indexOf(',') + 1).length % 4 === 0;
    if (ok) assets++;
    else problems.add('画像の名前の印（data-rk-asset）が、想定と違います');
  }
  const mdTpl = doc.getElementById(MD_TEMPLATE_ID);
  const fileName = mdTpl?.getAttribute('data-filename') ?? '';
  const zipName = mdTpl?.getAttribute('data-zipname');
  if (zipName !== undefined && zipName !== null ? !assets || zipName !== fileName.replace(/\.md$/, '.zip') : assets > 0)
    problems.add('zip の名前が、画像の有無・Markdown の名前と合いません');
  if (doc.querySelectorAll(`#${MD_BUTTON_ID}`).length !== 1) problems.add('Markdown のボタンが、1 つではありません');
  auditBody(doc, problems);
  return [...problems];
}

/**
 * 書き出した文書の、骨組みの検査（Markdown・HTML のページ、共通）：スクリプトは、`script`（ホストのスクリプトの定数）と完全に一致する 1 つだけ（`<head>` の中・属性なし：`src`・`type="module"`・`defer` などを許さない）・
 * 外を読む要素がない・CSP の `<meta>` が、`<head>` の中に 1 つだけで、定数（`HOST_CSP`）と完全に一致する（存在だけでは、緩い・空の CSP を通してしまう）・`<meta>` が、想定の種類だけ
 */
export function auditHead(doc: Document, problems: Set<string>, script: string): void {
  const scripts = doc.querySelectorAll('script');
  if (scripts.length !== 1) problems.add('スクリプトが、1 つではありません');
  for (const sc of scripts)
    if (sc.getAttributeNames().length || sc.parentElement !== doc.head || sc.textContent !== script)
      problems.add('スクリプトが、定数と一致しません');
  for (const tag of FORBIDDEN_TAGS) if (doc.querySelector(tag)) problems.add(`<${tag}> があります`);
  const metas = [...doc.querySelectorAll('meta')];
  const csps = metas.filter(isCspMeta);
  if (!csps.length) problems.add('CSP の <meta> がありません');
  else if (csps.length > 1) problems.add('CSP の <meta> が、2 つ以上あります');
  for (const m of csps) {
    if (m.parentElement !== doc.head) problems.add('CSP の <meta> が、<head> の中にありません');
    if (m.getAttribute('content') !== HOST_CSP) problems.add('CSP の <meta> が、定数と一致しません');
  }
  for (const m of metas) {
    // `http-equiv` を持つのは、CSP だけ（`charset` と一緒に持たせた `refresh` などを、通さない）
    const ok = m.hasAttribute('http-equiv')
      ? isCspMeta(m)
      : m.hasAttribute('charset') || ['viewport', 'generator'].includes(m.getAttribute('name') ?? '');
    if (!ok) problems.add('想定外の <meta> があります');
  }
}

/**
 * 書き出した文書の、枠・属性・CSS の検査（Markdown・HTML のページ、共通）：すべての `<iframe>` が、`sandbox="allow-scripts"` だけ・`srcdoc` だけ（`src` なし）・`srcdoc` の先頭に、通信を止める CSP（`frameCsp`：加えて持つべき指示）・
 * イベント属性がない・`data:`／`#` 以外を読みに行く属性がない・`a` の `href` が許す形だけ・`style`・`<style>` が外を読みに行かない
 */
export function auditBody(doc: Document, problems: Set<string>, frameCsp: readonly RegExp[] = []): void {
  for (const f of doc.querySelectorAll('iframe')) {
    const tokens = new Set((f.getAttribute('sandbox') ?? '').split(/\s+/).filter(Boolean));
    if (tokens.size !== 1 || !tokens.has('allow-scripts'))
      problems.add('枠の sandbox が、allow-scripts だけではありません');
    if (!f.hasAttribute('srcdoc') || f.hasAttribute('src')) problems.add('枠が、srcdoc だけではありません');
    const srcdoc = f.getAttribute('srcdoc');
    if (srcdoc !== null && !frameCspOk(srcdoc, frameCsp)) problems.add('枠の CSP の <meta> が、通信を止めていません');
  }
  for (const el of doc.querySelectorAll('*')) {
    for (const name of el.getAttributeNames()) {
      const v = el.getAttribute(name) ?? '';
      if (name.startsWith('on')) problems.add('イベント属性があります');
      else if (name === 'style' && URL_IN_CSS.test(v)) problems.add('style が、外を読みに行きます');
      else if (LOAD_ATTRS.includes(name) && el.tagName !== 'IFRAME' && !INTERNAL_REF.test(v.trim()))
        problems.add(`外を読みに行く ${name} があります`);
      else if (
        (name === 'href' || name === 'xlink:href') &&
        /^(?:image|use|feimage)$/i.test(el.localName) &&
        !INTERNAL_REF.test(v.trim())
      )
        problems.add('SVG が、外を読みに行きます');
      else if (
        (name === 'href' || name === 'xlink:href') &&
        /^(?:a|area)$/i.test(el.localName) &&
        !/^(?:https?:|mailto:|#)/i.test(v.trim())
      )
        problems.add('許可していない形のリンクがあります');
    }
  }
  for (const s of doc.querySelectorAll('style'))
    if (URL_IN_CSS.test(s.textContent ?? '')) problems.add('CSS が、外を読みに行きます');
}

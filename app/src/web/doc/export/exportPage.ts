// 「HTML を保存」（F71・F72）の入口：いま見ているページ・版から、1 つで完結する HTML（Blob）を作る。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない）。
// 入口は 2 つ：**Markdown の資料**（`exportHtml`：下の手順）と、**完全な HTML のページ**（`exportStandaloneHtml`：枠なしの「ページそのもの」。文書の組み立ては `exportStandaloneDoc.ts`）。
// 両方が使う部品（CSP の `<meta>`・外観のボタン・文書の文字列化）は `exportCommon.ts`、検査と大きさの上限を通る終端（`checkedBlob`）は、ここ。
// 同じオリジンへの GET だけ（Markdown の書き出し）：画像（`/asset/…`）・枠の文書（`/appframe/…`。画面の枠が、いつも読むもの）・KaTeX のフォント（woff2）。
//
// 手順：本文を、画面と同じ `mdToFragment`（`PURIFY` を通った DOM）で作る → 見えない置き場（画面の外）に置いて、図・数式を描く（Mermaid・draw.io は、ライトとダークの両方：配色が図に焼き付くので、
// OS の設定で、書き出した文書が、どちらかを出す）→ 画像を `data:` に・枠を隔離したまま入れる（`finishBody`）→ 文書にして、画面の CSS から、当たる規則だけを入れる（`exportCss.ts`）・KaTeX のフォントを `data:` で入れる →
// 文字列を検査して（`auditExport`）、大きさを確かめて、Blob にする。画面の本文（`#article`）には、触れない（コメントの印・番号・差分は、作られない）。
import { followsTheme } from '../../../shared/htmlapp-theme';
import { hasDeck } from '../../../shared/slides';
import { VERSION } from '../../../shared/version';
import { katexFontCss } from '../../interact/katexFonts';
import { $$, h } from '../../lib/dom';
import { markdownFileName } from '../../lib/download';
import { readBase64 } from '../../lib/image';
import type { View } from '../../lib/view';
import { contentText } from '../render/blocks';
import { fillDrawio } from '../render/drawio';
import { mdToFragment } from '../render/markdown';
import { fillMath } from '../render/math';
import { fillMermaid } from '../render/mermaid';
import { FETCH_TIMEOUT_MS, serialize } from './exportCommon';
import { ARTICLE_WIDTH, EXPORT_CSS, pageRules, pruneCss, TOC_CSS } from './exportCss';
import { FALLBACK_HEIGHT, fetchFrameDoc, HOST_CSP, measureFrameHeight } from './exportFrames';
import { auditExport, buildDocument, type ExportDeps, type Failed, finishBody, pairThemes } from './exportHtml';
import { auditStandaloneExport, buildStandaloneDocument } from './exportStandaloneDoc';
import { prepareToc } from './exportToc';
import { activeContentProblems, stripActiveContent } from './printInert';

/** 描画（図・数式）を待つ上限（ms）。超えたら、描けたところまでで保存せず、エラー */
export const RENDER_TIMEOUT_MS = 15_000;
/** ファイル全体の上限（バイト）。超えたら、保存しない */
export const MAX_BYTES = 50 * 1024 * 1024;

/** 利用者に、そのまま見せてよい失敗（文言つき）。それ以外の失敗は、一般の文言にする */
export class ExportError extends Error {}

export interface ExportResult {
  blob: Blob;
  /** 書き出せなかったもの（画像・枠）。文書では、代わりの文字になっている */
  failed: Failed;
}

/** 検査（`problems`：空なら安全）を通り、`MAX_BYTES` を超えない書き出しだけを、`Blob` にする。どちらの書き出しも、この終端を通る。通らなければ、`ExportError`（保存しない） */
function checkedBlob(html: string, problems: readonly string[]): Blob {
  if (problems.length) throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  if (blob.size > MAX_BYTES)
    throw new ExportError(
      `HTML が大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。画像を減らすか、小さくしてください`,
    );
  return blob;
}

/** 同じオリジンの画像を、`data:` の URL に（同じ画像は、1 度だけ読む）。画像でなければ、投げる */
function imageLoader(): ExportDeps['imageData'] {
  const cache = new Map<string, Promise<string>>();
  return (src) => {
    let p = cache.get(src);
    if (!p) {
      p = (async () => {
        const r = await fetch(src, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!r.ok) throw new Error(`画像を読めません（${r.status}）`);
        const blob = await r.blob();
        const type = blob.type.split(';')[0]?.trim() ?? '';
        if (!type.startsWith('image/')) throw new Error('画像ではありません');
        return `data:${type};base64,${await readBase64(blob)}`;
      })();
      cache.set(src, p);
    }
    return p;
  };
}

const frameUrl = (view: View, n: number): string =>
  `/appframe/${encodeURIComponent(view.slug)}/${encodeURIComponent(view.page)}/${view.version}/${n}`;

/** 画面の外の、見えない置き場（`.md`：本文の書体・大きさが、効く。KaTeX の面の判定に、計算後のスタイルが要る）。`aria-hidden`・`inert` */
function offscreen(): HTMLElement {
  const el = h('article', { class: 'md', 'aria-hidden': 'true', inert: true });
  el.style.cssText = `position:fixed;left:-100000px;top:0;width:${ARTICLE_WIDTH}px;visibility:hidden;pointer-events:none`;
  document.body.append(el);
  return el;
}

/** 資料の題：最初の見出し（H1）の文字・なければページ名。文字は、目次と同じ `contentText`（描いた数式の文字は除く：数式は、元の `$…$`）。題と目次の先頭の H1 を、同じ文字で比べるため */
function titleOf(article: HTMLElement, view: View): string {
  const first = article.querySelector('h1');
  const h1 = first ? contentText(first).replace(/\s+/g, ' ').trim() : '';
  return h1 || view.pages[view.page]?.title || view.slug;
}

/** `p` を、`ms` で打ち切る（超えたら、`ExportError`）。`p` 自体は、止められない（結果は、捨てる） */
function within<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  const t = setTimeout(() => reject(new ExportError(message)), ms);
  p.then(resolve, reject).finally(() => clearTimeout(t));
  return promise;
}

/**
 * `markdown`（いま見ているページ・版の本文）から、HTML を作る。
 * 描画が終わらない（`RENDER_TIMEOUT_MS`）・上限（`MAX_BYTES`）を超える・検査が通らない、ときは、`ExportError`（保存しない）
 */
export async function exportHtml(view: View, markdown: string): Promise<ExportResult> {
  const light = offscreen();
  const dark = offscreen();
  try {
    const frag = mdToFragment(markdown, { slug: view.slug, kind: 'doc' });
    const lightBlocks = $$('.mermaid-block, .drawio-block', frag);
    const darkBlocks = lightBlocks.map((b) => b.cloneNode(true) as HTMLElement); // 描く前の置き場の複製（ソースつき）
    light.append(frag);
    dark.append(...darkBlocks);

    await within(
      Promise.all([
        fillMermaid(light, 'light'),
        fillDrawio(light, 'light'),
        fillMath(light),
        fillMermaid(dark, 'dark'),
        fillDrawio(dark, 'dark'),
      ]),
      RENDER_TIMEOUT_MS,
      '図や数式の描画が終わらなかったため、保存できませんでした。しばらくしてから、もう一度、「HTML を保存」を押してください',
    );
    const fontCss = await katexFontCss([light]); // 使っている面だけ（計算後のスタイルを読む：画面の中に、置いたまま）
    pairThemes(lightBlocks, darkBlocks);
    // 画面から外す（枠の `srcdoc` が、画面の中で、読み込まれて、画面の CSP に止められないように）。以降は、本文の DOM だけを書き換える
    light.remove();

    const failed = await finishBody(light, {
      imageData: imageLoader(),
      frame: async (n, fixed) => {
        const url = frameUrl(view, n);
        const srcdoc = await fetchFrameDoc(url);
        const height = fixed ?? (await measureFrameHeight(url, ARTICLE_WIDTH)) ?? FALLBACK_HEIGHT;
        return { srcdoc, height };
      },
    });

    // 元の Markdown（F50 と同じ中身：コメントなし）を、UTF-8 の base64 にして、書き出す文書に持たせる（ダウンロードのボタンが使う）。ファイル名は、F50 と同じ規則
    const md = {
      name: markdownFileName(view.slug, view.page, view.version),
      base64: await readBase64(new Blob([new TextEncoder().encode(markdown)])),
      missingImages: failed.images.length,
    };
    const title = titleOf(light, view);
    const toc = prepareToc(light, title); // 見出しが足りなければ、空（サイドバーなし）
    const doc = buildDocument(light, { title, generator: `rikai ${VERSION}`, csp: HOST_CSP, toc, md });
    const style = doc.createElement('style');
    style.textContent = `${pruneCss(pageRules(), doc)}${fontCss}${EXPORT_CSS}${toc.length ? TOC_CSS : ''}`;
    doc.head.append(style);

    const html = serialize(doc);
    return { blob: checkedBlob(html, auditExport(html)), failed };
  } finally {
    light.remove();
    dark.remove();
  }
}

/**
 * 完全な HTML のページ（`source`：いま見ている版の HTML のソース）から、**枠なしの「ページそのもの」**の HTML（Blob）を作る（`exportStandaloneDoc.ts`）。AI が書いた HTML を、そのまま 1 つの文書にして、先頭に CSP の `<meta>`（通信を止める）・
 * （配色への対応を示すページだけ）土台・外観のボタンを足す。**資料の JavaScript は、書き出した文書と同じ文書の中で動く**（隔離した枠の中ではない）：普通のウェブページとして、全画面・資料自身のレイアウトで開く。
 * 取得も、高さの測りも、ない（サーバーへ読みに行かない）：すぐ終わる。検査が通らない・上限を超える、ときは、`ExportError`（保存しない）。コメント・番号・印は、作られない。
 */
export function exportStandaloneHtml(view: View, source: string): ExportResult {
  const { html, problems } = standaloneHtml(view, source);
  return { blob: checkedBlob(html, problems), failed: { images: [], frames: [] } };
}

/**
 * 「PDF で保存」（F76）が、印刷する文書：`exportStandaloneHtml` と**同じ書き出し・同じ検査・同じ上限**（ファイルにはせず、文字列で返す）。違いは 2 つ：
 *   - `<title>` を `title` に置き換える（資料自身の `<title>` に勝つ。Chrome は、印刷する文書の `<title>` を、「PDF に保存」の既定のファイル名にする）
 *   - **資料の JavaScript を、すべて取り除く**（`printInert.ts`：印刷の枠は `allow-modals` つきなので、資料の JS を動かさない）。取り除いたあと、解釈し直して検査する：1 つでも残れば、`ExportError`。`removed`：取り除いた、動かすものの数
 * スライドのあるページ（`hasDeck`）だけ。そうでなければ、`ExportError`
 */
export function exportStandaloneText(view: View, source: string, title: string): { html: string; removed: number } {
  const { html, problems, deck, removed } = standaloneHtml(view, source, { title, inert: true });
  if (!deck) throw new ExportError(NOT_DECK);
  checkedBlob(html, problems);
  return { html, removed };
}

const NOT_DECK = 'スライドのあるページだけ、PDF で保存できます';

/** 書き出す文書の文字列と、その検査の結果（空なら安全）。`title` があれば、`<title>` を、それにする。`inert`：資料の JS を取り除く（`exportStandaloneText`） */
function standaloneHtml(
  view: View,
  source: string,
  opts: { title?: string; inert?: boolean } = {},
): { html: string; problems: string[]; deck: boolean; removed: number } {
  const follows = followsTheme(source);
  const deck = hasDeck(source); // スライドのあるページ：実行部（◀ ▶・縦に並べる・印刷）を入れる。ないページの書き出しは、1 バイトも変わらない
  const doc = buildStandaloneDocument(source, {
    title: view.pages[view.page]?.title ?? view.slug,
    generator: `rikai ${VERSION}`,
    follows,
    ...(deck ? { deck } : {}),
  });
  if (opts.title !== undefined) doc.title = opts.title;
  const removed = opts.inert ? stripActiveContent(doc) : 0;
  const html = serialize(doc);
  const problems = auditStandaloneExport(html, follows, deck);
  if (opts.inert) problems.push(...activeContentProblems(html));
  return { html, problems, deck, removed };
}

/** 保存したファイルの大きさの表示（`12.3 MB`・1 MB 未満は `640 KB`） */
export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

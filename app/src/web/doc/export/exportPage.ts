// 「HTML を保存」（F71）の本体：いま見ているページ・版の Markdown から、1 つで完結する HTML（Blob）を作る。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない）。
// 同じオリジンへの GET だけ：画像（`/asset/…`）・枠の文書（`/appframe/…`。画面の枠が、いつも読むもの）・KaTeX のフォント（woff2）。
//
// 手順：本文を、画面と同じ `mdToFragment`（`PURIFY` を通った DOM）で作る → 見えない置き場（画面の外）に置いて、図・数式を描く（Mermaid・draw.io は、ライトとダークの両方：配色が図に焼き付くので、
// OS の設定で、書き出した文書が、どちらかを出す）→ 画像を `data:` に・枠を隔離したまま入れる（`finishBody`）→ 文書にして、画面の CSS から、当たる規則だけを入れる（`exportCss.ts`）・KaTeX のフォントを `data:` で入れる →
// 文字列を検査して（`auditExport`）、大きさを確かめて、Blob にする。画面の本文（`#article`）には、触れない（コメントの印・番号・差分は、作られない）。
import { followsTheme } from '../../../shared/htmlapp-theme';
import { PAGE_MAX_HEIGHT } from '../../../shared/htmlpage-bridge';
import { VERSION } from '../../../shared/version';
import { katexFontCss } from '../../interact/katexFonts';
import { $$, h } from '../../lib/dom';
import { htmlFileName, markdownFileName } from '../../lib/download';
import { readBase64 } from '../../lib/image';
import type { View } from '../../lib/view';
import { contentText } from '../render/blocks';
import { fillDrawio } from '../render/drawio';
import { mdToFragment } from '../render/markdown';
import { fillMath } from '../render/math';
import { fillMermaid } from '../render/mermaid';
import { ARTICLE_WIDTH, EXPORT_CSS, PAGE_EXPORT_CSS, PAGE_WIDTH, pageRules, pruneCss, TOC_CSS } from './exportCss';
import { FALLBACK_HEIGHT, fetchFrameDoc, frameBlock, HOST_CSP, measureFrameHeight } from './exportFrames';
import {
  auditExport,
  buildDocument,
  type ExportDeps,
  type Failed,
  finishBody,
  pairThemes,
  serialize,
} from './exportHtml';
import { auditPageExport, buildPageDocument, pageFrameTitle } from './exportPageDoc';
import { auditStandaloneExport, buildStandaloneDocument } from './exportStandaloneDoc';
import { prepareToc } from './exportToc';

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

/** 同じオリジンの画像を、`data:` の URL に（同じ画像は、1 度だけ読む）。画像でなければ、投げる */
function imageLoader(): ExportDeps['imageData'] {
  const cache = new Map<string, Promise<string>>();
  return (src) => {
    let p = cache.get(src);
    if (!p) {
      p = (async () => {
        const r = await fetch(src, { signal: AbortSignal.timeout(30_000) });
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
    if (auditExport(html).length)
      throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    if (blob.size > MAX_BYTES)
      throw new ExportError(
        `HTML が大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。画像を減らすか、小さくしてください`,
      );
    return { blob, failed };
  } finally {
    light.remove();
    dark.remove();
  }
}

/** 枠の高さが測れなかったとき（知らせが 4 秒以内に 1 つも来ない：巨大・遅い・止まったページ）の、書き出す枠の高さ（px）。見えなくならず、読める高さ。枠の中の橋が動けば、あとで、ホストのスクリプトが、正しい高さに直す */
export const PAGE_FALLBACK_HEIGHT = 720;

/** 完全な HTML のページの枠の文書（`/appframe/<トピック>/<ページ>/<版>/page`：画面の枠が読むものと同じ） */
const pageUrl = (view: View): string =>
  `/appframe/${encodeURIComponent(view.slug)}/${encodeURIComponent(view.page)}/${view.version}/page`;

/**
 * 完全な HTML のページ（`source`：いま見ている版の HTML のソース）から、HTML（Blob）を作る。**隔離した枠のまま**：サーバーが配る枠の文書（橋・AI の HTML）に、CSP の `<meta>` を足して `srcdoc` に入れ、
 * `sandbox="allow-scripts"` の `iframe` で包む（`exportPageDoc.ts`）。高さは、見えない枠で測る（`measureFrameHeight`：最後の知らせから 0.6 秒・全体で 4 秒。測れなければ `PAGE_FALLBACK_HEIGHT`）。
 * 枠の文書を読めない・検査が通らない・上限を超える、ときは、`ExportError`（保存しない）。コメント・番号・印は、作られない。
 */
export async function exportPageHtml(view: View, source: string): Promise<ExportResult> {
  const url = pageUrl(view);
  let srcdoc: string;
  let measured: number | null;
  try {
    [srcdoc, measured] = await Promise.all([fetchFrameDoc(url), measureFrameHeight(url, PAGE_WIDTH, PAGE_MAX_HEIGHT)]);
  } catch {
    throw new ExportError(
      'ページの中身を読み込めなかったため、保存できませんでした。もう一度、「HTML を保存」を押してください',
    );
  }
  const title = view.pages[view.page]?.title ?? view.slug;
  const frame = frameBlock(
    0,
    srcdoc,
    measured ?? PAGE_FALLBACK_HEIGHT,
    followsTheme(source),
    true,
    pageFrameTitle(title),
  );
  const doc = buildPageDocument({
    title,
    generator: `rikai ${VERSION}`,
    csp: HOST_CSP,
    frame,
    source: {
      name: htmlFileName(view.slug, view.page, view.version),
      base64: await readBase64(new Blob([new TextEncoder().encode(source)])),
    },
  });
  const style = doc.createElement('style');
  style.textContent = `${pruneCss(pageRules(), doc)}${EXPORT_CSS}${PAGE_EXPORT_CSS}`;
  doc.head.append(style);
  const html = serialize(doc);
  if (auditPageExport(html).length)
    throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  if (blob.size > MAX_BYTES)
    throw new ExportError(
      `HTML が大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。画像を減らすか、小さくしてください`,
    );
  return { blob, failed: { images: [], frames: [] } };
}

/**
 * 完全な HTML のページ（`source`：いま見ている版の HTML のソース）から、**枠なしの「ページそのもの」**の HTML（Blob）を作る（`exportStandaloneDoc.ts`）。AI が書いた HTML を、そのまま 1 つの文書にして、先頭に CSP の `<meta>`（通信を止める）・
 * （配色への対応を示すページだけ）土台・外観のボタンを足す。**資料の JavaScript は、書き出した文書と同じ文書の中で動く**（隔離した枠の書き出し〔`exportPageHtml`〕と違う）：普通のウェブページとして、全画面・資料自身のレイアウトで開く。
 * 取得も、高さの測りも、ない（サーバーへ読みに行かない）：すぐ終わる。検査が通らない・上限を超える、ときは、`ExportError`（保存しない）。コメント・番号・印は、作られない。
 */
export function exportStandaloneHtml(view: View, source: string): ExportResult {
  const follows = followsTheme(source);
  const doc = buildStandaloneDocument(source, {
    title: view.pages[view.page]?.title ?? view.slug,
    generator: `rikai ${VERSION}`,
    follows,
  });
  const html = serialize(doc);
  if (auditStandaloneExport(html, follows).length)
    throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  if (blob.size > MAX_BYTES)
    throw new ExportError(
      `HTML が大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。画像を減らすか、小さくしてください`,
    );
  return { blob, failed: { images: [], frames: [] } };
}

/** 保存したファイルの大きさの表示（`12.3 MB`・1 MB 未満は `640 KB`） */
export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

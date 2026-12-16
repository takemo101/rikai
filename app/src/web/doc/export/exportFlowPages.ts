// フローの HTML の書き出し（F77）：**カードの子ページ（`cards[].page`）の本文を集めて、書き出せる HTML にする**。書き出す時に、各子ページの**最新の版**を取り（同じオリジンの `GET /api/page`：画面が読むものと同じ。取れた版は、画面の覚え〔TanStack Query〕に入る）、
// Markdown のページの書き出し（`exportPage.ts` の `renderBody`）と**同じ手順・同じ描画・同じ無害化**（`mdToFragment`〔`PURIFY`〕→ 図〔Mermaid・draw.io〕・数式〔KaTeX〕を描く → 画像を `data:` に）で、本文にする。
//
// ## 標準の書き出し（Markdown のページ）との対応
//   同じ：見出し・段落・表・コード・引用・アラート・タスクリスト・Mermaid・draw.io・数式（KaTeX。使う面のフォントだけ `data:`）・画像（`assets/`：`data:` に埋め込む。外への要求 0）。Mermaid・draw.io は、ライトとダークの両方で描いて、OS の設定で出し分ける。
//   **違う（フローの書き出しの決まり）**：
//     - **リンク**：子ページ内の `page:<id>` のリンクは、その `id` が、**フローのカードの `page`** なら、そのカードへ移るリンク（`#card=<カードの id>`）・そうでなければ、リンクにせず、文字だけ。
//       外へのリンク（`http(s)`・`mailto`）も、文字だけ（書き出した文書の `<a href>` は、`#card=` だけ：外へ移る道を、作らない）。
//     - **実行できる枠（html-app）は、入れない**：書き出した文書のスクリプトは、定数の 1 つだけ（枠は、資料のスクリプトを動かす）。代わりの文字（`.img-blocked`）になる（トーストで知らせる）。
//     - **Markdown でないページ**（完全な HTML・フロー）は、本文を入れない：面に、その旨の注記だけ。
//     - 目次・元の Markdown のダウンロード・外観のボタンは、ない。
// ## 上限（黙って切らない）
//   子ページの数（`DOC_PAGES_MAX`：50）・本文の大きさの合計（`DOC_BYTES_MAX`：5 MB）。**超えた分は含めず**、そのページの面に、その旨の注記を入れる（`omitted`）・書き出したあとのトーストで知らせる。カードの順に、詰める。
//   取れない子ページ（通信の失敗）がひとつでもあれば、**書き出さない**（成功に見える代用品を作らない）：`ExportError`。

import type { Flow } from '../../../shared/flow';
import { api, read } from '../../api/client';
import { pageKey } from '../../api/queries';
import { queryClient } from '../../api/queryClient';
import type { View } from '../../lib/view';
import { ExportError } from './exportCommon';
import { DOC_ISLAND, type DocNote, isDocClass, isIslandClass } from './exportFlowClasses';
import { CARD_HASH_PREFIX } from './exportFlowScript';
import type { Failed } from './exportHtml';
import { imageLoader, renderBody } from './exportPage';
import { ASSET_ATTR } from './exportScript';

/** 書き出す子ページの上限：ページ数・本文の大きさの合計（バイト） */
export const DOC_PAGES_MAX = 50;
export const DOC_BYTES_MAX = 5 * 1024 * 1024;

/** 子ページ 1 つぶん：`body`＝書き出せる本文（`.md` の置き場。含めないときは null）・`note`＝含めない理由 */
export interface FlowDocPage {
  /** ページの ID */
  page: string;
  /** ページの題（`pages[page].title`） */
  title: string;
  body: HTMLElement | null;
  note: DocNote | null;
}

export interface FlowPages {
  pages: FlowDocPage[];
  /** 使っている KaTeX のフォントの CSS（面ごとに 1 度だけ） */
  fontCss: string;
  /** 書き出せなかったもの（画像・実行できる枠）。本文では、代わりの文字になっている */
  failed: Failed;
  /** 上限を超えて、含めなかったページの数 */
  omitted: number;
  /** Markdown でないので、含めなかったページの数 */
  skipped: number;
}

const encoder = new TextEncoder();

/** 本文のバイト数（大きさの合計の見積もり：HTML の文字列の UTF-8 の長さ） */
const sizeOf = (el: HTMLElement): number => encoder.encode(el.innerHTML).length;

/** 同じ版は 1 度だけ取る（画面と同じ覚え。版は変わらない：`staleTime: Infinity`）。読めなければ投げる */
function fetchMarkdown(slug: string, page: string, version: number): Promise<string> {
  return queryClient.fetchQuery({
    queryKey: pageKey(slug, page, version),
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const r = await read<{ markdown: string } | { kind: 'html'; html: string }>(
        await api.api.page[':slug'][':page'][':v'].$get({ param: { slug, page, v: String(version) } }),
      );
      if (!('markdown' in r)) throw new Error('Markdown のページではありません');
      return r.markdown;
    },
  });
}

/** `page:<id>` のリンクを、フローのカードへのリンクにする（`prepare`：`finishBody` の前）。カードのない行き先は、そのまま残す（`finishBody` が、文字にする） */
function linkCards(body: HTMLElement, cardOf: ReadonlyMap<string, string>): void {
  for (const a of body.querySelectorAll<HTMLAnchorElement>('a[data-page]')) {
    const card = cardOf.get(a.dataset.page ?? '');
    if (card === undefined) continue;
    for (const name of a.getAttributeNames()) a.removeAttribute(name);
    a.className = 'rk-cardlink';
    a.setAttribute('href', `${CARD_HASH_PREFIX}${card}`);
  }
}

/** 本文に入れない要素（文字にする）：画面の本文の無害化は通るが、この文書の検査が許さないもの（動画・音声・地図）。標準の書き出しは、そのまま入れる */
const REPLACED = 'video, audio, source, track, picture, canvas, map, area';
const IMG_DATA = /^data:image\/(?!svg)[a-z0-9.+-]+;base64,[A-Za-z0-9+/]*={0,2}$/i;

/**
 * 仕上げた本文の、書き出し向けの後始末（検査 `auditFlowExport` が通るように、**書き出す側で、先に、文字にする・落とす**：検査は、緩めない）：
 *  - `#card=` 以外のリンクは、文字にする（外へ移る道を、作らない）。
 *  - 動画・音声・地図（`REPLACED`）は、中の文字だけにする。`data:` でない画像・SVG の画像（`data:image/svg…`：「画像を新しいタブで開く」で、単独の文書として開き得る）・base64 でない `data:` の画像は、代わりの文字（`.img-blocked`）にする（`failed.images` に数える）。
 *  - `class` は、許可表（`isDocClass`）の語だけ残す（図・数式の中身は、文書の部品の名前〔`isIslandClass`〕だけ落とす）：AI が、文書の部品・画面の CSS のクラスを付けて、文書全体を覆う偽の面・見えない文字を作る道を、断つ。
 *  - `id`・`name` は、図・数式の中以外から外す（文書の部品の `id` に、重ならない）。図・数式の中（Mermaid・draw.io・KaTeX）は、内部の参照（`url(#…)`・`<use href="#…">`）が、`id` に頼るので、そのまま。
 */
function tidy(body: HTMLElement, failed: Failed): void {
  for (const a of body.querySelectorAll('a')) {
    if (a.classList.contains('rk-cardlink') && a.getAttribute('href')?.startsWith(CARD_HASH_PREFIX)) continue;
    a.replaceWith(...a.childNodes);
  }
  for (const el of body.querySelectorAll(REPLACED)) el.replaceWith(...el.childNodes);
  for (const img of body.querySelectorAll('img')) {
    if (IMG_DATA.test(img.getAttribute('src') ?? '')) continue;
    const alt = img.getAttribute('alt')?.trim() || '画像';
    const name = alt.length > 40 ? `${alt.slice(0, 40)}…` : alt;
    failed.images.push(name);
    const note = body.ownerDocument.createElement('span');
    note.className = 'img-blocked';
    note.textContent = `（画像を書き出せませんでした：${name}）`;
    img.replaceWith(note);
  }
  for (const img of body.querySelectorAll(`img[${ASSET_ATTR}]`)) img.removeAttribute(ASSET_ATTR); // zip の名前の印：この文書には、ダウンロードがない
  for (const el of body.querySelectorAll('[class]')) {
    const inside = !!el.parentElement?.closest(DOC_ISLAND);
    const inFmt = !!el.closest('.fmt');
    const keep = (el.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter((t) => t && (inside ? isIslandClass(t) : isDocClass(t, inFmt)));
    if (keep.length) el.setAttribute('class', keep.join(' '));
    else el.removeAttribute('class');
  }
  for (const el of body.querySelectorAll('[id], [name]')) {
    if (el.closest(DOC_ISLAND)) continue;
    el.removeAttribute('id');
    el.removeAttribute('name');
  }
}

/** `@font-face` の塊ごとに、同じものは 1 つにまとめる（子ページごとの、同じフォントを、重ねない） */
function mergeFonts(parts: readonly string[]): string {
  const seen = new Set<string>();
  for (const css of parts) for (const face of css.split('@font-face').slice(1)) seen.add(`@font-face${face}`);
  return [...seen].join('');
}

/**
 * フローのカードの子ページを、書き出せる本文にする。`view`：いま見ているトピック（`pages` に、ページの題・種類・最新の版の数がある）。
 * 子ページは、**カードに現れる順**・同じページを指すカードが複数あっても、1 つ
 */
export async function collectFlowPages(view: Pick<View, 'slug' | 'pages'>, flow: Flow): Promise<FlowPages> {
  const cardOf = new Map<string, string>(); // ページの ID → それを子ページに持つ、最初のカードの id
  for (const c of flow.cards) if (c.page && view.pages[c.page] && !cardOf.has(c.page)) cardOf.set(c.page, c.id);
  const order = [...cardOf.keys()];

  const result: FlowPages = { pages: [], fontCss: '', failed: { images: [], frames: [] }, omitted: 0, skipped: 0 };
  const fonts: string[] = [];
  const imageData = imageLoader();
  let total = 0;
  let full = false;
  for (const [i, page] of order.entries()) {
    const info = view.pages[page];
    if (!info) continue;
    const entry: FlowDocPage = { page, title: info.title, body: null, note: null };
    result.pages.push(entry);
    if ((info.kind ?? 'md') !== 'md') {
      entry.note = 'notmd';
      result.skipped++;
      continue;
    }
    if (i >= DOC_PAGES_MAX || full) {
      entry.note = 'omitted';
      result.omitted++;
      continue;
    }
    let markdown: string;
    try {
      markdown = await fetchMarkdown(view.slug, page, info.versions);
    } catch (e) {
      throw new ExportError(
        '子ページを取得できなかったため、HTML を保存できませんでした。通信を確かめて、もう一度、「HTML を保存」を押してください',
        { cause: e },
      );
    }
    const rendered = await renderBody(
      view.slug,
      markdown,
      {
        imageData,
        frame: async () => {
          throw new Error('フローの書き出しには、実行できる枠を入れません');
        },
      },
      (b) => linkCards(b, cardOf),
    );
    tidy(rendered.body, rendered.failed);
    const size = sizeOf(rendered.body);
    if (total + size > DOC_BYTES_MAX) {
      full = true; // これ以降は、詰めない（カードの順に、前から詰める）
      entry.note = 'omitted';
      result.omitted++;
      continue;
    }
    total += size;
    entry.body = rendered.body;
    fonts.push(rendered.fontCss);
    result.failed.images.push(...rendered.failed.images);
    result.failed.frames.push(...rendered.failed.frames);
  }
  result.fontCss = mergeFonts(fonts);
  return result;
}

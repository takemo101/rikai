// 「HTML を保存」（フローのページ：F77）：いま見ている版のフローを、**アプリの画面と同じ操作で見られる、動く 1 枚の HTML**にする：ホイール＝移動・Ctrl／⌘＋ホイール＝拡大縮小・カードを押すと選べて、もう一度押すと詳細（子ページの Markdown）がモーダルで開き、左のカード一覧（矢印キー）からも選べて、ライト／ダークを選べる。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない：子ページは、画面が読むものと同じ `GET /api/page`）。
// 配置は、**画面と同じ関数**（`flow/layout.ts` の `layoutFlow`：純粋。フローを開いたときと同じ動的 import の部品）で求める：カード・線・線の札の位置・線の形は、画面と同じ（位置の原点だけ違う）。カード・線・札のクラス名は、画面と同じ（`flow/flow.css` が、そのまま効く）。
// 文書の組み立ては `exportFlowDom.ts`・文書の決まりごと（CSP・CSS）は `exportFlowStyle.ts`・子ページの許可の表は `exportFlowClasses.ts`・**スクリプトは、固定の定数 1 つ**（`exportFlowScript.ts`：AI の文字を含まない）・子ページ（Markdown → HTML）は `exportFlowPages.ts`・検査は `auditFlowExport.ts`。
// CSP は、そのスクリプトの SHA-256 だけに、実行を許す。子ページは、DOM として入れる（`<script>` のデータの島は、使わない）。含めないもの：コメント・印・選択・リンク（`#card=<id>` 以外）。
// 検査（`auditFlowExport`）を通らない・子ページを取れない・上限を超えるものは、`ExportError`（保存しない）。
import { type Flow, readFlow } from '../../../shared/flow';
import type { FlowLayout } from '../../flow/laid';
import type { View } from '../../lib/view';
import { auditFlowExport, docPagesOf, type FlowDocMeta } from './auditFlowExport';
import { assertExportable, ExportError, serialize } from './exportCommon';
import { pageRules, pruneCss } from './exportCss';
import { buildFlowDocument, type FlowExportInfo } from './exportFlowDom';
import { collectFlowPages, type FlowDocPage } from './exportFlowPages';
import { FLOW_SCREEN_STYLE_ID } from './exportFlowStyle';

/** 検査に渡す、子ページの一覧（ページの ID・題・本文を入れたか／入れない理由） */
export const docMetaOf = (pages: readonly FlowDocPage[]): FlowDocMeta[] =>
  pages.map((p) => ({ page: p.page, title: p.title, note: p.body ? null : (p.note ?? 'omitted') }));

/**
 * 書き出す文書の文字列と、その検査の結果（空なら安全）：文書を作る → 画面から取った規則を差し込む → 文字列にする → 検査。**書き出し（`exportFlowHtml`）と試験が、同じこの 1 つの経路を通る**。
 * `screenCssOf`：文書の要素に当たる、画面の規則（トークン・本文・フォント）を返す。なければ、空（試験）
 */
export function assembleFlowDoc(
  flow: Flow,
  layout: FlowLayout,
  info: FlowExportInfo,
  pages: readonly FlowDocPage[] = [],
  screenCssOf?: (doc: Document) => string,
): { html: string; problems: string[] } {
  const doc = buildFlowDocument(flow, layout, info, pages);
  const screen = doc.getElementById(FLOW_SCREEN_STYLE_ID);
  if (screen && screenCssOf) screen.textContent = screenCssOf(doc);
  const html = serialize(doc);
  return { html, problems: auditFlowExport(html, flow, info, docMetaOf(pages)) };
}

export interface FlowExportResult {
  blob: Blob;
  /** 子ページ：本文を入れた数・上限を超えて入れなかった数・Markdown でないので入れなかった数 */
  docs: { included: number; omitted: number; skipped: number };
  /** 書き出せなかったもの（画像・実行できる枠）。本文では、代わりの文字になっている */
  failed: string[];
}

/**
 * 保存した原本の文字（`source`：`usePage` が返す。`serializeFlow` と同じ）から、書き出す。配置は、フローを開いたときと同じ部品（動的 import：開いていれば、読み込み済み）。
 * `view`：いま見ているトピック（子ページの題・種類・最新の版）。子ページは、最新の版を取って、描く。
 * 読めない（壊れている）・子ページを取れない・描画が終わらない・検査に通らない・大きすぎる、ときは、`ExportError`（保存しない）
 */
export async function exportFlowHtml(
  source: string,
  info: FlowExportInfo,
  view: Pick<View, 'slug' | 'pages'>,
): Promise<FlowExportResult> {
  const flow = readFlow(source);
  if (!flow) throw new ExportError('フローの版のファイルを読めないため（壊れています）、HTML を保存できません');
  // 動的 import：配置のライブラリ（dagre）を含む部品は、フローを開く・書き出すときだけ読む（画面と同じ chunk）
  const { layoutFlow } = await import('../../flow/layout');
  const pages = await collectFlowPages(view, flow);
  // 画面に読み込んだ CSS から、この文書の要素に当たる規則だけを取る（トークン・本文・フォント：画面の CSS を、手で写さない）
  const { html: out, problems } = assembleFlowDoc(
    flow,
    layoutFlow(flow),
    info,
    pages.pages,
    (doc) => `${pruneCss(pageRules(), doc)}${pages.fontCss}`,
  );
  // 子ページの本文が原因なら、どの子ページかを知らせる（ページの ID：資料の中身ではない）。ほかは、一般の文言（`assertExportable`）
  const bad = docPagesOf(problems);
  if (bad.length)
    throw new ExportError(
      `子ページ ${bad.slice(0, 5).join('・')}${bad.length > 5 ? ' ほか' : ''} の本文が、書き出しの安全の検査に通らなかったため、保存できませんでした。そのページの本文を、確かめてください`,
    );
  assertExportable(out, problems);
  return {
    blob: new Blob([out], { type: 'text/html;charset=utf-8' }),
    docs: {
      included: pages.pages.filter((p) => p.body).length,
      omitted: pages.omitted,
      skipped: pages.skipped,
    },
    failed: [...pages.failed.images, ...pages.failed.frames],
  };
}

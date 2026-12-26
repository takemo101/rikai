// 「HTML を保存」（ボードのページ：F80）：いま見ている版のボードを、**アプリの画面と同じ見え方・同じ操作で見られる、動く 1 枚の HTML**にする：グリッド・ストリップ・フォーカス（読むだけ）・左のフレーム一覧（矢印キー）・
// 拡大縮小と移動（ホイール＝移動・Ctrl／⌘＋ホイール＝拡大縮小・ドラッグ・ダブルクリック・ボタン）・← →（前・次のフレーム）・Esc（ひとつ前の view へ）・ライト／ダーク（アイコン 1 つ）。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない：画像は、画面が読むものと同じ `GET /asset/…`）。
// 文書の組み立ては `exportBoardDom.ts`・文書の決まりごと（CSP・CSS・画像の `<style>`）は `exportBoardStyle.ts`・**スクリプトは、固定の定数 1 つ**（`exportBoardScript.ts`：AI の文字を含まない）・検査は `auditBoardExport.ts`。
// CSP は、そのスクリプトの SHA-256 だけに、実行を許す。**含めないもの**：コメント・印・書き込み・比較（view）・前の画像（`asset.hist`）。画像は、`data:` で入れる（外への要求は 0）。
// 検査（`auditBoardExport`）を通らない・画像の合計が上限（`BOARD_EXPORT_BYTES_MAX`）を超える・原本が壊れているときは、`ExportError`（保存しない）。読み込めなかった画像（消された・まだ置かれていない）は、画面と同じ「画像がありません」の札にして、保存する（トーストで知らせる）。

import { type Board, readBoard } from '../../../shared/board';
import type { BoardSlot } from '../../../shared/boardMedia';
import { frameGrab } from '../../board/video/frameGrab';
import { type PageStates, pageStates } from '../../board/video/frameStates';
import { assetSrcOfRef } from '../../lib/assetUrl';
import { readBase64 } from '../../lib/image';
import type { View } from '../../lib/view';
import { auditBoardExport } from './auditBoardExport';
import { BOARD_BROKEN, BOARD_EXPORT_BYTES_MAX, boardTooLarge, lostFrame } from './boardExportText';
import { buildBoardDocument, embedPlan, slotsShown } from './exportBoardDom';
import {
  BOARD_SCREEN_STYLE_ID,
  type EmbeddedImage,
  type ImageKind,
  imagesCss,
  sniffImageKind,
} from './exportBoardStyle';
import type { ExportInfo } from './exportChrome';
import { checkedBlob, ExportError, FETCH_TIMEOUT_MS, serialize } from './exportCommon';
import { pageRules, pruneCss } from './exportCss';

/** 読んだ画像：形式（先頭のバイトで決めたもの）・中身（base64） */
export interface LoadedImage {
  kind: ImageKind;
  b64: string;
}

/** HTML の、画像以外の部分の大きさの見積もり（バイト）：骨組み・CSS・スクリプト・フレームごとの要素（100 フレーム）。上限の判定に足す */
const OVERHEAD_BYTES = 2 * 1024 * 1024;
/** 同時に読む画像の数（大きな画像を、一度に、メモリに持たない） */
const CONCURRENCY = 4;
/** 動画のフレームの静止画の、長い辺の上限（px） */
const STILL_SIDE = 1280;
/** 先頭から読むバイト数（形式の判定：WebP の 12 バイトまで） */
const HEAD_BYTES = 12;

/**
 * 書き出す文書の文字列と、その検査の結果（空なら安全）：画像を入れる計画を立てる → 文書を作る → 画面から取った規則を差し込む → 文字列にする → 検査。**書き出し（`exportBoardHtml`）と試験が、同じこの 1 つの経路を通る**。
 * `images`：読めた画像（名前 → 形式・中身）。ないもの（読めなかった・まだない）は、札になる。`screenCssOf`：文書の要素に当たる、画面の規則（トークン・本文の枠・共通の部品）を返す。なければ、空（試験）
 */
export function assembleBoardDoc(
  board: Board,
  info: ExportInfo,
  images: ReadonlyMap<string, LoadedImage>,
  screenCssOf?: (doc: Document) => string,
  states?: PageStates,
): { html: string; problems: string[]; lost: number[] } {
  const slots = slotsShown(board, states);
  const present = slots.map((s) => images.has(s.name));
  const ks = embedPlan(board, present, states);
  const embedded = new Map<number, EmbeddedImage>();
  slots.forEach((s, i) => {
    const k = ks[i];
    const img = images.get(s.name);
    if (k != null && img && !embedded.has(k)) embedded.set(k, { k, ...img });
  });
  const doc = buildBoardDocument(board, info, { ks, css: imagesCss([...embedded.values()]) }, states);
  const screen = doc.getElementById(BOARD_SCREEN_STYLE_ID);
  if (screen && screenCssOf) screen.textContent = screenCssOf(doc);
  const html = serialize(doc);
  const lost = present.flatMap((p, i) => (p ? [] : [i + 1]));
  return { html, problems: auditBoardExport(html, board, info, states), lost };
}

/**
 * 画像 1 つ（`name`：`assets/` の下の名前）を、同じオリジンから読む。読めない・形式が違う（SVG・不明）は null。
 * 動画の素材は、**中身を入れず**、中央のコマを JPEG にして返す（画面の縮小図と同じコマ。素材の情報がなければ null）
 */
async function loadImage(slug: string, name: string, slot: BoardSlot): Promise<LoadedImage | null> {
  try {
    if (slot.kind === 'video') {
      const { fps, frames } = slot.asset ?? {};
      if (!fps || !frames) return null;
      const { url } = await frameGrab(slug, name, Math.floor(frames / 2), fps, STILL_SIDE);
      return { kind: 'jpeg', b64: url.slice(url.indexOf(',') + 1) };
    }
    const r = await fetch(assetSrcOfRef(slug, name), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!r.ok) return null;
    const blob = await r.blob();
    const kind = sniffImageKind(new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer()));
    if (!kind) return null; // SVG・不明な形式は、入れない（サーバーも、ボードの画像として、受け付けない）
    return { kind, b64: await readBase64(blob) };
  } catch {
    return null;
  }
}

/**
 * ボードの画像を、すべて読む（名前ごとに 1 回・同時に `CONCURRENCY` まで）。**base64 の大きさの合計が、上限を超えたら、`ExportError`**（黙って、一部を落とさない）。読めなかった名前は、入らない
 */
export async function loadBoardImages(
  slug: string,
  board: Board,
  load: (slug: string, name: string, slot: BoardSlot) => Promise<LoadedImage | null> = loadImage,
  states?: PageStates,
): Promise<Map<string, LoadedImage>> {
  const slots = new Map(slotsShown(board, states).map((s) => [s.name, s]));
  const names = [...slots.keys()];
  const out = new Map<string, LoadedImage>();
  let bytes = OVERHEAD_BYTES;
  let next = 0;
  let stop = false; // 上限を超えたら、残りの画像を、もう読まない
  const worker = async (): Promise<void> => {
    for (let i = next++; i < names.length && !stop; i = next++) {
      const name = names[i] as string;
      const img = await load(slug, name, slots.get(name) as BoardSlot);
      if (!img) continue;
      bytes += img.b64.length;
      if (bytes > BOARD_EXPORT_BYTES_MAX) {
        stop = true;
        throw new ExportError(boardTooLarge());
      }
      out.set(name, img);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, names.length) }, worker));
  return out;
}

export interface BoardExportResult {
  blob: Blob;
  /** 画像を入れられなかったフレーム（「フレーム n」）。本文では、画面と同じ「画像がありません」の札になっている */
  failed: string[];
}

/**
 * 保存した原本の文字（`source`：`usePage` が返す。`serializeBoard` と同じ）から、書き出す。画像は、画面と同じ `/asset/…` から読む。
 * `view.slug`：いま見ているトピック。読めない（壊れている）・画像の合計が大きすぎる・検査に通らない、ときは、`ExportError`（保存しない）
 */
export async function exportBoardHtml(
  source: string,
  info: ExportInfo,
  view: Pick<View, 'slug' | 'page' | 'topic'>,
): Promise<BoardExportResult> {
  const board = readBoard(source);
  if (!board) throw new ExportError(BOARD_BROKEN);
  const states = pageStates(view.topic.frames, view.page); // 画面と同じ素材（選んだテイク・採用した版）を書き出す
  const images = await loadBoardImages(view.slug, board, undefined, states);
  // 画面に読み込んだ CSS から、この文書の要素に当たる規則だけを取る（トークン・本文の枠・共通の部品：画面の CSS を、手で写さない）
  const { html, problems, lost } = assembleBoardDoc(board, info, images, (doc) => pruneCss(pageRules(), doc), states);
  // 画像を入れるので、上限は、標準の書き出し（`MAX_BYTES`）と別
  const blob = checkedBlob(html, problems, { bytes: BOARD_EXPORT_BYTES_MAX, tooLarge: boardTooLarge });
  return { blob, failed: lost.map(lostFrame) };
}

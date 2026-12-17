// ボード（F78）の、画像のファイルの検査と、サーバーが付ける `asset`（画像の大きさ・中身のハッシュ・画像の版 `rev`・前の画像 `hist`）：`deriveBoard`。
// `shared/board.ts` の `normBoard`（純粋：名前の規則だけ）の次に、**ファイルに触れる検査**をここで行う：`apply` が、ロックの下で、書く前に、すべて検査する（誤りは `errs` に集める）。
// 画像は `assets/` の直下の、ラスタ画像だけ。**先頭のバイトで形式を決め**（SVG は、スクリプトを持てるので、受けない）・拡張子と合わなければ断る・1 枚 10MB・1 ボード 400MB・長い辺 6000px・2400 万画素。
// **同じ名前の画像の中身は、変えない**：印の付け先の鍵が、画像の名前だから。前の版と、同じ名前で `sha` が違えば、断る（新しい名前で出す。`id` は同じまま）。
// **`new --board` は、画像がまだなくてよい**：呼ぶ側（`store.newTopic`）は、`deriveBoard` を呼ばず、名前の規則（`normBoard`）だけを検査する（`asset` は、付かない）。`apply` は、いつも、すべて検査する。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BOARD_HIST_MAX,
  BOARD_IMAGE_MAX_BYTES,
  BOARD_IMAGE_MAX_PIXELS,
  BOARD_IMAGE_MAX_SIDE,
  BOARD_IMAGE_TOTAL_MAX_BYTES,
  BOARD_JSON_MAX,
  type Board,
  type BoardAsset,
  type BoardFrame,
  imageExtKind,
  serializeBoard,
  shownName,
} from '../shared/board';
import { byteLength } from '../shared/frame-check';
import { sniffImageExt } from './image';
import { imageSize } from './imageSize';

/** 1 つの画像ファイルから求めた、`asset` の元（大きさ・ハッシュ・実際の形式） */
interface ImageInfo {
  w: number;
  h: number;
  sha: string;
  kind: 'png' | 'jpg' | 'gif' | 'webp';
}

/**
 * 画像の検査の結果を、プロセスの中で覚える：鍵は、実体のパス・大きさ・更新時刻・状態の変更時刻（`ctime`：`utimes` で偽装できない）・inode（同じ画像を、続けて `apply` するとき、ハッシュを計算し直さない）。
 * 読んだ結果だけで、ファイルの中身は持たない。数が増えすぎたら、全部捨てる
 */
const cache = new Map<string, ImageInfo | string>();
const CACHE_MAX = 512;
const HASH_LEN = 16;

/** 画像 1 つを検査して、`asset` の元を返す。断る理由は、文字（呼ぶ側が、位置を付けて `errs` に積む） */
function inspect(file: string, st: fs.Stats): ImageInfo | string {
  const key = `${file}\0${st.size}\0${st.mtimeMs}\0${st.ctimeMs}\0${st.ino}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const res = inspectUncached(file, st);
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, res);
  return res;
}

function inspectUncached(file: string, st: fs.Stats): ImageInfo | string {
  if (st.size > BOARD_IMAGE_MAX_BYTES) return `${BOARD_IMAGE_MAX_BYTES / 1024 / 1024}MB を超えています`;
  let buf: Buffer;
  try {
    buf = fs.readFileSync(file); // `file` は、呼ぶ側が、`lstat` で、ふつうのファイルと確かめたもの
  } catch {
    return '読み込めません';
  }
  if (buf.length > BOARD_IMAGE_MAX_BYTES) return `${BOARD_IMAGE_MAX_BYTES / 1024 / 1024}MB を超えています`;
  const kind = sniffImageExt(buf);
  if (!kind) return '画像の形式が読めません（png・jpeg・gif・webp だけ。SVG は使えません）';
  const size = imageSize(buf);
  if (!size) return '画像の大きさを読めません';
  if (Math.max(size.w, size.h) > BOARD_IMAGE_MAX_SIDE || size.w * size.h > BOARD_IMAGE_MAX_PIXELS)
    return `画像が大きすぎます（長い辺 ${BOARD_IMAGE_MAX_SIDE}px・${BOARD_IMAGE_MAX_PIXELS / 10_000} 万画素まで。${size.w}×${size.h}）`;
  return { ...size, sha: crypto.createHash('sha256').update(buf).digest('hex').slice(0, HASH_LEN), kind };
}

/**
 * ボード（`normBoard` を通ったもの）の画像を検査して、サーバーが付ける `asset` を付けた、新しいボードを返す。誤りは、すべて `errs` に積む（位置：`<w>.frames[i].image`）。誤りがあれば null。
 * `prev`：前の版のボード（なければ null）：同じ `id` のフレームと、`sha` を比べて、`rev`・`hist` を決める（`rev`：中身が同じなら前の `rev`・違えば ＋1・前に `asset` がなければ 1。`hist`：`rev` が上がるとき、前の画像を先頭に足す・最大 8）。
 * 前の版の、どのフレーム・`hist` の画像の名前とも、**同じ名前で、中身が違う**画像は、断る。`assetsDir`：トピックの `assets/`
 * `missingOk`（`new`）：画像が**まだない**ことは許す（`asset` を付けずに通す）。**ある画像は、`apply` と同じ検査**（形式・大きさ・拡張子との一致。不正なら誤り）をして、`asset` を付ける
 */
export function deriveBoard(
  board: Board,
  prev: Board | null,
  assetsDir: string,
  w: string,
  errs: string[],
  missingOk = false,
): Board | null {
  const before = errs.length;
  const where = (i: number) => `${w}.frames[${i}].image`;
  // 実体：ふつうのファイル（シンボリックリンク・ディレクトリは断る）。名前は、区切りを含まない（`boardImageName`）ので、`assets/` の直下の 1 つの部品：`lstat` が、リンクを辿らずに見る
  const found = new Map<string, { file: string; st: fs.Stats }>();
  let total = 0;
  board.frames.forEach((f, i) => {
    if (found.has(f.image)) return;
    const file = path.join(assetsDir, f.image);
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(file);
    } catch {
      // ない
    }
    if (!st) {
      if (!missingOk) errs.push(`${where(i)}: assets/${shownName(f.image)} がありません`);
      return;
    }
    if (!st.isFile()) {
      errs.push(
        `${where(i)}: assets/${shownName(f.image)} は、ふつうのファイルではありません（シンボリックリンク・フォルダは使えません）`,
      );
      return;
    }
    found.set(f.image, { file, st });
    total += st.size;
  });
  if (total > BOARD_IMAGE_TOTAL_MAX_BYTES) {
    errs.push(`${w}.frames: 画像の合計が大きすぎます（${BOARD_IMAGE_TOTAL_MAX_BYTES / 1024 / 1024}MB まで）`);
    return null;
  }

  // 前の版で、使っていた画像の名前と中身（現在の画像と、`hist`）：同じ名前で、中身が変わるのを断る
  const known = new Map<string, string>();
  for (const f of prev?.frames ?? []) {
    if (f.asset) known.set(f.image, f.asset.sha);
    for (const h of f.asset?.hist ?? []) if (!known.has(h.image)) known.set(h.image, h.sha);
  }
  const prevById = new Map((prev?.frames ?? []).map((f) => [f.id, f] as const));

  const frames: BoardFrame[] = [];
  board.frames.forEach((f, i) => {
    const hit = found.get(f.image);
    if (!hit) {
      frames.push(f); // 上で、誤りを積んだ（`missingOk` では、まだない画像：`asset` なし）
      return;
    }
    const info = inspect(hit.file, hit.st);
    if (typeof info === 'string') {
      errs.push(`${where(i)}: ${info}（${shownName(f.image)}）`);
      frames.push(f);
      return;
    }
    if (info.kind !== imageExtKind(f.image)) {
      errs.push(`${where(i)}: 画像の形式が、拡張子と合いません（${shownName(f.image)}）`);
      frames.push(f);
      return;
    }
    const was = known.get(f.image);
    if (was !== undefined && was !== info.sha) {
      errs.push(
        `${where(i)}: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（${shownName(f.image)}）`,
      );
      frames.push(f);
      return;
    }
    const old = prevById.get(f.id)?.asset;
    let rev = 1;
    let hist: BoardAsset['hist'] = [];
    if (old) {
      if (old.sha === info.sha) {
        rev = old.rev;
        hist = old.hist;
      } else {
        rev = old.rev + 1;
        const prevFrame = prevById.get(f.id) as BoardFrame; // `old` は、このフレームの `asset`
        hist = [{ image: prevFrame.image, w: old.w, h: old.h, sha: old.sha, rev: old.rev }, ...old.hist].slice(
          0,
          BOARD_HIST_MAX,
        );
      }
    }
    if (rev > 9999) errs.push(`${where(i)}: 画像の版が上限（9999）を超えます`);
    frames.push({ ...f, asset: { w: info.w, h: info.h, sha: info.sha, rev, hist } });
  });
  if (errs.length > before) return null;
  const out: Board = { aspect: board.aspect, frames };
  if (byteLength(serializeBoard(out)) > BOARD_JSON_MAX) {
    errs.push(`${w} が大きすぎます（保存する形で ${BOARD_JSON_MAX / 1024}KB まで）`);
    return null;
  }
  return out;
}

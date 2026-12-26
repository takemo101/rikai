// ボード（F78）の、素材（画像・動画・音楽）のファイルの検査と、サーバーが付ける `asset`（大きさ・中身のハッシュ・素材の版 `rev`・前の素材 `hist`。動画は `fps`・`frames` も）：`deriveBoard`。
// `shared/board.ts` の `normBoard`（純粋：名前の規則だけ）の次に、**ファイルに触れる検査**をここで行う：`apply` が、ロックの下で、書く前に、すべて検査する（誤りは `errs` に集める）。
// 素材は `assets/` の直下の、ふつうのファイルだけ。**先頭のバイトで形式を決め**、拡張子と合わなければ断る。
// 画像：ラスタ画像だけ（SVG は、スクリプトを持てるので、受けない）・1 枚 10MB・1 ボード 400MB・長い辺 6000px・2400 万画素。
// 動画（F82）：`mp4.ts` が受ける H.264 の MP4／MOV・1 本 200MB・1 ボード 1GB。**全体をメモリに読まない**（`moov` だけを読み、ハッシュは 1MiB ずつ）。音楽：mp3・m4a・wav・30MB。`asset` は付けない。
// **同じ名前の素材の中身は、変えない**：印の付け先の鍵が、素材の名前だから。このトピックのボードのページの、これまでのすべての版で使った名前と、同じ名前で `sha` が違えば、断る（新しい名前で出す。`id` は同じまま）。
// **`new --board` は、素材がまだなくてよい**：呼ぶ側（`store.newTopic`）は、`missingOk` で呼ぶ（ない素材は、`asset` が付かない。ある素材は、`apply` と同じに検査する）。`apply` は、いつも、すべて検査する。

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
  BOARD_MUSIC_MAX_BYTES,
  BOARD_VIDEO_MAX_BYTES,
  BOARD_VIDEO_TOTAL_MAX_BYTES,
  type Board,
  type BoardAsset,
  type BoardFrame,
  imageExtKind,
  serializeBoard,
  shownName,
} from '../shared/board';
import { type BoardSlot, slotsOf } from '../shared/boardMedia';
import { byteLength } from '../shared/frame-check';
import { sniffImage } from '../shared/image';
import { imageSize } from './imageSize';
import { parseMp4 } from './mp4';

/** 1 つの素材ファイルから求めた、`asset` の元（大きさ・ハッシュ。動画は `fps`・`frames` も） */
type MediaInfo = Pick<BoardAsset, 'w' | 'h' | 'sha' | 'fps' | 'frames'>;

interface Found {
  file: string;
  st: fs.Stats;
}

const HASH_LEN = 16;
const HASH_CHUNK_BYTES = 1024 * 1024;
const VIDEO_FIX =
  '直し方：ffmpeg -i in -c:v libx264 -pix_fmt yuv420p -r 24 -fps_mode cfr -c:a aac -movflags +faststart out.mp4';

const tooBig = (max: number): string => `${max / 1024 / 1024}MB を超えています`;

/** 画像 1 つを検査して、`asset` の元を返す。断る理由は、文字（呼ぶ側が、位置を付けて `errs` に積む）。呼ぶのは `rikai apply`／`rikai new` の 1 回きりのプロセスだけなので、結果は（1 回の呼び出しを超えては）覚えない */
function inspectImage(name: string, { file, st }: Found): MediaInfo | string {
  if (st.size > BOARD_IMAGE_MAX_BYTES) return tooBig(BOARD_IMAGE_MAX_BYTES);
  let buf: Buffer;
  try {
    buf = fs.readFileSync(file); // `file` は、呼ぶ側が、`lstat` で、ふつうのファイルと確かめたもの
  } catch {
    return '読み込めません';
  }
  if (buf.length > BOARD_IMAGE_MAX_BYTES) return tooBig(BOARD_IMAGE_MAX_BYTES);
  const kind = sniffImage(buf);
  if (!kind) return '画像の形式が読めません（png・jpeg・gif・webp だけ。SVG は使えません）';
  const size = imageSize(buf, kind);
  if (!size) return '画像の大きさを読めません';
  if (Math.max(size.w, size.h) > BOARD_IMAGE_MAX_SIDE || size.w * size.h > BOARD_IMAGE_MAX_PIXELS)
    return `画像が大きすぎます（長い辺 ${BOARD_IMAGE_MAX_SIDE}px・${BOARD_IMAGE_MAX_PIXELS / 10_000} 万画素まで。${size.w}×${size.h}）`;
  if (kind !== imageExtKind(name)) return '画像の形式が、拡張子と合いません';
  return { ...size, sha: crypto.createHash('sha256').update(buf).digest('hex').slice(0, HASH_LEN) };
}

/** 開いてあるファイル全体の SHA-256 の先頭（1MiB ずつ読む） */
function hashOf(fd: number): string {
  const hash = crypto.createHash('sha256');
  const chunk = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  for (let pos = 0; ; ) {
    const got = fs.readSync(fd, chunk, 0, chunk.length, pos);
    if (got === 0) return hash.digest('hex').slice(0, HASH_LEN);
    hash.update(chunk.subarray(0, got));
    pos += got;
  }
}

/** ファイルを開いて `read` に渡す（開けない・読めないは、理由の文） */
function withFile<T>(file: string, read: (fd: number) => T): T | string {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      return read(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '読み込めません';
  }
}

/** 先頭の 12 バイト（短いファイルは、残りが 0） */
function headOf(fd: number): Buffer {
  const head = Buffer.alloc(12);
  fs.readSync(fd, head, 0, head.length, 0);
  return head;
}

const isFtyp = (head: Buffer): boolean => head.toString('latin1', 4, 8) === 'ftyp';

/** 動画 1 本を検査する。大きさの上限は、開く前に見る */
function inspectVideo({ file, st }: Found): MediaInfo | string {
  if (st.size > BOARD_VIDEO_MAX_BYTES) return tooBig(BOARD_VIDEO_MAX_BYTES);
  return withFile(file, (fd) => {
    if (!isFtyp(headOf(fd))) return `MP4／MOV ではありません。${VIDEO_FIX}`;
    const info = parseMp4(fd, st.size);
    return typeof info === 'string' ? `${info}。${VIDEO_FIX}` : { ...info, sha: hashOf(fd) };
  });
}

/** 音楽の先頭のバイトが、拡張子の形式か（mp3：ID3 か MPEG の同期。同じ 0xFF で始まる ADTS の AAC は、layer の 2 ビットが 0） */
const MUSIC_HEADS: Record<string, (head: Buffer) => boolean> = {
  mp3: (h) =>
    h.toString('latin1', 0, 3) === 'ID3' ||
    (h[0] === 0xff && ((h[1] as number) & 0xe0) === 0xe0 && ((h[1] as number) & 0x06) !== 0),
  m4a: isFtyp,
  wav: (h) => h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WAVE',
};

/** 音楽を検査する（大きさと、先頭のバイトと拡張子の一致。中身は読まない）。断る理由があれば、その文 */
function musicError(name: string, { file, st }: Found): string | null {
  if (st.size > BOARD_MUSIC_MAX_BYTES) return tooBig(BOARD_MUSIC_MAX_BYTES);
  const matches = MUSIC_HEADS[name.slice(name.lastIndexOf('.') + 1).toLowerCase()];
  const ok = withFile(file, (fd) => matches?.(headOf(fd)) === true);
  if (typeof ok === 'string') return ok;
  return ok ? null : '音楽の形式が読めないか、拡張子と合いません（mp3・m4a・wav）';
}

/**
 * 素材 1 枠の `rev`・`hist`。`prev`：前の版の、同じ `id` のフレームの枠。
 * 同じ中身の素材（同じ名前の素材、または同じ枠で `sha` が同じ）があれば引き継ぐ → 同じ枠（テイクの `id`。テイクでなければ 1 つ）があれば `rev`＋1 で、前の素材を `hist` の先頭へ（最大 8）→ どちらでもなければ 1。
 * 枠の種類が変わった（画像 ↔ 動画）ときは、`hist` を持ち越さない（`hist` は、いまの素材と同じ種類だけ：`readBoard`）
 */
function versionOf(prev: readonly BoardSlot[], slot: BoardSlot, sha: string): Pick<BoardAsset, 'rev' | 'hist'> {
  const before = prev.find((s) => s.take === slot.take);
  const same = prev.find((s) => s.name === slot.name && s.asset) ?? (before?.asset?.sha === sha ? before : undefined);
  if (same?.asset) return { rev: same.asset.rev, hist: same.asset.hist };
  if (!before?.asset) return { rev: 1, hist: [] };
  const { hist, ...old } = before.asset;
  return {
    rev: old.rev + 1,
    hist: before.kind === slot.kind ? [{ [before.kind]: before.name, ...old }, ...hist].slice(0, BOARD_HIST_MAX) : [],
  };
}

/**
 * ボード（`normBoard` を通ったもの）の素材を検査して、サーバーが付ける `asset` を付けた、新しいボードを返す。誤りは、すべて `errs` に積む（位置：`<w>.frames[i].image`・`.video`・`.takes[j].video`・`<w>.music`）。誤りがあれば null。
 * `prev`：前の版のボード（なければ null）：同じ `id` のフレームから、`rev`・`hist` を決める（`versionOf`）。
 * `known`：このトピックで、これまでに使った素材の名前 → 中身の `sha`（すべてのボードのページの、すべての版：`apply.ts` の `knownImages`）。**同じ名前で、中身が違う**素材は、断る。`assetsDir`：トピックの `assets/`
 * `missingOk`（`new`）：素材が**まだない**ことは許す（`asset` を付けずに通す）。**ある素材は、`apply` と同じ検査**（形式・大きさ・拡張子との一致。不正なら誤り）をする
 */
export function deriveBoard(
  board: Board,
  prev: Board | null,
  known: ReadonlyMap<string, string>,
  assetsDir: string,
  w: string,
  errs: string[],
  missingOk = false,
): Board | null {
  const before = errs.length;
  // 実体：ふつうのファイル（シンボリックリンク・ディレクトリは断る）。名前は、区切りを含まない（`boardImageName`）ので、`assets/` の直下の 1 つの部品：`lstat` が、リンクを辿らずに見る
  const locate = (name: string, where: string): Found | null => {
    const file = path.join(assetsDir, name);
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(file);
    } catch {
      // ない
    }
    if (!st) {
      if (!missingOk) errs.push(`${where}: assets/${shownName(name)} がありません`);
      return null;
    }
    if (!st.isFile()) {
      errs.push(
        `${where}: assets/${shownName(name)} は、ふつうのファイルではありません（シンボリックリンク・フォルダは使えません）`,
      );
      return null;
    }
    return { file, st };
  };
  const whereOf = (i: number, slot: BoardSlot, j: number): string =>
    slot.take === undefined ? `${w}.frames[${i}].${slot.kind}` : `${w}.frames[${i}].takes[${j}].video`;

  const found = new Map<string, Found>();
  const total = { image: 0, video: 0 };
  board.frames.forEach((f, i) => {
    slotsOf(f).forEach((slot, j) => {
      if (found.has(slot.name)) return;
      const hit = locate(slot.name, whereOf(i, slot, j));
      if (!hit) return;
      found.set(slot.name, hit);
      total[slot.kind] += hit.st.size;
    });
  });
  const music = board.music === undefined ? null : locate(board.music, `${w}.music`);
  if (total.image > BOARD_IMAGE_TOTAL_MAX_BYTES)
    errs.push(`${w}.frames: 画像の合計が大きすぎます（${BOARD_IMAGE_TOTAL_MAX_BYTES / 1024 / 1024}MB まで）`);
  if (total.video > BOARD_VIDEO_TOTAL_MAX_BYTES)
    errs.push(`${w}.frames: 動画の合計が大きすぎます（${BOARD_VIDEO_TOTAL_MAX_BYTES / 1024 / 1024}MB まで）`);
  if (total.image > BOARD_IMAGE_TOTAL_MAX_BYTES || total.video > BOARD_VIDEO_TOTAL_MAX_BYTES) return null;
  if (music) {
    const reason = musicError(board.music as string, music);
    if (reason) errs.push(`${w}.music: ${reason}（${shownName(board.music)}）`);
  }

  const prevById = new Map((prev?.frames ?? []).map((f) => [f.id, f] as const));
  const inspected = new Map<string, MediaInfo | string>(); // 同じ素材を使うフレームが複数あっても、読むのは 1 回
  const assetFor = (slot: BoardSlot, prevSlots: readonly BoardSlot[], where: string): BoardAsset | null => {
    const hit = found.get(slot.name);
    if (!hit) return null; // 上で、誤りを積んだ（`missingOk` では、まだない素材：`asset` なし）
    let info = inspected.get(slot.name);
    if (info === undefined) {
      info = slot.kind === 'image' ? inspectImage(slot.name, hit) : inspectVideo(hit);
      inspected.set(slot.name, info);
    }
    if (typeof info === 'string') {
      errs.push(`${where}: ${info}（${shownName(slot.name)}）`);
      return null;
    }
    const was = known.get(slot.name);
    if (was !== undefined && was !== info.sha) {
      errs.push(
        `${where}: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（${shownName(slot.name)}）`,
      );
      return null;
    }
    const { rev, hist } = versionOf(prevSlots, slot, info.sha);
    if (rev > 9999) errs.push(`${where}: ${slot.kind === 'image' ? '画像' : '動画'}の版が上限（9999）を超えます`);
    return {
      w: info.w,
      h: info.h,
      sha: info.sha,
      rev,
      ...(info.fps === undefined ? {} : { fps: info.fps, frames: info.frames as number }),
      hist,
    };
  };

  const frames = board.frames.map((f, i): BoardFrame => {
    const old = prevById.get(f.id);
    const prevSlots = old ? slotsOf(old) : [];
    const assets = slotsOf(f).map((slot, j) => assetFor(slot, prevSlots, whereOf(i, slot, j)));
    if (f.takes)
      return {
        ...f,
        takes: f.takes.map((t, j) => {
          const asset = assets[j];
          return asset ? { ...t, asset } : t;
        }),
      };
    const asset = assets[0];
    return asset ? { ...f, asset } : f;
  });
  if (errs.length > before) return null;
  const out: Board = { aspect: board.aspect, ...(board.music === undefined ? {} : { music: board.music }), frames };
  if (byteLength(serializeBoard(out)) > BOARD_JSON_MAX) {
    errs.push(`${w} が大きすぎます（保存する形で ${BOARD_JSON_MAX / 1024}KB まで）`);
    return null;
  }
  return out;
}

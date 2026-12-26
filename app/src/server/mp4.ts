// MP4／MOV（ISO BMFF）から、動画ボードに要る `{w,h,fps,frames}` だけを読む（依存なし。`boardImages.ts` が、`apply`・`new` で使う）。
// 受けるのは、H.264（`avc1`・`avc3`）の、コマの間隔が一定で、先頭のコマの表示時刻が 0 の映像だけ（画面が、コマ番号と時刻を `fps` だけで行き来できるように）。
// **非信頼の入力**：箱の大きさは、親の残りと照合する・箱の数と `moov` の大きさに上限・表の件数は、箱の長さと照合してから使う・コマの合計に上限。読むのは、最上位の箱の頭と `moov` だけ（`mdat` は読まない）。

import fs from 'node:fs';
import { BOARD_VIDEO_MAX_FRAMES } from '../shared/board';

export interface Mp4Info {
  w: number;
  h: number;
  /** 小数 6 桁 */
  fps: number;
  frames: number;
}

const MOOV_MAX_BYTES = 16 * 1024 * 1024;
/** 1 つの親（ファイル全体を含む）の直下の、箱の数の上限 */
const BOXES_MAX = 1000;

const BROKEN = 'MP4／MOV として読めません（壊れているか、途中で切れています）';
const FRAGMENTED = 'fragmented MP4 は使えません';
const EDITS = '編集リスト（edit list）が複数あるか、空の区間があります';
const VFR = 'コマの間隔が一定ではありません（VFR）';

/** 断る理由（`parseMp4` の中だけで投げて、外へは文字で返す） */
class Reject extends Error {}
const reject = (reason = BROKEN): never => {
  throw new Reject(reason);
};

/** 箱の中身の範囲（`moov` のバッファの中の位置） */
interface Box {
  type: string;
  start: number;
  end: number;
}

/** 箱の頭（`head`：8〜16 バイト）を読む。`rest`：親の残り（大きさ 0 は「親の末尾まで」・1 は 64bit の大きさが続く） */
function boxHead(head: Buffer, rest: number): { type: string; size: number; header: number } {
  if (rest < 8) reject();
  let size = head.readUInt32BE(0);
  let header = 8;
  if (size === 0) size = rest;
  else if (size === 1) {
    if (rest < 16) reject();
    size = head.readUInt32BE(8) * 2 ** 32 + head.readUInt32BE(12);
    header = 16;
  }
  if (size < header || size > rest) reject();
  return { type: head.toString('latin1', 4, 8), size, header };
}

function children(buf: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  for (let pos = start; pos < end; ) {
    if (out.length === BOXES_MAX) reject();
    const b = boxHead(buf.subarray(pos, pos + 16), end - pos);
    out.push({ type: b.type, start: pos + b.header, end: pos + b.size });
    pos += b.size;
  }
  return out;
}

const find = (boxes: readonly Box[], type: string): Box | undefined => boxes.find((b) => b.type === type);
const need = (boxes: readonly Box[], type: string): Box => find(boxes, type) ?? reject();
const inside = (buf: Buffer, box: Box): Box[] => children(buf, box.start, box.end);

/** 箱の中身（`min` バイト以上あること） */
function payload(buf: Buffer, box: Box, min: number): Buffer {
  if (box.end - box.start < min) reject();
  return buf.subarray(box.start, box.end);
}

/** 版・件数のあとに、固定長の項目が並ぶ表：件数が箱に収まることを確かめる */
function table(buf: Buffer, box: Box, entryBytes: (version: number) => number) {
  const p = payload(buf, box, 8);
  const count = p.readUInt32BE(4);
  if (count * entryBytes(p[0] as number) > p.length - 8) reject();
  return { p, count, version: p[0] as number };
}

/** 映像の `trak`（`tk`：その直下の箱・`md`：`mdia` の直下の箱） */
function videoTrack(buf: Buffer, tk: readonly Box[], md: readonly Box[]): Mp4Info {
  // tkhd：表示の大きさ（16.16 の固定小数点）と、回転の行列。版 1 は、時刻が 64bit で、行列から後ろが 12 バイトずれる
  const tkhd = need(tk, 'tkhd');
  const matrix = payload(buf, tkhd, 1)[0] === 1 ? 52 : 40;
  const t = payload(buf, tkhd, matrix + 44);
  let w = Math.round(t.readUInt32BE(matrix + 36) / 65536);
  let h = Math.round(t.readUInt32BE(matrix + 40) / 65536);
  if (t.readInt32BE(matrix) === 0 && t.readInt32BE(matrix + 16) === 0) [w, h] = [h, w]; // 90・270 度
  if (w < 1 || h < 1) reject();

  const mdhd = need(md, 'mdhd');
  const at = payload(buf, mdhd, 1)[0] === 1 ? 20 : 12;
  const timescale = payload(buf, mdhd, at + 4).readUInt32BE(at);
  if (timescale === 0) reject();

  const stbl = inside(buf, need(inside(buf, need(md, 'minf')), 'stbl'));

  const stsd = need(stbl, 'stsd');
  const described = payload(buf, stsd, 8).readUInt32BE(4);
  const entries = children(buf, stsd.start + 8, stsd.end);
  if (described === 0 || described !== entries.length) reject();
  if (entries.some((e) => e.type !== 'avc1' && e.type !== 'avc3'))
    reject('映像のコーデックが H.264（avc1・avc3）ではありません');

  const stts = table(buf, need(stbl, 'stts'), () => 8);
  if (stts.count === 0) reject(FRAGMENTED);
  let n = 0;
  for (let i = 0; i < stts.count; i++) {
    n += stts.p.readUInt32BE(8 + i * 8);
    if (n > BOARD_VIDEO_MAX_FRAMES) reject(`コマが多すぎます（${BOARD_VIDEO_MAX_FRAMES} コマまで）`);
  }
  if (n < 2) reject('コマが 2 つ以上ある映像にしてください');

  // 表示時刻＝復号の時刻（stts の積み上げ）＋ ctts の差
  const pts = new Float64Array(n);
  let k = 0;
  let dts = 0;
  for (let i = 0; i < stts.count; i++) {
    const count = stts.p.readUInt32BE(8 + i * 8);
    const delta = stts.p.readUInt32BE(12 + i * 8);
    for (let j = 0; j < count; j++, dts += delta) pts[k++] = dts;
  }
  const cttsBox = find(stbl, 'ctts');
  if (cttsBox) {
    const ctts = table(buf, cttsBox, () => 8);
    let s = 0;
    for (let i = 0; i < ctts.count; i++) {
      const count = ctts.p.readUInt32BE(8 + i * 8);
      const offset = ctts.p.readInt32BE(12 + i * 8); // 版 0 でも、負の値を書く生成系がある
      if (s + count > n) reject();
      for (let j = 0; j < count; j++) (pts[s++] as number) += offset;
    }
  }
  pts.sort();

  let mediaTime = 0;
  const edts = find(tk, 'edts');
  const elstBox = edts && find(inside(buf, edts), 'elst');
  if (elstBox) {
    const elst = table(buf, elstBox, (version) => (version === 1 ? 20 : 12));
    if (elst.count > 1) reject(EDITS);
    if (elst.count === 1) {
      mediaTime = elst.version === 1 ? Number(elst.p.readBigInt64BE(16)) : elst.p.readInt32BE(12);
      if (mediaTime === -1) reject(EDITS);
    }
  }

  const first = pts[0] as number;
  const span = (pts[n - 1] as number) - first;
  const step = span / (n - 1);
  if (step <= 0) reject(VFR);
  if (Math.abs(first - mediaTime) >= 0.5 * step)
    reject('先頭のコマの表示時刻が 0 ではありません（B フレームがあるのに edit list がない、など）');
  for (let i = 1; i < n; i++) if (Math.abs((pts[i] as number) - first - i * step) >= 0.45 * step) reject(VFR);

  const fps = Math.round((((n - 1) * timescale) / span) * 1e6) / 1e6;
  if (!(fps > 0 && fps <= 1000)) reject();
  return { w, h, fps, frames: n };
}

function movieInfo(moov: Buffer): Mp4Info {
  const boxes = children(moov, 0, moov.length);
  if (find(boxes, 'mvex')) reject(FRAGMENTED);
  for (const trak of boxes) {
    if (trak.type !== 'trak') continue;
    const tk = inside(moov, trak);
    const mdia = find(tk, 'mdia');
    if (!mdia) continue;
    const md = inside(moov, mdia);
    const hdlr = find(md, 'hdlr');
    if (hdlr && payload(moov, hdlr, 12).toString('latin1', 8, 12) === 'vide') return videoTrack(moov, tk, md);
  }
  return reject('映像のトラックがありません');
}

/** `position` から `length` バイトを、ちょうど読む */
function readExact(fd: number, into: Buffer, length: number, position: number): void {
  for (let done = 0; done < length; ) {
    const got = fs.readSync(fd, into, done, length - done, position + done);
    if (got === 0) reject();
    done += got;
  }
}

/**
 * 開いてある MP4／MOV（`size`：ファイルの大きさ）の情報。受けられなければ、理由の文（中身がどうであれ、例外にしない。ファイルを読めないときの OS の誤りだけ、そのまま投げる）。
 * 最上位の箱を末尾まで辿る（途中で切れたファイルを断る）。`moov` と `mdat` の両方が要る
 */
export function parseMp4(fd: number, size: number): Mp4Info | string {
  try {
    const head = Buffer.alloc(16);
    let moov: Buffer | null = null;
    let mdat = false;
    for (let pos = 0, count = 0; pos < size; count++) {
      if (count === BOXES_MAX) reject();
      readExact(fd, head, Math.min(16, size - pos), pos);
      const box = boxHead(head, size - pos);
      if (box.type === 'mdat') mdat = true;
      else if (box.type === 'moov' && !moov) {
        const length = box.size - box.header;
        if (length > MOOV_MAX_BYTES) reject(`moov が大きすぎます（${MOOV_MAX_BYTES / 1024 / 1024}MB まで）`);
        moov = Buffer.alloc(length);
        readExact(fd, moov, length, pos + box.header);
      }
      pos += box.size;
    }
    if (!moov || !mdat) return BROKEN;
    return movieInfo(moov);
  } catch (e) {
    if (e instanceof Reject) return e.message;
    throw e;
  }
}

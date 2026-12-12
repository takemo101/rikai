// zip を作る（圧縮なし：STORE）。**PowerPoint の書き出し（`pptx.ts`）が、アプリの中で使う**、TypeScript 版。
// 書き出した HTML の中の zip（`exportZip.ts` の `ZIP_SOURCE`：文字列として、書き出す文書のスクリプトに入る）と、**バイト単位で同じ zip** を作る（試験が、同じ入力で、2 つの出力を比べる：`test/web/doc/zip-store.test.ts`）。
// 同じ処理を 2 つ持つ理由：`ZIP_SOURCE` は文字列で、アプリの CSP（`script-src 'self'`：`eval`・`new Function` なし）では、アプリの中で実行できない。TypeScript の関数から文字列を作る逆（`toString`）は、
// 「書き出すものと、試すものが、同じ文字」にならない（`exportZip.ts` の先頭）。どちらかを直したら、試験が落ちる。
// 作り：ローカルファイルヘッダー（`PK\x03\x04`）・データ・セントラルディレクトリ（`PK\x01\x02`）・終端レコード（`PK\x05\x06`）。ファイル名は UTF-8（汎用ビット 11）・更新日時は固定（1980-01-01 00:00:00）・ZIP64 は使わない。

export interface ZipEntry {
  /** zip の中のパス（`/` 区切り。呼ぶ側が、固定の名前だけを渡す：利用者の文字を、名前にしない） */
  name: string;
  data: Uint8Array;
}

let crcTable: Uint32Array | null = null;

/** CRC-32（標準の多項式 0xEDB88320） */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  const table = crcTable;
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (table[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** ZIP64 を使わずに作れる上限（ファイル数・全体の大きさ：32 ビット） */
const MAX_ENTRIES = 0xffff;
const MAX_TOTAL = 0xffffffff;

/** `entries` の並びのまま、zip の `Uint8Array` にする。上限（ファイル数 65535・全体 4 GB 未満）を超えるときは投げる */
export function buildZip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  if (entries.length > MAX_ENTRIES) throw new RangeError('zip のファイル数が多すぎます');
  const encoder = new TextEncoder();
  const names = entries.map((e) => encoder.encode(e.name));
  let total = 22;
  entries.forEach((e, i) => {
    total += 30 + (names[i] as Uint8Array).length + e.data.length + 46 + (names[i] as Uint8Array).length;
  });
  if (total > MAX_TOTAL) throw new RangeError('zip が大きすぎます');
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let at = 0;
  const offsets: number[] = [];
  const crcs: number[] = [];
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    const crc = crc32(e.data);
    crcs.push(crc);
    offsets.push(at);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 0x0800, true);
    view.setUint16(at + 8, 0, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0x0021, true);
    view.setUint32(at + 14, crc, true);
    view.setUint32(at + 18, e.data.length, true);
    view.setUint32(at + 22, e.data.length, true);
    view.setUint16(at + 26, name.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(name, at + 30);
    out.set(e.data, at + 30 + name.length);
    at += 30 + name.length + e.data.length;
  });
  const start = at;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0, true);
    view.setUint16(at + 14, 0x0021, true);
    view.setUint32(at + 16, crcs[i] as number, true);
    view.setUint32(at + 20, e.data.length, true);
    view.setUint32(at + 24, e.data.length, true);
    view.setUint16(at + 28, name.length, true);
    view.setUint16(at + 30, 0, true);
    view.setUint16(at + 32, 0, true);
    view.setUint16(at + 34, 0, true);
    view.setUint16(at + 36, 0, true);
    view.setUint32(at + 38, 0, true);
    view.setUint32(at + 42, offsets[i] as number, true);
    out.set(name, at + 46);
    at += 46 + name.length;
  });
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 4, 0, true);
  view.setUint16(at + 6, 0, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - start, true);
  view.setUint32(at + 16, start, true);
  view.setUint16(at + 20, 0, true);
  return out;
}

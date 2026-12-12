// @vitest-environment jsdom
// `zipStore.ts`（アプリの中で zip を作る TypeScript 版）は、書き出した HTML の中の zip（`exportZip.ts` の `ZIP_SOURCE`：文字列）と、**バイト単位で同じ zip** を作る。どちらかを直したら、ここが落ちる。
import { expect, test } from 'vitest';
import { ZIP_SOURCE } from '../../../src/web/doc/export/exportZip';
import { buildZip, crc32 } from '../../../src/web/doc/export/zipStore';

interface Entry {
  name: string;
  data: Uint8Array;
}
const twin = new Function(`${ZIP_SOURCE}; return { crc32: crc32, buildZip: buildZip };`)() as {
  crc32(b: Uint8Array): number;
  buildZip(e: Entry[]): Uint8Array;
};
const u8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const rand = (n: number, seed: number): Uint8Array => {
  const b = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    b[i] = x >> 16;
  }
  return b;
};

test('crc32：標準の値と、`ZIP_SOURCE` の値が、一致する', () => {
  expect(crc32(u8('123456789'))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array(0))).toBe(0);
  for (const seed of [1, 2, 3]) {
    const d = rand(50_000, seed);
    expect(crc32(d)).toBe(twin.crc32(d));
  }
});

test('buildZip：`ZIP_SOURCE` と、同じ入力で、同じバイト列（日本語の名前・空のファイル・大きいファイル・0 件）', () => {
  const sets: Entry[][] = [
    [],
    [{ name: '[Content_Types].xml', data: u8('<x/>') }],
    [
      { name: 'ppt/スライド/日本語 😀.xml', data: u8('本文') },
      { name: 'empty.bin', data: new Uint8Array(0) },
      { name: 'ppt/media/image1.png', data: rand(1_000_000, 5) },
    ],
  ];
  for (const e of sets) expect(Buffer.from(buildZip(e)).equals(Buffer.from(twin.buildZip(e)))).toBe(true);
});

test('buildZip：ファイル数が 65535 を超えるときは、投げる（ZIP64 は使わない）', () => {
  const many = Array.from({ length: 0x10000 }, (_, i) => ({ name: `f${i}`, data: new Uint8Array(0) }));
  expect(() => buildZip(many)).toThrow(RangeError);
});

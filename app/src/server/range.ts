// 動画・音声の `Range`（単一の範囲だけ）の解釈。**純粋**。応答を作るのは `app.ts` の `/asset/`。

/** 終端のない範囲（`bytes=a-`）で、1 回に返す上限：大きい動画を何本も読み込んでも、同じ origin の接続（HTTP/1.1 の 6 本）を、占め続けない */
export const RANGE_CHUNK_BYTES = 8 * 1024 * 1024;

export type ByteRange =
  /** 全体（200） */
  | { status: 200 }
  /** `start`〜`end`（両端を含む） */
  | { status: 206; start: number; end: number }
  | { status: 416 };

/** `header`：`Range` の値（なければ undefined）・`size`：ファイルの大きさ。`bytes` 以外・複数の範囲・壊れた形は、無いのと同じ（200） */
export function parseRange(header: string | undefined, size: number): ByteRange {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header ?? '');
  if (!m) return { status: 200 };
  const [, first, last] = m as unknown as [string, string, string];
  if (first === '') {
    if (last === '') return { status: 200 };
    const n = Number(last);
    return n === 0 || size === 0 ? { status: 416 } : { status: 206, start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(first);
  const end = last === '' ? start + RANGE_CHUNK_BYTES - 1 : Number(last);
  if (end < start) return { status: 200 };
  return start >= size ? { status: 416 } : { status: 206, start, end: Math.min(end, size - 1) };
}

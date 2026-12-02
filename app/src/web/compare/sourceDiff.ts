// 完全な HTML のページを並べて比べる画面（F44）の、「ソースの差分」の、純粋な部分：HTML のソース（テキスト）の**行ごとの差分**と、表示する行の選び方（変更のない続きは、前後の数行を残して畳む）。DOM に触れない。
// 行の差分にする理由：HTML のソースは、1 行がタグ・属性・文を持ち、AI が版を直すとき、行の単位でまとまって変わる（`where.lines` も、`vN.html` の行）。文字単位（`diffText`）は、巨大な HTML で重く、読みにくい。
// 計算の上限：変更のある部分（前後の同じ行を除いた真ん中）の、行数の積が `MAX_CELLS` を超えたら、丸ごと「削除してから追加」にして、固まらない（`limited`）。ミニファイされた 1 行の HTML は、1 行の置き換えになる。

/** 1 行の操作。`a`・`b`：左・右のソースの行番号（1 から。ない側は null） */
export interface LineOp {
  t: 'eq' | 'del' | 'ins';
  s: string;
  a: number | null;
  b: number | null;
}

/** 動的計画法の表の上限（行数の積）。超えたら、丸ごとの置き換え */
export const MAX_CELLS = 4_000_000;

export interface SourceDiff {
  ops: LineOp[];
  added: number;
  removed: number;
  /** 変更が多すぎて、行の対応づけをしていない（変更のある部分を、丸ごと削除と追加にした） */
  limited: boolean;
}

/** 行に分ける（`\r\n`・`\r`・`\n`）。空の文字列は 0 行・末尾の改行のあとの空は、行にしない */
export function splitLines(s: string): string[] {
  if (s === '') return [];
  const lines = s.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 左（前の版）から右（今の版）への、行の差分 */
export function diffLines(left: string, right: string): SourceDiff {
  const x = splitLines(left);
  const y = splitLines(right);
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && x[x.length - 1 - suf] === y[y.length - 1 - suf]) suf++;
  const xm = x.slice(pre, x.length - suf);
  const ym = y.slice(pre, y.length - suf);
  const n = xm.length;
  const m = ym.length;
  const ops: LineOp[] = [];
  const del = (i: number): void => void ops.push({ t: 'del', s: xm[i] as string, a: pre + i + 1, b: null });
  const ins = (j: number): void => void ops.push({ t: 'ins', s: ym[j] as string, a: null, b: pre + j + 1 });
  for (let i = 0; i < pre; i++) ops.push({ t: 'eq', s: x[i] as string, a: i + 1, b: i + 1 });
  const limited = n > 0 && m > 0 && n * m > MAX_CELLS;
  if (limited || n === 0 || m === 0) {
    for (let i = 0; i < n; i++) del(i);
    for (let j = 0; j < m; j++) ins(j);
  } else {
    // 共通の部分列（行）の長さの表。右下から埋めて、左上から辿る
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] =
          xm[i] === ym[j]
            ? (dp[(i + 1) * w + j + 1] as number) + 1
            : Math.max(dp[(i + 1) * w + j] as number, dp[i * w + j + 1] as number);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (xm[i] === ym[j]) {
        ops.push({ t: 'eq', s: xm[i] as string, a: pre + i + 1, b: pre + j + 1 });
        i++;
        j++;
      } else if ((dp[(i + 1) * w + j] as number) >= (dp[i * w + j + 1] as number)) del(i++);
      else ins(j++);
    }
    while (i < n) del(i++);
    while (j < m) ins(j++);
  }
  for (let k = 0; k < suf; k++) {
    const i = x.length - suf + k;
    ops.push({ t: 'eq', s: x[i] as string, a: i + 1, b: y.length - suf + k + 1 });
  }
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.t === 'ins') added++;
    else if (o.t === 'del') removed++;
  }
  return { ops, added, removed, limited };
}

/** 表示する 1 つのまとまり：行・または、畳んだ「同じ行」の数 */
export type SourceItem = { kind: 'line'; op: LineOp } | { kind: 'skip'; lines: number };

/**
 * 表示する行を選ぶ：変更の行と、その前後 `context` 行だけを残し、間の「同じ行」の続きは、数に畳む（畳んでも 1 行しか減らないときは、畳まない：畳んだ印のほうが長くなる）。
 * 変更がなければ（全部が同じ）、空
 */
export function sourceItems(ops: readonly LineOp[], context = 3): SourceItem[] {
  const keep = new Uint8Array(ops.length);
  ops.forEach((o, i) => {
    if (o.t === 'eq') return;
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = 1;
  });
  const items: SourceItem[] = [];
  let run = 0;
  const flush = (end: number): void => {
    if (run === 0) return;
    if (run === 1) items.push({ kind: 'line', op: ops[end - 1] as LineOp });
    else items.push({ kind: 'skip', lines: run });
    run = 0;
  };
  ops.forEach((o, i) => {
    if (keep[i]) {
      flush(i);
      items.push({ kind: 'line', op: o });
    } else run++;
  });
  flush(ops.length);
  // 変更が 1 つもない：畳んだ印だけが残る（全部が同じ）→ 空
  return items.every((it) => it.kind === 'skip') ? [] : items;
}

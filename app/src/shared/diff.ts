// 版どうしの差分。DOM に触れない純粋な関数だけ（サーバー・画面・テストが共有する）。
//  - diffText: 2 つの文字列の、トークン単位の差分（同じ・追加・削除）
//  - matchBlocks: 前の版と今の版のブロックの対応づけ（同じ・変更・追加・削除）。順序を保つ。内容が同じでも、種類（tag）が違えば「変更」
//  - alignById: `id` を持つ項目の列（フローのカード・線、スライド）の、前の版と次の版の行の並べ方（種類の決め方は、呼ぶ側）
import { SIMILAR, similarity } from './anchor';
import { flat } from './frame-check';

/** 半角の英数字の連続・空白の連続は 1 つ、それ以外（日本語など）は 1 文字ずつ */
export function tokenize(s: unknown): string[] {
  return String(s).match(/[A-Za-z0-9_]+|\s+|[^\s]/gu) || [];
}

/** 動的計画法の表の上限（トークン数の積）。超えたら、丸ごとの置き換えにして、固まらないようにする。行の差分（`web/compare/sourceDiff.ts`：`MAX_LINE_CELLS`）・ブロックの対応づけ（`MAX_BLOCK_CELLS`）は、それぞれ別の上限 */
export const MAX_TOKEN_CELLS = 1_000_000;

/** `lcsWalk` の通知：`x[i]` と `y[j]` が同じ（共通の部分列）／`x[i]` だけにある（削除）／`y[j]` だけにある（追加）。`del`・`ins` は、要らなければ省く */
export interface LcsSink {
  eq(i: number, j: number): void;
  del?(i: number): void;
  ins?(j: number): void;
}

/**
 * 2 つの列の最長共通部分列を、前から順に辿って通知する（動的計画法の表：右下から埋めて、左上から辿る。表の大きさ＝ `x.length * y.length` は、呼ぶ側が上限を見る）。
 * 同点のときは、`x` 側を先に進める（削除を先に出す）。diffText・行の差分・ブロックの対応づけが、同じ辿り方を使う（どれかだけ変えると、版の比べ方が食い違う）
 */
export function lcsWalk(x: readonly string[], y: readonly string[], on: LcsSink): void {
  const n = x.length;
  const m = y.length;
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] =
        x[i] === y[j]
          ? (dp[(i + 1) * w + j + 1] as number) + 1
          : Math.max(dp[(i + 1) * w + j] as number, dp[i * w + j + 1] as number);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      on.eq(i, j);
      i++;
      j++;
    } else if ((dp[(i + 1) * w + j] as number) >= (dp[i * w + j + 1] as number)) {
      on.del?.(i);
      i++;
    } else {
      on.ins?.(j);
      j++;
    }
  }
  for (; i < n; i++) on.del?.(i);
  for (; j < m; j++) on.ins?.(j);
}

/** eq と del をつなぐと a、eq と ins をつなぐと b になる */
export interface DiffOp {
  t: 'eq' | 'del' | 'ins';
  s: string;
}

function pushOp(ops: DiffOp[], t: DiffOp['t'], s: string): void {
  if (!s) return;
  const last = ops[ops.length - 1];
  if (last && last.t === t) last.s += s;
  else ops.push({ t, s });
}

export function diffText(a: unknown, b: unknown): DiffOp[] {
  const sa = String(a);
  const sb = String(b);
  if (sa === sb) return sa ? [{ t: 'eq', s: sa }] : [];
  const x = tokenize(sa);
  const y = tokenize(sb);
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && x[x.length - 1 - suf] === y[y.length - 1 - suf]) suf++;
  const xm = x.slice(pre, x.length - suf);
  const ym = y.slice(pre, y.length - suf);
  const ops: DiffOp[] = [];
  pushOp(ops, 'eq', x.slice(0, pre).join(''));
  if (xm.length * ym.length > MAX_TOKEN_CELLS) {
    pushOp(ops, 'del', xm.join(''));
    pushOp(ops, 'ins', ym.join(''));
  } else {
    lcsWalk(xm, ym, {
      eq: (i) => pushOp(ops, 'eq', xm[i] as string),
      del: (i) => pushOp(ops, 'del', xm[i] as string),
      ins: (j) => pushOp(ops, 'ins', ym[j] as string),
    });
  }
  pushOp(ops, 'eq', x.slice(x.length - suf).join(''));
  return ops;
}

/** `alignById` の 1 行：`prev`・`next`＝それぞれの版での添字（なければ null） */
export interface AlignedRow {
  id: string;
  prev: number | null;
  next: number | null;
}

/**
 * 前の版・次の版の `id` の列を、`id` で突き合わせ、行の並びを作る（種類〔同じ・変更・移動…〕の決め方は、呼ぶ側）。
 * 並び：次の版の順。前の版にだけある項目は、前の版で直前にあった「共通」の行のあとに入れる（先頭にあったものは、先頭）。
 * 同じ `id` が重なるときは、最初の出現だけを使う（あとの出現は、行にしない）
 */
export function alignById(prevIds: readonly string[], nextIds: readonly string[]): AlignedRow[] {
  const firstAt = (ids: readonly string[]): Map<string, number> => {
    const at = new Map<string, number>();
    ids.forEach((id, i) => {
      if (!at.has(id)) at.set(id, i);
    });
    return at;
  };
  const prevAt = firstAt(prevIds);
  const nextAt = firstAt(nextIds);
  const removedAfter = new Map<string, number[]>();
  const lead: number[] = [];
  let last: string | null = null;
  prevIds.forEach((id, i) => {
    if (prevAt.get(id) !== i) return;
    if (nextAt.has(id)) {
      last = id;
      return;
    }
    if (last === null) lead.push(i);
    else removedAfter.set(last, [...(removedAfter.get(last) ?? []), i]);
  });
  const rows: AlignedRow[] = [];
  const pushRemoved = (i: number): void => {
    rows.push({ id: prevIds[i] as string, prev: i, next: null });
  };
  for (const i of lead) pushRemoved(i);
  nextIds.forEach((id, ni) => {
    if (nextAt.get(id) !== ni) return;
    rows.push({ id, prev: prevAt.get(id) ?? null, next: ni });
    for (const r of removedAfter.get(id) ?? []) pushRemoved(r);
  });
  return rows;
}

/** 順序を保つ対応づけの表（ブロック数の積）の上限。超えたら、同じ内容を先頭から対応づける */
export const MAX_BLOCK_CELLS = 4_000_000;
/** 近いブロックを探すとき、比べる組の数の、全体の上限。使い切ったら、残りの区間は、追加と削除にする（時間の保護） */
export const MAX_PAIRS = 20_000;
/** 近さを見る、ブロックの文字の長さ（先頭から） */
const MATCH_EXCERPT = 200;

/** 対応づけに使うブロックの要約（本文の順） */
export interface BlockSig {
  hash: string;
  tag: string;
  text: string;
}

export type MatchStatus = 'same' | 'changed' | 'added';

export interface BlockMatch {
  status: MatchStatus;
  /** 前の版の添字。なければ null */
  prev: number | null;
}

export interface BlockMatches {
  /** 今の版の各ブロックごと */
  cur: BlockMatch[];
  /** 前の版にあって、対応する今のブロックがない添字 */
  removed: number[];
  /** 近さを調べる組の数の予算（`MAX_PAIRS`）を超えて、近さによる対応づけを、一部の区間で、していない（そこは、追加と削除になる） */
  limited: boolean;
}

/**
 * 1) 同じ内容（hash）を、順序を保って対応づける（最長共通部分列）。種類（tag）まで同じなら「同じ」・違えば「変更」
 * 2) 残りを、同じ「同じ」の間の区間の中で、同じ種類で内容が近いものどうし（類似度 0.5 以上。高い順）
 * 3) 残りの今のブロックは追加、前のブロックは削除
 */
export function matchBlocks(prev: BlockSig[], cur: BlockSig[]): BlockMatches {
  const n = prev.length;
  const m = cur.length;
  const curPrev: (number | null)[] = new Array(m).fill(null);
  const status: MatchStatus[] = new Array(m).fill('added');
  const prevUsed: boolean[] = new Array(n).fill(false);
  const anchors: [number, number][] = []; // 順序を保った [prev 添字, cur 添字]

  if (n * m <= MAX_BLOCK_CELLS) {
    lcsWalk(
      prev.map((p) => p.hash),
      cur.map((c) => c.hash),
      { eq: (i, j) => void anchors.push([i, j]) },
    );
  } else {
    // 大きすぎるときは、順序を見ずに、同じ内容を先頭から対応づける
    const free = new Map<string, number[]>();
    prev.forEach((p, i) => {
      const list = free.get(p.hash);
      if (list) list.push(i);
      else free.set(p.hash, [i]);
    });
    cur.forEach((c, j) => {
      const l = free.get(c.hash);
      if (l?.length) anchors.push([l.shift() as number, j]);
    });
    anchors.sort((p, q) => p[1] - q[1]);
  }
  for (const [i, j] of anchors) {
    curPrev[j] = i;
    // 内容が同じでも、ブロックの種類（段落 → 見出し・引用など）が違えば、変更（対応はつける：追加と削除には、しない）
    status[j] = (prev[i] as BlockSig).tag === (cur[j] as BlockSig).tag ? 'same' : 'changed';
    prevUsed[i] = true;
  }

  // 内容が近いかを見るのは、先頭の MATCH_EXCERPT 文字だけ。一度だけ整えて、何度も整えない
  const norm = (t: string): string => flat(String(t)).slice(0, MATCH_EXCERPT);
  const pex = prev.map((p) => norm(p.text));
  const cex = cur.map((c) => norm(c.text));
  const bounds: [number, number][] = [[-1, -1], ...anchors, [n, m]];
  let budget = MAX_PAIRS;
  let limited = false;
  for (let k = 0; k + 1 < bounds.length; k++) {
    const [pa, ca] = bounds[k] as [number, number];
    const [pb, cb] = bounds[k + 1] as [number, number];
    // 比べる組の数は、区間のブロック数の積で増える。残りの予算を超える区間は、近さを調べず、追加と削除にする
    const pairs = (pb - pa - 1) * (cb - ca - 1);
    if (pairs > budget) {
      limited = true;
      continue;
    }
    budget -= Math.max(0, pairs);
    const cand: { i: number; j: number; s: number }[] = [];
    for (let j = ca + 1; j < cb; j++) {
      for (let i = pa + 1; i < pb; i++) {
        if ((prev[i] as BlockSig).tag !== (cur[j] as BlockSig).tag) continue;
        const s = similarity(pex[i], cex[j]);
        if (s >= SIMILAR) cand.push({ i, j, s });
      }
    }
    cand.sort((p, q) => q.s - p.s || p.j - q.j || p.i - q.i);
    for (const c of cand) {
      if (prevUsed[c.i] || curPrev[c.j] !== null) continue;
      prevUsed[c.i] = true;
      curPrev[c.j] = c.i;
      status[c.j] = 'changed';
    }
  }
  const removed: number[] = [];
  for (let i = 0; i < n; i++) if (!prevUsed[i]) removed.push(i);
  return {
    cur: cur.map((_, j) => ({ status: status[j] as MatchStatus, prev: curPrev[j] as number | null })),
    removed,
    limited,
  };
}

// コメントの引用が、新しい版の本文に「そのままでは見つからない」とき、近い文を探して、3 つの状態に分ける（F70）。DOM に触れない純粋な関数だけ（画面・サーバー・テストが共有する）。
//
//   exact  ：引用が、そのまま（空白の違いは許す）、1 か所に決まって見つかる（`findQuote`。同じ文が複数ある・前後の文脈がほとんど違う短い引用は、決めずに null：`anchor.ts`）。このファイルは、exact でなかったときだけ働く
//   moved  ：高い確信（文字の近さ 0.9 以上）で、1 か所に決まる。**自動で付け替えて**表示する（元の引用は残る）
//   review ：近い文はあるが、確信が足りない（0.6〜0.9・否定の有無が違う・近い文が複数ある）。**付け替えず**、候補を示して、利用者に聞く
//   orphan ：近い文がない（0.6 未満・短すぎる・長すぎる・計算の予算切れ）。位置なし
//
// 原則：**誤った付け替えより、孤児のほうがまし**。迷うものは、自動にしない。
// **保存しない**：結果は、保存した `anchor`（引用・前後の文脈）と、新しい版の本文から、表示のたびに、この関数で求め直す（冪等。`.rikai/` を書き換えない）。書き換えるのは、利用者が押した「付け直し」だけ。
//
// 文字の近さ：空白・書式の記号・句読点・全角半角・大文字小文字を無視して（`prepare`）、編集距離（Levenshtein）の、部分文字列の照合（Sellers の方法）で、いちばん近い窓を探す。
//   近さ = 1 − 編集距離 / max(引用の長さ, 窓の長さ)。語順が変わると、編集距離は大きく（近さは低く）なる：自動にはならない。
// 文脈：引用の前後 32 文字（`prefix`・`suffix`）を、窓の前後の文字と比べる（0〜1）。近さの点に重みをつけて足し、同じような文が複数あるときの、順位づけ・曖昧さの判定に使う。
// 計算量：引用の n-gram の「種」が多い窓を最大 4 か所だけ選び、その周り（引用の 3 倍）だけ、動的計画法をする。1 回の呼び出しの全体に、セル数の予算を置く（`Budget`）。
//   引用は、正規化したあと 4〜600 文字だけ探す（それ以外は、孤児）。
import { CTX_MIN, findQuote, type QuoteAnchor, SPECIFIC_QUOTE } from './anchor';

/** これ以上なら、自動で付け替える（moved）。実際の資料で、紛らわしい文を試して決めた（docs/decisions の ADR） */
export const MOVED_MIN = 0.9;
/** これ以上なら、候補として示す（review）。これ未満は孤児 */
export const REVIEW_MIN = 0.6;
/** 文脈の点（0〜1）を、順位に足すときの重み */
const CTX_WEIGHT = 0.2;
/** 1 位と 2 位の、順位の点の差がこれ未満なら、曖昧（自動にしない） */
const AMBIGUITY_MARGIN = 0.1;
/** 探す引用の長さ（正規化後）の範囲：これより短い・長い引用は、探さない（孤児） */
export const MIN_QUOTE = 4;
export const MAX_QUOTE = 600;
/** 自動で付け替える（moved）のに必要な、引用の長さ（正規化後）。短い引用は、1 文字の違いが大きい（候補を示すだけ） */
export const MIN_MOVED_QUOTE = 10;
/** 語順が変わった文（編集距離では遠いが、2 文字の並びは、ほとんど同じ）を、候補（review）にする、2 文字の並びの重なり（Dice）の下限。点は、MOVED_MIN 未満に抑える（自動にしない） */
export const ORDER_MIN = 0.75;
/** 動的計画法の、1 回の呼び出し全体の予算（セル数。1 セル数 ns：約 8M で、数十 ms） */
export const CELL_BUDGET = 8_000_000;
const REGIONS = 4;
const MAX_CANDIDATES = 3;

/** 比べるための、本文の正規形：正規化した文字（UTF-16 の単位）と、各文字の、元の本文の位置 */
export interface Prepared {
  readonly text: string;
  readonly codes: Uint16Array;
  /** 正規化した文字 k の、元の本文での、始まり・終わり（含まない） */
  readonly start: Int32Array;
  readonly end: Int32Array;
}

/** 動的計画法の予算（呼び出しごとに 1 つ作って、複数の引用で共有する。引用が増えても、全体で上限を超えない） */
export interface Budget {
  cells: number;
}
export const newBudget = (): Budget => ({ cells: CELL_BUDGET });

/**
 * review・orphan の理由。review：`similar`（0.6〜0.9）・`negation`（否定の言葉の数が違う）・`number`（数字が違う）・`ambiguous`（近い文が複数ある）・`order`（語順が変わったらしい）・`brief`（引用が短い）・`context`（前後の文脈が、ほとんど違う：同じ語句が、別の所にあるだけかもしれない）。
 * orphan：`none`（近い文がない）・`short`・`long`（引用の長さが範囲外）・`budget`（計算の予算切れ）。moved は、いつも `similar`
 */
export type FollowReason =
  | 'similar'
  | 'negation'
  | 'number'
  | 'ambiguous'
  | 'order'
  | 'brief'
  | 'context'
  | 'none'
  | 'short'
  | 'long'
  | 'budget';

export interface FollowCandidate {
  /** 元の本文（`textIndex` の文字）での範囲 */
  start: number;
  end: number;
  /** 文字の近さ 0〜1 */
  score: number;
  /** 前後の文脈の近さ 0〜1。引用に前後の文脈がなければ null */
  ctx: number | null;
}

export interface Follow {
  state: 'moved' | 'review' | 'orphan';
  /** いちばん良い候補の、文字の近さ（候補がなければ 0） */
  score: number;
  /** moved のときだけ：付け替えた先 */
  hit: { start: number; end: number } | null;
  /** moved：付け替えた先 1 件／review：近い順に最大 3 件／orphan：空 */
  candidates: FollowCandidate[];
  reason: FollowReason;
}

// ---------------------------------------------------------------- 正規化

/** 比べるときに、無視する文字：書式の記号・句読点・括弧・引用符（全角は、NFKC で半角になったあとの形も含む） */
const DROP = new Set<number>(
  [...'*_~`#>|\\、。，．,.！？!?；;：:「」『』（）()[]【】［］"\'“”‘’'].map((c) => c.charCodeAt(0)),
);
const isDigit = (c: number): boolean => (c >= 48 && c <= 57) || (c >= 0xff10 && c <= 0xff19);
const FORMAT = /^[\s\p{Cf}]$/u;

/**
 * 本文を、比べるための形にする：空白・書式の記号・句読点・括弧・ゼロ幅の文字を捨て、全角半角を NFKC でそろえ、小文字にする。
 * 数字の間の `.`・`,`（`3.5`・`1,000`）は残す。各文字が、元の本文のどこにあったかを覚える（窓を、元の位置に戻すため）
 */
export function prepare(text: string): Prepared {
  const codes: number[] = [];
  const start: number[] = [];
  const end: number[] = [];
  const keep = (code: number, s: number, e: number): void => {
    codes.push(code);
    start.push(s);
    end.push(e);
  };
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i) as number;
    const len = cp > 0xffff ? 2 : 1;
    const at = i;
    i += len;
    // 速い道：ASCII と、よく出る日本語（正規化で変わらない範囲）
    if (cp < 0x80) {
      if (cp <= 0x20 || cp === 0x7f) continue;
      if (DROP.has(cp)) {
        // 数字の間の . と , は残す
        if ((cp === 0x2e || cp === 0x2c) && at > 0 && isDigit(text.charCodeAt(at - 1)) && isDigit(text.charCodeAt(i)))
          keep(cp, at, i);
        continue;
      }
      keep(cp >= 65 && cp <= 90 ? cp + 32 : cp, at, i);
      continue;
    }
    if (
      (cp >= 0x3041 && cp <= 0x3096) ||
      (cp >= 0x30a1 && cp <= 0x30fa) ||
      cp === 0x30fc ||
      (cp >= 0x4e00 && cp <= 0x9fff)
    ) {
      keep(cp, at, i);
      continue;
    }
    const folded = String.fromCodePoint(cp).normalize('NFKC').toLowerCase();
    for (let k = 0; k < folded.length; k++) {
      const c = folded.charCodeAt(k);
      if (FORMAT.test(folded[k] as string)) continue;
      if (DROP.has(c)) {
        if (
          (c === 0x2e || c === 0x2c) &&
          codes.length &&
          isDigit(codes[codes.length - 1] as number) &&
          isDigit(text.charCodeAt(i))
        )
          keep(c, at, i);
        continue;
      }
      keep(c, at, i);
    }
  }
  return { text, codes: Uint16Array.from(codes), start: Int32Array.from(start), end: Int32Array.from(end) };
}

// ---------------------------------------------------------------- 否定

// 否定の言葉の数。引用と、見つけた窓で、数が違えば、「意味が逆になったかもしれない」として、自動にしない（review）。空白を捨てる前の文字で数える（英語の単語の境目のため）。
// 言葉の一覧は、完全ではない（反対の意味を、すべて見分けることは、できない）。迷ったら review に倒す設計の、補助。
const NEG =
  /ない|なかっ|なく|ません|せず|ずに|不|非|未|無|否|禁止|\b(?:not|no|never|cannot|without|neither|nor)\b|n['’]t\b/g;
function negations(s: string): number {
  return (s.normalize('NFKC').toLowerCase().match(NEG) ?? []).length;
}

/** 数字の並び（全角は半角にそろえる）。引用と窓で違えば、別のものを指している（手順 1・2、版、年、数値）かもしれない：自動にしない */
const numbers = (s: string): string => (s.normalize('NFKC').match(/\d+(?:[.,]\d+)*/g) ?? []).join(' ');

// ---------------------------------------------------------------- 編集距離

/** 2 つの文字列の編集距離の近さ 0〜1（文脈の比較用。短い文字列だけ） */
function levSim(a: Uint16Array, b: Uint16Array): number {
  const max = Math.max(a.length, b.length);
  if (!max) return 1;
  if (!a.length || !b.length) return 0;
  let prev = new Int32Array(b.length + 1);
  let cur = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const sub = (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1);
      cur[j] = Math.min(sub, (prev[j] as number) + 1, (cur[j - 1] as number) + 1);
    }
    [prev, cur] = [cur, prev];
  }
  return 1 - (prev[b.length] as number) / max;
}

/**
 * 部分文字列の照合（Sellers の方法）：q に、いちばん近い、t[lo, hi) の部分文字列を、終わりの位置ごとに求める。
 * 戻り：d[j]＝j で終わる窓の編集距離の最小値・s[j]＝そのときの窓の始まり（どちらも、t[lo, hi) の中の位置。窓は [s[j], j)）
 */
function scan(q: Uint16Array, t: Uint16Array, lo: number, hi: number): { d: Int32Array; s: Int32Array } {
  const w = hi - lo;
  let pd = new Int32Array(w + 1);
  let ps = new Int32Array(w + 1);
  let cd = new Int32Array(w + 1);
  let cs = new Int32Array(w + 1);
  for (let j = 0; j <= w; j++) ps[j] = j; // 空の照合は、どこからでも始められる
  for (let i = 1; i <= q.length; i++) {
    const qc = q[i - 1] as number;
    cd[0] = i;
    cs[0] = 0;
    for (let j = 1; j <= w; j++) {
      let best = (pd[j - 1] as number) + (qc === t[lo + j - 1] ? 0 : 1);
      let st = ps[j - 1] as number;
      const del = (pd[j] as number) + 1;
      if (del < best) {
        best = del;
        st = ps[j] as number;
      }
      const ins = (cd[j - 1] as number) + 1;
      if (ins < best) {
        best = ins;
        st = cs[j - 1] as number;
      }
      cd[j] = best;
      cs[j] = st;
    }
    [pd, cd] = [cd, pd];
    [ps, cs] = [cs, ps];
  }
  return { d: pd, s: ps };
}

// ---------------------------------------------------------------- 探す

interface Win {
  /** 正規化した文字の範囲 [s, e) */
  s: number;
  e: number;
  score: number;
  /** 語順が変わったらしい窓（編集距離ではなく、2 文字の並びの重なりで見つけた）。点は、MOVED_MIN 未満 */
  order: boolean;
}

/** 2 文字の並びを、64K 個の印に落とす（種の選び出しは、ざっくりでよい：当たりの窓は、あとで、動的計画法が確かめる） */
const gramKey = (a: number, b: number): number => (a * 31 + b) & 0xffff;

/**
 * 引用の 2 文字の並びを多く含む窓（引用と同じ長さ）の始まりを、重ならないように、最大 REGIONS 個選ぶ（種）。本文を 1 回なぞるだけ（O(本文の長さ)）。
 * 引用が、ほぼ別の文なのに、近い窓があるように見えるのを防ぐため、窓に必要な数は、引用の 2 文字の並びの 15%（編集距離の近さ 0.6 の窓は、少なくとも約 20% を共有する）
 */
function seeds(codes: Uint16Array, q: Uint16Array): number[] {
  const m = q.length;
  const n = codes.length;
  if (n < 2) return [];
  const seen = new Uint8Array(65536);
  for (let i = 0; i + 1 < m; i++) seen[gramKey(q[i] as number, q[i + 1] as number)] = 1;
  const pre = new Int32Array(n + 1);
  for (let i = 0; i + 1 < n; i++)
    pre[i + 1] = (pre[i] as number) + (seen[gramKey(codes[i] as number, codes[i + 1] as number)] as number);
  pre[n] = pre[n - 1] as number;
  const need = Math.max(1, Math.ceil(0.15 * (m - 1)));
  const picks: { at: number; w: number }[] = [];
  const last = Math.max(0, n - m);
  for (let i = 0; i <= last; i++) {
    const w = (pre[Math.min(n, i + m - 1)] as number) - (pre[i] as number);
    if (w < need) continue;
    const near = picks.find((p) => Math.abs(p.at - i) < m);
    if (near) {
      if (w > near.w) {
        near.at = i;
        near.w = w;
      }
    } else if (picks.length < REGIONS) picks.push({ at: i, w });
    else {
      const low = picks.reduce((x, y) => (y.w < x.w ? y : x));
      if (w > low.w) {
        low.at = i;
        low.w = w;
      }
    }
  }
  return picks.map((p) => p.at).sort((x, y) => x - y);
}

/** 2 つの文字列の、2 文字の並び（順序を問わない）の重なり 0〜1（Dice 係数） */
function dice(a: Uint16Array, b: Uint16Array): number {
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map<number, number>();
  for (let i = 0; i + 1 < a.length; i++) {
    const k = (a[i] as number) * 65536 + (a[i + 1] as number);
    grams.set(k, (grams.get(k) ?? 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i + 1 < b.length; i++) {
    const k = (b[i] as number) * 65536 + (b[i + 1] as number);
    const n = grams.get(k);
    if (n) {
      hit++;
      grams.set(k, n - 1);
    }
  }
  return (2 * hit) / (a.length - 1 + b.length - 1);
}

function windows(doc: Prepared, q: Uint16Array, budget: Budget): Win[] | 'budget' {
  const m = q.length;
  const n = doc.codes.length;
  const found: Win[] = [];
  const seedCost = doc.codes.length >> 2; // 種の選び出し（本文を 1 回なぞる）も、予算から引く
  if (budget.cells < seedCost) return 'budget';
  budget.cells -= seedCost;
  const marks = seeds(doc.codes, q);
  let spent = false;
  for (const at of marks) {
    const lo = Math.max(0, at - m);
    const hi = Math.min(n, at + 2 * m);
    const cost = m * (hi - lo);
    if (cost > budget.cells) {
      spent = true;
      break;
    }
    budget.cells -= cost;
    const { d, s } = scan(q, doc.codes, lo, hi);
    for (let j = 1; j <= hi - lo; j++) {
      const len = j - (s[j] as number);
      if (len <= 0) continue;
      const score = 1 - (d[j] as number) / Math.max(m, len);
      if (score >= REVIEW_MIN) found.push({ s: lo + (s[j] as number), e: lo + j, score, order: false });
    }
  }
  // 編集距離で近い窓がなければ、語順が変わった文を探す（種の窓＝引用と同じ長さの窓の、2 文字の並びの重なり）
  if (spent) return 'budget'; // 一部の窓を、予算で調べられなかった：残りの窓に、もっと近い文（曖昧さ）が、あるかもしれない。孤児にする（誤った付け替えより、ましな側）
  if (!found.length)
    for (const at of marks) {
      const e = Math.min(n, at + m);
      const sim = dice(q, doc.codes.subarray(at, e));
      if (sim >= ORDER_MIN) found.push({ s: at, e, score: Math.min(sim, MOVED_MIN - 0.05), order: true });
    }
  // 近い順に、重ならないものだけ残す（終わりが 1 文字違うだけの窓は、同じ候補）
  found.sort((a, b) => b.score - a.score || a.s - b.s);
  const out: Win[] = [];
  for (const w of found) if (!out.some((o) => w.s < o.e && o.s < w.e)) out.push(w);
  return out;
}

/** 引用の前後の文脈（prefix・suffix）が、窓の前後の文字と、どれだけ合うか 0〜1。両方なければ null */
function ctxOf(doc: Prepared, w: Win, prefix: Uint16Array, suffix: Uint16Array): number | null {
  const sides: number[] = [];
  if (prefix.length) sides.push(levSim(prefix, doc.codes.subarray(Math.max(0, w.s - prefix.length), w.s)));
  if (suffix.length) sides.push(levSim(suffix, doc.codes.subarray(w.e, w.e + suffix.length)));
  return sides.length ? sides.reduce((a, b) => a + b, 0) / sides.length : null;
}

const TERMINATOR = /[。．.！？!?\n]/;
/** 文の端まで、動かす距離の上限（原文の文字数）：引用が、文の途中で終わる（切り詰めた窓の）ときに、遠くまで広げない */
const SNAP_MAX = 12;
/** 否定・数字を比べるときに足す、文の残りの長さの上限 */
const TAIL_MAX = 24;

/**
 * 窓の端を、文の端（。・！・？・改行）まで広げる：編集距離が同じ最小でも、窓は、語の途中で終わりやすい（`できません` の `できま` まで）。
 * 引用が、文の終わりで終わっている（引用の最後の文字が句点・後ろの文脈が、句点か改行か空）なら、窓の終わりを、次の句点の直前まで（引用が句点を含むなら、その句点まで）。
 * 始まりも、同じ（前の文脈が、句点・改行・空なら、前の句点の直後まで）。近く（SNAP_MAX 文字以内）に、端があるときだけ
 */
function snap(text: string, hit: { start: number; end: number }, a: QuoteAnchor): { start: number; end: number } {
  let { start, end } = hit;
  const quote = (a.quote ?? '').trimEnd();
  const prefix = a.prefix ?? '';
  const suffix = a.suffix ?? '';
  const endsSentence =
    TERMINATOR.test(quote.slice(-1)) ||
    !suffix.trim() ||
    TERMINATOR.test(suffix.trimStart().charAt(0)) ||
    /^\s*\n/.test(suffix);
  const startsSentence = !prefix.trim() || TERMINATOR.test(prefix.trimEnd().slice(-1)) || /\n\s*$/.test(prefix);
  if (endsSentence) {
    let i = end;
    while (i < text.length && i - end <= SNAP_MAX && !TERMINATOR.test(text.charAt(i))) i++;
    if (i - end <= SNAP_MAX && (i >= text.length || TERMINATOR.test(text.charAt(i)))) {
      end = i;
      if (i < text.length && text.charAt(i) !== '\n' && TERMINATOR.test(quote.slice(-1))) end = i + 1;
    }
  }
  if (startsSentence) {
    let i = start;
    while (i > 0 && start - i <= SNAP_MAX && !TERMINATOR.test(text.charAt(i - 1))) i--;
    if (start - i <= SNAP_MAX && (i === 0 || TERMINATOR.test(text.charAt(i - 1)))) start = i;
  }
  return { start, end };
}

const none = (reason: FollowReason): Follow => ({ state: 'orphan', score: 0, hit: null, candidates: [], reason });

/**
 * 引用が、そのままでは見つからない本文（`doc`）で、近い文を探して、状態を決める。**引用がない（空・省略）ときも `null` は返さず**、短すぎるもの（`MIN_QUOTE` 未満）と同じく、`orphan`（理由 `short`）になる。
 * だから、ブロックへのコメント（引用のないアンカー）には、呼ばない（呼ぶ側が、先に `quote` の有無で分ける）。呼ぶ側が、先に `findQuote` で exact を確かめる（`locateQuote`）。
 */
export function followQuote(doc: Prepared, a: QuoteAnchor, budget: Budget = newBudget()): Follow {
  const quote = prepare(a.quote ?? '');
  const q = quote.codes;
  if (q.length < MIN_QUOTE) return none('short');
  if (q.length > MAX_QUOTE) return none('long');
  const found = windows(doc, q, budget);
  if (found === 'budget') return none('budget');
  if (!found.length) return none('none');

  const prefix = prepare(a.prefix ?? '').codes;
  const suffix = prepare(a.suffix ?? '').codes;
  // 否定・数字の比べ方：引用が、文の途中で終わっていても、その文の残り（次の句点まで）を、引用の側・窓の側の、どちらにも足して比べる（「できま」までの窓で、「ん」を、見落とさない）
  const rest = (from: string, at: number): string => {
    const m = TERMINATOR.exec(from.slice(at, at + TAIL_MAX));
    return from.slice(at, m ? at + m.index : at + TAIL_MAX);
  };
  const rawQuote = `${a.quote ?? ''}${rest(a.suffix ?? '', 0)}`;
  const quoteNeg = negations(rawQuote);
  const quoteNums = numbers(rawQuote);
  const ranked = found
    .map((w) => {
      const ctx = ctxOf(doc, w, prefix, suffix);
      const hit = snap(doc.text, { start: doc.start[w.s] as number, end: doc.end[w.e - 1] as number }, a);
      const there = `${doc.text.slice(hit.start, hit.end)}${rest(doc.text, hit.end)}`;
      return {
        w,
        ctx,
        hit,
        rank: w.score + CTX_WEIGHT * (ctx ?? 0),
        neg: negations(there) !== quoteNeg,
        num: numbers(there) !== quoteNums,
      };
    })
    .sort((x, y) => y.rank - x.rank || x.w.s - y.w.s);
  const cands = (n: number): FollowCandidate[] =>
    ranked.slice(0, n).map((r) => ({ ...r.hit, score: r.w.score, ctx: r.ctx }));
  const review = (reason: FollowReason): Follow => ({
    state: 'review',
    score: best.w.score,
    hit: null,
    candidates: cands(MAX_CANDIDATES),
    reason,
  });

  const best = ranked[0] as (typeof ranked)[number];
  const second = ranked[1];
  if (best.w.order) return review('order');
  if (best.neg) return review('negation');
  if (best.num) return review('number');
  if (best.w.score < MOVED_MIN) return review('similar');
  // 前後の文脈が、ほとんど違う短い引用：同じ語句が、別の所に残っているだけかもしれない（付けた所は、なくなったのかもしれない）
  if (best.ctx !== null && best.ctx < CTX_MIN && q.length < SPECIFIC_QUOTE) return review('context');
  if (second && best.rank - second.rank < AMBIGUITY_MARGIN) return review('ambiguous');
  if (q.length < MIN_MOVED_QUOTE) return review('brief');
  return { state: 'moved', score: best.w.score, hit: best.hit, candidates: cands(1), reason: 'similar' };
}

/**
 * 引用の位置を求める：そのまま見つかれば exact（`findQuote`。今までと同じ）。見つからなければ、近い文を探す（`followQuote`）。
 * `doc` は、使うときだけ作る（`prepare` は、本文の長さに比例：exact だけで済む本文では、作らない）
 */
export function locateQuote(
  text: string,
  doc: () => Prepared,
  a: QuoteAnchor,
  budget?: Budget,
  prefer?: (start: number) => boolean,
): { state: 'exact'; hit: { start: number; end: number } } | Follow {
  const hit = findQuote(text, a, prefer);
  if (hit) return { state: 'exact', hit };
  return followQuote(doc(), a, budget);
}

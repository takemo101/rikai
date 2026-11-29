// 出力用の、コメントの位置の探し直し（F70）：poll・pull の `anchor.follow`・apply の `follow[]`。**保存しない**（毎回、保存した `anchor` と、版の Markdown から求める）。
// 画面は、描いた本文（`textIndex`）で探す。ここは、Markdown から作った本文（`plainTextOf`）で探す近似なので、境目の近いものは、画面と食い違うことがある。
import { type Budget, type Follow, locateQuote, newBudget, type Prepared, prepare } from '../shared/reanchor';
import type { Anchor, FollowOut } from '../shared/types';
import { type DocIndex, parseDoc, plainTextOf } from '../shared/where';

/** 出力に載せる、文の長さ（引用・候補の抜粋） */
const EXCERPT = 120;

/** 版の資料を、探し直しの対象にしたもの（使うときだけ、正規化する） */
export interface PlainDoc {
  text: string;
  index: DocIndex;
  prepared: () => Prepared;
}

/** 資料（Markdown）から、探し直しの対象を作る。解析できない・大きすぎるときは null（`where` と同じ：出せないときは、出さない） */
export function plainDocOf(markdown: string): PlainDoc | null {
  const index = parseDoc(markdown);
  return index ? plainDocFrom(index) : null;
}

export function plainDocFrom(index: DocIndex): PlainDoc {
  const text = plainTextOf(index);
  let prepared: Prepared | undefined;
  return {
    text,
    index,
    prepared: () => {
      prepared ??= prepare(text);
      return prepared;
    },
  };
}

const excerpt = (s: string): string => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT - 1)}…` : flat;
};
const round2 = (n: number): number => Math.round(n * 100) / 100;

function toOut(f: Follow, text: string): FollowOut {
  const out: FollowOut = { state: f.state, reason: f.reason, score: round2(f.score) };
  if (f.state === 'moved' && f.hit) out.now = excerpt(text.slice(f.hit.start, f.hit.end));
  if (f.state === 'review')
    out.candidates = f.candidates.map((c) => ({ text: excerpt(text.slice(c.start, c.end)), score: round2(c.score) }));
  return out;
}

/** 引用のあるコメントの位置を、この版の資料で探す。そのまま見つかる（exact）・引用がない（ブロック）なら null */
export function followOut(
  doc: PlainDoc,
  anchor: Pick<Anchor, 'quote' | 'prefix' | 'suffix'>,
  budget: Budget,
): FollowOut | null {
  if (!anchor.quote) return null;
  const r = locateQuote(doc.text, doc.prepared, anchor, budget);
  return r.state === 'exact' ? null : toOut(r, doc.text);
}

export { newBudget };

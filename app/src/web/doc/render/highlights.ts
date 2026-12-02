// コメントの位置づけと、本文の強調。
// 文：`findQuote` → `mark.hl[data-tid]`。ブロック：`locateBlock` → `.blk-thread[data-tid]`。近似は `approx`。
// 番号の印は、本文の中に入れない（コメントの位置づけに使う本文の文字を、変えない。`overlay/`）。
import { findQuote, locateBlock } from '../../../shared/anchor';
import { type Budget, locateQuote, newBudget, type Prepared, prepare } from '../../../shared/reanchor';
import type { Anchor, Thread } from '../../../shared/types';
import { $$, h } from '../../lib/dom';
import {
  type Approx,
  type BlockEl,
  type BlockRef,
  type DocModel,
  docOrder,
  type FollowView,
  locKind,
  type ThreadLoc,
} from '../../store/doc';
import { blockEls, blockText, frameOf, type TextIndex, textIndex } from './blocks';

const statusClass = (t: Pick<Thread, 'resolved'>): string => (t.resolved ? 'resolved' : 'live');

/** 本文の [start, end) の文字を、`mark.hl` で包む（テキストノードごとに 1 つ。複数のノードにまたがる）。最初の mark を返す */
function wrapRange(art: ParentNode, start: number, end: number, tid: string, cls: string): HTMLElement | null {
  const idx = textIndex(art);
  let first: HTMLElement | null = null;
  for (const e of idx.nodes) {
    const len = (e.node.nodeValue ?? '').length;
    const s = Math.max(start, e.start) - e.start;
    const en = Math.min(end, e.start + len) - e.start;
    if (en <= s) continue;
    const r = document.createRange();
    r.setStart(e.node, s);
    r.setEnd(e.node, en);
    const mark = h('mark', { class: `hl ${cls}`, 'data-tid': tid });
    r.surroundContents(mark);
    if (!first) first = mark;
  }
  return first;
}

/**
 * 同じ引用が、前後の文脈まで同じ文で、複数あるとき（`findQuote` の同点）の決め手：本文の位置（始まり）が、**付けたときと同じブロック**（番号 `data-bid`・内容のハッシュ `data-bhash` の両方）か。
 * 付けた版でなければ、使わない（番号がずれる）。決められなければ、別の箇所に付けない（近い文の探し直しで、要確認になる）
 */
function sameBlockAs(idx: TextIndex, a: Pick<Anchor, 'blockId' | 'blockHash'>): (start: number) => boolean {
  return (start) => {
    let hit: Text | null = null;
    for (const n of idx.nodes) {
      if (n.start > start) break;
      hit = n.node;
    }
    const b = hit?.parentElement?.closest<HTMLElement>('[data-bid]');
    return !!a.blockId && !!b && b.dataset.bid === a.blockId && b.dataset.bhash === a.blockHash;
  };
}

export type DocLayout = Pick<DocModel, 'blocks' | 'locs' | 'nums' | 'approx' | 'follow'>;

/** 候補・付け替えた先の文の長さの上限（カードに出す抜粋） */
const NOW_MAX = 200;

/** 本文の [start, end) の文字を、1 行にまとめて切る */
const excerptOf = (text: string, start: number, end: number): string => {
  const flat = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return flat.length > NOW_MAX ? `${flat.slice(0, NOW_MAX - 1)}…` : flat;
};

const blockRefs = (blocks: BlockEl[]): BlockRef[] =>
  blocks.map((b) => ({
    id: b.dataset.bid ?? '',
    hash: b.dataset.bhash ?? '',
    tag: b.tagName.toLowerCase(),
    text: blockText(b),
    el: b,
  }));

/**
 * 各スレッドの位置を決め、強調を付け、本文の順に番号を付ける。
 * @param threads このページのスレッド
 * @param version 見ている版（これより新しい版で作ったスレッドは、位置なし）
 */
export function applyHighlights(art: HTMLElement, threads: readonly Thread[], version: number): DocLayout {
  const locs = new Map<string, ThreadLoc>();
  const approx = new Map<string, Approx>();
  const follow = new Map<string, FollowView>();
  // 引用がそのままでは見つからないものだけ、近い文を探す（F70）。本文の文字は、強調（mark）を付けても変わらないので、最初の 1 回だけ作る
  const budget: Budget = newBudget();
  let prepared: Prepared | undefined;
  const preparedText = (text: string) => (): Prepared => {
    prepared ??= prepare(text);
    return prepared;
  };
  const els = blockEls(art);
  const blocks = blockRefs(els);
  const infos = blocks.map((b) => ({ id: b.id, hash: b.hash, tag: b.el.tagName, text: b.text }));
  // 位置を決める（文は、強調を付ける。ブロックは、`.blk-thread`）。要素は、あとで、強調の mark を数えて決める
  const kinds = new Map<string, { block: BlockEl } | { text: true } | null>();
  for (const t of threads) {
    const a = t.anchor;
    if (t.version > version || !a) {
      kinds.set(t.id, null);
      continue;
    }
    if (a.quote) {
      const idx = textIndex(art);
      const text = idx.text;
      // 付けた版を見ているときだけ、ブロックの番号を決め手にする（版が違えば、番号は、ずれている：たまたま同じ番号の、別のブロックを選ばない）
      const prefer = t.version === version ? sameBlockAs(idx, a) : undefined;
      const r = locateQuote(text, preparedText(text), a, budget, prefer);
      if (r.state === 'exact') {
        if (wrapRange(art, r.hit.start, r.hit.end, t.id, statusClass(t))) kinds.set(t.id, { text: true });
        else kinds.set(t.id, null);
        continue;
      }
      // 付け替えた（moved）：高い確信で、1 か所に決まったときだけ。付けられなければ、孤児と同じ（位置なし）
      const moved = r.state === 'moved' && r.hit && wrapRange(art, r.hit.start, r.hit.end, t.id, statusClass(t));
      follow.set(t.id, {
        state: moved ? 'moved' : r.state === 'moved' ? 'orphan' : r.state,
        reason: r.reason,
        score: r.score,
        now: moved && r.hit ? excerptOf(text, r.hit.start, r.hit.end) : null,
        candidates:
          r.state === 'review'
            ? r.candidates.map((c) => ({
                start: c.start,
                end: c.end,
                score: c.score,
                text: excerptOf(text, c.start, c.end),
              }))
            : [],
      });
      kinds.set(t.id, moved ? { text: true } : null);
    } else {
      // 内容が変わったブロックも、近い内容・同じ位置のブロックを、推定として探す（推定は、パネルに印を出す）
      const found = locateBlock(infos, a);
      const el = found ? els[found.index] : undefined;
      if (found && el) {
        el.classList.add('blk-thread', statusClass(t));
        el.dataset.tid = t.id;
        if (found.approx) approx.set(t.id, found.approx);
        kinds.set(t.id, { block: el });
      } else kinds.set(t.id, null);
    }
  }
  for (const t of threads) {
    const k = kinds.get(t.id);
    if (!k) locs.set(t.id, { kind: 'none' });
    else if ('text' in k) {
      const marks = $$<HTMLElement>('mark.hl[data-tid]', art).filter((m) => m.dataset.tid === t.id);
      locs.set(t.id, marks.length ? { kind: 'text', marks } : { kind: 'none' });
    } else if (t.anchor?.rect) {
      // `frame` は、作った時点の基準（画像の読み込みで変わるので、測るときは、`frameOf` を呼び直す）
      locs.set(t.id, { kind: 'region', el: k.block, frame: frameOf(k.block), rect: t.anchor.rect });
    } else locs.set(t.id, { kind: 'block', el: k.block });
  }
  // 本文の順に番号をつける（右のパネルの、同じ番号のカードと対応する）。位置のないものには、付けない
  const model = { locs } as DocModel; // 並べ替えに必要なのは、locs だけ
  const nums = new Map<string, number>();
  threads
    .filter((t) => locKind(locs.get(t.id)) !== 'none')
    .sort((a, b) => docOrder(model, a.id, b.id))
    .forEach((t, i) => {
      nums.set(t.id, i + 1);
    });
  return { blocks, locs, nums, approx, follow };
}

/** 入力中の対象の強調（アクセントの破線）を、外す */
export function clearPending(art: HTMLElement): void {
  for (const m of $$('mark.hl.pending', art)) m.replaceWith(...m.childNodes);
  for (const e of $$('.blk-pending', art)) e.classList.remove('blk-pending');
  art.normalize();
}

/**
 * 入力中のコメントの対象を、本文で強調する（まだ送っていない。アクセントの破線）。入力欄を開いている間だけ。
 * 強調した要素（文は、最初の mark・ブロックは、そのブロック）を返す。なければ null。
 * @param prevPending 前に強調していた要素（何もなければ、本文に触らない）
 */
export function markPending(art: HTMLElement, anchor: Anchor | null, prevPending: BlockEl | null): BlockEl | null {
  if (!anchor && !prevPending && !art.querySelector('mark.hl.pending, .blk-pending')) return null; // 何もなければ、本文に触らない
  clearPending(art);
  if (!anchor) return null;
  if (anchor.quote) {
    const idx = textIndex(art);
    const hit = findQuote(idx.text, anchor, sameBlockAs(idx, anchor));
    return hit ? wrapRange(art, hit.start, hit.end, 'pending', 'pending') : null;
  }
  const els = blockEls(art);
  const found = locateBlock(
    els.map((b) => ({ id: b.dataset.bid ?? '', hash: b.dataset.bhash ?? '', tag: b.tagName, text: blockText(b) })),
    anchor,
  );
  const el = found ? els[found.index] : undefined;
  if (!el) return null;
  if (!anchor.rect) el.classList.add('blk-pending'); // 範囲は、範囲の枠だけ（ブロックの枠を重ねない）
  return el;
}

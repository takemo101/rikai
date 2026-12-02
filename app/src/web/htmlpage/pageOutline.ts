// 完全な HTML のページの、左の目次（F61）の見出し：枠の文字の索引（`PageDoc.headings`：H1〜H3・300 まで。橋が集める）を、目次（`layout/Outline.tsx`）が読む形にして、ここ（Zustand）に置く。
// 本文（Markdown）の見出しは、目次が、本文の DOM から集める。枠の中の DOM は、親が読めない：見出しの位置は、枠が `locate`（`pageComments.ts` が、スレッドの矩形と一緒に求める）で返す矩形（枠の座標）を、画面の座標へ直して使う。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：書くのは、枠 1 つぶんの土台（`pageAids.ts`）だけ・読むのは目次だけ。位置（`DocModel.locs`）とは別（見出しは、コメントではない）。
import { create } from 'zustand';
import type { LocateTarget, PageDoc } from '../../shared/htmlpage-bridge';
import type { Heading } from '../layout/outlineHeadings';
import { blockIndexAt } from './pageModel';

/** 見出しの矩形を求める `locate` の目標の `tid`（`h<n>`：`n` は `PageDoc.headings` の添字。スレッド ID は `t<n>`・入力中の対象は `pending`・候補は `cand`：重ならない） */
export const headingTid = (i: number): string => `h${i}`;

/** 目次の見出し（枠の中）。`at`：文字の索引のオフセット（見える形。`sectionCountsAt` が、コメントの位置〔`ThreadLoc.order`〕と並べる） */
export interface PageOutlineHeading extends Heading {
  at: number;
}

/**
 * 見出しの矩形を求める目標。見出しの始まりに、見出しの要素のブロック（`h1〜h3`・見出しの役割の箱：始まりが同じ、いちばん内側のブロック）があれば、その要素の矩形（本文の見出しの `getBoundingClientRect` と同じ：余白は入らない）。
 * なければ、見出しの始まりから、見出しの文字の長さぶんの文字（その行の上端）。文字のない見出し（空の `<h2>`）は、目次に出さない（`outlineHeadingsOf`）ので、目標にもしない。範囲が空になるもの（索引の端）も除く
 */
export function headingTargets(doc: PageDoc): LocateTarget[] {
  const out: LocateTarget[] = [];
  doc.headings.forEach((h, i) => {
    if (!h.text) return;
    const b = doc.blocks[blockIndexAt(doc, h.s)];
    if (b && b.s === h.s) {
      out.push({ tid: headingTid(i), k: 'blk', id: b.id });
      return;
    }
    const s = doc.map.toRaw(h.s);
    const e = doc.map.toRaw(Math.min(doc.text.length, h.s + h.text.length));
    if (e > s) out.push({ tid: headingTid(i), k: 'text', s, e });
  });
  return out;
}

/**
 * 目次に出す見出し。`topOf(i)`：`PageDoc.headings[i]` の上端（画面の座標。測れなければ NaN）。文字のない見出しは出さない（本文の目次〔`collectHeadings`〕と同じ）。
 * 順は、文書の順（`PageDoc.headings` の順）。`scrollBy`：枠が窓の高さに固定されているとき、枠の中の文書をスクロールする（固定していなければ false：目次は、本文をスクロールする）・`fitted`：枠が固定されているか
 */
export function outlineHeadingsOf(
  doc: PageDoc,
  topOf: (i: number) => number,
  scrollBy: (dy: number) => boolean,
  fitted: () => boolean,
): PageOutlineHeading[] {
  const out: PageOutlineHeading[] = [];
  doc.headings.forEach((h, i) => {
    if (!h.text) return;
    out.push({ level: h.level, text: h.text, at: h.s, top: () => topOf(i), scrollBy, fitted });
  });
  return out;
}

interface PageOutlineStore {
  /** どの版の本文か（`View.key`）。目次は、いまの版のものだけを読む（別のページの見出しを、出さない） */
  key: string | null;
  headings: readonly PageOutlineHeading[];
  /** 見出しの矩形が測り直された回数（`top()` の答えが変わった：目次が、読んでいる見出しを測り直す） */
  tick: number;
  publish: (key: string, headings: readonly PageOutlineHeading[]) => void;
  touch: () => void;
  /** この版のものを消す（枠を消すとき。別の版のものが、すでに入っていれば、残す） */
  clear: (key: string) => void;
}

export const usePageOutline = create<PageOutlineStore>()((set) => ({
  key: null,
  headings: [],
  tick: 0,
  publish: (key, headings) => set((s) => ({ key, headings, tick: s.tick + 1 })),
  touch: () => set((s) => ({ tick: s.tick + 1 })),
  clear: (key) => set((s) => (s.key === key ? { key: null, headings: [], tick: s.tick + 1 } : s)),
}));

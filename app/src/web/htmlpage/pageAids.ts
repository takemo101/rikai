// 完全な HTML のページの、**版の追従（F70）と目次（F61）の、枠 1 つぶんの土台**（S5b）。`pageComments.ts`（枠とのやり取りの本体）が、枠を作るとき 1 つ作り、4 か所で呼ぶ：
//   ・`doc`：文字の索引が届いた → 目次の見出しを、ストア（`pageOutline.ts`）へ出す
//   ・`marks`／`targets`：枠へ送る `hl`・`locate` に足す（要確認の候補の強調：`st: 'cand'`・目次の見出しの矩形・候補の矩形）
//   ・`rects`：測れた矩形が届いた → 見出しの位置を、目次へ知らせる・候補へ動かす
// 要確認の候補（`FollowNote`）への入口は `pageHost()`（枠が 1 つだけ：いまの枠の索引で、候補のオフセットを、アンカーにする／本文で見せる）。
// 本文（Markdown）の `followPreview.ts` と同じ約束：候補へ動かして、4 秒だけ、薄く塗る・コメントの印を隠している間（F56）は、塗らず、動かすだけ・本文（枠の DOM）は変えない（CSS の Custom Highlight API）。
import type { HlMark, LocateTarget, PageDoc } from '../../shared/htmlpage-bridge';
import type { Anchor, Rect } from '../../shared/types';
import { centerDelta, coverTop } from '../lib/docCover';
import type { PageFrameRef } from '../store/doc';
import { useUi } from '../store/ui';
import { FIT_ATTR, scrollFrame } from './pageFit';
import { blockIndexAt } from './pageModel';
import { headingTargets, headingTid, outlineHeadingsOf, usePageOutline } from './pageOutline';
import { anchorOfRange } from './pageReanchor';

/** 候補を塗る時間（ms。本文の `followPreview.ts` と同じ） */
export const CAND_SHOW_MS = 4000;
/** 候補の `hl`・`locate` の `tid` */
export const CAND_TID = 'cand';

/** 要確認の候補（`FollowNote`）が、いまの枠に頼むこと。位置は、枠の文字の索引（見える形）のオフセット */
export interface PageHost {
  /** 候補を、付け直し先の、文のアンカーにする。作れなければ（空の範囲など）null */
  anchorAt(start: number, end: number): Anchor | null;
  /** 候補の範囲へ動かして、薄く塗る */
  preview(start: number, end: number): void;
}

let host: PageHost | null = null;
/** いまの枠（完全な HTML のページ）。なければ null */
export const pageHost = (): PageHost | null => host;

export interface PageAids {
  /** 文字の索引が届いた（前のものと置き換わる） */
  doc(next: PageDoc): void;
  /** 枠へ送る `hl` に足す印 */
  marks(): HlMark[];
  /** 枠へ送る `locate` に足す目標 */
  targets(): LocateTarget[];
  /** 測れた矩形（`tid` → 枠の座標の矩形）が、前と変わった */
  rects(rects: ReadonlyMap<string, readonly Rect[]>): void;
  dispose(): void;
}

export interface PageAidsDeps {
  frame: PageFrameRef;
  /** 画面の版（`View.key`）。目次が、別のページの見出しを読まないための印。まだなければ null */
  key: () => string | null;
  /** `hl`・`locate` を、まとめて送る（`pageComments.ts` の `schedule`） */
  schedule: (what: 'hl' | 'locate' | 'both') => void;
}

export function createPageAids({ frame, key, schedule }: PageAidsDeps): PageAids {
  let doc: PageDoc | null = null;
  let headSig = '';
  let published: string | null = null;
  /** 見出しの矩形（枠の座標。`tid` → 最初の行） */
  let tops = new Map<string, Rect>();
  let cand: { s: number; e: number } | null = null;
  let scrollTo = false;
  let timer = 0;

  const topOf = (i: number): number => {
    const r = tops.get(headingTid(i));
    return r && frame.iframe.isConnected ? frame.toScreen(r).top : Number.NaN;
  };

  const clearCand = (): void => {
    window.clearTimeout(timer);
    timer = 0;
    scrollTo = false;
    if (!cand) return;
    cand = null;
    schedule('both');
  };

  const self: PageHost = {
    anchorAt: (start, end) => (doc ? anchorOfRange(doc, start, end, (d, c) => d.blocks[blockIndexAt(d, c)]) : null),
    preview(start, end) {
      if (!doc || end <= start || end > doc.text.length) return;
      window.clearTimeout(timer);
      cand = { s: start, e: end };
      scrollTo = true;
      timer = window.setTimeout(clearCand, CAND_SHOW_MS);
      schedule('both');
    },
  };
  host = self;

  /** 候補の範囲へ動かす：本文の容器の、見える範囲（上端の固定のバーの下〜下端）の真ん中へ（枠の座標 → 画面の座標。本文の `followPreview.ts` の `scrollIntoView({ block: 'center' })` と同じ） */
  const scrollToCand = (r: Rect): void => {
    const scroller = frame.iframe.closest<HTMLElement>('#docscroll');
    if (!scroller) return;
    const b = frame.toScreen(r);
    if (frame.iframe.hasAttribute(FIT_ATTR)) {
      // 枠が、窓の高さに固定されている（`pageFit.ts`）：本文は、スクロールしない。枠の中の文書を、枠の見える範囲の真ん中へ
      const ib = frame.iframe.getBoundingClientRect();
      scrollFrame(frame.iframe, b.top + b.height / 2 - (ib.top + ib.height / 2), true);
      return;
    }
    const box = scroller.getBoundingClientRect();
    scroller.scrollBy({
      top: centerDelta(b, { top: box.top, height: scroller.clientHeight }, coverTop(scroller)),
      behavior: 'smooth',
    });
  };

  return {
    doc(next) {
      doc = next;
      if (cand) {
        // 文字の索引が変わった：候補の位置は、古い索引のもの
        window.clearTimeout(timer);
        timer = 0;
        cand = null;
        scrollTo = false;
      }
      const sig = JSON.stringify(next.headings);
      const k = key();
      if (k === null) return;
      if (sig !== headSig || published !== k) {
        headSig = sig;
        published = k;
        usePageOutline.getState().publish(
          k,
          outlineHeadingsOf(
            next,
            topOf,
            (dy) => scrollFrame(frame.iframe, dy, false),
            () => frame.iframe.hasAttribute(FIT_ATTR),
          ),
        );
      }
    },
    marks() {
      if (!doc || !cand || !useUi.getState().ui.marks) return []; // 印を隠している間（F56）は、塗らない
      const s = doc.map.toRaw(cand.s);
      const e = doc.map.toRaw(cand.e);
      return e > s ? [{ tid: CAND_TID, s, e, st: 'cand' }] : [];
    },
    targets() {
      if (!doc) return [];
      const out = headingTargets(doc);
      if (cand) {
        const s = doc.map.toRaw(cand.s);
        const e = doc.map.toRaw(cand.e);
        if (e > s) out.push({ tid: CAND_TID, k: 'text', s, e });
      }
      return out;
    },
    rects(rects) {
      let moved = false;
      const next = new Map<string, Rect>();
      for (const [tid, rs] of rects) {
        const first = rs[0];
        if (!first || !/^h\d+$/.test(tid)) continue;
        next.set(tid, first);
        if (tops.get(tid)?.y !== first.y) moved = true; // 目次が使うのは、上端だけ
      }
      if (next.size !== tops.size) moved = true;
      tops = next;
      if (moved && published !== null) usePageOutline.getState().touch();
      if (scrollTo) {
        const r = rects.get(CAND_TID)?.[0];
        if (r) scrollToCand(r);
        if (rects.has(CAND_TID)) scrollTo = false; // 測れた（隠れていて、矩形がなくても、1 回だけ）
      }
    },
    dispose() {
      window.clearTimeout(timer);
      if (host === self) host = null;
      if (published !== null) usePageOutline.getState().clear(published);
    },
  };
}

/**
 * 入力欄の対象を、新しい版で確かめる（`moveComposer` が付けた `verify`）：見つかれば、確かめ済みに・見つからなければ、入力欄を閉じて、書きかけを「対象を失った下書き」へ（別の対象に付けない）。
 * 本文（Markdown）は、描き終えたあとに `doc/Article.tsx` が行う：枠は、新しい版の文字の索引が届いたあと。`verify` がなければ、何もしない
 */
export function verifyComposer(found: boolean): void {
  const ui = useUi.getState();
  const c = ui.composer;
  if (!c?.verify) return;
  if (found) ui.confirmComposer(c.id);
  else ui.loseComposerDraft('新しい版でなくなりました');
}

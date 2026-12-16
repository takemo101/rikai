// ボードのページ（F78）のコメントの土台：スレッドの付け先（フレーム）を、いまの版のボードから探し（`boardThreads.ts`）、位置（`DocModel.locs` の `'board'`）・番号・フレームごとの札を書く。
// **書くのは、Article（Markdown）・`htmlpage/pageComments.ts`（HTML のページ）・`flow/useFlowComments.ts`（フロー）に続く、4 つ目の `DocModel` の書き手**（`store/doc.ts` の説明）。パネル・入口・最大表示の浮かぶカードは、読むだけ。
// 位置は、フレームの `id` で決まる（文字の索引・矩形の測定は、ない）：フレームの要素は、いまの view で見えているもの（グリッド＝カード・ストリップ／フォーカス＝大きな 1 枚・ストリップの別のフレーム＝帯の縮小図）を、`data-frame` から引く（`id` を CSS のセレクターに埋めない）。
// 版の追従：保存せず、表示のたびに `locateBoard` で探し直す（F70・`locateFlow` と同じ）。書きかけの入力欄の対象が、新しい版に残るか・画像が同じかも、ここで確かめる（`verify`）。
import { type RefObject, useLayoutEffect, useMemo, useRef } from 'react';
import { boardNo } from '../../shared/board';
import { hasMarks } from '../../shared/boardMarks';
import { isYourTurn } from '../lib/turn';
import { getView, type View } from '../lib/view';
import { useBoardSel } from '../store/boardSel';
import {
  type BlockEl,
  type BoardAtView,
  type BoardFollowView,
  type BoardFrameMark,
  type DocModel,
  nextEpoch,
  type ThreadLoc,
  useDoc,
} from '../store/doc';
import { useUi } from '../store/ui';
import { entriesOf, frameTargetOf, locateThreads, type MarkEntry, marksOf } from './boardThreads';

/** フレームの要素を探す順：グリッドのカード → 舞台の大きな 1 枚（ストリップ・フォーカス・比較）→ フィルムの縮小図 */
const FRAME_EL = ['li.bd-card[data-frame]', '.bd-world[data-frame]', '.bd-film [data-frame]'] as const;

/** `id` のフレームの、いま見えている要素。なければ null（`id` をセレクターに埋めず、`dataset` で突き合わせる） */
function frameElOf(root: ParentNode, id: string): BlockEl | null {
  for (const sel of FRAME_EL)
    for (const e of root.querySelectorAll<HTMLElement>(sel)) if (e.dataset.frame === id) return e;
  return null;
}

const NO_FRAMES: ReadonlyMap<string, BoardFrameMark> = new Map();
const NO_ENTRIES: ReadonlyMap<string, MarkEntry[]> = new Map();

export interface BoardComments {
  /** フレームごとの札（コメントのあるフレームだけ） */
  frames: ReadonlyMap<string, BoardFrameMark>;
  /** フレームごとの、画像の上に描くコメントの印（印のあるコメントだけ） */
  entries: ReadonlyMap<string, MarkEntry[]>;
}

/** 描いているボードのコメント：札・印の表を返し、`DocModel` を書く。`root`：ボードの本体（`#article.board`：フレームの要素を探す範囲） */
export function useBoardComments(view: View, root: RefObject<HTMLElement | null>): BoardComments {
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const mode = useBoardSel((s) => s.view);
  const cur = useBoardSel((s) => s.cur);
  const seen = useUi((s) => s.seen);
  const composerBoard = useUi((s) => s.composer?.anchor.board ?? null);
  const composerVerify = useUi((s) => !!s.composer?.verify);
  const { threads } = view.topic;

  const here = useMemo(() => threads.filter((t) => t.page === view.page), [threads, view.page]);
  const located = useMemo(
    () => (board ? locateThreads(here, view.page, view.version, board) : null),
    [here, view.page, view.version, board],
  );
  const frames = useMemo(
    () => (located ? marksOf(here, located, (t) => isYourTurn(t, seen)) : NO_FRAMES),
    [here, located, seen],
  );
  const entries = useMemo(
    () => (located ? entriesOf(here, located, view.page, (t) => isYourTurn(t, seen)) : NO_ENTRIES),
    [here, located, seen, view.page],
  );

  const last = useRef<DocModel | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `mode`・`cur` は、フレームの要素が変わる（view が替わる・フレームが替わる）契機：位置の要素を取り直す
  useLayoutEffect(() => {
    if (!board || !located) return;
    const el = root.current;
    const locs = new Map<string, ThreadLoc>();
    const boardAt = new Map<string, BoardAtView>();
    const boardFollow = new Map<string, BoardFollowView>();
    for (const [tid, r] of located) {
      if (r.follow) boardFollow.set(tid, r.follow);
      if (!r.at || r.order === null) {
        locs.set(tid, { kind: 'none' });
        continue;
      }
      const hit = el ? frameElOf(el, r.at.frame) : null;
      const target = hit ?? el;
      boardAt.set(tid, r.at);
      locs.set(
        tid,
        target
          ? { kind: 'board', frame: r.at.frame, el: target, placed: !!hit, order: r.order, image: r.at.image }
          : { kind: 'none' },
      );
    }
    // 番号：そのフレームの、印のある人のコメント（`boardNo`：サーバー・送る画像と同じ関数）
    const nums = new Map<string, number>();
    for (const t of here) {
      const ref = t.anchor?.board;
      if (!ref || !hasMarks(t.anchor) || !boardAt.has(t.id)) continue;
      const no = boardNo(here, view.page, ref.frame.id, t.id);
      if (no !== null) nums.set(t.id, no);
    }
    // 入力中の対象：新しい版でも、見つかるか（`same`・`moved`）。見つからない・画像が新しくなった書きかけは、別の対象・別の画像に付けず、「対象を失った下書き」へ
    const pend = composerBoard ? frameTargetOf(composerBoard, board) : null;
    const model: DocModel = {
      epoch: nextEpoch(),
      key: view.key,
      blocks: [],
      locs,
      nums,
      approx: new Map(),
      follow: new Map(),
      pending: null,
      pendingAt: pend ? pend.order : null,
      pendingBoard: pend && el ? frameElOf(el, pend.id) : null,
      diff: null,
      boardAt,
      boardFollow,
      boardFrames: frames,
    };
    last.current = model;
    useDoc.getState().setModel(model);
    const ui = useUi.getState();
    const c = ui.composer;
    // 確かめるのは、**いま見ている版のボードが届いてから**：新しい版が出た直後は、本文（ボード）が届くまで、前の版のボードを描いている（`App.tsx` の `held`）。前の版で確かめると、画像が新しくなったことに、気づけない
    if (c?.verify && getView()?.key === view.key) {
      if (pend && pend.image === 'same') ui.confirmComposer(c.id);
      else ui.loseComposerDraft(pend ? '画像が新しくなりました' : '新しい版でなくなりました');
    }
  }, [board, located, frames, here, view.key, view.page, composerBoard, composerVerify, root, mode, cur]);

  // ボードを離れた：自分の書いた DocModel を、残さない（ほかのページの本文が、すでに書き換えていれば、触らない）
  useLayoutEffect(
    () => () => {
      if (last.current && useDoc.getState().model === last.current) useDoc.getState().setModel(null);
    },
    [],
  );

  return { frames, entries };
}

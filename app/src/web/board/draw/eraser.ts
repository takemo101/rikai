// 消しゴム（F79）：未送信のコメントの印を消す。**保存したものを変える**ので、`marks` API（残す印だけを渡す）・印だけのコメントは、コメントごと削除（`delete`：F60 の「元に戻す」の帯が出る）。
// 送信済み（返信・AI の返信が付いたものを含む）の印・AI が付けた印は、消せない（履歴）：呼ぶ側が、`erasable` で見分けて、通知する。入力欄の組（まだ、コメントにしていない印）は、`store/boardDraw.ts` の `eraseDraft`。
import type { BoardMark, Thread } from '../../../shared/types';
import type { Mutations } from '../../api/mutations';
import { deleteThreadWithUndo } from '../../lib/undoDelete';
import { eraseDraft, type FrameCtx } from '../../store/boardDraw';
import { toast } from '../../store/ui';
import type { MarkEntry } from '../boardThreads';
import { DRAW_TEXT } from './drawText';
import { hitIndexes } from './hit';
import { ownUnsent } from './tools';

/** 消せるコメントか：人が作った・すべての発言が、自分の未送信のもの（サーバーの `marks` と同じ条件：`ownUnsent`） */
export const erasable = (
  t: Pick<Thread, 'origin' | 'messages'> | undefined,
): t is Pick<Thread, 'origin' | 'messages'> => !!t && ownUnsent(t);

/** 印だけのコメントか（本文も画像もない）：印をすべて消すと空になる（コメントごと、削除する） */
const isBare = (t: Pick<Thread, 'messages'>): boolean => t.messages.every((m) => !m.text && !m.images?.length);

/** 消しゴムが、点 `p`（正規化）で当たる印：未送信の印は `hits`（キー：入力欄の組＝`draft`・コメントの ID → 添字）に、当たったのが消せない印なら `sentTouched`。**純粋**（足す・通知するのは呼ぶ側） */
export function hitsAt(a: {
  /** 入力欄の組の印（このフレーム・この画像のもの。なければ null） */
  group: readonly BoardMark[] | null;
  entries: readonly MarkEntry[] | undefined;
  image: string;
  threads: readonly Thread[];
  p: readonly [number, number];
  tol: number;
  aspect: number;
}): { hits: Map<string, number[]>; sentTouched: boolean } {
  const hits = new Map<string, number[]>();
  let sentTouched = false;
  if (a.group) {
    const idx = hitIndexes(a.group, a.p, a.tol, a.aspect);
    if (idx.length) hits.set('draft', idx);
  }
  for (const e of a.entries ?? []) {
    if (e.image !== a.image) continue;
    const idx = hitIndexes(e.marks, a.p, a.tol, a.aspect);
    if (!idx.length) continue;
    if (erasable(a.threads.find((t) => t.id === e.tid))) hits.set(e.tid, idx);
    else sentTouched = true;
  }
  return { hits, sentTouched };
}

interface EraseJob {
  /** コメントの ID → 消す印の添字 */
  hits: ReadonlyMap<string, ReadonlySet<number>>;
  threads: readonly Thread[];
  slug: string;
  page: string;
  actions: Pick<Mutations, 'marks' | 'delete'>;
}

/** 消しゴムの結果を、保存する（コメントごとに、順に：同じコメントへの、続けての書き込みが、前後しない）。消した印の数を返す（失敗したコメントの分は、数えない：トーストは、操作が出す） */
export async function applyErase(job: EraseJob): Promise<number> {
  let erased = 0;
  for (const [tid, idx] of job.hits) {
    const t = job.threads.find((x) => x.id === tid);
    const marks = t?.anchor?.board?.marks;
    if (!t || !marks || !erasable(t)) continue;
    const rest = marks.filter((_, i) => !idx.has(i));
    const first = t.messages[0];
    if (!rest.length && isBare(t) && first) {
      const r = await deleteThreadWithUndo({
        remove: job.actions.delete,
        slug: job.slug,
        page: job.page,
        thread: tid,
        msg: first.id,
      });
      if (r) erased += idx.size;
    } else {
      const r = await job.actions.marks({ topic: job.slug, thread: tid, marks: rest });
      if (r) erased += idx.size;
    }
  }
  return erased;
}

/** 入力欄の組の印（`draft`：添字）と、未送信のコメントの印（`hits`）を消し、保存して、消した数をトーストで伝える。消した数を返す */
export async function eraseMarks(a: {
  ctx: FrameCtx;
  draft: ReadonlySet<number> | undefined;
  hits: EraseJob['hits'];
  threads: readonly Thread[];
  slug: string;
  page: string;
  actions: EraseJob['actions'];
}): Promise<number> {
  const draft = a.draft?.size ?? 0;
  if (a.draft) eraseDraft(a.ctx, a.draft);
  const saved = await applyErase({ hits: a.hits, threads: a.threads, slug: a.slug, page: a.page, actions: a.actions });
  // 保存に失敗して 1 つも消せなかったときは、失敗の知らせ（API が出す）だけ：「0 個消しました」を続けない
  if (draft + saved > 0) toast(DRAW_TEXT.erased(draft + saved));
  return draft + saved;
}

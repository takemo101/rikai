// 消しゴム（F79）：未送信のコメントの印を消す。**保存したものを変える**ので、`marks` API（残す印だけを渡す）・印だけのコメントは、コメントごと削除（`delete`：F60 の「元に戻す」の帯が出る）。
// 送信済み（返信・AI の返信が付いたものを含む）の印・AI が付けた印は、消せない（履歴）：呼ぶ側が、`erasable` で見分けて、通知する。入力欄の組（まだ、コメントにしていない印）は、`store/boardDraw.ts` の `eraseDraft`。
import type { Thread } from '../../../shared/types';
import type { Mutations } from '../../api/mutations';
import { deletedMessage } from '../../lib/messages';
import { nextCardTid } from '../../panel/UndoStrip';
import { useUi } from '../../store/ui';

/** 消せるコメントか：人が作った・すべての発言が、自分の未送信のもの（サーバーの `marks` と同じ条件） */
export const erasable = (
  t: Pick<Thread, 'origin' | 'messages'> | undefined,
): t is Pick<Thread, 'origin' | 'messages'> =>
  !!t && t.origin === 'user' && t.messages.every((m) => m.author === 'user' && !m.sent);

/** 印だけのコメントか（本文も画像もない）：印をすべて消すと空になる（コメントごと、削除する） */
export const isBare = (t: Pick<Thread, 'messages'>): boolean => t.messages.every((m) => !m.text && !m.images?.length);

export interface EraseJob {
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
      const card = document.querySelector<HTMLElement>(`#threads .thread[data-tid="${CSS.escape(tid)}"]`);
      const place = {
        where: 'panel' as const,
        before: card ? nextCardTid(card) : null,
        beforeMsg: null,
        height: card?.getBoundingClientRect().height ?? 0,
      };
      const r = await job.actions.delete(
        { topic: job.slug, thread: tid, msg: first.id },
        {
          onOk: (res) => {
            const s = useUi.getState();
            s.showUndo(deletedMessage('comment', s.undoStrip !== null), {
              topic: job.slug,
              page: job.page,
              undo: res.undo,
              round: res.round,
              thread: tid,
              msg: first.id,
              ...place,
              focus: false,
            });
          },
        },
      );
      if (r) erased += idx.size;
    } else {
      const r = await job.actions.marks({ topic: job.slug, thread: tid, marks: rest });
      if (r) erased += idx.size;
    }
  }
  return erased;
}
